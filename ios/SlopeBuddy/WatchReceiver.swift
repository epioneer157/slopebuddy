import Foundation
import WatchConnectivity

final class WatchReceiver: NSObject, WCSessionDelegate {
    private let importSession: @MainActor (SkiSession) -> Bool
    private let report: @MainActor (String) -> Void

    init(importSession: @escaping @MainActor (SkiSession) -> Bool,
         report: @escaping @MainActor (String) -> Void) {
        self.importSession = importSession
        self.report = report
        super.init()
        guard WCSession.isSupported() else { return }
        WCSession.default.delegate = self
        WCSession.default.activate()
    }

    func session(_ session: WCSession, activationDidCompleteWith activationState: WCSessionActivationState, error: Error?) {
        if activationState == .activated {
            Task { @MainActor in requestSessionsAutomatically() }
        }
    }
    func sessionDidBecomeInactive(_ session: WCSession) {}
    func sessionDidDeactivate(_ session: WCSession) { session.activate() }

    @MainActor func requestSessionsAutomatically() {
        guard WCSession.isSupported() else { return }
        let connection = WCSession.default
        guard connection.activationState == .activated,
              connection.isPaired, connection.isWatchAppInstalled else { return }
        let key = "slope.watch.lastAutomaticRecovery"
        let now = Date.now.timeIntervalSince1970
        guard now - UserDefaults.standard.double(forKey: key) >= 24 * 60 * 60 else { return }
        UserDefaults.standard.set(now, forKey: key)
        connection.transferUserInfo([WatchTransfer.recoveryRequest: now])
    }

    func session(_ session: WCSession, didReceiveUserInfo userInfo: [String: Any]) {
        guard let data = userInfo[WatchTransfer.recoveryReport] as? Data,
              let state = try? JSONDecoder().decode(WatchTransfer.RecoveryReport.self, from: data) else { return }
        Task { @MainActor in
            var parts: [String] = []
            if let active = state.activeSince {
                let date = active.formatted(date: .abbreviated, time: .shortened)
                parts.append("The Watch has an unfinished session from \(date). End it on the Watch to sync it.")
            }
            let total = state.pending + state.archived
            if total > 0 {
                let date = state.latestCompleted?.formatted(date: .abbreviated, time: .shortened)
                parts.append("The Watch found \(total) saved session\(total == 1 ? "" : "s") and queued recovery." +
                    (date.map { " Latest: \($0)." } ?? ""))
            } else if parts.isEmpty {
                parts.append("The Watch reported no unsynced or recoverable sessions.")
            }
            report(parts.joined(separator: " "))
        }
    }

    func session(_ connection: WCSession, didReceive file: WCSessionFile) {
        // The system removes this temporary file after the delegate method returns.
        guard let value = file.metadata?[WatchTransfer.sessionID] as? String,
              let id = UUID(uuidString: value),
              let data = try? Data(contentsOf: file.fileURL),
              let recording = WatchTransfer.decode(data, expectedID: id)
        else { return }

        Task { @MainActor in
            // Keep the Watch copy until the phone's history write succeeds.
            guard importSession(recording) else { return }
            connection.transferUserInfo([WatchTransfer.acknowledgment: id.uuidString])
        }
    }
}
