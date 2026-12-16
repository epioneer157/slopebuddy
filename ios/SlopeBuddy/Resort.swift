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

    private struct Catalog: Decodable {
        let areas: [Area]
        let connectedResortPairs: [[String]]?
        let reviewedBoundaryIDs: [String]?
    }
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

        init(resort: Resort, rings: [[Double]]) {
            self.resort = resort
            self.rings = rings
        }

        func withFallback(_ points: [[Double]]?, reviewed: Set<String>) -> Area {
            // Only generated maps need an automatic fence. Never replace imported
            // approved geometry, the bundled app maps or the private test resort.
            guard !reviewed.contains(resort.id), !["sugar", "beech", "marshall-hill"].contains(resort.id),
                  let points, let fence = Resort.automaticFence(from: points, latitude: resort.latitude) else { return self }
            let adjusted = Resort(name: resort.name, latitude: resort.latitude, longitude: resort.longitude,
                                  radius: max(resort.radius, fence.radius), key: resort.key)
            return Area(resort: adjusted, rings: [fence.ring])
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

    private static let catalog: Catalog? = {
        guard let url = Bundle.main.url(forResource: "resort-catalog", withExtension: "json"),
              let data = try? Data(contentsOf: url) else { return nil }
        return try? JSONDecoder().decode(Catalog.self, from: data)
    }()
    private struct Footprints: Decodable { let points: [String: [[Double]]] }

    // Public mapped trail/lift hulls are bundled on both phone and Watch. The
    // session fence therefore works offline and does not depend on a mesh download.
    private static let footprints: [String: [[Double]]] = {
        guard let url = Bundle.main.url(forResource: "resort-fallback-footprints", withExtension: "json"),
              let data = try? Data(contentsOf: url),
              let source = try? JSONDecoder().decode(Footprints.self, from: data) else { return [:] }
        return source.points
    }()

    private static let areas: [Area] = {
        let reviewed = Set(catalog?.reviewedBoundaryIDs ?? [])
        return (catalog?.areas ?? []).map { area in
            let resort = area.resort
            let key = String(format: "%.5f,%.5f", locale: Locale(identifier: "en_US_POSIX"), resort.longitude, resort.latitude)
            return area.withFallback(footprints[key], reviewed: reviewed)
        }
    }()

    // Same buffered convex hull as Map Studio. A circumscribed 16-sided
    // clearance envelope covers each mapped trail/lift segment + 100 metres.
    static func automaticFence(from points: [[Double]], latitude: Double) -> (ring: [Double], radius: Double)? {
        guard latitude.isFinite, abs(latitude) < 89, points.count >= 3, points.count <= 2_000,
              points.allSatisfy({ $0.count == 2 && $0.allSatisfy(\.isFinite) && hypot($0[0], $0[1]) <= 50_000 }) else { return nil }
        struct Point: Equatable {
            let x: Double
            let y: Double
        }
        func hull(_ points: [Point]) -> [Point] {
            let sorted = points.sorted { $0.x == $1.x ? $0.y < $1.y : $0.x < $1.x }
            var unique: [Point] = []
            for point in sorted where unique.last != point { unique.append(point) }
            guard unique.count >= 2 else { return unique }
            func cross(_ a: Point, _ b: Point, _ c: Point) -> Double {
                (b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x)
            }
            func half(_ points: [Point]) -> [Point] {
                var stack: [Point] = []
                for point in points {
                    while stack.count >= 2 && cross(stack[stack.count - 2], stack[stack.count - 1], point) <= 0 {
                        stack.removeLast()
                    }
                    stack.append(point)
                }
                return stack
            }
            return Array(half(unique).dropLast()) + Array(half(Array(unique.reversed())).dropLast())
        }
        let footprint = hull(points.map { Point(x: $0[0], y: $0[1]) })
        guard footprint.count >= 3 else { return nil }
        let count = 16, clearance = 100.0 / cos(Double.pi / 16)
        let offsets = (0..<count).map { i -> Point in
            let angle = (Double(i) + 0.5) * 2 * Double.pi / Double(count)
            return Point(x: clearance * cos(angle), y: clearance * sin(angle))
        }
        let fitted = hull(footprint.flatMap { p in offsets.map { Point(x: p.x + $0.x, y: p.y + $0.y) } })
        let east = 111_195 * cos(latitude * .pi / 180)
        let ring = fitted.flatMap { [$0.x / east * 10_000, $0.y / 111_195 * 10_000] }
        let radius = ceil(fitted.map { hypot($0.x, $0.y) }.max() ?? 0)
        guard ring.count >= 6, radius > 0 else { return nil }
        return (ring, radius)
    }
    private static let resortsByID = Dictionary(areas.map { ($0.resort.id, $0.resort) }, uniquingKeysWith: { first, _ in first })
    static let connectedResortPairs = (catalog?.connectedResortPairs ?? []).filter {
        $0.count == 2 && $0[0] != $0[1] && resortsByID[$0[0]] != nil && resortsByID[$0[1]] != nil
    }

    static func connectedIDs(for id: String, pairs: [[String]] = Resort.connectedResortPairs) -> Set<String> {
        var seen: Set<String> = [id]
        var pending = [id]
        while let current = pending.popLast() {
            for pair in pairs where pair.count == 2 && pair.contains(current) {
                for next in pair where seen.insert(next).inserted { pending.append(next) }
            }
        }
        return seen
    }

    static func sameSessionArea(_ first: String?, _ second: String?) -> Bool {
        guard let first, let second else { return false }
        return connectedIDs(for: first).contains(second)
    }

    static func byID(_ id: String) -> Resort? { resortsByID[id] }

    private var sessionResorts: [Resort] {
        [self] + Self.connectedIDs(for: id).filter { $0 != id }.compactMap { Self.resortsByID[$0] }
    }

    // Minimum distance to the union of explicitly linked resort polygons.
    // Keep resort identity, map geometry and GPS tolerance independent.
    func distanceOutsideSessionArea(_ fix: SkiFix, members: [Resort]? = nil) -> Double {
        (members.map { [self] + $0 } ?? sessionResorts).map { $0.distanceOutsideBoundary(fix) }.min() ?? .infinity
    }

    func containsForSession(_ fix: SkiFix, members: [Resort]? = nil) -> Bool {
        fix.accuracy <= 65 && distanceOutsideSessionArea(fix, members: members) <= fix.accuracy
    }

    func distanceOutsideBoundary(_ fix: SkiFix) -> Double {
        if let area = Self.areas.first(where: { $0.resort.id == id }) { return area.distance(from: fix) }
        return max(0, hypot((fix.latitude - latitude) * 111_195,
                            (fix.longitude - longitude) * 111_195 * cos(latitude * .pi / 180)) - radius)
    }

    func containsForStart(_ fix: SkiFix) -> Bool {
        fix.accuracy <= 65 && distanceOutsideBoundary(fix) <= fix.accuracy
    }

    // Location sharing is stricter than session retention: never upload a
    // position whose reported coordinates fall outside all explicitly connected areas.
    func containsForBuddySharing(_ fix: SkiFix, now: Date = .now, members: [Resort]? = nil) -> Bool {
        fix.accuracy > 0 && fix.accuracy <= 45 &&
        abs(fix.time.timeIntervalSince(now)) < 30 && distanceOutsideSessionArea(fix, members: members) == 0
    }

    // The resort chosen at the start owns the recording. Only leaving the entire
    // explicitly connected area (not an incidental overlap) can finish it.
    func shouldEndSession(at fix: SkiFix, members: [Resort]? = nil) -> Bool {
        fix.accuracy <= 45 && distanceOutsideSessionArea(fix, members: members) > max(25, fix.accuracy)
    }

    // Resume the saved resort directly, without re-ranking overlapping areas.
    // If it is no longer valid, require a new session rather than assigning
    // the saved recording to a neighboring resort.
    static func resortForRecording(at fix: SkiFix, preferred: Resort?, candidates: [Resort]? = nil) -> Resort? {
        if let preferred { return preferred.containsForSession(fix) ? preferred : nil }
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
