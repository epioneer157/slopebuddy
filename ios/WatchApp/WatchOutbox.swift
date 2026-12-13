import Combine
import Foundation
import WatchConnectivity

@MainActor
final class WatchOutbox: NSObject, ObservableObject, WCSessionDelegate {
    @Published private(set) var pending = 0
    @Published private(set) var problem: String?
    @Published private(set) var nextPendingDate: Date?
    var activeSince: Date?

    private let archive = URL.applicationSupportDirectory.appending(path: "SyncedWatchSkiDays", directoryHint: .isDirectory)

    private let directory = URL.applicationSupportDirectory.appending(path: "WatchSkiDays", directoryHint: .isDirectory)
    private var connection: WCSession? { WCSession.isSupported() ? .default : nil }

    override init() {
        super.init()
        connection?.delegate = self
        connection?.activate()
        refreshPending()
    }

    private var files: [URL] { recordings(in: directory) }

    private func recordings(in folder: URL) -> [URL] {
        let entries = try? FileManager.default.contentsOfDirectory(at: folder, includingPropertiesForKeys: nil)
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

    private func completionDate(_ file: URL) -> Date? {
        guard let data = try? Data(contentsOf: file),
              let id = UUID(uuidString: file.deletingPathExtension().lastPathComponent) else { return nil }
        return WatchTransfer.decode(data, expectedID: id)?.endedAt
    }

    private func refreshPending() {
        let files = files
        pending = files.count
        nextPendingDate = files.compactMap(completionDate).min()
    }

    func sync() {
        refreshPending()
        queue(files)
    }

    private func queue(_ files: [URL]) {
        guard let connection, connection.activationState == .activated else { return }
        var queued = Set(connection.outstandingFileTransfers.compactMap {
            $0.file.metadata?[WatchTransfer.sessionID] as? String
        })
        for file in files {
            let id = file.deletingPathExtension().lastPathComponent
            guard queued.insert(id).inserted else { continue }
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
            do {
                try FileManager.default.createDirectory(at: archive, withIntermediateDirectories: true)
                let destination = archive.appending(path: file.lastPathComponent)
                if FileManager.default.fileExists(atPath: destination.path) {
                    try FileManager.default.removeItem(at: file)
                } else {
                    try FileManager.default.moveItem(at: file, to: destination)
                }
            }
            catch {
                problem = "Could not clear a synced recording."
                return
            }
        }
        refreshPending()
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
        if userInfo[WatchTransfer.recoveryRequest] != nil {
            Task { @MainActor in reportRecovery() }
        } else if let value = userInfo[WatchTransfer.acknowledgment] as? String, let id = UUID(uuidString: value) {
            Task { @MainActor in acknowledge(id) }
        }
    }

    private func reportRecovery() {
        guard let connection, connection.activationState == .activated else { return }
        let pendingFiles = files
        let archivedFiles = recordings(in: archive)
        let all = pendingFiles + archivedFiles
        let state = WatchTransfer.RecoveryReport(pending: pendingFiles.count, archived: archivedFiles.count,
            activeSince: activeSince, latestCompleted: all.compactMap(completionDate).max())
        if let data = try? JSONEncoder().encode(state) {
            connection.transferUserInfo([WatchTransfer.recoveryReport: data])
        }
        queue(all)
        refreshPending()
    }

    nonisolated func session(_ session: WCSession, didFinish fileTransfer: WCSessionFileTransfer, error: Error?) {
        guard error != nil else { return }
        Task { @MainActor in problem = "Sync will retry when you reconnect or tap Sync now." }
    }
}
