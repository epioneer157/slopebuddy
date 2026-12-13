import Foundation

enum WatchTransfer {
    static let sessionID = "slopeBuddySkiSession"
    static let acknowledgment = "slopeBuddyImportedSession"
    static let recoveryRequest = "slopeBuddyWatchRecoveryRequest"
    static let recoveryReport = "slopeBuddyWatchRecoveryReport"

    struct RecoveryReport: Codable {
        let pending: Int
        let archived: Int
        let activeSince: Date?
        let latestCompleted: Date?
    }

    static func inserting(_ recording: SkiSession, into history: [SkiSession]) -> [SkiSession]? {
        guard !history.contains(where: { $0.id == recording.id }) else { return nil }
        return (history + [recording]).sorted {
            ($0.endedAt ?? $0.startedAt) > ($1.endedAt ?? $1.startedAt)
        }
    }

    static func decode(_ data: Data, expectedID: UUID) -> SkiSession? {
        guard let session = try? JSONDecoder().decode(SkiSession.self, from: data),
              session.id == expectedID, let end = session.endedAt, end >= session.startedAt
        else { return nil }
        return session
    }
}
