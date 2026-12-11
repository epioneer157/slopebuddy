import Foundation
import SwiftUI

struct BuddyLocation: Codable {
    let latitude: Double
    let longitude: Double
    let time: Date
    let accuracy: Double

    init(_ fix: SkiFix) {
        latitude = fix.latitude
        longitude = fix.longitude
        time = fix.time
        accuracy = fix.accuracy
    }
}

struct BuddyMember: Codable, Identifiable {
    let id: String
    let name: String
    let status: String
    let location: BuddyLocation?
    var isStale: Bool { location.map { Date.now.timeIntervalSince($0.time) > 90 } ?? true }
}

@MainActor
final class BuddyService: ObservableObject {
    struct Membership: Codable {
        let group: String
        let token: String
        let host: Bool
    }

    struct Group: Codable {
        let owner: String
        let selfID: String
        let members: [BuddyMember]
    }

    private struct Invite: Codable { let code: String }
    private struct Payload: Encodable {
        var name: String? = nil
        var status: String? = nil
        var location: BuddyLocation? = nil
    }

    @Published private(set) var membership: Membership?
    @Published private(set) var group: Group?
    @Published private(set) var inviteCode: String?
    @Published private(set) var error: String?
    @Published private(set) var activity = false
    @Published private(set) var busy = false

    private let key = "SlopeBuddyMembership"
    private var poll: Task<Void, Never>?
    private var lastPublish: Date = .distantPast
    private var seen: String?
    private var currentSignature: String?
    private var sharing = false

    private var endpoint: URL? {
        guard let value = Bundle.main.object(forInfoDictionaryKey: "BuddyServiceURL") as? String,
              let url = URL(string: value), url.scheme == "https", url.host != nil else { return nil }
        return url
    }

    var configured: Bool { endpoint != nil }
    var visibleMembers: [BuddyMember] {
        guard let group, group.members.contains(where: { $0.id == group.selfID && $0.status == "accepted" }) else { return [] }
        return group.members.filter { $0.id != group.selfID && $0.status == "accepted" && $0.location != nil }
    }
    var myStatus: String? { group?.members.first { $0.id == group?.selfID }?.status }

    init() {
        if let data = UserDefaults.standard.data(forKey: key) {
            membership = try? JSONDecoder().decode(Membership.self, from: data)
        }
    }

    func setForeground(_ active: Bool) {
        poll?.cancel()
        poll = nil
        guard active, configured else { return }
        poll = Task { [weak self] in
            while !Task.isCancelled {
                if let self, self.membership != nil { await self.refresh() }
                try? await Task.sleep(for: .seconds(5))
            }
        }
    }

    func markRead() {
        seen = currentSignature
        activity = false
    }

    private func save(_ value: Membership?) {
        membership = value
        UserDefaults.standard.set(try? JSONEncoder().encode(value), forKey: key)
    }

    private func request<Response: Decodable>(_ action: String, membership: Membership?, payload: Payload? = nil) async throws -> Response {
        guard let endpoint else { throw URLError(.unsupportedURL) }
        let url = membership.map { endpoint.appending(path: "groups").appending(path: $0.group).appending(path: action) }
            ?? endpoint.appending(path: "groups")
        var request = URLRequest(url: url, timeoutInterval: 12)
        request.httpMethod = payload == nil ? "GET" : "POST"
        request.setValue("application/json", forHTTPHeaderField: "Content-Type")
        if let membership { request.setValue("Bearer " + membership.token, forHTTPHeaderField: "Authorization") }
        if let payload {
            let encoder = JSONEncoder()
            encoder.dateEncodingStrategy = .secondsSince1970
            request.httpBody = try encoder.encode(payload)
        }
        let (data, response) = try await URLSession.shared.data(for: request)
        guard let http = response as? HTTPURLResponse, (200..<300).contains(http.statusCode) else {
            let status = (response as? HTTPURLResponse)?.statusCode
            throw status == 404 || status == 403 ? URLError(.resourceUnavailable) : URLError(.badServerResponse)
        }
        let decoder = JSONDecoder()
        decoder.dateDecodingStrategy = .secondsSince1970
        return try decoder.decode(Response.self, from: data)
    }

    func create(name: String) async {
        guard !busy, membership == nil else { return }
        busy = true
        defer { busy = false }
        do {
            let value: Membership = try await request("", membership: nil, payload: Payload(name: name))
            save(value)
            await refresh()
        } catch { self.error = "Could not start a buddy group." }
    }

    func invite(name: String) async {
        guard !busy, let membership else { return }
        busy = true
        defer { busy = false }
        do {
            let response: Invite = try await request("invite", membership: membership, payload: Payload(name: name))
            inviteCode = response.code
            await refresh()
        } catch { self.error = "Could not create the invitation." }
    }

    func join(code: String) async {
        guard !busy, membership == nil else { return }
        let parts = code.trimmingCharacters(in: .whitespacesAndNewlines).split(separator: ".")
        guard parts.count == 2, parts.allSatisfy({ UUID(uuidString: String($0)) != nil }) else {
            error = "Check your invitation code."
            return
        }
        busy = true
        defer { busy = false }
        let value = Membership(group: String(parts[0]), token: String(parts[1]), host: false)
        do {
            let response: Group = try await request("status", membership: value)
            save(value)
            apply(response)
            error = nil
        } catch { self.error = "This invitation could not be opened." }
    }

    private func apply(_ group: Group) {
        self.group = group
        currentSignature = group.members.map { $0.id + ":" + $0.status }.sorted().joined(separator: ",")
        activity = currentSignature != seen && (seen != nil || myStatus == "invited")
    }

    func refresh() async {
        guard let membership else { return }
        do {
            let response: Group = try await request("status", membership: membership)
            guard self.membership?.token == membership.token else { return }
            apply(response)
        } catch let problem as URLError where problem.code == .resourceUnavailable {
            guard self.membership?.token == membership.token else { return }
            save(nil)
            group = nil
            inviteCode = nil
            sharing = false
            error = "This buddy session has ended or the invitation was removed."
        } catch {}
    }

    func update(_ action: String, status: String? = nil) async {
        guard let membership else { return }
        do {
            let response: Group = try await request(action, membership: membership, payload: Payload(status: status))
            guard self.membership?.token == membership.token else { return }
            apply(response)
            error = nil
            if action == "respond", status == "declined" { save(nil); group = nil }
            if action == "close" { save(nil); group = nil; inviteCode = nil }
        } catch { self.error = "Could not save this change. Try again." }
    }

    func publish(_ fix: SkiFix) {
        guard fix.accuracy <= 45, myStatus == "accepted", let membership,
              fix.time.timeIntervalSince(lastPublish) >= 12 else { return }
        lastPublish = fix.time
        sharing = true
        Task {
            guard let _: Group = try? await request("location", membership: membership, payload: Payload(location: BuddyLocation(fix))) else { return }
        }
    }

    func stopSharing() {
        guard sharing || membership?.host == true else { return }
        sharing = false
        lastPublish = .distantPast
        Task { await update(membership?.host == true ? "close" : "clear") }
    }
}

struct BuddiesView: View {
    @ObservedObject var service: BuddyService
    let recording: Bool
    let onFind: () -> Void
    @State private var name = ""
    @State private var code = ""

    var body: some View {
        Form {
            if !service.configured {
                ContentUnavailableView("Buddies service unavailable", systemImage: "person.2")
            } else if let membership = service.membership {
                if let group = service.group {
                    Section(group.owner + "’s Session") {
                        ForEach(group.members.filter { $0.id != group.selfID }) { member in
                            HStack {
                                Text(member.name)
                                Spacer()
                                Text(member.status.capitalized).foregroundStyle(.secondary)
                                if membership.host {
                                    Button("Remove", role: .destructive) {
                                        Task { await service.update("remove", status: member.id) }
                                    }.buttonStyle(.borderless)
                                }
                            }
                        }
                        if service.myStatus == "invited" {
                            Text("Accepting shares your recent location with this group while you record a ski session.").font(.footnote)
                            Button("Accept Invite") { Task { await service.update("respond", status: "accepted") } }
                            Button("Decline Invite", role: .destructive) {
                                Task { await service.update("respond", status: "declined") }
                            }
                        }
                        if service.myStatus == "accepted" {
                            Button("Find Buddies", systemImage: "location.fill", action: onFind)
                        }
                    }
                }
                if membership.host {
                    Section("Invite a Buddy") {
                        TextField("Buddy’s name", text: $name)
                        Button("Create Invitation") { Task { await service.invite(name: trimmedName) } }
                            .disabled(trimmedName.isEmpty || service.busy)
                        if let invite = service.inviteCode {
                            ShareLink(item: "Join my SlopeBuddy session. Open Buddies, paste this invite code, then choose Accept Invite.\n\n" + invite) {
                                Label("Share Invitation", systemImage: "square.and.arrow.up")
                            }
                            Button("Copy Invite Code") { UIPasteboard.general.string = invite }
                        }
                    }
                }
            } else {
                if recording {
                    Section("Ski Together") {
                        Text("Share your recent location with accepted buddies during this ski session.").font(.footnote)
                        TextField("Your name", text: $name)
                        Button("Start Buddy Group") { Task { await service.create(name: trimmedName) } }
                            .disabled(trimmedName.isEmpty || service.busy)
                    }
                }
                Section("Join an Invitation") {
                    TextField("Invite code", text: $code).textInputAutocapitalization(.never).autocorrectionDisabled()
                    Button("Open Invite") { Task { await service.join(code: code) } }.disabled(service.busy || code.isEmpty)
                }
            }
            if let error = service.error { Text(error).foregroundStyle(.red) }
            if service.myStatus == "accepted" && !recording {
                Text("Start a ski session to share your location with this group.").font(.footnote)
            }
        }.navigationTitle("Buddies")
    }

    private var trimmedName: String { name.trimmingCharacters(in: .whitespacesAndNewlines) }
}
