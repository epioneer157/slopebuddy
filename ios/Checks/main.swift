import Foundation

let start = Date(timeIntervalSince1970: 1_700_000_000)
var day = SkiSession(startedAt: start)
func sample(_ second: Int, _ elevation: Double, speed: Double) -> SkiFix {
    SkiFix(latitude: 36.131 + Double(second) * 0.000095, longitude: -81.862,
        elevation: elevation, speed: speed, time: start.addingTimeInterval(Double(second)),
        accuracy: 6, verticalAccuracy: 8)
}

for second in 0...42 { day.record(sample(second, 1580 - Double(second) * 2, speed: 12)) }
for second in 43...87 { day.record(sample(second, 1496 + Double(second - 42) * 2, speed: 4)) }
precondition(day.runs.count == 1, "Descent and chairlift must yield one completed run")
let before = day.lastFix
day.record(sample(88, 1584, speed: 92))
precondition(day.lastFix == before, "Reject an impossible speed")
for second in 88...135 { day.record(sample(second, 1586 - Double(second - 88) * 2, speed: 15)) }
let resumed = try JSONDecoder().decode(SkiSession.self, from: JSONEncoder().encode(day))
day = resumed
day.finishRun()
precondition(day.runs.count == 2, "Ending a restored session must save the final run")
precondition(day.runs[0].topSpeed == 12 && day.bestSpeed == 15, "Preserve downhill top speed")
precondition(day.distance > 600 && day.vertical > 135, "Accumulate distance and vertical across both descents")
precondition(day.runs.allSatisfy { $0.duration >= 30 }, "Keep approximate downhill duration")
print("Validated two descents, lift separation, invalid-speed rejection, run statistics, and session restoration")

let active = try JSONEncoder().encode(day)
precondition(WatchTransfer.decode(active, expectedID: day.id) == nil, "Import only finished Watch recordings")
day.endedAt = start.addingTimeInterval(140)
let payload = try JSONEncoder().encode(day)
precondition(WatchTransfer.decode(payload, expectedID: UUID()) == nil, "Require matching transfer and recording IDs")
guard let imported = WatchTransfer.decode(payload, expectedID: day.id) else {
    fatalError("A completed Watch recording must round-trip")
}
precondition(imported.runs.map(\.fixes) == day.runs.map(\.fixes), "Retain GPS points for iPhone maps")
var newer = SkiSession(startedAt: start.addingTimeInterval(600))
newer.endedAt = start.addingTimeInterval(900)
guard let history = WatchTransfer.inserting(imported, into: [newer]) else {
    fatalError("The Watch recording is new")
}
precondition(history.map(\.id) == [newer.id, day.id], "Import offline days by completion date")
precondition(WatchTransfer.inserting(imported, into: history) == nil, "Retrying transfer must not duplicate history")
print("Validated Watch import, route round-trip, history ordering, and duplicate protection")

var stopped = SkiSession(startedAt: start)
for second in 0...42 { stopped.record(sample(second, 1580 - Double(second) * 2, speed: 12)) }
precondition(stopped.visibleRuns.count == 1)
for second in 43...158 {
    let standing = sample(42, 1496, speed: 0)
    stopped.record(SkiFix(latitude: standing.latitude, longitude: standing.longitude,
        elevation: standing.elevation + Double(second % 5) - 2, speed: 0,
        time: start.addingTimeInterval(Double(second)), accuracy: 6, verticalAccuracy: 8))
}
precondition(stopped.runs.isEmpty && stopped.visibleRuns.count == 1, "A long stop must keep the descent open")
for second in 159...201 { stopped.record(sample(second - 116, 1496 - Double(second - 158) * 2, speed: 12).at(second)) }
stopped.finishRun()
precondition(stopped.runs.count == 1 && stopped.runs[0].segments.count == 2, "Continuing downhill after a stop is one run")
precondition(stopped.runs[0].duration < 110, "Stopped minutes must not count as downhill time")

var paused = SkiSession(startedAt: start)
for second in 0...42 { paused.record(sample(second, 1580 - Double(second) * 2, speed: 12)) }
paused.pauseTracking()
paused = try JSONDecoder().decode(SkiSession.self, from: JSONEncoder().encode(paused))
for second in 150...192 { paused.record(sample(second - 107, 1496 - Double(second - 149) * 2, speed: 12).at(second)) }
precondition(paused.visibleRuns.count == 1 && paused.current.segments.count == 2, "An app pause and GPS gap must preserve the run")
for second in 193...245 { paused.record(sample(second - 107, 1408 + Double(second - 192) * 3, speed: 4).at(second)) }
precondition(paused.runs.count == 1 && paused.current.fixes.isEmpty, "A sustained climb after resuming should still finish the run")
print("Validated stationary stops, recording pause, GPS gaps, and uphill run separation")

var movement = SkiSession(startedAt: start)
movement.resort = Resort(name: "Marshall Hills", latitude: 36.131, longitude: -81.862,
                         radius: 250, key: "marshall-hill")
for second in 0...5 { movement.record(sample(second, 1580, speed: 10)) }
movement.pauseTracking()
for second in 90...95 { movement.record(sample(second, 1580, speed: 10)) }
let motionRoundTrip = try JSONDecoder().decode(SkiSession.self, from: JSONEncoder().encode(movement))
precondition(motionRoundTrip.movement?.segments.count == 2, "Keep Marshall Hills GPS tracks and pause gaps")
precondition(motionRoundTrip.visibleRuns.isEmpty && motionRoundTrip.distance > 80 && motionRoundTrip.distance < 125,
             "Track flat ground without counting the pause gap as distance or inventing a downhill run")
precondition(motionRoundTrip.bestSpeed == 10, "Preserve movement speed")
print("Validated flat-ground GPS movement, pause gaps and storage")

let bundledResort = Resort.internalMarshallHills("36.131,-81.862")!
let yardGPS = sample(0, 1580, speed: 0)
let yardWiFi = SkiFix(latitude: yardGPS.latitude, longitude: yardGPS.longitude, elevation: yardGPS.elevation,
                      speed: 0, time: yardGPS.time, accuracy: 145, verticalAccuracy: 8)
let outOfBounds = sample(28, 1580, speed: 0)
precondition(bundledResort.containsMarshallLocation(yardGPS))
precondition(bundledResort.containsMarshallLocation(yardWiFi))
precondition(!bundledResort.containsMarshallLocation(outOfBounds))
precondition(Resort.internalMarshallHills("") == nil && Resort.internalMarshallHills("200,0") == nil)
print("Validated bundled Marshall Hills detection for precise and in-bounds Wi-Fi fixes")

private extension SkiFix {
    func at(_ second: Int) -> SkiFix {
        SkiFix(latitude: latitude, longitude: longitude, elevation: elevation, speed: speed,
               time: start.addingTimeInterval(Double(second)), accuracy: accuracy, verticalAccuracy: verticalAccuracy)
    }
}
