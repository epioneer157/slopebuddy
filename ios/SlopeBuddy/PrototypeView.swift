import CoreImage.CIFilterBuiltins
import Combine
import CoreLocation
import PhotosUI
import QuickLook
import UniformTypeIdentifiers
import SwiftUI
import UIKit
import WebKit

struct PrototypeView: UIViewRepresentable {
    let invitation: SlopeInvitation?
    let recorder: Recorder

    struct SlopeInvitation {
        let id = UUID()
        let code: String
        let direct: Bool
    }

    func makeCoordinator() -> Coordinator { Coordinator(recorder: recorder) }

    func makeUIView(context: Context) -> WKWebView {
        let coordinator = context.coordinator
        let configuration = WKWebViewConfiguration()
        #if SLOPEBUDDY_PLUS_PREVIEW
        configuration.websiteDataStore = WKWebsiteDataStore(forIdentifier: UUID(uuidString: "9B338F35-CFE6-4B8D-9502-06F684845132")!)
        #endif
        configuration.setURLSchemeHandler(coordinator, forURLScheme: "slopebuddy")
        configuration.userContentController.add(coordinator, name: "slope")
        let webView = WKWebView(frame: .zero, configuration: configuration)
        webView.navigationDelegate = coordinator
        webView.isOpaque = false
        webView.backgroundColor = UIColor(red: 0.02, green: 0.24, blue: 0.45, alpha: 1)
        webView.scrollView.contentInsetAdjustmentBehavior = .never
        webView.scrollView.keyboardDismissMode = .interactive
        coordinator.webView = webView
        webView.load(URLRequest(url: URL(string: "slopebuddy://app/index.html")!))
        return webView
    }

    func updateUIView(_ view: WKWebView, context: Context) {
        if let invitation { context.coordinator.receive(invitation) }
    }

    static func dismantleUIView(_ view: WKWebView, coordinator: Coordinator) {
        view.configuration.userContentController.removeScriptMessageHandler(forName: "slope")
    }

    @MainActor
    final class Coordinator: NSObject, WKScriptMessageHandler, WKNavigationDelegate, WKURLSchemeHandler, UIDocumentPickerDelegate, QLPreviewControllerDataSource, PHPickerViewControllerDelegate {
        weak var webView: WKWebView?
        private let recorder: Recorder
        private let buddies = BuddyService()
        private let facebookLogin = FacebookPhoto()
        private lazy var headshots = HeadshotStore(buddies: buddies)
        private let maps = OfficialMapStore()
        private var subscriptions = Set<AnyCancellable>()
        private var ready = false
        private var pendingUpdate = false
        private var foreground = false
        private var openSessionOnResume = false
        private var inviteDestinationOnActivation = false
        private var openedInvitation: UUID?
        private var lastInviteCode: String?
        private var lastInviteAt = Date.distantPast
        private var inviteTask: Task<Void, Never>?
        private var showingInvitation = false
        private var qrCode: String?
        private var qrRequestID = UUID()
        private static let appStoreURL = BuddyInviteRoute.appInviteURL
        private var profileStatus = ""
        private var profileRevision = 0
        private var resortRequiredMessage: String?
        private var marshallSetup = false
        private var appNotice = ""
        private var qrStatus = ""
        private let photoURL = PreviewIsolation.file("SlopeBuddy-Profile.jpg")
        private let originalPhotoURL = PreviewIsolation.file("SlopeBuddy-OriginalAvatar.jpg")
        private static let activeHeadshotKey = "slope.profile.activeHeadshotID"
        private var activeHeadshotID: String? { PreviewIsolation.defaults.string(forKey: Self.activeHeadshotKey) }
        private var profileName: String { PreviewIsolation.defaults.string(forKey: "slope.profile.name") ?? buddies.roster?.name ?? "" }
        private var facebookPhoto: String { PreviewIsolation.defaults.string(forKey: "slope.profile.facebookPhoto") ?? buddies.roster?.facebookPhoto ?? "" }
        private var localPhoto: String?
        private var sharedAvatar: String = ""
        private var profileUpdate: Task<Void, Never>?
        private let marshallModelURL = PreviewIsolation.file("Marshall-Hills.usdz")
        private var marshallModelStatus = ""
        private var activeRoom: UUID?
        private var activeRoomResortID: String?
        private static let roomKey = "slope.friends.activeRoom"
        private static let roomResortKey = "slope.friends.activeRoomResort"
        private static let roomSharingKey = "slope.friends.activeRoomSharing"
        private static let joinedSessionKey = "slope.friends.joinedSession"
        private static let silenceInvitesKey = "slope.profile.silenceInvitesOffSlopes"
        private var silenceInvitesOffSlopes: Bool {
            PreviewIsolation.defaults.bool(forKey: Self.silenceInvitesKey)
        }
        private var showInviteActivity: Bool {
            // Silence the alert, not the invitation roster or unread state.
            // A stale or simulated GPS fix is not physical resort presence.
            buddies.activity && (!silenceInvitesOffSlopes ||
                (!recorder.isVirtualResort && recorder.startResort != nil))
        }
        private var connectingRoom = false
        private var lastResortRefresh: Date = .distantPast
        private var sharing: Bool {
            guard let room = activeRoom, activeRoomResortID != nil,
                  buddies.selectedGroup == room.uuidString.lowercased() else { return false }
            return PreviewIsolation.defaults.bool(forKey: Self.roomSharingKey)
        }

        func receive(_ invitation: SlopeInvitation) {
            guard invitation.id != openedInvitation else { return }
            openedInvitation = invitation.id
            // Universal Links can be delivered as both a URL and a user activity.
            guard lastInviteCode != invitation.code || Date.now.timeIntervalSince(lastInviteAt) > 8 else { return }
            lastInviteCode = invitation.code
            lastInviteAt = .now
            // A deep link may arrive before the scene becomes active. Its Buddies
            // destination is retained through activation.
            if !foreground { inviteDestinationOnActivation = true }
            openSessionOnResume = false
            showingInvitation = true
            openBuddyInvite(invitation.code, direct: invitation.direct)
            scheduleSnapshot()
        }

        private func setSharing(_ enabled: Bool) {
            PreviewIsolation.defaults.set(enabled && activeRoom != nil, forKey: Self.roomSharingKey)
            recorder.setBuddySharing(sharing)
            if enabled { refreshBuddyLocation() }
            else { buddies.stopSharing(force: activeRoom != nil) }
        }

        // Membership and the user's sharing preference are independent of arrival.
        // GPS fixes stay on this device until a fresh fix is inside the invited resort.
        private func eligibleBuddyFix(_ fix: SkiFix) -> Bool {
            guard !recorder.isVirtualResort, let resortID = activeRoomResortID,
                  recorder.session?.resort?.id == nil || Resort.sameSessionArea(recorder.session?.resort?.id, resortID) else { return false }
            return buddies.canShare(fix) && recorder.canShareLocation(fix, resortID: resortID)
        }

        private func refreshBuddyLocation(_ fix: SkiFix? = nil) {
            guard sharing else { return }
            if let fix = fix ?? recorder.location, eligibleBuddyFix(fix) {
                if let room = activeRoom, Resort.sameSessionArea(recorder.session?.resort?.id, activeRoomResortID),
                   recorder.session?.buddySession != room {
                    recorder.attachBuddySession(room)
                }
                buddies.publish(fix, session: recorder.session)
            } else {
                // Immediately invalidate an earlier share on exit; never send an off-resort fix.
                buddies.stopSharing()
                if fix == nil { recorder.requestResortFix() }
            }
        }

        private func observeSessionBuddies(_ roster: BuddyService.Roster?) {
            guard PreviewIsolation.enabled, let session = recorder.session, let roster,
                  let career = roster.plusCareer, let connections = career.recentConnections else { return }
            let started = session.startedAt.timeIntervalSince1970
            let new = Set(connections.filter { $0.time >= started && $0.time <= Date.now.timeIntervalSince1970 }.map(\.id))
            var skiing: Set<String>? = nil
            if sharing, !recorder.paused, let fix = recorder.location, eligibleBuddyFix(fix),
               Date.now.timeIntervalSince(fix.time) <= 90, let room = activeRoom,
               let group = roster.liveSessions?.first(where: { $0.id.lowercased() == room.uuidString.lowercased() && $0.joined }) {
                let present = Set(group.participants?.filter { $0.joined }.map(\.id) ?? [])
                skiing = Set(roster.skiers.filter { $0.id != roster.selfID && present.contains($0.id) && !$0.isStale }.map(\.id))
            }
            recorder.observeBuddies(skiing: skiing, new: new)
        }

        init(recorder: Recorder) {
            self.recorder = recorder
            super.init()
            PreviewIsolation.seedProfile()
            let defaults = PreviewIsolation.defaults
            if let saved = defaults.string(forKey: Self.roomKey).flatMap(UUID.init(uuidString:)),
               let resortID = defaults.string(forKey: Self.roomResortKey) {
                activeRoom = saved
                activeRoomResortID = resortID
            } else if let session = recorder.session, let room = session.buddySession, let resortID = session.resort?.id,
                      defaults.string(forKey: Self.joinedSessionKey) == session.id.uuidString ||
                      defaults.string(forKey: "slope.friends.sharingSession") == session.id.uuidString {
                // Migrate the previous recorder-linked room without changing privacy preferences.
                activeRoom = room
                activeRoomResortID = resortID
                defaults.set(room.uuidString, forKey: Self.roomKey)
                defaults.set(resortID, forKey: Self.roomResortKey)
                defaults.set(defaults.string(forKey: "slope.friends.sharingSession") == session.id.uuidString, forKey: Self.roomSharingKey)
            }
            defaults.removeObject(forKey: Self.joinedSessionKey)
            defaults.removeObject(forKey: "slope.friends.sharingSession")
            if let photo = try? Data(contentsOf: photoURL) {
                localPhoto = "data:image/jpeg;base64," + photo.base64EncodedString()
                if let image = UIImage(data: photo), let jpeg = avatarJPEG(image) {
                    sharedAvatar = "data:image/jpeg;base64," + jpeg.base64EncodedString()
                }
            }
            recorder.setBuddySharing(sharing)
            Publishers.Merge3(recorder.objectWillChange, buddies.objectWillChange, maps.objectWillChange)
                .sink { [weak self] _ in self?.scheduleSnapshot() }.store(in: &subscriptions)
            recorder.$location.removeDuplicates().sink { [weak self] fix in
                guard let self else { return }
                if let fix { self.refreshBuddyLocation(fix) }
                else if self.sharing { self.buddies.stopSharing() }
            }.store(in: &subscriptions)
            buddies.$roster.sink { [weak self] roster in
                Task { @MainActor in
                    self?.restoreLiveSharing()
                    self?.observeSessionBuddies(roster)
                }
            }.store(in: &subscriptions)
            recorder.$resort.removeDuplicates().sink { [weak self] resort in
                Task { await self?.maps.load(resort) }
            }.store(in: &subscriptions)
            NotificationCenter.default.publisher(for: UIApplication.didBecomeActiveNotification)
                .sink { [weak self] _ in self?.activate(true) }.store(in: &subscriptions)
            NotificationCenter.default.publisher(for: UIApplication.didEnterBackgroundNotification)
                .sink { [weak self] _ in self?.activate(false) }.store(in: &subscriptions)
            NotificationCenter.default.publisher(for: Notification.Name("SlopeBuddyPushOpened"))
                .sink { [weak self] _ in self?.openPushDestination() }.store(in: &subscriptions)

        }

        private func openPushDestination() {
            let defaults = PreviewIsolation.defaults
            guard let kind = defaults.string(forKey: "slope.push.open") else { return }
            defaults.removeObject(forKey: "slope.push.open")
            if kind == "invite" { showingInvitation = true }
            else if kind == "safety" || kind == "found" { openSessionOnResume = true }
            scheduleSnapshot()
        }

        private func activate(_ active: Bool) {
            guard foreground != active else { return }
            foreground = active
            if active {
                if inviteDestinationOnActivation {
                    inviteDestinationOnActivation = false
                    openSessionOnResume = false
                    showingInvitation = true
                }
                // A normal lock/unlock or app switch only refreshes the recorder.
                // Leave the current tab alone; explicit invitation and safety routes
                // can still request navigation through the next snapshot.
                openPushDestination()
                scheduleSnapshot()
                recorder.refreshPrivateResort()
                recorder.resume()
                if recorder.marshallPin != nil && recorder.authorization == .notDetermined {
                    recorder.locate()
                } else {
                    recorder.refreshResortIfAuthorized()
                }
                refreshBuddyLocation()
            }
            buddies.setForeground(active, resort: { [weak self] in
                guard let self else { return nil }
                if let id = self.activeRoomResortID, let fix = self.recorder.location,
                   self.recorder.canShareLocation(fix, resortID: id) { return id }
                return self.recorder.isVirtualResort ? nil : self.recorder.startResort?.id
            }) { [weak self] in
                guard let self else { return }
                self.refreshBuddyLocation()
                self.scheduleSnapshot()
                if Date.now.timeIntervalSince(self.lastResortRefresh) >= 25 {
                    self.lastResortRefresh = .now
                    self.recorder.refreshPrivateResort()
                    self.recorder.refreshResortIfAuthorized()
                }
            }
        }

        private func scheduleSnapshot() {
            guard ready, !pendingUpdate else { return }
            pendingUpdate = true
            Task { @MainActor [weak self] in
                try? await Task.sleep(for: .milliseconds(75))
                guard let self else { return }
                self.pendingUpdate = false
                self.pushSnapshot()
            }
        }

        private func pushSnapshot() {
            guard let webView else { return }
            let encoder = JSONEncoder()
            encoder.dateEncodingStrategy = .millisecondsSince1970
            var value = Snapshot(
                isTablet: UIDevice.current.userInterfaceIdiom == .pad,
                openSession: openSessionOnResume,
                session: recorder.session.map(Day.init),
                history: recorder.history.map(Day.init),
                historyStatus: recorder.historyStatus,
                earnedAchievements: PreviewIsolation.enabled ? (PreviewIsolation.defaults.dictionary(forKey: "slope.achievements.v1") ?? [:]).compactMapValues { ($0 as? NSNumber)?.doubleValue } : [:],
                notice: appNotice,
                resortRequiredMessage: resortRequiredMessage,
                marshallSetup: marshallSetup,
                continuableSession: recorder.continuableSession.map(Day.init),
                startResort: recorder.startResort,
                inviteResort: recorder.inviteResort,
                profile: NativeProfileData(name: profileName, photo: localPhoto, facebookPhoto: facebookPhoto, status: profileStatus, revision: profileRevision,
                                           silenceInvitesOffSlopes: silenceInvitesOffSlopes),
                marshall: MarshallTest(enabled: recorder.marshallEnabled, pin: recorder.marshallPin, watching: recorder.marshallWatching,
                    detected: recorder.marshallDetected, status: recorder.marshallStatus, alignment: recorder.marshallAlignment,
                    modelReady: FileManager.default.fileExists(atPath: marshallModelURL.path),
                    modelStatus: marshallModelStatus),
                resort: recorder.displayedResort, candidates: recorder.candidates, location: recorder.location.map(BuddyLocation.init),
                paused: recorder.paused, status: recorder.recordingStatus,
                buddy: BuddyState(configured: buddies.configured, hasIdentity: buddies.hasIdentity,
                    roster: buddies.roster, selectedGroup: buddies.selectedGroup, pendingCode: buddies.pendingCode, inviter: buddies.inviter, inviterAvatar: buddies.inviterAvatar, inviterFacebookPhoto: buddies.inviterFacebookPhoto, joinOnOpen: buddies.joinOnOpen,
                    invitationReady: buddies.inviteLink != nil, busy: buddies.busy,
                    activity: showInviteActivity, error: buddies.error, sharing: sharing,
                    waitingForResort: activeRoom != nil && !(recorder.location.map { eligibleBuddyFix($0) } ?? false),
                    sharedLocationTime: buddies.sharedLocationTime,
                    openInvitation: showingInvitation, qrCode: qrCode, qrStatus: qrStatus,
                    sessionStatus: buddies.sessionStatus, sessionBusy: buddies.sessionBusy || connectingRoom),
                officialMapDate: maps.result(for: .sugar)?.date, officialMapFailed: maps.failed == "sugar"
            )
            #if SLOPEBUDDY_INTERNAL
            value.trapDoor = TrapDoorState(resort: recorder.virtualResort, canSelect: recorder.session == nil && !sharing && !connectingRoom,
                                           location: recorder.virtualLocation.map(BuddyLocation.init))
            if recorder.isVirtualResort { value.location = recorder.virtualLocation.map(BuddyLocation.init) }
            #endif
            guard let bytes = try? encoder.encode(value), let json = String(data: bytes, encoding: .utf8) else { return }
            openSessionOnResume = false
            webView.evaluateJavaScript("window.slopeReceive?.(\(json))")
        }

        // The custom app URL scheme cannot reliably perform fetch/XHR on iOS.
        // Return JSON as inert base64 data, never as executable server text.
        private func sendMapData(_ request: Int, _ data: Data?) {
            let payload = data.map { "'" + $0.base64EncodedString() + "'" } ?? "null"
            webView?.evaluateJavaScript("window.slopeReceiveMapData?.(\(request), \(payload))")
        }

        func userContentController(_ controller: WKUserContentController, didReceive message: WKScriptMessage) {
            guard message.frameInfo.isMainFrame, message.frameInfo.request.url?.scheme == "slopebuddy",
                  let body = message.body as? [String: Any], let action = body["action"] as? String else { return }
            let text = body["text"] as? String ?? ""
            switch action {
            case "ready":
                ready = true
                activate(UIApplication.shared.applicationState == .active)
                pushSnapshot()
            case "saveAchievements":
                guard PreviewIsolation.enabled, let entries = body["earned"] as? [String: Any], entries.count <= 100 else { return }
                let known: Set<String> = ["first-tracks", "five-runs", "ten-miles", "vertical-5000", "century-club", "everest-club", "mountain-explorer", "first-challenge", "challenge-five", "first-win", "mountain-champion", "runs-25", "runs-50", "runs-250", "runs-500", "miles-25", "miles-100", "vertical-10000", "vertical-50000", "vertical-100000", "vertical-250000", "days-5", "resorts-3", "ski-hour", "ski-hours-10", "first-ski-buddy", "ski-buddies-5", "ski-buddies-10", "buddy-days-5", "group-three", "first-invite", "invite-accepted", "accepted-invite", "five-buddies", "ten-buddies"]
                var saved = (PreviewIsolation.defaults.dictionary(forKey: "slope.achievements.v1") ?? [:]).compactMapValues { ($0 as? NSNumber)?.doubleValue }
                var changed = false
                for (key, value) in entries {
                    guard known.contains(key) || key.range(of: "^season-veteran-[0-9]{4}$", options: .regularExpression) != nil,
                          let time = (value as? NSNumber)?.doubleValue, time.isFinite, time >= 946684800000,
                          time <= Date().timeIntervalSince1970 * 1000 + 86400000 else { continue }
                    if saved[key].map({ time < $0 }) ?? true { saved[key] = time; changed = true }
                }
                if changed { PreviewIsolation.defaults.set(saved, forKey: "slope.achievements.v1"); scheduleSnapshot() }
            case "mapLibraryData":
                guard let request = body["request"] as? Int else { return }
                switch text {
                case "manifest":
                    sendMapData(request, Resort.libraryManifestData)
                case "catalog":
                    let data = Bundle.main.url(forResource: "resort-catalog", withExtension: "json").flatMap { try? Data(contentsOf: $0) }
                    sendMapData(request, data)
                case "offlinePackage":
                    guard let id = body["id"] as? String else { sendMapData(request, nil); return }
                    sendMapData(request, Resort.savedOfflineMap(id: id))
                case "offlineList":
                    sendMapData(request, Resort.offlineMapList())
                case "offlineSave", "offlineRemove":
                    guard let id = body["id"] as? String, let revision = body["revision"] as? String else {
                        sendMapData(request, nil); return
                    }
                    Task { @MainActor [weak self] in
                        let ok: Bool
                        if text == "offlineSave" { ok = await Resort.saveOfflineMap(id: id, revision: revision) }
                        else { ok = Resort.removeOfflineMap(id: id, revision: revision) }
                        self?.sendMapData(request, try? JSONSerialization.data(withJSONObject: ["ok": ok]))
                    }
                case "package":
                    guard let id = body["id"] as? String, let revision = body["revision"] as? String else {
                        sendMapData(request, nil); return
                    }
                    Task { @MainActor [weak self] in
                        let data = await Resort.downloadApprovedMap(id: id, revision: revision)
                        self?.sendMapData(request, data)
                    }
                default: sendMapData(request, nil)
                }
                return
            #if SLOPEBUDDY_INTERNAL
            case "trapDoorSearch":
                // Return only a compact result list over the existing native bridge.
                guard let request = body["request"] as? Int else { return }
                let results = Resort.trapDoorSearch(String(text.prefix(200)))
                if let data = try? JSONEncoder().encode(results), let json = String(data: data, encoding: .utf8) {
                    webView?.evaluateJavaScript("window.SlopeInternal?.receiveSearch(\(request), \(json))")
                }
                return
            case "trapDoorSelect":
                if let index = Int(text), !sharing, !connectingRoom, recorder.enterVirtualResort(index: index) {
                    buddies.stopSharing()
                    appNotice = ""
                    openSessionOnResume = true
                } else {
                    appNotice = "End the active session and stop buddy sharing before selecting a virtual resort."
                }
            case "trapDoorExit":
                recorder.exitVirtualResort()
                appNotice = ""
                openSessionOnResume = true
            #endif
            case "checkStartResort": showResortRequired()
            case "dismissResortRequired":
                resortRequiredMessage = nil
                if text == "check" { recorder.locate() }
            case "marshallSetupAction":
                guard recorder.marshallEnabled, recorder.session == nil else { return }
                marshallSetup = false
                if text == "pin", recorder.marshallPin == nil { recorder.useCurrentLocationForMarshall() }
                if text == "entrance", recorder.marshallPin != nil { captureMarshallLandmark(.entrance) }
                if text == "house", recorder.marshallPin != nil { captureMarshallLandmark(.house) }
            case "start":
                let id = (body["resumeId"] as? String).flatMap(UUID.init(uuidString:))
                let room = (body["room"] as? String).flatMap(UUID.init(uuidString:))
                let invitees = body["invitees"] as? [String] ?? []
                if recorder.start(resuming: id) {
                    if recorder.isVirtualResort { scheduleSnapshot(); return }
                    if let activeRoom, Resort.sameSessionArea(activeRoomResortID, recorder.session?.resort?.id) {
                        recorder.attachBuddySession(activeRoom)
                    }
                    if let room, room != activeRoom {
                        connectLiveSession(room, invitees: nil, replacing: activeRoom)
                    } else if !invitees.isEmpty {
                        if let activeRoom, Resort.sameSessionArea(activeRoomResortID, recorder.session?.resort?.id) {
                            Task { await buddies.inviteToRoom(activeRoom, recipients: invitees) }
                        } else if activeRoom == nil { connectLiveSession(UUID(), invitees: invitees) }
                    }
                } else if recorder.startResort == nil {
                    showResortRequired()
                } else if id != nil {
                    appNotice = recorder.recordingStatus
                }
            case "refreshResort": recorder.refreshResortIfAuthorized()
            case "configureLocalResort": configureLocalResort()
            case "joinLiveSession":
                if let room = UUID(uuidString: text) { connectLiveSession(room, invitees: nil) }
            case "sendSessionInvites":
                guard !recorder.isVirtualResort else { return }
                let requested = body["invitees"] as? [String] ?? []
                // Location presence controls the Online indicator, not invitation eligibility.
                let accepted = Set((buddies.roster?.members ?? []).filter { $0.status == "accepted" }.map(\.id))
                let room = buddies.roster?.liveSessions?.first { $0.id == buddies.selectedGroup && $0.joined }
                let joined = Set((room?.participants ?? []).filter { $0.joined }.map(\.id))
                let invitees = Array(Set(requested).intersection(accepted).subtracting(joined)).sorted()
                guard !invitees.isEmpty, let resort = recorder.inviteResort,
                      recorder.session == nil || Resort.sameSessionArea(recorder.session?.resort?.id, resort.id) else { return }
                if let activeRoom {
                    guard Resort.sameSessionArea(activeRoomResortID, resort.id) else { return }
                    guard buddies.roster?.liveSessions?.contains(where: {
                        $0.id == activeRoom.uuidString.lowercased() && $0.joined
                    }) == true else { return }
                    Task { await buddies.inviteToRoom(activeRoom, recipients: invitees) }
                } else {
                    connectLiveSession(UUID(), invitees: invitees)
                }
            case "acceptSessionInvite":
                guard let room = UUID(uuidString: text), room != activeRoom, !connectingRoom else { return }
                guard let invite = buddies.roster?.liveSessions?.first(where: { $0.id == text && !$0.joined }) else {
                    appNotice = "This invitation is no longer available."
                    scheduleSnapshot()
                    return
                }
                connectLiveSession(room, invitees: nil, openBuddies: true, replacing: activeRoom,
                                   acceptedInvitation: invite)
            case "leaveBuddySession":
                if let activeRoom, activeRoom.uuidString.lowercased() == text { finishLiveSharing() }
            case "removeSessionInvite":
                if let id = body["id"] as? String {
                    Task { await buddies.removeFromRoom(text, id: id) }
                }
            case "deleteSavedSession":
                if let id = UUID(uuidString: text) { recorder.deleteSession(id) }
            case "silenceInvitesOffSlopes":
                guard let enabled = body["enabled"] as? Bool else { return }
                PreviewIsolation.defaults.set(enabled, forKey: Self.silenceInvitesKey)
                Task { await buddies.syncPush() }
                scheduleSnapshot()
            case "profileSave":
                saveProfile(name: text, facebook: body["facebookPhoto"] as? String ?? "",
                            useFacebook: body["useFacebook"] as? Bool ?? false)
            case "profilePickPhoto": chooseProfilePhoto()
            case "profileFacebook":
                if PreviewIsolation.enabled { appNotice = "Use a local photo in the isolated Plus beta."; scheduleSnapshot() }
                else { chooseFacebookPhoto() }
            case "profileHeadshots":
                if PreviewIsolation.enabled { appNotice = "Avatar purchases are disabled in the isolated Plus beta."; scheduleSnapshot() }
                else { showHeadshots() }
            case "storeQR":
                qrRequestID = UUID()
                qrCode = nil
                qrStatus = ""
                makeQR(Self.appStoreURL.absoluteString)
            case "storeShare":
                qrRequestID = UUID()
                qrCode = nil
                qrStatus = ""
                shareInvitation(Self.appStoreURL, message: "Download SlopeBuddy")
            case "marshallImportModel": importMarshallModel()
            case "marshallViewModel": viewMarshallModel()
            case "end": observeSessionBuddies(buddies.roster); recorder.end()
            case "pause":
                recorder.setPaused(text == "yes")
                refreshBuddyLocation()
            case "locate": recorder.locate()
            case "retryMap": Task { await maps.load(.sugar) }
            case "choose":
                if let resort = recorder.candidates.first(where: { $0.id == text }) { recorder.choose(resort) }
            case "inviteQR", "inviteShare":
                guard !profileName.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty else {
                    qrStatus = "Add your name in Profile first."
                    scheduleSnapshot()
                    return
                }
                qrCode = nil
                qrStatus = ""
                let requestID = UUID()
                qrRequestID = requestID
                Task {
                    await profileUpdate?.value
                    guard qrRequestID == requestID else { return }
                    await buddies.invite(ownName: profileName, name: "New buddy", email: "", direct: action == "inviteQR")
                    guard qrRequestID == requestID else { return }
                    if action == "inviteQR", let url = buddies.inviteQRCodeURL {
                        makeQR(url.absoluteString)
                    } else if action == "inviteShare", let url = buddies.inviteLink {
                        // A display name stays in the URL fragment, never in the request sent
                        // to the landing server. The app verifies the real inviter separately.
                        var shared = URLComponents(url: url, resolvingAgainstBaseURL: false)
                        if let code = shared?.fragment { shared?.fragment = code + "~" + profileName }
                        shareInvitation(shared?.url ?? url, message: "\(profileName) invited you to be Buddies in SlopeBuddy. Open the invite in SlopeBuddy.")
                    } else {
                        qrStatus = "Could not create the invitation. Try again."
                    }
                    scheduleSnapshot()
                }
            case "join":
                let direct = body["direct"] as? Bool ?? false
                openBuddyInvite(text, direct: direct)
            case "accept":
                Task {
                    await profileUpdate?.value
                    await buddies.accept(name: profileName, facebookPhoto: facebookPhoto, avatar: sharedAvatar)
                }
            case "session-buddy-invite", "session-buddy-accept", "session-buddy-decline", "session-buddy-cancel":
                guard PreviewIsolation.enabled, !recorder.isVirtualResort, UUID(uuidString: text) != nil else { return }
                let group = action == "session-buddy-invite" ? activeRoom?.uuidString.lowercased() : nil
                if action == "session-buddy-invite" && group == nil { return }
                Task { await buddies.sessionBuddyInvitation(action, id: text, group: group); scheduleSnapshot() }
            case "decline": buddies.discard()
            case "remove": Task { await buddies.remove(text) }
            case "read": buddies.markRead(text == "yes")
            case "handleInvitation": showingInvitation = false
            case "sharing":
                guard !recorder.isVirtualResort else { return }
                guard activeRoom != nil, buddies.selectedGroup != nil else { return }
                setSharing(text == "yes")
                scheduleSnapshot()
            case "setStatsSharing":
                guard !recorder.isVirtualResort, activeRoom != nil, text == "no" || sharing else { return }
                Task { await buddies.setStatsSharing(text == "yes"); refreshBuddyLocation(); scheduleSnapshot() }
            case "plus-create-challenge", "plus-end-challenge", "plus-join-challenge", "plus-save-result", "plus-delete-result":
                guard PreviewIsolation.enabled else { return }
                Task {
                    await buddies.plusAction(action, id: body["id"] as? String, metric: body["metric"] as? String,
                                             goal: (body["goal"] as? NSNumber)?.doubleValue, kind: body["kind"] as? String, team: body["team"] as? String)
                    scheduleSnapshot()
                }
            case "shareReplayRoute":
                guard PreviewIsolation.enabled, let json = body["json"] as? String, json.utf8.count <= 6_000_000,
                      let bytes = json.data(using: .utf8),
                      let object = try? JSONSerialization.jsonObject(with: bytes) as? [String: Any],
                      object["version"] as? Int == 1 else { return }
                shareReplayFile(bytes, extension: "json")
            case "shareReplayVideo":
                guard PreviewIsolation.enabled, let mime = body["mime"] as? String,
                      ["video/mp4", "video/webm"].contains(mime),
                      let encoded = body["data"] as? String, encoded.count <= 24_000_000,
                      let bytes = Data(base64Encoded: encoded), !bytes.isEmpty else { return }
                shareReplayFile(bytes, extension: mime == "video/mp4" ? "mp4" : "webm")
            case "shareRecap":
                guard !text.isEmpty, text.count <= 2000 else { return }
                var items: [Any] = [text]
                if let image = body["image"] as? String, image.hasPrefix("data:image/png;base64,"),
                   image.count < 3_000_000,
                   let bytes = Data(base64Encoded: String(image.dropFirst("data:image/png;base64,".count))),
                   let picture = UIImage(data: bytes), picture.size.width <= 1200, picture.size.height <= 1500 {
                    items.insert(picture, at: 0)
                }
                shareRecapItems(items)
            case "buddySafety":
                guard !recorder.isVirtualResort else { return }
                if activeRoom != nil { Task { await buddies.reportSafety(text) } }
            case "buddyFound":
                if activeRoom != nil, let incident = body["incident"] as? String {
                    Task { await buddies.found(text, incident: incident) }
                }
            case "buddyDismiss": Task { await buddies.dismissReceipt(text) }
            case "dismissQR":
                qrRequestID = UUID()
                qrCode = nil
                qrStatus = ""
            default: break
            }
            scheduleSnapshot()
        }

        private func makeQR(_ text: String) {
            let filter = CIFilter.qrCodeGenerator()
            filter.message = Data(text.utf8)
            if let image = filter.outputImage?.transformed(by: CGAffineTransform(scaleX: 8, y: 8)),
               let bitmap = CIContext().createCGImage(image, from: image.extent) {
                qrCode = UIImage(cgImage: bitmap).pngData()?.base64EncodedString()
            }
            if qrCode == nil { qrStatus = "Could not generate the QR code. Try again." }
        }

        private func showResortRequired() {
            resortRequiredMessage = recorder.authorization == .denied || recorder.authorization == .restricted
                ? "Allow Location in Settings so SlopeBuddy can verify the resort."
                : "Move inside a ski resort and get a fresh GPS fix before starting a session."
            scheduleSnapshot()
        }

        private func connectLiveSession(_ room: UUID, invitees: [String]?, openBuddies: Bool = false,
                                        replacing previousRoom: UUID? = nil,
                                        acceptedInvitation: BuddyService.LiveSession? = nil) {
            guard !recorder.isVirtualResort, activeRoom == previousRoom, !connectingRoom else { return }
            let resortID: String
            let resortName: String
            if let invitation = acceptedInvitation, invitees == nil, !invitation.joined,
               invitation.id == room.uuidString.lowercased() {
                // The invitation identifies the destination, not the recipient's current location.
                resortID = invitation.resort
                resortName = invitation.name
            } else {
                guard let resort = (invitees == nil ? recorder.startResort : recorder.inviteResort),
                      recorder.session == nil || Resort.sameSessionArea(recorder.session?.resort?.id, resort.id) else { return }
                if invitees == nil,
                   let invitation = buddies.roster?.liveSessions?.first(where: { $0.id == room.uuidString.lowercased() }) {
                    guard Resort.sameSessionArea(resort.id, invitation.resort) else { return }
                    resortID = invitation.resort
                    resortName = invitation.name
                } else {
                    resortID = resort.id
                    resortName = resort.name
                }
            }
            connectingRoom = true
            scheduleSnapshot()
            Task {
                defer { connectingRoom = false; scheduleSnapshot() }
                guard let resolved = await buddies.joinSession(in: room, resortID: resortID, resortName: resortName,
                                                invitees: invitees, replacing: previousRoom),
                      let resolvedRoom = UUID(uuidString: resolved.id) else { return }
                guard activeRoom == previousRoom,
                      acceptedInvitation != nil || (Resort.sameSessionArea((invitees == nil ? recorder.startResort : recorder.inviteResort)?.id, resortID) &&
                        (recorder.session == nil || Resort.sameSessionArea(recorder.session?.resort?.id, resortID))) else {
                    if resolvedRoom != previousRoom { buddies.endRoom(resolvedRoom) }
                    return
                }
                activeRoom = resolvedRoom
                activeRoomResortID = resolved.resort
                PreviewIsolation.defaults.set(resolvedRoom.uuidString, forKey: Self.roomKey)
                PreviewIsolation.defaults.set(resolved.resort, forKey: Self.roomResortKey)
                if Resort.sameSessionArea(recorder.session?.resort?.id, resolved.resort) { recorder.attachBuddySession(resolvedRoom) }
                buddies.select(resolved.id)
                // Staying in the same room must not undo a user's Hide setting.
                if resolvedRoom != previousRoom { setSharing(true) }
                else { recorder.setBuddySharing(sharing); refreshBuddyLocation() }
                if openBuddies { showingInvitation = true }
                scheduleSnapshot()
            }
        }

        private func restoreLiveSharing() {
            guard !recorder.isVirtualResort, !connectingRoom, !buddies.sessionBusy, let room = activeRoom,
                  let rooms = buddies.roster?.liveSessions else { return }
            let key = room.uuidString.lowercased()
            guard rooms.contains(where: { $0.id == key && $0.joined }) else {
                // A solo inviter can be moved by the server when a recipient
                // accepts from their existing session. Follow that membership
                // without restarting recording or overriding Hide.
                let joined = rooms.filter { $0.joined }
                if joined.count == 1, let destination = joined.first,
                   Resort.sameSessionArea(activeRoomResortID, destination.resort),
                   let replacement = UUID(uuidString: destination.id) {
                    activeRoom = replacement
                    activeRoomResortID = destination.resort
                    PreviewIsolation.defaults.set(replacement.uuidString, forKey: Self.roomKey)
                    PreviewIsolation.defaults.set(destination.resort, forKey: Self.roomResortKey)
                    if Resort.sameSessionArea(recorder.session?.resort?.id, destination.resort) {
                        recorder.attachBuddySession(replacement)
                    }
                    buddies.select(destination.id)
                    recorder.setBuddySharing(sharing)
                    refreshBuddyLocation()
                    scheduleSnapshot()
                    return
                }
                finishLiveSharing(endRemotely: false)
                return
            }
            if buddies.selectedGroup != key {
                buddies.select(key)
                recorder.setBuddySharing(sharing)
                refreshBuddyLocation()
            }
        }

        private func finishLiveSharing(endRemotely: Bool = true) {
            setSharing(false)
            PreviewIsolation.defaults.removeObject(forKey: Self.roomKey)
            PreviewIsolation.defaults.removeObject(forKey: Self.roomResortKey)
            PreviewIsolation.defaults.removeObject(forKey: Self.roomSharingKey)
            buddies.select(nil)
            if let activeRoom, endRemotely { buddies.endRoom(activeRoom) }
            activeRoom = nil
            activeRoomResortID = nil
        }

        private func saveProfile(name: String, facebook: String, useFacebook: Bool) {
            let name = String(name.trimmingCharacters(in: .whitespacesAndNewlines).prefix(40))
            guard !name.isEmpty else { return }
            if !facebook.isEmpty {
                guard facebook.count <= 1500, let url = URLComponents(string: facebook),
                      url.scheme == "https", let host = url.host?.lowercased(),
                      host == "fbcdn.net" || host.hasSuffix(".fbcdn.net"),
                      url.user == nil, url.password == nil, url.port == nil else {
                    profileStatus = "Enter a public Facebook image link from fbcdn.net."
                    return
                }
            }
            if useFacebook, FileManager.default.fileExists(atPath: photoURL.path) {
                do { try FileManager.default.removeItem(at: photoURL) }
                catch {
                    profileStatus = "Couldn’t save your profile photo. Try again."
                    return
                }
                localPhoto = nil
                sharedAvatar = ""
                PreviewIsolation.defaults.removeObject(forKey: Self.activeHeadshotKey)
            }
            PreviewIsolation.defaults.set(name, forKey: "slope.profile.name")
            PreviewIsolation.defaults.set(facebook, forKey: "slope.profile.facebookPhoto")
            syncProfile()
            // A new install may need a profile before accepting its first buddy.
            // Resume the tapped invitation after the profile is saved.
            if let code = buddies.pendingCode, buddies.inviter == nil {
                openBuddyInvite(code, direct: buddies.joinOnOpen)
            }
        }

        private func syncProfile() {
            let name = profileName, facebook = facebookPhoto, avatar = sharedAvatar
            profileRevision += 1
            let revision = profileRevision
            guard !name.isEmpty else {
                profileStatus = "Photo saved. Add your name and save your profile to share it with buddies."
                scheduleSnapshot()
                return
            }
            let previous = profileUpdate
            profileStatus = ""
            profileUpdate = Task { [weak self] in
                await previous?.value
                guard let self else { return }
                let message: String
                do {
                    try await buddies.saveProfile(name: name, facebookPhoto: facebook, avatar: avatar)
                    message = "Profile saved."
                } catch {
                    message = "Profile saved on this iPhone. Couldn’t sync with buddies yet."
                }
                guard profileRevision == revision else { return }
                profileStatus = message
                scheduleSnapshot()
            }
        }

        private func openBuddyInvite(_ code: String, direct: Bool) {
            qrStatus = ""
            showingInvitation = true
            openSessionOnResume = false
            scheduleSnapshot()
            inviteTask?.cancel()
            inviteTask = Task {
                await profileUpdate?.value
                while buddies.busy {
                    try? await Task.sleep(for: .milliseconds(100))
                    if Task.isCancelled { return }
                }
                guard !Task.isCancelled else { return }
                await buddies.openInvite(code, ownName: profileName,
                                         facebookPhoto: facebookPhoto, avatar: sharedAvatar, joinOnOpen: direct)
                guard !Task.isCancelled else { return }
                inviteTask = nil
                openSessionOnResume = false
                showingInvitation = true
                scheduleSnapshot()
            }
        }

        private func configureLocalResort() {
            guard recorder.marshallEnabled, recorder.session == nil else { return }
            recorder.refreshPrivateResort()
            marshallSetup = true
            scheduleSnapshot()
        }

        private func captureMarshallLandmark(_ point: Recorder.MarshallLandmark) {
            recorder.onMarshallAlignmentResult = { [weak self] message in
                self?.recorder.onMarshallAlignmentResult = nil
                self?.appNotice = message
                self?.scheduleSnapshot()
            }
            recorder.setMarshallLandmark(point)
        }

        private func showHeadshots() {
            guard let presenter = webView?.window?.rootViewController,
                  presenter.presentedViewController == nil else { return }
            let original = (try? Data(contentsOf: originalPhotoURL)) ??
                (activeHeadshotID == nil ? (try? Data(contentsOf: photoURL)) : nil)
            let view = HeadshotEditor(store: headshots, name: profileName,
                originalPhoto: original.flatMap { UIImage(data: $0) }, activeHeadshotID: activeHeadshotID,
                removeAvatar: { [weak self] id in self?.removeAvatar(id) ?? false }) { [weak self] image, id in
                    self?.storePhoto(image, headshotID: id) ?? false
                }
            let controller = UIHostingController(rootView: view)
            controller.overrideUserInterfaceStyle = .light
            presenter.present(controller, animated: true)
        }

        private func chooseFacebookPhoto() {
            guard let presenter = webView?.window?.rootViewController,
                  presenter.presentedViewController == nil else { return }
            facebookLogin.authorize(from: presenter) { [weak self] image, error in
                guard let self else { return }
                if let image { storePhoto(image) }
                else if let error { profileStatus = error; scheduleSnapshot() }
            }
        }

        private func chooseProfilePhoto() {
            guard let presenter = webView?.window?.rootViewController,
                  presenter.presentedViewController == nil else { return }
            var config = PHPickerConfiguration()
            config.filter = .images
            config.selectionLimit = 1
            config.preferredAssetRepresentationMode = .compatible
            let picker = PHPickerViewController(configuration: config)
            picker.delegate = self
            presenter.present(picker, animated: true)
        }

        func picker(_ picker: PHPickerViewController, didFinishPicking results: [PHPickerResult]) {
            picker.dismiss(animated: true)
            guard let provider = results.first?.itemProvider else { return }
            provider.loadObject(ofClass: UIImage.self) { [weak self] object, _ in
                Task { @MainActor [weak self] in
                    guard let self else { return }
                    if let image = object as? UIImage { storePhoto(image) }
                    else {
                        profileStatus = "Couldn’t open your photo. Choose another photo."
                        scheduleSnapshot()
                    }
                }
            }
        }

        private func avatarJPEG(_ photo: UIImage) -> Data? {
            let side = min(photo.size.width, photo.size.height)
            guard side > 0 else { return nil }
            let size = CGSize(width: min(side, 216), height: min(side, 216))
            let scale = size.width / side
            let imageSize = CGSize(width: photo.size.width * scale, height: photo.size.height * scale)
            let bounds = CGRect(x: (size.width - imageSize.width) / 2, y: (size.height - imageSize.height) / 2,
                                width: imageSize.width, height: imageSize.height)
            let format = UIGraphicsImageRendererFormat()
            format.scale = 1
            let thumbnail = UIGraphicsImageRenderer(size: size, format: format).image { _ in photo.draw(in: bounds) }
            for quality in [CGFloat(0.75), 0.50, 0.25] {
                if let jpeg = thumbnail.jpegData(compressionQuality: quality), jpeg.count <= 17_500 { return jpeg }
            }
            return nil
        }

        @discardableResult
        private func storePhoto(_ photo: UIImage, headshotID: String? = nil) -> Bool {
            guard let jpeg = avatarJPEG(photo) else {
                profileStatus = "Couldn’t save your profile photo. Try again."
                scheduleSnapshot()
                return false
            }
            do {
                try FileManager.default.createDirectory(at: photoURL.deletingLastPathComponent(), withIntermediateDirectories: true)
                let protectedWrite: Data.WritingOptions = [.atomic, .completeFileProtectionUntilFirstUserAuthentication]
                if headshotID == nil {
                    try jpeg.write(to: originalPhotoURL, options: protectedWrite)
                } else if activeHeadshotID == nil, !FileManager.default.fileExists(atPath: originalPhotoURL.path),
                          FileManager.default.fileExists(atPath: photoURL.path) {
                    let previous = try Data(contentsOf: photoURL)
                    try previous.write(to: originalPhotoURL, options: protectedWrite)
                }
                try jpeg.write(to: photoURL, options: protectedWrite)
                PreviewIsolation.defaults.set(headshotID, forKey: Self.activeHeadshotKey)
                localPhoto = "data:image/jpeg;base64," + jpeg.base64EncodedString()
                sharedAvatar = localPhoto ?? ""
                PreviewIsolation.defaults.set("", forKey: "slope.profile.facebookPhoto")
                syncProfile()
            } catch {
                profileStatus = "Couldn’t save your profile photo. Try again."
                scheduleSnapshot()
                return false
            }
            scheduleSnapshot()
            return true
        }

        private func removeAvatar(_ id: String?) -> Bool {
            if let id {
                guard id == activeHeadshotID else { return true }
                if let data = try? Data(contentsOf: originalPhotoURL), let photo = UIImage(data: data) {
                    return storePhoto(photo)
                }
            }
            do {
                if id == nil, FileManager.default.fileExists(atPath: originalPhotoURL.path) {
                    try FileManager.default.removeItem(at: originalPhotoURL)
                }
                guard id != nil || activeHeadshotID == nil else { return true }
                if FileManager.default.fileExists(atPath: photoURL.path) {
                    try FileManager.default.removeItem(at: photoURL)
                }
                PreviewIsolation.defaults.removeObject(forKey: Self.activeHeadshotKey)
                PreviewIsolation.defaults.set("", forKey: "slope.profile.facebookPhoto")
                localPhoto = nil
                sharedAvatar = ""
                syncProfile()
                scheduleSnapshot()
                return true
            } catch {
                return false
            }
        }

        private func importMarshallModel() {
            guard let presenter = webView?.window?.rootViewController,
                  presenter.presentedViewController == nil,
                  let modelType = UTType(filenameExtension: "usdz") else { return }
            let picker = UIDocumentPickerViewController(forOpeningContentTypes: [modelType], asCopy: true)
            picker.delegate = self
            presenter.present(picker, animated: true)
        }

        func documentPicker(_ controller: UIDocumentPickerViewController, didPickDocumentsAt urls: [URL]) {
            guard let source = urls.first, source.pathExtension.lowercased() == "usdz" else { return }
            let access = source.startAccessingSecurityScopedResource()
            defer { if access { source.stopAccessingSecurityScopedResource() } }
            do {
                let model = try Data(contentsOf: source, options: .mappedIfSafe)
                try FileManager.default.createDirectory(at: marshallModelURL.deletingLastPathComponent(),
                                                        withIntermediateDirectories: true)
                try model.write(to: marshallModelURL, options: [.atomic, .completeFileProtectionUntilFirstUserAuthentication])
                marshallModelStatus = "3D model saved on this iPhone."
            } catch {
                marshallModelStatus = "Could not import the 3D model."
            }
            scheduleSnapshot()
        }

        private func viewMarshallModel() {
            guard FileManager.default.fileExists(atPath: marshallModelURL.path),
                  let presenter = webView?.window?.rootViewController,
                  presenter.presentedViewController == nil else { return }
            let preview = QLPreviewController()
            preview.dataSource = self
            presenter.present(preview, animated: true)
        }

        func numberOfPreviewItems(in controller: QLPreviewController) -> Int {
            FileManager.default.fileExists(atPath: marshallModelURL.path) ? 1 : 0
        }

        func previewController(_ controller: QLPreviewController, previewItemAt index: Int) -> any QLPreviewItem {
            marshallModelURL as NSURL
        }

        private func shareReplayFile(_ bytes: Data, extension ext: String) {
            guard let presenter = webView?.window?.rootViewController, presenter.presentedViewController == nil else { return }
            let folder = FileManager.default.temporaryDirectory.appendingPathComponent(UUID().uuidString, isDirectory: true)
            do {
                try FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true)
                let file = folder.appendingPathComponent(ext == "json" ? "SlopeBuddy-route.json" : "SlopeBuddy-highlight." + ext)
                try bytes.write(to: file, options: .atomic)
                let share = UIActivityViewController(activityItems: [file], applicationActivities: nil)
                share.completionWithItemsHandler = { _, _, _, _ in try? FileManager.default.removeItem(at: folder) }
                if let popover = share.popoverPresentationController {
                    popover.sourceView = presenter.view
                    popover.sourceRect = CGRect(x: presenter.view.bounds.midX, y: presenter.view.bounds.midY, width: 1, height: 1)
                }
                presenter.present(share, animated: true)
            } catch { try? FileManager.default.removeItem(at: folder) }
        }

        private func shareRecapItems(_ items: [Any]) {
            guard let presenter = webView?.window?.rootViewController, presenter.presentedViewController == nil else { return }
            let share = UIActivityViewController(activityItems: items, applicationActivities: nil)
            if let popover = share.popoverPresentationController {
                popover.sourceView = presenter.view
                popover.sourceRect = CGRect(x: presenter.view.bounds.midX, y: presenter.view.bounds.midY, width: 1, height: 1)
                popover.permittedArrowDirections = []
            }
            presenter.present(share, animated: true)
        }

        private func shareInvitation(_ url: URL, message: String) {
            guard let presenter = webView?.window?.rootViewController,
                  presenter.presentedViewController == nil else {
                qrStatus = "Couldn’t open sharing. Try again."
                return
            }
            let share = UIActivityViewController(activityItems: [message, url], applicationActivities: nil)
            if let popover = share.popoverPresentationController {
                popover.sourceView = presenter.view
                let bounds = presenter.view.bounds
                popover.sourceRect = CGRect(x: bounds.midX, y: bounds.midY, width: 1, height: 1)
                popover.permittedArrowDirections = []
            }
            presenter.present(share, animated: true)
        }

        func webView(_ webView: WKWebView, decidePolicyFor navigationAction: WKNavigationAction,
                     decisionHandler: @escaping (WKNavigationActionPolicy) -> Void) {
            guard let url = navigationAction.request.url else { decisionHandler(.cancel); return }
            if url.scheme == "slopebuddy", url.host == "app" {
                decisionHandler(.allow)
            } else {
                if navigationAction.navigationType == .linkActivated, url.scheme == "https" {
                    UIApplication.shared.open(url)
                }
                decisionHandler(.cancel)
            }
        }

        func webView(_ webView: WKWebView, start task: WKURLSchemeTask) {
            guard let url = task.request.url, url.host == "app" else {
                task.didFailWithError(URLError(.badURL))
                return
            }
            let filename = url.lastPathComponent
            let types = ["html":"text/html", "css":"text/css", "js":"application/javascript",
                         "json":"application/json", "webp":"image/webp", "png":"image/png", "jpg":"image/jpeg"]
            let ext = (filename as NSString).pathExtension
            var data: Data?
            if filename == "sugar-official.jpg" {
                data = maps.result(for: .sugar)?.imageData
            } else if url.path == "/shared-map-manifest.json" {
                data = Resort.libraryManifestData
            } else if url.path == "/resort-catalog.json",
                      let catalog = Bundle.main.url(forResource: "resort-catalog", withExtension: "json") {
                // The same bundled public catalog used by native resort detection.
                data = try? Data(contentsOf: catalog)
            } else if let root = Bundle.main.resourceURL {
                let isTopLevel = url.path == "/" + filename
                let isPanoramaResource = url.path == "/map-study/" + filename
                if !filename.isEmpty && (isTopLevel || isPanoramaResource) && types[ext] != nil {
                    let folder = isPanoramaResource ? "Web/map-study" : "Web"
                    data = try? Data(contentsOf: root.appending(path: folder).appending(path: filename))
                }
            }
            guard let data, let type = types[ext] else {
                task.didFailWithError(URLError(.fileDoesNotExist)); return
            }
            task.didReceive(URLResponse(url: url, mimeType: type, expectedContentLength: data.count, textEncodingName: nil))
            task.didReceive(data)
            task.didFinish()
        }

        func webView(_ webView: WKWebView, stop task: WKURLSchemeTask) {}
    }
}

private struct Snapshot: Encodable {
    let sessionPanorama = true
    let plusPreview = PreviewIsolation.enabled
    let connectedResortPairs = Resort.connectedResortPairs
    let terrainService = Bundle.main.object(forInfoDictionaryKey: "BuddyServiceURL") as? String
    let mapLibraryRevision = Resort.libraryRevision
    let mapLibraryURL = Resort.libraryURL.absoluteString
    let isTablet: Bool
    let openSession: Bool
    let session: Day?
    let history: [Day]
    let historyStatus: String
    let earnedAchievements: [String: Double]
    let notice: String
    let resortRequiredMessage: String?
    let marshallSetup: Bool
    let continuableSession: Day?
    let startResort: Resort?
    let inviteResort: Resort?
    let profile: NativeProfileData
    let marshall: MarshallTest
    let resort: Resort?
    let candidates: [Resort]
    var location: BuddyLocation?
    let paused: Bool
    let status: String
    let buddy: BuddyState
    let officialMapDate: Date?
    let officialMapFailed: Bool
    #if SLOPEBUDDY_INTERNAL
    var trapDoor: TrapDoorState? = nil
    #endif
}

#if SLOPEBUDDY_INTERNAL
private struct TrapDoorState: Encodable {
    let resort: Resort?
    let canSelect: Bool
    let location: BuddyLocation?
}
#endif

private struct NativeProfileData: Encodable {
    let name: String
    let photo: String?
    let facebookPhoto: String
    let status: String
    let revision: Int
    let silenceInvitesOffSlopes: Bool
}

private struct MarshallTest: Encodable {
    let enabled: Bool
    let pin: Resort?
    let watching: Bool
    let detected: Bool
    let status: String
    let alignment: Recorder.MarshallAlignment
    let modelReady: Bool
    let modelStatus: String
}

private struct BuddyState: Encodable {
    let configured: Bool
    let hasIdentity: Bool
    let roster: BuddyService.Roster?
    let selectedGroup: String?
    let pendingCode: String?
    let inviter: String?
    let inviterAvatar: String?
    let inviterFacebookPhoto: String?
    let joinOnOpen: Bool
    let invitationReady: Bool
    let busy: Bool
    let activity: Bool
    let error: String?
    let sharing: Bool
    let waitingForResort: Bool
    let sharedLocationTime: Date?
    let openInvitation: Bool
    let qrCode: String?
    let qrStatus: String
    let sessionStatus: String
    let sessionBusy: Bool
}

private struct Point: Encodable {
    let latitude: Double
    let longitude: Double
    let accuracy: Double
    let elevation: Double
    let speed: Double
    let time: Date

    init(_ fix: SkiFix) {
        latitude = fix.latitude
        longitude = fix.longitude
        accuracy = fix.accuracy
        elevation = fix.elevation
        speed = max(0, fix.speed)
        time = fix.time
    }
}

private struct Day: Encodable {
    struct Run: Encodable {
        let mi: Double
        let ft: Double
        let top: Double
        let sec: Double
        let segments: [[Point]]

        init(_ run: SkiRun) {
            mi = run.distance / 1609.344
            ft = run.vertical * 3.28084
            top = run.topSpeed * 2.23694
            sec = run.duration
            let step = max(1, run.fixes.count / 240)
            segments = run.segments.map { segment in
                segment.enumerated().compactMap { index, fix in
                    index % step == 0 || index == segment.count - 1 ? Point(fix) : nil
                }
            }
        }
    }

    let id: UUID
    let startedAt: Date
    let endedAt: Date?
    let resort: String?
    let match: Resort?
    let runs: [Run]
    let track: [[Point]]?
    let movementMode: Bool
    let buddySession: UUID?
    let skiingSeconds: Double
    let skiBuddyIDs: [String]?
    let newBuddyIDs: [String]?
    let mi: Double
    let ft: Double
    let top: Double
    let sec: Double
    let elapsedExact: Double
    let elapsedSampleAt: Date
    let speedSampleAt: Date?
    let down: Double
    let speed: Double

    init(_ session: SkiSession) {
        id = session.id
        startedAt = session.startedAt
        endedAt = session.endedAt
        resort = session.resort?.key
        match = session.resort
        runs = session.visibleRuns.map(Run.init)
        track = session.movement.map { Run($0).segments }
        movementMode = session.resort?.key == "marshall-hill"
        buddySession = session.buddySession
        skiingSeconds = session.movement == nil ? session.movingSkiDuration : 0
        skiBuddyIDs = session.skiBuddyIDs.map { Array($0).sorted() }
        newBuddyIDs = session.buddyMetricsObserved == true ? Array(session.newBuddyIDs ?? []).sorted() : nil
        mi = session.distance / 1609.344
        ft = session.vertical * 3.28084
        top = session.bestSpeed * 2.23694
        let now = Date.now
        elapsedSampleAt = now
        speedSampleAt = session.lastFix?.time
        let elapsed = session.elapsed(at: now)
        elapsedExact = elapsed
        sec = elapsed.rounded(.down)
        down = session.movement?.duration ?? runs.reduce(0) { $0 + $1.sec }
        speed = session.recordingPaused || session.endedAt != nil ? 0 : (session.lastFix?.speed ?? 0) * 2.23694
    }
}


