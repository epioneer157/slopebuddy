import Foundation
import Security
import SwiftUI
import UserNotifications
import UIKit

struct BuddyLocation: Codable {
    let latitude: Double
    let longitude: Double
    let time: Date
    let accuracy: Double
    let speed: Double?
    let elevation: Double?

    init(_ fix: SkiFix) {
        latitude = fix.latitude
        longitude = fix.longitude
        time = fix.time
        accuracy = fix.accuracy
        speed = fix.speed.isFinite && fix.speed >= 0 ? fix.speed : nil
        elevation = fix.elevation.isFinite && (0...35).contains(fix.verticalAccuracy) ? fix.elevation : nil
    }
}

struct BuddyMember: Codable, Identifiable {
    let id: String
    let name: String
    let status: String
    let location: BuddyLocation?
    let safety: String?
    let incident: String?
    let foundBy: String?
    let facebookPhoto: String?
    let avatar: String?
    var isStale: Bool { location.map { Date.now.timeIntervalSince($0.time) > 90 } ?? true }
}

@MainActor
final class BuddyService: ObservableObject {
    struct SkiGroup: Codable {
        let id: String
        let name: String
    }

    struct LiveSession: Codable {
        struct Participant: Codable {
            let id: String
            let name: String
            let joined: Bool
            let invitedAt: Date?
            let safety: String?
            let incident: String?
            let foundBy: String?
            let atResort: Bool?
            let avatar: String?
        }

        let owner: String?
        let mine: Bool?
        let participants: [Participant]?
        let id: String
        let resort: String
        let name: String
        let host: String
        let inviter: String?
        let inviterID: String?
        let invitedAt: Date?
        let joined: Bool
        let sharing: [String]
    }

    struct Receipt: Codable {
        let incident: String
        let name: String
        let id: String?
        let avatar: String?
        let facebookPhoto: String?
    }

    struct SafetyAlert: Codable {
        let id: String?
        let avatar: String?
        let facebookPhoto: String?
        let name: String
        let status: String
        let incident: String
    }

    struct SessionScore: Codable {
        let id: String
        let name: String
        let runs: Int
        let mi: Double
        let ft: Double
    }
    struct ScorePayload: Encodable {
        let runs: Int
        let mi: Double
        let ft: Double
        let recording: String
    }
    struct PlusEntry: Codable {
        let id: String
        let team: String
    }
    struct PlusChallenge: Codable {
        let id: String
        let metric: String
        let kind: String
        let goal: Double
        let entries: [PlusEntry]
    }
    struct PlusResult: Codable {
        let recording: String
        let room: String
        let resort: String
        let time: Double
        let runs: Int
        let mi: Double
        let ft: Double
    }
    struct PlusRecap: Codable {
        let room: String
        let resort: String
        let time: Double
        let rows: [SessionScore]
    }
    struct PlusConnection: Codable {
        let id: String
        let time: Double
    }
    struct PlusCareer: Codable {
        let invitations: Int?
        let outgoingAccepted: Int?
        let incomingAccepted: Int?
        let connections: Int?
        let socialEarned: [String: Double]?
        let recentConnections: [PlusConnection]?
        let wins: Int
        let firstWinAt: Double?
        let tenthWinAt: Double?
        let challenges: Int
        let firstChallengeAt: Double?
        let fifthChallengeAt: Double?
    }
    struct SessionBuddyInvite: Codable {
        let id: String
        let personID: String
        let name: String
        let avatar: String?
        let createdAt: Date
        let direction: String
    }
    struct Roster: Codable {
        let sessionBuddyInvites: [SessionBuddyInvite]?
        let pushAvailable: Bool?
        let selfID: String?
        let nearby: [String]?
        let name: String
        let facebookPhoto: String?
        let members: [BuddyMember]
        let groups: [SkiGroup]
        let skiers: [BuddyMember]
        let safety: String?
        let receipt: Receipt?
        let safetyAlerts: [SafetyAlert]?
        let liveSessions: [LiveSession]?
        let statsSharing: Bool?
        let sessionStats: [SessionScore]?
        let plusCareer: PlusCareer?
        let plusChallenge: PlusChallenge?
        let plusSeason: Int?
        let plusRivals: [SessionScore]?
        let plusResults: [PlusResult]?
        let plusRecaps: [PlusRecap]?
    }

    private struct Identity: Decodable { let token: String }
    private struct Invite: Decodable { let code: String }
    private struct Preview: Decodable {
        let inviter: String
        let inviterAvatar: String?
        let inviterFacebookPhoto: String?
    }
    private struct HeadshotFailure: Decodable { let reason: String? }
    private struct Payload: Encodable {
        var name: String? = nil
        var code: String? = nil
        var id: String? = nil
        var location: BuddyLocation? = nil
        var generation: Double? = nil
        var active: Bool? = nil
        var group: String? = nil
        var status: String? = nil
        var incident: String? = nil
        var facebookPhoto: String? = nil
        var avatar: String? = nil
        var sandbox: Bool? = nil
        var photo: String? = nil
        var proof: String? = nil
        var resort: String? = nil
        var recipients: [String]? = nil
        var previousGroup: String? = nil
        var directionAware: Bool? = nil
        var deviceToken: String? = nil
        var silence: Bool? = nil
        var stats: ScorePayload? = nil
        var metric: String? = nil
        var goal: Double? = nil
        var kind: String? = nil
        var team: String? = nil
        var direct: Bool? = nil
    }

    @Published private(set) var roster: Roster?
    @Published private(set) var inviteLink: URL?
    @Published private(set) var inviteEmail: String?
    @Published private(set) var pendingCode: String?
    @Published private(set) var inviter: String?
    @Published private(set) var inviterAvatar: String?
    @Published private(set) var inviterFacebookPhoto: String?
    @Published private(set) var joinOnOpen = false
    @Published private(set) var error: String?
    @Published private(set) var activity = false
    @Published private(set) var busy = false
    @Published private(set) var hasIdentity = false
    @Published private(set) var sharedLocationTime: Date?
    @Published private(set) var selectedGroup: String?
    @Published private(set) var sessionStatus = ""
    @Published private(set) var sessionBusy = false {
        didSet { if sessionBusy { sessionRevision += 1 } }
    }
    private var sessionRevision = 0
    private var roomsToEnd = Set(PreviewIsolation.defaults.stringArray(forKey: "slope.friends.roomsToEnd") ?? [])
    private var token: String?
    private var poll: Task<Void, Never>?
    private var lastPublish: Date = .distantPast
    private var generation: Double?
    private var lastGeneration = 0.0
    private var presenceReady = false
    private var needsClear: Double?
    private var visible = false
    private var lastResort: String?
    private var resortSentAt: Date = .distantPast
    private var seen: String? = PreviewIsolation.defaults.string(forKey: "slope.friends.seen")
    private var signature: String?
    private var pushRegistered: String?
    private var requestedPushPermission = false
    private var pushSyncing = false

    private let keychainQuery: [String: Any] = [
        kSecClass as String: kSecClassGenericPassword,
        kSecAttrService as String: "com.epioneer.slopebuddy.friends" + PreviewIsolation.suffix,
        kSecAttrAccount as String: "device"
    ]

    private var endpoint: URL? {
        guard let value = Bundle.main.object(forInfoDictionaryKey: "BuddyServiceURL") as? String,
              let url = URL(string: value), url.scheme == "https", url.host != nil else { return nil }
        #if SLOPEBUDDY_PLUS_PREVIEW
        guard url.host == BuddyInviteRoute.publicHost, url.path.isEmpty || url.path == "/" else { return nil }
        #endif
        return url
    }

    var configured: Bool { endpoint != nil }

    // Camera QR links preserve immediate acceptance using the public HTTPS domain.
    // Older versions can still open them from the website's native-scheme fallback.
    var inviteQRCodeURL: URL? {
        guard let code = inviteLink?.fragment else { return nil }
        return BuddyInviteRoute.inviteURL(code: code, direct: true)
    }

    init() {
        var result: CFTypeRef?
        var query = keychainQuery
        query[kSecReturnData as String] = true
        if SecItemCopyMatching(query as CFDictionary, &result) == errSecSuccess, let data = result as? Data {
            token = String(data: data, encoding: .utf8)
            hasIdentity = token != nil
        }
    }

    private func persist(_ value: String) throws {
        var query = keychainQuery
        query[kSecValueData as String] = Data(value.utf8)
        query[kSecAttrAccessible as String] = kSecAttrAccessibleAfterFirstUnlockThisDeviceOnly
        guard SecItemAdd(query as CFDictionary, nil) == errSecSuccess else { throw URLError(.cannotCreateFile) }
        token = value
        hasIdentity = true
    }

    func setForeground(_ active: Bool, resort: @escaping @MainActor () -> String?, refreshLocation: @escaping @MainActor () -> Void) {
        poll?.cancel()
        poll = nil
        guard active, configured else { return }
        poll = Task { [weak self] in
            while !Task.isCancelled {
                if let self, self.hasIdentity {
                    if let stop = self.needsClear { await self.clearPresence(stop) }
                    await self.closeQueuedRooms()
                    let resortID = resort()
                    if !Task.isCancelled, resortID != self.lastResort ||
                        (resortID != nil && Date.now.timeIntervalSince(self.resortSentAt) >= 25) {
                        await self.publishResort(resortID)
                    } else if !Task.isCancelled {
                        await self.refresh()
                    }
                    if !Task.isCancelled { refreshLocation(); await self.syncPush() }
                }
                try? await Task.sleep(for: .seconds(5))
            }
        }
    }

    func syncPush() async {
        guard hasIdentity, roster?.pushAvailable == true,
              Bundle.main.object(forInfoDictionaryKey: "SlopePushEnabled") as? String == "YES",
              !pushSyncing else { return }
        pushSyncing = true
        defer { pushSyncing = false }
        let notifications = UNUserNotificationCenter.current()
        let settings = await notifications.notificationSettings()
        if settings.authorizationStatus == .notDetermined && !requestedPushPermission {
            requestedPushPermission = true
            if (try? await notifications.requestAuthorization(options: [.alert, .sound, .badge])) == true {
                UIApplication.shared.registerForRemoteNotifications()
            }
        } else if settings.authorizationStatus == .authorized || settings.authorizationStatus == .provisional {
            if !requestedPushPermission {
                requestedPushPermission = true
                UIApplication.shared.registerForRemoteNotifications()
            }
        } else { return }
        guard let deviceToken = PreviewIsolation.defaults.string(forKey: "slope.push.token") else { return }
        let silence = PreviewIsolation.defaults.bool(forKey: "slope.profile.silenceInvitesOffSlopes")
        let signature = deviceToken + ":" + String(silence)
        if pushRegistered == signature { return }
        struct Registration: Decodable { let registered: Bool }
        if let result: Registration = try? await request("push-register", payload: Payload(deviceToken: deviceToken, silence: silence)), result.registered {
            pushRegistered = signature
        }
    }

    private func publishResort(_ resort: String?) async {
        let revision = sessionBusy ? nil : sessionRevision
        guard let result: Roster = try? await request("resort-presence", payload: Payload(resort: resort)),
              !Task.isCancelled else { return }
        lastResort = resort
        resortSentAt = .now
        applyPassiveRoster(result, revision: revision)
    }

    func markRead(_ visible: Bool) {
        self.visible = visible
        if visible {
            seen = signature
            PreviewIsolation.defaults.set(seen, forKey: "slope.friends.seen")
            activity = false
        }
    }

    private func request<Response: Decodable>(_ action: String, payload: Payload? = nil,
                                               timeout: TimeInterval = 12) async throws -> Response {
        guard let endpoint else { throw URLError(.unsupportedURL) }
        var request = URLRequest(url: endpoint.appending(path: "friends").appending(path: action), timeoutInterval: timeout)
        request.httpMethod = payload == nil ? "GET" : "POST"
        if let token { request.setValue("Bearer " + token, forHTTPHeaderField: "Authorization") }
        if let payload {
            let encoder = JSONEncoder()
            encoder.dateEncodingStrategy = .secondsSince1970
            request.setValue("application/json", forHTTPHeaderField: "Content-Type")
            request.httpBody = try encoder.encode(payload)
        }
        let (data, response) = try await URLSession.shared.data(for: request)
        guard let http = response as? HTTPURLResponse, (200..<300).contains(http.statusCode) else {
            let status = (response as? HTTPURLResponse)?.statusCode
            if action.hasPrefix("headshot") {
                let reason = (try? JSONDecoder().decode(HeadshotFailure.self, from: data))?.reason
                throw HeadshotServiceError(status: status, reason: reason)
            }
            throw URLError(status == 404 ? .resourceUnavailable : .badServerResponse)
        }
        let decoder = JSONDecoder()
        decoder.dateDecodingStrategy = .secondsSince1970
        return try decoder.decode(Response.self, from: data)
    }

    private func apply(_ roster: Roster) {
        self.roster = roster
        if let selectedGroup, roster.liveSessions?.contains(where: { $0.id == selectedGroup && $0.joined }) != true {
            select(nil)
        }
        signature = (roster.members.map { $0.id + ":" + $0.status } +
            (roster.liveSessions ?? []).filter { !$0.joined }.map { room in
                room.id + ":" + String(room.invitedAt?.timeIntervalSince1970 ?? 0)
            } + (roster.sessionBuddyInvites ?? []).filter { $0.direction == "incoming" }.map { $0.id }).sorted().joined(separator: ",")
        if visible { markRead(true) }
        else { activity = seen != nil && seen != signature }
    }

    private func createIdentity(_ name: String) async throws {
        guard !hasIdentity else { return }
        let response: Identity = try await request("create", payload: Payload(name: name))
        try persist(response.token)
        await refresh()
    }

    private func refresh() async {
        let revision = sessionBusy ? nil : sessionRevision
        if let newRoster: Roster = try? await request("status"), !Task.isCancelled {
            applyPassiveRoster(newRoster, revision: revision)
        }
    }

    private func applyPassiveRoster(_ roster: Roster, revision: Int?) {
        guard let revision, !sessionBusy, revision == sessionRevision else { return }
        apply(roster)
    }

    func headshotGallery(name: String) async throws -> HeadshotGallery {
        try await createIdentity(name)
        return try await request("headshots")
    }

    func deleteHeadshot(id: String) async throws {
        struct Deletion: Decodable { let deleted: Bool }
        let result: Deletion = try await request("headshot-delete", payload: Payload(id: id))
        guard result.deleted else { throw URLError(.badServerResponse) }
    }

    func headshotImage(id: String) async throws -> Data {
        struct ImageResponse: Decodable { let image: String }
        let result: ImageResponse = try await request("headshot-image", payload: Payload(id: id))
        guard let bytes = Data(base64Encoded: result.image) else { throw URLError(.cannotDecodeContentData) }
        return bytes
    }

    func deliverHeadshots(transaction: UInt64, sandbox: Bool, photo: Data?, proof: String?) async throws -> [String]? {
        struct Delivery: Decodable {
            let delivered: Bool
            let images: [String]?
        }
        let result: Delivery = try await request("headshot-redeem",
            payload: Payload(id: String(transaction), sandbox: sandbox,
                             photo: photo?.base64EncodedString(), proof: proof),
            timeout: 150)
        guard result.delivered else { throw URLError(.badServerResponse) }
        return result.images
    }

    func saveProfile(name: String, facebookPhoto: String, avatar: String) async throws {
        guard configured else { return }
        try await createIdentity(name)
        let updated: Roster = try await request("profile", payload: Payload(name: name, facebookPhoto: facebookPhoto, avatar: avatar))
        apply(updated)
    }

    func invite(ownName: String, name: String, email: String, direct: Bool = false) async {
        guard !busy, configured else { return }
        inviteLink = nil
        busy = true
        defer { busy = false }
        do {
            try await createIdentity(ownName)
            let response: Invite = try await request("invite", payload: Payload(name: name, direct: direct))
            inviteLink = BuddyInviteRoute.inviteURL(code: response.code, direct: false)
            inviteEmail = email
            error = nil
            await refresh()
        } catch { self.error = "Could not create the invitation. Try again." }
    }

    func openInvite(_ text: String, ownName: String, facebookPhoto: String = "", avatar: String = "", joinOnOpen: Bool = false) async {
        guard !busy else { return }
        let value = text.trimmingCharacters(in: .whitespacesAndNewlines)
        let url = URLComponents(string: value)
        let code: String
        if url?.scheme == "slopebuddy", url?.host == "invite" {
            code = url?.queryItems?.first(where: { $0.name == "code" })?.value ?? ""
        } else {
            // Legacy links have a bare token; Studio share links append a
            // display name in the client-only fragment.
            code = (url?.fragment ?? value).split(separator: "~", maxSplits: 1).first.map(String.init) ?? ""
        }
        let parts = code.split(separator: ".")
        guard parts.count == 2, parts.allSatisfy({ UUID(uuidString: String($0)) != nil }) else {
            error = "This Buddy Invite is missing its code. Ask your buddy to generate a new QR code."
            sessionStatus = error ?? ""
            return
        }
        pendingCode = code
        error = nil
        sessionStatus = ""
        self.joinOnOpen = joinOnOpen
        inviter = nil
        inviterAvatar = nil
        inviterFacebookPhoto = nil
        if !hasIdentity && ownName.isEmpty { return }
        busy = true
        defer { busy = false }
        do {
            try await createIdentity(ownName)
            if joinOnOpen {
                // Friendship acceptance must not fail because an optional profile
                // image needs syncing. The authenticated identity is sufficient.
                let payload = PreviewIsolation.enabled ? Payload(code: code) : acceptance(code: code, name: ownName, facebookPhoto: facebookPhoto, avatar: avatar)
                let result: Roster = try await request("accept", payload: payload)
                let newBuddy = result.members.first { member in
                    member.status == "accepted" && !(roster?.members.contains(where: { $0.id == member.id && $0.status == "accepted" }) ?? false)
                }
                apply(result)
                discard()
                sessionStatus = newBuddy.map { "\($0.name) added to Buddies." } ?? "Buddy invitation accepted."
            } else {
                let result: Preview = try await request("preview", payload: Payload(code: code))
                inviter = result.inviter
                inviterAvatar = result.inviterAvatar
                inviterFacebookPhoto = result.inviterFacebookPhoto
                error = nil
            }
        } catch { self.error = "Couldn’t add this buddy. Check your connection, confirm both phones use the same beta, and try a new QR code."; sessionStatus = self.error ?? "" }
    }

    private func acceptance(code: String, name: String, facebookPhoto: String, avatar: String) -> Payload {
        guard !name.isEmpty else { return Payload(code: code) }
        return Payload(name: name, code: code, facebookPhoto: facebookPhoto, avatar: avatar)
    }

    func accept(name: String, facebookPhoto: String, avatar: String) async {
        guard !busy, let pendingCode else { return }
        busy = true
        defer { busy = false }
        do {
            let result: Roster = try await request("accept", payload: acceptance(code: pendingCode, name: name, facebookPhoto: facebookPhoto, avatar: avatar))
            apply(result)
            discard()
        } catch { self.error = "This invitation couldn’t be accepted. Try opening it again." }
    }

    func discard() {
        pendingCode = nil
        joinOnOpen = false
        inviter = nil
        inviterAvatar = nil
        inviterFacebookPhoto = nil
        error = nil
    }

    func sessionBuddyInvitation(_ action: String, id: String, group: String? = nil) async {
        guard PreviewIsolation.enabled, !busy, !sessionBusy, ["session-buddy-invite", "session-buddy-accept", "session-buddy-decline", "session-buddy-cancel"].contains(action) else { return }
        busy = true
        sessionRevision += 1
        defer { busy = false; sessionRevision += 1 }
        do {
            let result: Roster = try await request(action, payload: Payload(id: id, group: group))
            apply(result)
            error = nil
        } catch { self.error = "Could not update this buddy invitation. Refresh Buddies and try again." }
    }

    func remove(_ id: String) async {
        guard !busy else { return }
        busy = true
        defer { busy = false }
        do {
            let result: Roster = try await request("remove", payload: Payload(id: id))
            apply(result)
            inviteLink = nil
            inviteEmail = nil
            error = nil
        } catch { self.error = "Could not remove this buddy. Try again." }
    }

    func reportSafety(_ status: String) async {
        guard let selectedGroup else { return }
        await safetyRequest("safety", payload: Payload(group: selectedGroup, status: status),
            failure: "Status couldn’t be shared. Check your connection, then try again.")
    }

    func found(_ id: String, incident: String) async {
        await safetyRequest("found", payload: Payload(id: id, group: selectedGroup, incident: incident),
            failure: "Couldn’t send Found You. The alert may have changed or already been answered.")
    }

    func dismissReceipt(_ incident: String) async {
        await safetyRequest("dismiss", payload: Payload(incident: incident),
            failure: "Couldn’t dismiss this message. Try again.")
    }

    private func safetyRequest(_ action: String, payload: Payload, failure: String) async {
        guard !busy else { return }
        busy = true
        defer { busy = false }
        do {
            let result: Roster = try await request(action, payload: payload)
            apply(result)
            error = nil
        } catch { self.error = failure }
    }

    func select(_ group: String?) {
        if let group, roster?.liveSessions?.contains(where: { $0.id == group && $0.joined }) != true { return }
        guard selectedGroup != group else { return }
        stopSharing()
        selectedGroup = group
    }

    func joinSession(in group: UUID, resortID: String, resortName: String, invitees: [String]?, replacing previousRoom: UUID? = nil) async -> LiveSession? {
        guard !sessionBusy else { return nil }
        sessionBusy = true
        sessionStatus = ""
        defer { sessionBusy = false }
        let id = group.uuidString.lowercased()
        let inviterID = roster?.liveSessions?.first { $0.id == id && !$0.joined }?.inviterID
        do {
            let action = invitees == nil ? "session-join" : "session-start"
            let result: Roster = try await request(action,
                payload: Payload(name: resortName, group: id, resort: resortID, recipients: invitees,
                                 previousGroup: previousRoom?.uuidString.lowercased(), directionAware: true))
            apply(result)
            // The server may keep the recipient in their existing room and
            // move the solo inviter into it. Use the authoritative roster ID.
            let joined = (result.liveSessions ?? []).filter { $0.joined }
            let resolved = joined.first { $0.id == id } ??
                (invitees == nil && joined.count == 1 ? joined.first : nil)
            guard let resolved else {
                sessionStatus = "Couldn’t resolve your buddy session. Try again."
                return nil
            }
            sessionStatus = ""
            return resolved
        } catch {
            if let result: Roster = try? await request("status") {
                let rooms = result.liveSessions ?? []
                let joined = rooms.filter { $0.joined }
                // Recover if the server committed a reverse-direction acceptance
                // but its HTTP response was lost.
                let redirected = invitees == nil && joined.count == 1 &&
                    !rooms.contains(where: { $0.id == id }) &&
                    inviterID != nil && joined.first?.participants?.contains(where: {
                        $0.id == inviterID && $0.joined
                    }) == true ? joined.first : nil
                if let resolved = joined.first(where: { $0.id == id }) ?? redirected {
                    apply(result)
                    sessionStatus = ""
                    return resolved
                }
            }
            sessionStatus = previousRoom == nil ? "Couldn’t join live sharing. Your location is private." :
                "Couldn’t switch buddy sessions. Try the invitation again."
            return nil
        }
    }

    func inviteToRoom(_ group: UUID, recipients: [String]) async {
        guard !sessionBusy else { return }
        sessionBusy = true
        defer { sessionBusy = false }
        sessionStatus = ""
        do {
            let result: Roster = try await request("session-invite",
                payload: Payload(group: group.uuidString.lowercased(), recipients: recipients))
            apply(result)
            sessionStatus = ""
        } catch {
            sessionStatus = "Couldn’t send the invitations. Try again."
        }
    }

    func removeFromRoom(_ group: String, id: String) async {
        sessionStatus = ""
        do {
            let result: Roster = try await request("session-remove", payload: Payload(id: id, group: group))
            apply(result)
        } catch {
            sessionStatus = "Couldn’t update the invitation. Try again."
        }
    }

    func endRoom(_ group: UUID) {
        roomsToEnd.insert(group.uuidString.lowercased())
        PreviewIsolation.defaults.set(Array(roomsToEnd), forKey: "slope.friends.roomsToEnd")
        Task { await closeQueuedRooms() }
    }

    private func closeQueuedRooms() async {
        for room in Array(roomsToEnd) {
            guard let _: Roster = try? await request("session-end", payload: Payload(group: room)) else { continue }
            roomsToEnd.remove(room)
        }
        PreviewIsolation.defaults.set(Array(roomsToEnd), forKey: "slope.friends.roomsToEnd")
    }

    private var statsChangeBusy = false
    func setStatsSharing(_ enabled: Bool) async {
        guard let group = selectedGroup, !statsChangeBusy else { return }
        statsChangeBusy = true
        defer { statsChangeBusy = false }
        do {
            let result: Roster = try await request("stats-sharing", payload: Payload(active: enabled, group: group))
            if selectedGroup == group { apply(result) }
        } catch {
            sessionStatus = "Couldn’t change stats sharing. Try again."
        }
    }

    private var plusActionBusy = false
    func plusAction(_ action: String, id: String?, metric: String?, goal: Double?, kind: String?, team: String?) async {
        guard PreviewIsolation.enabled, !plusActionBusy,
              ["plus-create-challenge", "plus-end-challenge", "plus-join-challenge", "plus-save-result", "plus-delete-result"].contains(action),
              action == "plus-delete-result" || selectedGroup != nil else { return }
        plusActionBusy = true
        defer { plusActionBusy = false }
        let group = selectedGroup
        do {
            let result: Roster = try await request(action, payload: Payload(id: id, group: group, metric: metric, goal: goal, kind: kind, team: team))
            if group == selectedGroup {
                apply(result)
                sessionStatus = action == "plus-save-result" ? "Shared results saved." : action == "plus-delete-result" ? "Shared result removed." : ""
            }
        } catch {
            sessionStatus = "Couldn’t update the competition. Check sharing and try again."
        }
    }

    func publish(_ fix: SkiFix, session: SkiSession? = nil) {
        guard hasIdentity, let selectedGroup, canShare(fix),
              fix.time.timeIntervalSince(lastPublish) >= 12 else { return }
        if generation == nil {
            generation = nextGeneration()
            presenceReady = false
        }
        guard let generation else { return }
        lastPublish = fix.time
        let revision = sessionBusy ? nil : sessionRevision
        let score: ScorePayload? = {
            guard roster?.statsSharing == true, !statsChangeBusy, let session,
                  session.buddySession?.uuidString.lowercased() == selectedGroup,
                  session.resort?.key != "marshall-hill" else { return nil }
            let completed = session.runs
            return ScorePayload(runs: completed.count,
                mi: completed.reduce(0) { $0 + $1.distance } / 1609.344,
                ft: completed.reduce(0) { $0 + $1.vertical } * 3.28084, recording: session.id.uuidString.lowercased())
        }()
        Task {
            do {
                if !presenceReady {
                    let _: Roster = try await request("presence", payload: Payload(generation: generation, active: true, group: selectedGroup))
                    guard self.generation == generation else { return }
                    presenceReady = true
                }
                guard self.generation == generation else { return }
                let result: Roster = try await request("location", payload: Payload(location: BuddyLocation(fix), generation: generation, stats: score))
                guard self.generation == generation else { return }
                if fix.time > (sharedLocationTime ?? .distantPast) { sharedLocationTime = fix.time }
                applyPassiveRoster(result, revision: revision)
            } catch {
                guard self.generation == generation, lastPublish == fix.time,
                      sharedLocationTime.map({ $0 < fix.time }) ?? true else { return }
                lastPublish = sharedLocationTime ?? .distantPast
            }
        }
    }

    func canShare(_ fix: SkiFix) -> Bool {
        fix.accuracy > 0 && fix.accuracy <= 45 && abs(fix.time.timeIntervalSinceNow) < 30
    }

    private func nextGeneration() -> Double {
        lastGeneration = max(Date.now.timeIntervalSince1970, lastGeneration + 0.001)
        return lastGeneration
    }

    func stopSharing(force: Bool = false) {
        guard generation != nil || force && hasIdentity else { return }
        let stop = nextGeneration()
        generation = nil
        sharedLocationTime = nil
        lastPublish = .distantPast
        presenceReady = false
        needsClear = stop
        Task { await clearPresence(stop) }
    }

    private func clearPresence(_ stop: Double) async {
        guard needsClear == stop, hasIdentity else { return }
        do {
            let _: Roster = try await request("presence", payload: Payload(generation: stop, active: false))
            if needsClear == stop { needsClear = nil }
        } catch {}
    }
}

