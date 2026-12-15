import Foundation

struct Resort: Codable, Identifiable, Equatable {
    let name: String
    let latitude: Double
    let longitude: Double
    let radius: Double
    let key: String?

    var id: String { key ?? name }
    var officialMap: URL? {
        guard key == "sugar" else { return nil }
        return URL(string: "https://skisugar.com/wp-content/uploads/2024/06/WinterTrailmap2024-v4.jpg")
    }
    static let sugar = Resort(name: "Sugar Mountain Resort", latitude: 36.1299,
        longitude: -81.8634, radius: 1900, key: "sugar")

    static func internalMarshallHills(_ pin: String) -> Resort? {
        let fields = pin.split(separator: ",", omittingEmptySubsequences: false)
        guard fields.count == 2,
              let latitude = Double(fields[0].trimmingCharacters(in: .whitespacesAndNewlines)),
              let longitude = Double(fields[1].trimmingCharacters(in: .whitespacesAndNewlines)),
              (-90...90).contains(latitude), (-180...180).contains(longitude) else { return nil }
        return Resort(name: "Marshall Hills", latitude: latitude, longitude: longitude, radius: 250, key: "marshall-hill")
    }

    func containsMarshallLocation(_ fix: SkiFix) -> Bool {
        let distance = hypot((fix.latitude - latitude) * 111_195,
                             (fix.longitude - longitude) * 111_195 * cos(latitude * .pi / 180))
        // Wi-Fi-only iPads can use a less precise fix if its whole accuracy circle fits.
        return fix.accuracy > 0 && distance <= radius && (fix.accuracy <= 65 || distance + fix.accuracy <= radius)
    }

    private struct Catalog: Decodable { let areas: [Area] }
    private struct Area: Decodable {
        let resort: Resort
        let rings: [[Double]]

        init(from decoder: Decoder) throws {
            var fields = try decoder.unkeyedContainer()
            let name = try fields.decode(String.self)
            let x = try fields.decode(Double.self)
            let y = try fields.decode(Double.self)
            let radius = try fields.decode(Double.self)
            let key = try fields.decodeIfPresent(String.self)
            rings = try fields.decode([[Double]].self)
            resort = Resort(name: name, latitude: y, longitude: x, radius: radius, key: key)
        }

        func distance(from fix: SkiFix) -> Double {
            let xScale = 111_195 * cos(resort.latitude * .pi / 180)
            let delta = (fix.longitude - resort.longitude + 540).truncatingRemainder(dividingBy: 360) - 180
            let x = delta * xScale
            let y = (fix.latitude - resort.latitude) * 111_195
            let centerDistance = hypot(x, y)
            guard !rings.isEmpty, centerDistance <= resort.radius + 2500 else {
                return max(0, centerDistance - resort.radius)
            }
            var nearest = Double.infinity
            for ring in rings where ring.count >= 6 {
                var inside = false
                var previous = ring.count - 2
                for index in stride(from: 0, to: ring.count, by: 2) {
                    let ax = ring[previous] * xScale / 10_000
                    let ay = ring[previous + 1] * 111_195 / 10_000
                    let bx = ring[index] * xScale / 10_000
                    let by = ring[index + 1] * 111_195 / 10_000
                    if (ay > y) != (by > y), x < (bx - ax) * (y - ay) / (by - ay) + ax {
                        inside.toggle()
                    }
                    let dx = bx - ax
                    let dy = by - ay
                    let fraction = min(1, max(0, ((x - ax) * dx + (y - ay) * dy) / max(1, dx * dx + dy * dy)))
                    nearest = min(nearest, hypot(x - ax - fraction * dx, y - ay - fraction * dy))
                    previous = index
                }
                if inside { return 0 }
            }
            return nearest
        }
    }

    private static let areas: [Area] = {
        guard let url = Bundle.main.url(forResource: "resort-catalog", withExtension: "json"),
              let data = try? Data(contentsOf: url),
              let catalog = try? JSONDecoder().decode(Catalog.self, from: data) else { return [] }
        return catalog.areas
    }()

    func distanceOutsideBoundary(_ fix: SkiFix) -> Double {
        if let area = Self.areas.first(where: { $0.resort.id == id }) { return area.distance(from: fix) }
        return max(0, hypot((fix.latitude - latitude) * 111_195,
                            (fix.longitude - longitude) * 111_195 * cos(latitude * .pi / 180)) - radius)
    }

    func containsForStart(_ fix: SkiFix) -> Bool {
        fix.accuracy <= 65 && distanceOutsideBoundary(fix) <= fix.accuracy
    }

    // Location sharing is stricter than session retention: never upload a
    // position whose reported coordinates fall outside the invited resort.
    func containsForBuddySharing(_ fix: SkiFix, now: Date = .now) -> Bool {
        fix.accuracy > 0 && fix.accuracy <= 45 &&
        abs(fix.time.timeIntervalSince(now)) < 30 && distanceOutsideBoundary(fix) == 0
    }

    // The resort chosen at the start owns the recording. Overlapping neighboring
    // geofences are expected; only leaving this resort can finish its session.
    func shouldEndSession(at fix: SkiFix) -> Bool {
        fix.accuracy <= 45 && distanceOutsideBoundary(fix) > max(25, fix.accuracy)
    }

    // Resume the saved resort directly, without re-ranking overlapping areas.
    // If it is no longer valid, require a new session rather than assigning
    // the saved recording to a neighboring resort.
    static func resortForRecording(at fix: SkiFix, preferred: Resort?, candidates: [Resort]? = nil) -> Resort? {
        if let preferred { return preferred.containsForStart(fix) ? preferred : nil }
        return (candidates ?? nearby(fix)).first(where: { $0.containsForStart(fix) })
    }

    static func nearby(_ fix: SkiFix) -> [Resort] {
        let tolerance = min(1000, max(160, fix.accuracy + 90))
        var names = Set<String>()
        return areas.map { ($0.resort, $0.distance(from: fix)) }
            .filter { $0.1 <= tolerance }.sorted { $0.1 < $1.1 }
            .compactMap { names.insert($0.0.name.lowercased()).inserted ? $0.0 : nil }
    }
}
