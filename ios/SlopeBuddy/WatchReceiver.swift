import Foundation
import WatchConnectivity

final class WatchReceiver: NSObject, WCSessionDelegate {
    private let importSession: @MainActor (SkiSession) -> Bool

    init(importSession: @escaping @MainActor (SkiSession) -> Bool) {
        self.importSession = importSession
        super.init()
        guard WCSession.isSupported() else { return }
        WCSession.default.delegate = self
        WCSession.default.activate()
    }

    func session(_ session: WCSession, activationDidCompleteWith activationState: WCSessionActivationState, error: Error?) {}
    func sessionDidBecomeInactive(_ session: WCSession) {}
    func sessionDidDeactivate(_ session: WCSession) { session.activate() }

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
