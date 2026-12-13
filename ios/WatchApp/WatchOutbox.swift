import Combine
import Foundation
import WatchConnectivity

@MainActor
final class WatchOutbox: NSObject, ObservableObject, WCSessionDelegate {
    @Published private(set) var pending = 0
    @Published private(set) var problem: String?

    private let directory = URL.applicationSupportDirectory.appending(path: "WatchSkiDays", directoryHint: .isDirectory)
    private var connection: WCSession? { WCSession.isSupported() ? .default : nil }

    override init() {
        super.init()
        connection?.delegate = self
        connection?.activate()
        pending = files.count
    }

    private var files: [URL] {
        let entries = try? FileManager.default.contentsOfDirectory(at: directory, includingPropertiesForKeys: nil)
        return (entries ?? []).filter { $0.pathExtension == "json" && UUID(uuidString: $0.deletingPathExtension().lastPathComponent) != nil }
    }

    func contains(_ id: UUID) -> Bool {
        files.contains { $0.deletingPathExtension().lastPathComponent == id.uuidString }
    }

    func save(_ recording: SkiSession) throws {
        try FileManager.default.createDirectory(at: directory, withIntermediateDirectories: true)
        let file = directory.appending(path: recording.id.uuidString).appendingPathExtension("json")
        try JSONEncoder().encode(recording).write(to: file, options: .atomic)
        sync()
    }

    func sync() {
        let files = files
        pending = files.count
        guard let connection, connection.activationState == .activated else { return }
        let queued = Set(connection.outstandingFileTransfers.compactMap {
            $0.file.metadata?[WatchTransfer.sessionID] as? String
        })
        for file in files {
            let id = file.deletingPathExtension().lastPathComponent
            guard !queued.contains(id) else { continue }
            connection.transferFile(file, metadata: [WatchTransfer.sessionID: id])
        }
    }

    func processBackgroundUpdates() async {
        guard let connection else { return }
        let deadline = Date.now.addingTimeInterval(8)
        while Date.now < deadline,
              connection.activationState != .activated || connection.hasContentPending {
            do { try await Task.sleep(for: .milliseconds(100)) }
            catch { return }
        }
    }

    private func acknowledge(_ id: UUID) {
        let file = directory.appending(path: id.uuidString).appendingPathExtension("json")
        if FileManager.default.fileExists(atPath: file.path) {
            do { try FileManager.default.removeItem(at: file) }
            catch {
                problem = "Could not clear a synced recording."
                return
            }
        }
        pending = files.count
        problem = nil
    }

    nonisolated func session(_ session: WCSession, activationDidCompleteWith state: WCSessionActivationState, error: Error?) {
        Task { @MainActor in
            if error != nil { problem = "Watch sync is unavailable. Your recordings are saved here." }
            else if state == .activated { sync() }
        }
    }

    nonisolated func sessionReachabilityDidChange(_ session: WCSession) {
        guard session.isReachable else { return }
        Task { @MainActor in sync() }
    }

    nonisolated func session(_ session: WCSession, didReceiveUserInfo userInfo: [String: Any]) {
        guard let value = userInfo[WatchTransfer.acknowledgment] as? String, let id = UUID(uuidString: value) else { return }
        Task { @MainActor in acknowledge(id) }
    }

    nonisolated func session(_ session: WCSession, didFinish fileTransfer: WCSessionFileTransfer, error: Error?) {
        guard error != nil else { return }
        Task { @MainActor in problem = "Sync will retry when you reconnect or tap Sync now." }
    }
}
