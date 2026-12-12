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
