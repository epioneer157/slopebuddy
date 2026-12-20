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

    // Public mapped trail/lift hulls are bundled with the app. The
    // session fence therefore works offline and does not depend on a mesh download.
    private static let footprints: [String: [[Double]]] = {
        guard let url = Bundle.main.url(forResource: "resort-fallback-footprints", withExtension: "json"),
              let data = try? Data(contentsOf: url),
              let source = try? JSONDecoder().decode(Footprints.self, from: data) else { return [:] }
        return source.points
    }()

    private static let baseAreas: [Area] = {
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
    // The shipped catalog remains an offline fallback. A validated, data-only
    // approved library replaces only known public resort polygons and links.
    static let libraryURL = URL(string: "https://slopebuddy-approved-maps.epioneer.chatgpt.site")!
    private struct MapEntry: Decodable {
        let id: String
        let appId: String
        let revision: String
        let area: Area
    }
    private struct PairDecision: Decodable {
        let pair: [String]
        let choice: String
    }
    private struct MapManifest: Decodable {
        let schema: String
        let revision: String
        let maps: [MapEntry]
        let reviewedPairs: [PairDecision]?
        let connectedResortPairs: [[String]]
    }
    private struct Library {
        let data: Data
        let revision: String
        let areas: [Area]
        let pairs: [[String]]
        let byID: [String: Resort]
    }
    private static let baseByID = Dictionary(baseAreas.map { ($0.resort.id, $0.resort) }, uniquingKeysWith: { first, _ in first })
    private static let basePairs = (catalog?.connectedResortPairs ?? []).filter {
        $0.count == 2 && $0[0] != $0[1] && baseByID[$0[0]] != nil && baseByID[$0[1]] != nil
    }
    private static let cacheURL = URL.applicationSupportDirectory.appending(path: "ApprovedMapManifest.json")
    private static func decodeLibrary(_ data: Data) -> Library? {
        guard data.count <= 4_000_000, let manifest = try? JSONDecoder().decode(MapManifest.self, from: data),
              manifest.schema == "slopebuddy-map-library-v1", manifest.revision.count == 64,
              manifest.maps.count <= 1000 else { return nil }
        var replacements: [String: [Area]] = [:]
        for entry in manifest.maps {
            let r = entry.area.resort
            guard entry.revision.count == 64, entry.appId == r.id, baseByID[r.id] != nil,
                  r.id != "marshall-hill",
                  r.latitude.isFinite, r.longitude.isFinite, abs(r.latitude) <= 90, abs(r.longitude) <= 180,
                  r.radius.isFinite, r.radius > 0, r.radius <= 50_000,
                  entry.area.rings.allSatisfy({ $0.count >= 6 && $0.count <= 4000 && $0.count % 2 == 0 && $0.allSatisfy(\.isFinite) }) else { continue }
            replacements[r.id, default: []].append(entry.area)
        }
        let merged = baseAreas.map { base -> Area in
            let r = base.resort
            let candidates = replacements[r.id] ?? []
            let best = candidates.min { first, second in
                hypot(first.resort.latitude - r.latitude, first.resort.longitude - r.longitude) <
                hypot(second.resort.latitude - r.latitude, second.resort.longitude - r.longitude)
            }
            guard let best, hypot(best.resort.latitude - r.latitude, best.resort.longitude - r.longitude) < 0.15 else { return base }
            return best
        }
        let known = Dictionary(merged.map { ($0.resort.id, $0.resort) }, uniquingKeysWith: { first, _ in first })
        var pairs = basePairs
        for decision in manifest.reviewedPairs ?? [] {
            let pair = decision.pair
            guard pair.count == 2, pair[0] != pair[1], pair.allSatisfy({ known[$0] != nil && $0 != "marshall-hill" }),
                  ["connected", "separate"].contains(decision.choice) else { continue }
            pairs.removeAll { Set($0) == Set(pair) }
            if decision.choice == "connected" { pairs.append(pair) }
        }
        return Library(data: data, revision: manifest.revision, areas: merged, pairs: pairs, byID: known)
    }
    // Only the recording controllers install a new manifest while no session
    // is active. Cache is persisted atomically so reopening a paused ski day
    // continues using the same geometry and connected resort relationships.
    private static var library: Library? = {
        if let data = try? Data(contentsOf: cacheURL), let cached = decodeLibrary(data) { return cached }
        // A fresh install can start with the approved geometry immediately, even
        // before the network refresh finishes or the user enters a session.
        guard let seed = Bundle.main.url(forResource: "ApprovedMapSeed", withExtension: "json"),
              let data = try? Data(contentsOf: seed) else { return nil }
        return decodeLibrary(data)
    }()
    #if SLOPEBUDDY_INTERNAL
    struct TrapDoorResult: Encodable {
        let index: Int
        let name: String
        let detail: String
        let approved: Bool
    }

    // Query the native catalog directly. Neither WKWebView fetch nor a network
    // connection is required. Use the original catalog order for virtualEntry.
    static func trapDoorSearch(_ query: String, catalogData: Data? = nil, manifestData: Data? = nil) -> [TrapDoorResult] {
        let source = catalogData.flatMap { try? JSONDecoder().decode(Catalog.self, from: $0) } ?? catalog
        let manifest = (manifestData ?? libraryManifestData).flatMap { try? JSONDecoder().decode(MapManifest.self, from: $0) }
        let approvedByID = Dictionary(grouping: manifest?.maps ?? [], by: \.appId)
        func normalize(_ text: String) -> String {
            text.folding(options: [.caseInsensitive, .diacriticInsensitive], locale: Locale(identifier: "en_US_POSIX"))
        }
        let words = normalize(query).split(whereSeparator: \.isWhitespace).map(String.init)
        let matches = (source?.areas ?? []).enumerated().compactMap { index, area -> TrapDoorResult? in
            let r = area.resort
            guard !r.name.isEmpty, r.id != "marshall-hill", r.name != "Marshall Hills" else { return nil }
            let entry = (approvedByID[r.id] ?? []).filter {
                hypot($0.area.resort.latitude-r.latitude, $0.area.resort.longitude-r.longitude) < 0.15
            }.min {
                hypot($0.area.resort.latitude-r.latitude, $0.area.resort.longitude-r.longitude) <
                hypot($1.area.resort.latitude-r.latitude, $1.area.resort.longitude-r.longitude)
            }
            let region = entry?.id.split(separator: "-").first.map(String.init)
            let detail = region?.count == 2 ? region!.uppercased() :
                String(format: "%.2f, %.2f", locale: Locale(identifier: "en_US_POSIX"), r.latitude, r.longitude)
            let searchable = normalize(r.name + " " + detail)
            guard words.allSatisfy({ searchable.contains($0) }) else { return nil }
            return TrapDoorResult(index: index, name: r.name, detail: detail, approved: entry != nil)
        }
        let prefix = words.joined(separator: " ")
        return Array(matches.sorted {
            let lhs = normalize($0.name), rhs = normalize($1.name)
            if !prefix.isEmpty && lhs.hasPrefix(prefix) != rhs.hasPrefix(prefix) { return lhs.hasPrefix(prefix) }
            if $0.approved != $1.approved { return $0.approved }
            if lhs != rhs { return lhs < rhs }
            return $0.index < $1.index
        }.prefix(40))
    }

    // Catalog order is identical to the offline Web resource, including duplicate names.
    static func virtualEntry(at index: Int) -> (Resort, SkiFix)? {
        guard areas.indices.contains(index) else { return nil }
        let area = areas[index], r = area.resort
        func fix(_ x: Double, _ y: Double) -> SkiFix {
            SkiFix(latitude: r.latitude + y / 10_000, longitude: r.longitude + x / 10_000,
                   elevation: 0, speed: 0, time: .now, accuracy: 5, verticalAccuracy: -1)
        }
        var points = [fix(0, 0)]
        for ring in area.rings where ring.count >= 6 {
            let count = Double(ring.count / 2)
            let xs = stride(from: 0, to: ring.count, by: 2).map { ring[$0] }
            let ys = stride(from: 1, to: ring.count, by: 2).map { ring[$0] }
            points.append(fix(xs.reduce(0, +) / count, ys.reduce(0, +) / count))
            points.append(contentsOf: zip(xs, ys).map { fix($0.0, $0.1) })
        }
        guard let point = points.first(where: { area.distance(from: $0) < 0.1 && r.containsForStart($0) }) else { return nil }
        return (r, point)
    }
    #endif

    static var libraryRevision: String { library?.revision ?? "" }
    static var libraryManifestData: Data? { library?.data }
    private static var areas: [Area] { library?.areas ?? baseAreas }
    private static var resortsByID: [String: Resort] { library?.byID ?? baseByID }
    static var connectedResortPairs: [[String]] { library?.pairs ?? basePairs }
    static func downloadLibrary() async -> Data? {
        var request = URLRequest(url: libraryURL.appending(path: "v1/manifest"))
        request.timeoutInterval = 12
        request.cachePolicy = .reloadIgnoringLocalCacheData
        guard let (data, response) = try? await URLSession.shared.data(for: request),
              (response as? HTTPURLResponse)?.statusCode == 200 else { return nil }
        return data
    }
    // Explicit downloads are isolated from transient map caches and recording data.
    #if SLOPEBUDDY_PLUS_PREVIEW
    private static let offlineDirectory = URL.applicationSupportDirectory.appending(path: "PlusPreview/SlopeBuddyOfflineMaps")
    #else
    private static let offlineDirectory = URL.applicationSupportDirectory.appending(path: "SlopeBuddyOfflineMaps")
    #endif
    private static func offlineURL(id: String, revision: String) -> URL? {
        guard id.range(of: "^[a-z0-9-]{1,150}$", options: .regularExpression) != nil,
              revision.range(of: "^[0-9a-f]{64}$", options: .regularExpression) != nil else { return nil }
        return offlineDirectory.appending(path: id + "." + revision + ".json")
    }
    private static func validatedOfflinePackage(_ bytes: Data, revision: String) -> Bool {
        guard bytes.count <= 8_000_000,
              let packet = try? JSONSerialization.jsonObject(with: bytes) as? [String: Any],
              packet["schema"] as? String == "slopebuddy-map-v1", packet["revision"] as? String == revision,
              let model = packet["model"] as? [String: Any], model["size"] as? [Int] == [193, 193],
              (model["heights"] as? String)?.count == 99332,
              let geography = model["geography"] as? [Double], geography.count == 4, geography.allSatisfy(\.isFinite),
              let extent = model["extent"] as? [Double], extent.count == 4, extent.allSatisfy(\.isFinite),
              let paths = packet["paths"] as? [String: Any], let runs = paths["runs"] as? [Any], !runs.isEmpty else { return false }
        return true
    }
    private static func offlineFiles() -> [URL] {
        (try? FileManager.default.contentsOfDirectory(at: offlineDirectory, includingPropertiesForKeys: [.fileSizeKey], options: [.skipsHiddenFiles])) ?? []
    }
    static func offlineMapList() -> Data? {
        let manifest = libraryManifestData.flatMap { try? JSONDecoder().decode(MapManifest.self, from: $0) }
        let maps: [[String: Any]] = offlineFiles().compactMap { file in
            let parts = file.deletingPathExtension().lastPathComponent.split(separator: ".")
            guard parts.count == 2, let url = offlineURL(id: String(parts[0]), revision: String(parts[1])), url == file,
                  let bytes = try? Data(contentsOf: file), validatedOfflinePackage(bytes, revision: String(parts[1])) else { return nil }
            let id = String(parts[0]), revision = String(parts[1])
            let name = manifest?.maps.first(where: { $0.id == id })?.area.resort.name ?? id
            return ["id": id, "revision": revision, "name": name, "bytes": bytes.count]
        }
        return try? JSONSerialization.data(withJSONObject: ["maps": maps])
    }
    static func saveOfflineMap(id: String, revision: String) async -> Bool {
        guard let url = offlineURL(id: id, revision: revision),
              offlineFiles().count < 30 || FileManager.default.fileExists(atPath: url.path),
              let bytes = await downloadApprovedMap(id: id, revision: revision),
              validatedOfflinePackage(bytes, revision: revision) else { return false }
        do {
            try FileManager.default.createDirectory(at: offlineDirectory, withIntermediateDirectories: true)
            try bytes.write(to: url, options: .atomic)
            var directory = offlineDirectory
            var properties = URLResourceValues(); properties.isExcludedFromBackup = true
            try? directory.setResourceValues(properties)
            // Keep just the explicitly downloaded revision per resort.
            for old in offlineFiles() where old != url && old.lastPathComponent.hasPrefix(id + ".") { try? FileManager.default.removeItem(at: old) }
            return true
        } catch { return false }
    }
    static func removeOfflineMap(id: String, revision: String) -> Bool {
        guard let url = offlineURL(id: id, revision: revision) else { return false }
        do {
            if FileManager.default.fileExists(atPath: url.path) { try FileManager.default.removeItem(at: url) }
            return true
        } catch { return false }
    }
    static func savedOfflineMap(id: String) -> Data? {
        guard id.range(of: "^[a-z0-9-]{1,150}$", options: .regularExpression) != nil else { return nil }
        for file in offlineFiles() where file.lastPathComponent.hasPrefix(id + ".") {
            let parts = file.deletingPathExtension().lastPathComponent.split(separator: ".")
            if parts.count == 2, let bytes = try? Data(contentsOf: file), validatedOfflinePackage(bytes, revision: String(parts[1])) { return bytes }
        }
        return nil
    }
    static func downloadApprovedMap(id: String, revision: String) async -> Data? {
        guard id.range(of: "^[a-z0-9-]+$", options: .regularExpression) != nil,
              revision.range(of: "^[0-9a-f]{64}$", options: .regularExpression) != nil,
              let data = libraryManifestData,
              let manifest = try? JSONDecoder().decode(MapManifest.self, from: data),
              manifest.maps.contains(where: { $0.id == id && $0.revision == revision }) else { return nil }
        if let saved = offlineURL(id: id, revision: revision),
           let bytes = try? Data(contentsOf: saved), validatedOfflinePackage(bytes, revision: revision) { return bytes }
        let url = libraryURL.appending(path: "v1").appending(path: "maps").appending(path: id).appending(path: revision)
        var request = URLRequest(url: url)
        request.timeoutInterval = 25
        guard let (bytes, response) = try? await URLSession.shared.data(for: request),
              (response as? HTTPURLResponse)?.statusCode == 200, bytes.count <= 8_000_000 else { return nil }
        return bytes
    }
    @discardableResult
    static func installLibrary(_ data: Data) -> Bool {
        guard let next = decodeLibrary(data), next.revision != libraryRevision else { return false }
        do {
            try FileManager.default.createDirectory(at: cacheURL.deletingLastPathComponent(), withIntermediateDirectories: true)
            try data.write(to: cacheURL, options: .atomic)
            library = next
            return true
        } catch { return false }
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
        let matching = Self.areas.filter { $0.resort.id == id }
        if let area = matching.min(by: { first, second in
            hypot(first.resort.latitude - latitude, first.resort.longitude - longitude) <
            hypot(second.resort.latitude - latitude, second.resort.longitude - longitude)
        }) { return area.distance(from: fix) }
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


// Elapsed time alone cannot prove a departure.
// Only distinct, fresh, accurate outside fixes spanning the full grace period
// can end a recording; a good in-bounds fix or uncertain reading resets it.
struct ResortDepartureGrace {
    static let duration: TimeInterval = 30
    static let minimumOutsideFixes = 3
    static let maximumEvidenceGap: TimeInterval = 45
    private var resortID: String?
    private var firstOutside: Date?
    private var lastObserved: Date?
    private var count = 0

    mutating func reset() { self = Self() }

    mutating func observe(_ fix: SkiFix, resort: Resort, now: Date = .now,
                          members: [Resort]? = nil) -> Bool {
        if resortID != resort.id { reset(); resortID = resort.id }
        guard abs(fix.time.timeIntervalSince(now)) < 30 else { return false }
        if let lastObserved, fix.time <= lastObserved { return false }
        if let lastObserved, fix.time.timeIntervalSince(lastObserved) > Self.maximumEvidenceGap {
            firstOutside = nil; count = 0
        }
        lastObserved = fix.time
        guard fix.accuracy > 0, resort.shouldEndSession(at: fix, members: members) else {
            firstOutside = nil; count = 0
            return false
        }
        if firstOutside == nil { firstOutside = fix.time }
        count += 1
        return count >= Self.minimumOutsideFixes &&
            fix.time.timeIntervalSince(firstOutside ?? fix.time) >= Self.duration
    }
}

// Invitation eligibility is deliberately separate from new-recording eligibility
// and precise location publication. Retain only an actually detected resort,
// for at most two minutes from its last qualifying fix, or until confirmed exit.
struct ResortInvitePresence {
    static let maximumAge: TimeInterval = 120
    private var confirmed: Resort?
    private var confirmedAt: Date?
    private var departure = ResortDepartureGrace()

    func resort(at now: Date = .now) -> Resort? {
        guard let confirmedAt, now.timeIntervalSince(confirmedAt) < Self.maximumAge,
              confirmedAt.timeIntervalSince(now) < 30 else { return nil }
        return confirmed
    }

    mutating func reset() { self = Self() }
    mutating func interrupt() { departure.reset() }
    mutating func observe(_ fix: SkiFix, candidate: Resort?, now: Date = .now) {
        guard fix.accuracy > 0, abs(fix.time.timeIntervalSince(now)) < 90,
              fix.time >= (confirmedAt ?? .distantPast) else { return }
        if let old = resort(at: now) {
            let stillInside = old.key == "marshall-hill" ?
                old.containsMarshallLocation(fix) : old.containsForSession(fix)
            if stillInside {
                confirmed = candidate ?? old
                confirmedAt = fix.time
                departure.reset()
                return
            }
            if !departure.observe(fix, resort: old, now: now) { return }
        }
        confirmed = candidate
        confirmedAt = candidate == nil ? nil : fix.time
        departure.reset()
    }
}

