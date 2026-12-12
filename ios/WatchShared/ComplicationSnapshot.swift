import Foundation

struct ComplicationSnapshot: Codable, Equatable {
    static let group = "group.com.epioneer.slopebuddy.watch"
    static let statsKind = "SlopeBuddySkiStats"
    static let launchKind = "SlopeBuddyLaunch"
    private static let key = "skiComplication"

    let isRecording: Bool
    let runs: Int
    let topSpeed: Double
    let vertical: Double

    static func load() -> Self? {
        guard let data = UserDefaults(suiteName: group)?.data(forKey: key) else { return nil }
        return try? JSONDecoder().decode(Self.self, from: data)
    }

    func store() {
        guard let data = try? JSONEncoder().encode(self) else { return }
        UserDefaults(suiteName: Self.group)?.set(data, forKey: Self.key)
    }
}
