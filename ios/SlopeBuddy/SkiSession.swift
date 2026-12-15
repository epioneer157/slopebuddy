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
    private var segmentVerticalBase: Double?

    enum CodingKeys: String, CodingKey { case fixes, distance, vertical, topSpeed, high, segmentStarts, segmentVerticalBase }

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
            // A pause/GPS gap must never be counted as downhill vertical.
            segmentVerticalBase = vertical
            high = elevation
        } else if let last = fixes.last {
            let step = last.distance(to: fix)
            if step >= 3 { distance += step }
        }
        fixes.append(fix)
        high = max(high, elevation)
        vertical = max(vertical, (segmentVerticalBase ?? 0) + high - elevation)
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
    private struct RecordingClock: Codable {
        var accumulated: TimeInterval
        var activeSince: Date?
    }
    private var clock: RecordingClock?

    init(startedAt: Date = .now) {
        id = UUID()
        self.startedAt = startedAt
        clock = RecordingClock(accumulated: 0, activeSince: startedAt)
    }

    // Optional clock keeps previously saved sessions readable. Wall time is used only
    // for legacy recordings which did not store their pause intervals.
    func elapsed(at date: Date = .now) -> TimeInterval {
        let end = min(date, endedAt ?? date)
        guard let clock else { return max(0, end.timeIntervalSince(startedAt)) }
        return max(0, clock.accumulated + (clock.activeSince.map { max(0, end.timeIntervalSince($0)) } ?? 0))
    }

    var recordingPaused: Bool { clock != nil && clock?.activeSince == nil }

    mutating func pauseRecording(at date: Date = .now) {
        if !recordingPaused {
            clock = RecordingClock(accumulated: elapsed(at: date), activeSince: nil)
        }
        pauseTracking()
    }

    mutating func resumeRecording(at date: Date = .now) {
        // Freeze the completed interval before clearing the end date on a continued day.
        if recordingPaused || endedAt != nil || clock == nil {
            clock = RecordingClock(accumulated: elapsed(at: date), activeSince: date)
            endedAt = nil
            lastFix = nil
            pauseTracking()
        }
    }

    var visibleRuns: [SkiRun] { current.isRun ? runs + [current] : runs }
    var distance: Double { movement?.distance ?? visibleRuns.reduce(0) { $0 + $1.distance } }
    var vertical: Double { visibleRuns.reduce(0) { $0 + $1.vertical } }
    var bestSpeed: Double { movement?.topSpeed ?? visibleRuns.map(\.topSpeed).max() ?? 0 }

    mutating func record(_ fix: SkiFix) {
        guard endedAt == nil, !recordingPaused,
              fix.time >= (clock?.activeSince ?? startedAt),
              fix.speed.isFinite, fix.speed >= 0 else { return }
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

        if startNewSegment == true {
            // Re-establish downhill direction using only post-gap samples. Do not
            // compare the new elevation or displacement against pre-pause points.
            if earlierElevation - elevation >= 8, first.distance(to: fix) >= 18 {
                var startsSegment = true
                for sample in recent {
                    current.append(sample, elevation: sample.elevation, startsSegment: startsSegment)
                    startsSegment = false
                }
                startNewSegment = nil
                low = fix
                lowElevation = elevation
            } else if elevation - earlierElevation >= 15, first.distance(to: fix) >= 25 {
                finishRun()
                recent = [fix]
            }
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
        if let lastFix, fix.time <= lastFix.time { return }
        var track = movement ?? SkiRun()
        var newSegment = startsMovementSegment == true
        if let previous = track.fixes.last {
            let elapsed = fix.time.timeIntervalSince(previous.time)
            guard elapsed > 0 else { return }
            newSegment = newSegment || elapsed > 45
            if !newSegment {
                let distance = previous.distance(to: fix)
                guard distance <= 50 * elapsed + previous.accuracy + fix.accuracy else { return }
                // Valid stationary fixes refresh the speedometer without adding GPS jitter.
                if distance < max(3, min(10, (previous.accuracy + fix.accuracy) * 0.3)) {
                    lastFix = fix
                    return
                }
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


// Conservative, on-device chairlift candidate detection. No lift map or network
// is required, but this is an inference rather than proof of being on a lift.
struct LiftAscentDetector {
    private var samples: [SkiFix] = []

    mutating func reset() { samples.removeAll(keepingCapacity: true) }

    mutating func observe(_ fix: SkiFix) -> Bool {
        guard fix.accuracy > 0, fix.accuracy <= 35, fix.verticalAccuracy >= 0,
              fix.verticalAccuracy <= 20, fix.speed.isFinite, fix.speed >= 0,
              fix.elevation.isFinite, fix.latitude.isFinite, fix.longitude.isFinite else { return false }
        if let last = samples.last {
            let interval = fix.time.timeIntervalSince(last.time)
            guard interval > 0 else { return false }
            if interval > 16 || last.distance(to: fix) > 10 * interval + fix.accuracy + last.accuracy {
                reset()
            }
        }
        // Typical lifts remain well below road-vehicle speeds.
        guard fix.speed <= 8.5 else { reset(); return false }
        samples.append(fix)
        samples.removeAll { fix.time.timeIntervalSince($0.time) > 70 }
        guard samples.count >= 7, let first = samples.first,
              fix.time.timeIntervalSince(first.time) >= 35 else { return false }
        let duration = fix.time.timeIntervalSince(first.time)
        let path = zip(samples, samples.dropFirst()).reduce(0.0) { $0 + $1.0.distance(to: $1.1) }
        let chord = first.distance(to: fix)
        guard path >= 65, chord / path >= 0.78, (1.3...7.5).contains(path / duration) else { return false }
        let sortedSpeeds = samples.map(\.speed).sorted()
        let median = sortedSpeeds[sortedSpeeds.count / 2]
        guard (1.3...7.5).contains(median),
              Double(sortedSpeeds.filter { abs($0 - median) <= 1.5 }.count) / Double(samples.count) >= 0.7 else { return false }
        let head = samples.prefix(3)
        let tail = samples.suffix(3)
        let climb = tail.reduce(0.0) { $0 + $1.elevation } / Double(tail.count) -
                    head.reduce(0.0) { $0 + $1.elevation } / Double(head.count)
        guard climb >= 25, (0.09...0.85).contains(climb / chord) else { return false }
        // Require most consecutive elevation changes not to be downhill.
        let rising = zip(samples, samples.dropFirst()).filter { pair in pair.1.elevation >= pair.0.elevation - 3 }.count
        return Double(rising) / Double(samples.count - 1) >= 0.8
    }
}
