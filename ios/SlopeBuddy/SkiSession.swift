import Foundation

struct SkiFix: Codable, Equatable {
    let latitude: Double
    let longitude: Double
    let elevation: Double
    let speed: Double
    let time: Date
    let accuracy: Double
    let verticalAccuracy: Double

    func distance(to other: SkiFix) -> Double {
        let radians = Double.pi / 180
        let dy = (other.latitude - latitude) * radians
        let dx = (other.longitude - longitude) * radians
        let a = pow(sin(dy / 2), 2) + cos(latitude * radians) *
            cos(other.latitude * radians) * pow(sin(dx / 2), 2)
        return 12_742_000 * asin(sqrt(min(1, max(0, a))))
    }
}

struct SkiRun: Codable, Identifiable {
    let id = UUID()
    private(set) var fixes: [SkiFix] = []
    private(set) var distance = 0.0
    private(set) var vertical = 0.0
    private(set) var topSpeed = 0.0
    private var segmentStarts: [Int]?
    private var high = -Double.greatestFiniteMagnitude

    enum CodingKeys: String, CodingKey { case fixes, distance, vertical, topSpeed, high, segmentStarts }

    var segments: [ArraySlice<SkiFix>] {
        let starts = [0] + (segmentStarts ?? [])
        let ends = starts.dropFirst() + [fixes.count]
        return zip(starts, ends).map { start, end in fixes[start..<end] }
    }

    var duration: TimeInterval {
        segments.reduce(0) { total, segment in
            guard let first = segment.first, let last = segment.last else { return total }
            return total + last.time.timeIntervalSince(first.time)
        }
    }

    var isRun: Bool { vertical >= 15 && distance >= 40 && duration >= 10 }

    mutating func append(_ fix: SkiFix, elevation: Double, startsSegment: Bool = false) {
        if startsSegment, !fixes.isEmpty {
            if segmentStarts == nil { segmentStarts = [] }
            segmentStarts?.append(fixes.count)
        } else if let last = fixes.last {
            let step = last.distance(to: fix)
            if step >= 3 { distance += step }
        }
        fixes.append(fix)
        high = max(high, elevation)
        vertical = max(vertical, high - elevation)
        topSpeed = max(topSpeed, fix.speed)
    }
}

struct SkiSession: Codable, Identifiable {
    let id: UUID
    let startedAt: Date
    var endedAt: Date?
    var resort: Resort?
    var buddySession: UUID?
    private(set) var runs: [SkiRun] = []
    private(set) var current = SkiRun()
    private(set) var lastFix: SkiFix?
    private var recent: [SkiFix] = []
    private var low: SkiFix?
    private var lowElevation = Double.greatestFiniteMagnitude
    private var startNewSegment: Bool?
    private(set) var movement: SkiRun?
    private var startsMovementSegment: Bool?

    init(startedAt: Date = .now) {
        id = UUID()
        self.startedAt = startedAt
    }

    var visibleRuns: [SkiRun] { current.isRun ? runs + [current] : runs }
    var distance: Double { movement?.distance ?? visibleRuns.reduce(0) { $0 + $1.distance } }
    var vertical: Double { visibleRuns.reduce(0) { $0 + $1.vertical } }
    var bestSpeed: Double { movement?.topSpeed ?? visibleRuns.map(\.topSpeed).max() ?? 0 }

    mutating func record(_ fix: SkiFix) {
        if resort?.key == "marshall-hill" {
            recordMovement(fix)
            return
        }
        guard fix.time >= startedAt, fix.accuracy > 0, fix.accuracy <= 45,
              fix.verticalAccuracy >= 0, fix.verticalAccuracy <= 35,
              fix.speed <= 50, fix.elevation.isFinite else { return }
        if let last = lastFix {
            let elapsed = fix.time.timeIntervalSince(last.time)
            guard elapsed > 0 else { return }
            if elapsed > 45 { pauseTracking() }
            else if last.distance(to: fix) > 50 * elapsed + fix.accuracy + last.accuracy { return }
        }
        lastFix = fix
        recent.append(fix)
        recent.removeAll { fix.time.timeIntervalSince($0.time) > 24 }
        let tail = recent.suffix(5)
        let elevation = tail.reduce(0) { $0 + $1.elevation } / Double(tail.count)
        guard let first = recent.first, fix.time.timeIntervalSince(first.time) >= 8 else { return }
        let head = recent.prefix(3)
        let earlierElevation = head.reduce(0) { $0 + $1.elevation } / Double(head.count)

        if current.fixes.isEmpty {
            guard earlierElevation - elevation >= 8, first.distance(to: fix) >= 18 else { return }
            for sample in recent { current.append(sample, elevation: sample.elevation) }
            low = fix
            lowElevation = elevation
            return
        }

        if let low, elevation - lowElevation >= 15, low.distance(to: fix) >= 25 {
            finishRun()
            recent = [fix]
        } else if elevation < lowElevation - 2 {
            let wasStopped = low.map { fix.time.timeIntervalSince($0.time) > 45 } ?? false
            var startsSegment = startNewSegment == true || wasStopped
            if !wasStopped || startNewSegment == true {
                let lastRecorded = current.fixes.last?.time ?? startedAt
                for sample in recent where sample.time > lastRecorded && sample.time < fix.time {
                    current.append(sample, elevation: lowElevation, startsSegment: startsSegment)
                    startsSegment = false
                }
            }
            current.append(fix, elevation: elevation, startsSegment: startsSegment)
            startNewSegment = nil
            low = fix
            lowElevation = elevation
        }
    }

    private mutating func recordMovement(_ fix: SkiFix) {
        guard fix.time >= startedAt, fix.accuracy > 0, fix.accuracy <= 35,
              fix.speed.isFinite, fix.speed <= 50, fix.elevation.isFinite else { return }
        var track = movement ?? SkiRun()
        var newSegment = startsMovementSegment == true
        if let previous = track.fixes.last {
            let elapsed = fix.time.timeIntervalSince(previous.time)
            guard elapsed > 0 else { return }
            newSegment = newSegment || elapsed > 45
            if !newSegment {
                let distance = previous.distance(to: fix)
                guard distance >= max(3, min(10, (previous.accuracy + fix.accuracy) * 0.3)),
                      distance <= 50 * elapsed + previous.accuracy + fix.accuracy else { return }
            }
        }
        track.append(fix, elevation: fix.elevation, startsSegment: newSegment)
        movement = track
        startsMovementSegment = nil
        lastFix = fix
    }

    mutating func pauseTracking() {
        startsMovementSegment = movement != nil ? true : nil
        recent.removeAll()
        startNewSegment = current.fixes.isEmpty ? nil : true
    }

    mutating func finishRun() {
        if current.isRun { runs.append(current) }
        current = SkiRun()
        low = nil
        lowElevation = .greatestFiniteMagnitude
        startNewSegment = nil
    }
}
