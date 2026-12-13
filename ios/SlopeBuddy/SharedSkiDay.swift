import Foundation

struct SharedSkiDay: Codable, Identifiable {
    let id: UUID
    let buddy: String?
    let sender: String?
    let startedAt: Date
    let endedAt: Date
    let resort: String
    let mi: Double
    let ft: Double
    let top: Double
    let sec: Double
    let runs: Int
    let buddySession: UUID?

    init?(_ session: SkiSession) {
        guard let end = session.endedAt else { return nil }
        id = session.id
        buddy = nil
        sender = nil
        startedAt = session.startedAt
        endedAt = end
        resort = session.resort?.name ?? "Ski session"
        mi = session.distance / 1609.344
        ft = session.vertical * 3.28084
        top = session.bestSpeed * 2.23694
        sec = max(0, end.timeIntervalSince(startedAt))
        runs = session.visibleRuns.count
        buddySession = session.buddySession
    }
}
