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

// The recorder clock must freeze even with wall time and incoming GPS fixes.
var audited = SkiSession(startedAt: start)
for second in 0...42 { audited.record(sample(second, 1580 - Double(second) * 2, speed: 12)) }
let beforePause = (audited.distance, audited.vertical, audited.bestSpeed, audited.visibleRuns.count, audited.lastFix)
audited.pauseRecording(at: start.addingTimeInterval(43))
for second in 44...149 { audited.record(sample(second, 1496 - Double(second - 43) * 2, speed: 30)) }
precondition(audited.elapsed(at: start.addingTimeInterval(150)) == 43, "Pause must freeze elapsed time")
precondition(audited.distance == beforePause.0 && audited.vertical == beforePause.1 &&
             audited.bestSpeed == beforePause.2 && audited.visibleRuns.count == beforePause.3 &&
             audited.lastFix == beforePause.4, "Paused GPS must change no metric or last fix")
audited = try JSONDecoder().decode(SkiSession.self, from: JSONEncoder().encode(audited))
precondition(audited.recordingPaused && audited.elapsed(at: start.addingTimeInterval(170)) == 43,
             "Persist the pause state and elapsed time across restarts")
audited.resumeRecording(at: start.addingTimeInterval(180))
// A queued GPS point from the pause must never enter the resumed run.
audited.record(sample(170, 1200, speed: 50))
precondition(audited.lastFix == nil)
for second in 180...222 { audited.record(sample(second, 1150 - Double(second - 180) * 2, speed: 13)) }
precondition(audited.elapsed(at: start.addingTimeInterval(223)) == 86)
precondition(audited.visibleRuns.count == 1 && audited.current.segments.count == 2,
             "Continue downhill after pause in the same run, in a new GPS segment")
precondition(audited.bestSpeed == 13, "Paused speed must never become the top speed")
precondition(audited.vertical - beforePause.1 > 60 && audited.vertical - beforePause.1 < 100,
             "Vertical descent during the pause must not be counted")
precondition(audited.distance - beforePause.0 < 600, "Exclude the unrecorded distance between segments")
audited.pauseRecording(at: start.addingTimeInterval(223))
audited.finishRun()
audited.endedAt = start.addingTimeInterval(223)
audited.resumeRecording(at: start.addingTimeInterval(500))
precondition(audited.elapsed(at: start.addingTimeInterval(510)) == 96,
             "Continuing a saved ski day must exclude the break between sessions")
print("Validated elapsed-time clock, pause freeze, saved pause, buffered GPS rejection, and gap-free resumed metrics")

var movement = SkiSession(startedAt: start)
movement.resort = Resort(name: "Marshall Hills", latitude: 36.131, longitude: -81.862,
                         radius: 250, key: "marshall-hill")
for second in 0...5 { movement.record(sample(second, 1580, speed: 10)) }
movement.pauseRecording(at: start.addingTimeInterval(6))
let moveBeforePause = movement.distance
movement.record(sample(50, 1600, speed: 40))
precondition(movement.distance == moveBeforePause && movement.bestSpeed == 10 &&
             movement.elapsed(at: start.addingTimeInterval(90)) == 6)
movement.resumeRecording(at: start.addingTimeInterval(90))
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

// Two synthetic overlapping resorts demonstrate session ownership independent
// of which resort is returned first by GPS detection.
let westResort = Resort(name: "Test West", latitude: 40, longitude: -100, radius: 1000, key: "test-west")
let eastResort = Resort(name: "Test East", latitude: 40, longitude: -100 + 1200 / (111_195 * cos(40.0 * .pi / 180)), radius: 1000, key: "test-east")
func overlapFix(_ metresEast: Double, accuracy: Double = 8) -> SkiFix {
    SkiFix(latitude: 40, longitude: -100 + metresEast / (111_195 * cos(40.0 * .pi / 180)),
        elevation: 2000, speed: 12, time: start, accuracy: accuracy, verticalAccuracy: 8)
}
let overlap = overlapFix(600)
precondition(westResort.containsForStart(overlap) && eastResort.containsForStart(overlap), "The overlap belongs to both boundaries")
precondition(!westResort.shouldEndSession(at: overlap) && !eastResort.shouldEndSession(at: overlap), "Entering overlap never ends the currently selected resort session")
precondition(Resort.resortForRecording(at: overlap, preferred: westResort, candidates: [eastResort, westResort]) == westResort, "Watch resumption must prefer saved resort even if a neighbor ranks first")
precondition(Resort.resortForRecording(at: overlap, preferred: eastResort, candidates: [westResort, eastResort]) == eastResort)
let eastOnly = overlapFix(1150)

// A single GPS jump or a period of silence never ends a recording. Both native
// recorders use this exact policy instead of terminating on one outside fix.
func graceFix(_ metresEast: Double, _ seconds: Double, accuracy: Double = 8) -> SkiFix {
    let fix = overlapFix(metresEast, accuracy: accuracy)
    return SkiFix(latitude: fix.latitude, longitude: fix.longitude, elevation: fix.elevation,
                  speed: fix.speed, time: start.addingTimeInterval(seconds),
                  accuracy: accuracy, verticalAccuracy: fix.verticalAccuracy)
}
func observe(_ grace: inout ResortDepartureGrace, _ metres: Double, _ seconds: Double,
             accuracy: Double = 8) -> Bool {
    let fix = graceFix(metres, seconds, accuracy: accuracy)
    return grace.observe(fix, resort: westResort, now: fix.time)
}
var grace = ResortDepartureGrace()
precondition(!observe(&grace, 1150, 0))
precondition(!observe(&grace, 1150, 0), "Duplicate fixes must not count")
precondition(!observe(&grace, 600, 5), "Reliable in-bounds recovery clears departure")
precondition(!observe(&grace, 1150, 10))
precondition(!observe(&grace, 1150, 20))
precondition(!observe(&grace, 1150, 25), "Three fixes without 30 seconds do not end")
precondition(observe(&grace, 1150, 40), "Sustained reliable departure ends recording")
grace.reset()
precondition(!observe(&grace, 1150, 0))
precondition(!observe(&grace, 1150, 15, accuracy: 70), "Uncertain GPS resets evidence")
precondition(!observe(&grace, 1150, 30))
precondition(!observe(&grace, 1150, 100), "Long signal gaps cannot confirm departure")
precondition(!observe(&grace, 1150, 115))
precondition(observe(&grace, 1150, 130))
grace.reset()
let stale = graceFix(1150, 0)
precondition(!grace.observe(stale, resort: westResort, now: start.addingTimeInterval(60)))
for seconds in [0.0, 15, 30] {
    let connected = graceFix(1150, seconds)
    precondition(!grace.observe(connected, resort: westResort, now: connected.time, members: [eastResort]))
}
var inviteGrace = ResortInvitePresence()
let insideGrace = graceFix(600, 0)
inviteGrace.observe(insideGrace, candidate: westResort, now: insideGrace.time)
precondition(inviteGrace.resort(at: start.addingTimeInterval(95)) == westResort, "Invite survives stale raw resort detection")
precondition(inviteGrace.resort(at: start.addingTimeInterval(120)) == nil, "No indefinite unverified invite eligibility")
let jump = graceFix(1150, 5)
inviteGrace.observe(jump, candidate: eastResort, now: jump.time)
precondition(inviteGrace.resort(at: jump.time) == westResort, "Do not switch invitation resort on one GPS jump")
precondition(!westResort.containsForBuddySharing(jump, now: jump.time), "Never share a suspect outside fix")
let recovery = graceFix(600, 10)
inviteGrace.observe(recovery, candidate: westResort, now: recovery.time)
for seconds in [20.0, 35, 50] {
    let leaving = graceFix(1150, seconds)
    inviteGrace.observe(leaving, candidate: nil, now: leaving.time)
    precondition(inviteGrace.resort(at: leaving.time) == (seconds == 50 ? nil : westResort))
}
let marshallGraceResort = Resort.internalMarshallHills("40,-100")!
var marshallGrace = ResortInvitePresence()
let marshallInside = graceFix(0, 0)
marshallGrace.observe(marshallInside, candidate: marshallGraceResort, now: marshallInside.time)
let marshallJump = graceFix(400, 5)
marshallGrace.observe(marshallJump, candidate: nil, now: marshallJump.time)
marshallGrace.interrupt()
precondition(marshallGrace.resort(at: start.addingTimeInterval(90)) == marshallGraceResort)
precondition(marshallGrace.resort(at: start.addingTimeInterval(120)) == nil)
print("Verified shared 30-second exit grace, transient GPS and bounded invite retention without loosening sharing.")

precondition(eastResort.containsForStart(eastOnly) && westResort.shouldEndSession(at: eastOnly), "The original resort boundary, not the neighbor, governs departure")
precondition(Resort.resortForRecording(at: eastOnly, preferred: westResort, candidates: [eastResort]) == nil, "Never transfer a saved session to a different resort")
precondition(!westResort.shouldEndSession(at: overlapFix(1010)), "Keep existing GPS edge tolerance")
precondition(!westResort.shouldEndSession(at: overlapFix(1200, accuracy: 70)), "Do not end a session based on an imprecise fix")
print("Validated overlapping boundaries, original-resort continuity, Watch resume priority and GPS tolerance")

precondition(westResort.containsForBuddySharing(overlap, now: start), "Fresh, accurate, inside-resort fix may share")
precondition(!westResort.containsForBuddySharing(eastOnly, now: start), "No sharing from another resort")
precondition(!westResort.containsForBuddySharing(overlapFix(1005), now: start), "No sharing even just outside the boundary")
precondition(!westResort.containsForBuddySharing(overlapFix(600, accuracy: 70), now: start), "No sharing from imprecise GPS")
precondition(!westResort.containsForBuddySharing(overlap, now: start.addingTimeInterval(31)), "No sharing from stale GPS")
print("Validated arrival-gated sharing, including boundary, accuracy and freshness")

// Explicit connection changes the session-area union without merging resort identities.
let links = [["test-west", "test-east"], ["test-east", "test-third"]]
precondition(Resort.connectedIDs(for: westResort.id, pairs: links) == Set(["test-west", "test-east", "test-third"]))
precondition(Resort.connectedIDs(for: "unrelated", pairs: links) == Set(["unrelated"]))
precondition(!westResort.shouldEndSession(at: eastOnly, members: [eastResort]), "Connected resort crossing must keep the recording")
precondition(westResort.containsForSession(eastOnly, members: [eastResort]), "Resume within the connected area")
precondition(westResort.containsForBuddySharing(eastOnly, now: start, members: [eastResort]), "Buddy sharing continues across linked resorts")
let outsideAll = overlapFix(2400)
precondition(westResort.shouldEndSession(at: outsideAll, members: [eastResort]), "Exit the union to finish the recording")
precondition(!westResort.containsForBuddySharing(outsideAll, now: start, members: [eastResort]), "Do not share outside the linked area")
precondition(!westResort.shouldEndSession(at: overlapFix(2400, accuracy: 70), members: [eastResort]), "Ignore weak GPS when outside connected areas")
precondition(!westResort.containsForBuddySharing(eastOnly, now: start.addingTimeInterval(31), members: [eastResort]), "Do not share stale GPS in a linked resort")
print("Validated connected union entry, exit, GPS tolerance, transitive links, resumption eligibility, and privacy")


private extension SkiFix {
    func at(_ second: Int) -> SkiFix {
        SkiFix(latitude: latitude, longitude: longitude, elevation: elevation, speed: speed,
               time: start.addingTimeInterval(Double(second)), accuracy: accuracy, verticalAccuracy: verticalAccuracy)
    }
}

// Fallback boundary is computed locally from public slope/lift geometry and is
// ready before a phone/Watch session starts; no terrain service or GPS upload.
let fallbackPoints = [[-200.0, -100.0], [400.0, -100.0], [400.0, 500.0], [-200.0, 500.0]]
let automatic = Resort.automaticFence(from: fallbackPoints, latitude: 40)!
precondition(automatic.ring.count >= 8 && automatic.ring.count % 2 == 0)
let fallbackEastScale: Double = 111_195.0 * cos(40.0 * Double.pi / 180.0)
let fallbackNorthScale: Double = 111_195.0
var localRing: [[Double]] = []
for i in stride(from: 0, to: automatic.ring.count, by: 2) {
    let x: Double = automatic.ring[i] * fallbackEastScale / 10_000.0
    let y: Double = automatic.ring[i + 1] * fallbackNorthScale / 10_000.0
    localRing.append([x, y])
}
precondition(localRing.map { $0[0] }.max()! >= 499.99)
precondition(localRing.map { $0[0] }.min()! <= -299.99)
precondition(localRing.map { $0[1] }.max()! >= 599.99)
precondition(localRing.map { $0[1] }.min()! <= -199.99)
precondition(localRing.allSatisfy { hypot($0[0], $0[1]) <= automatic.radius + 0.01 })
precondition(Resort.automaticFence(from: [[0,0],[1,1],[2,2]], latitude: 40) == nil)
precondition(Resort.automaticFence(from: [[0,0],[100_000,1],[2,2]], latitude: 40) == nil)
print("Verified automatic session-fence clearance, geographic scaling and invalid geometry rejection.")

#if SLOPEBUDDY_INTERNAL
let trapCatalog = try Data(contentsOf: URL(fileURLWithPath: "../resort-catalog.json"))
let bigSkyResults = Resort.trapDoorSearch("big sky", catalogData: trapCatalog)
precondition(bigSkyResults.contains { $0.name == "Big Sky Resort" }, "Trap Door must find Big Sky without a network")
precondition(Resort.trapDoorSearch("yellowstone club", catalogData: trapCatalog).contains { $0.name == "Yellowstone Club" })
precondition(Resort.trapDoorSearch("ober", catalogData: trapCatalog).contains { $0.name == "Ober Mountain" })
let crystals = Resort.trapDoorSearch("crystal mountain", catalogData: trapCatalog).filter { $0.name == "Crystal Mountain" }
precondition(Set(crystals.map(\.index)).count >= 2, "Keep same-name resorts distinct")
precondition(Resort.trapDoorSearch("zzznosuchresortzzz", catalogData: trapCatalog).isEmpty)
precondition(Resort.trapDoorSearch("", catalogData: trapCatalog).count == 40)
print("Verified native offline Trap Door search, duplicate names, no matches and initial suggestions.")
#endif
