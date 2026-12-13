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

    func session(_ session: WCSession, activationDidCompleteWith activationState: WCSessionActivationState, error: Error?) {}
    func sessionDidBecomeInactive(_ session: WCSession) {}
    func sessionDidDeactivate(_ session: WCSession) { session.activate() }

    @MainActor func requestSessions() {
        guard WCSession.isSupported() else {
            report("Watch sync is unavailable on this iPhone.")
            return
        }
        let connection = WCSession.default
        guard connection.activationState == .activated else {
            connection.activate()
            report("Connecting to Apple Watch. Tap Check Watch again once both apps are open.")
            return
        }
        guard connection.isPaired, connection.isWatchAppInstalled else {
            report("This iPhone doesn’t see SlopeBuddy installed on a paired Watch.")
            return
        }
        connection.transferUserInfo([WatchTransfer.recoveryRequest: Date.now.timeIntervalSince1970])
        report("Asked the Watch for saved sessions. Open SlopeBuddy on the Watch to help it sync.")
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
