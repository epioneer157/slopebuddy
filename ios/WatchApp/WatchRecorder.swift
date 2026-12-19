import CoreLocation
import SwiftUI
import WidgetKit

@MainActor
final class WatchRecorder: NSObject, ObservableObject, @preconcurrency CLLocationManagerDelegate {
    @Published private(set) var session: SkiSession?
    @Published private(set) var recording = false
    @Published private(set) var status = ""
    @Published var resortRequired = false
    @Published private(set) var latest = ComplicationSnapshot.load()

    let outbox = WatchOutbox()

    private let manager = CLLocationManager()
    private let activeFile = URL.applicationSupportDirectory.appending(path: "ActiveWatchSkiDay.json")
    private var awaitingPermission = false
    private var nextCheckpoint = Date.distantPast
    private var checkingResort = false
    private var resortDeparture = ResortDepartureGrace()
    private var nextComplicationUpdate = Date.distantPast

    override init() {
        super.init()
        if let data = try? Data(contentsOf: activeFile) {
            if let saved = try? JSONDecoder().decode(SkiSession.self, from: data),
               saved.endedAt == nil, !outbox.contains(saved.id) {
                var paused = saved
                paused.pauseRecording(at: saved.lastFix?.time ?? saved.startedAt)
                session = paused
            }
        }
        manager.delegate = self
        manager.activityType = .fitness
        manager.distanceFilter = 4
        manager.desiredAccuracy = kCLLocationAccuracyBest
        outbox.activeSince = session?.startedAt
        if let session {
            refreshComplication(session, isRecording: false, force: true)
            status = "Resume your saved ski day."
        } else { refreshMapLibrary() }
    }

    private func refreshMapLibrary() {
        guard session == nil, !checkingResort else { return }
        Task { @MainActor [weak self] in
            let data = await Resort.downloadLibrary()
            guard let self, self.session == nil, !self.checkingResort, let data else { return }
            Resort.installLibrary(data)
        }
    }

    func startOrResume() {
        guard !recording, !checkingResort else { return }
        switch manager.authorizationStatus {
        case .notDetermined:
            awaitingPermission = true
            manager.requestWhenInUseAuthorization()
        case .authorizedWhenInUse, .authorizedAlways:
            guard manager.accuracyAuthorization == .fullAccuracy else {
                status = "Turn on Precise Location in Settings to record ski runs."
                return
            }
            checkingResort = true
            status = "Checking your ski resort…"
            manager.requestLocation()
        default:
            status = "Allow precise location in Settings to record a ski day."
        }
    }

    private func begin(at resort: Resort) {
        var current = session ?? SkiSession()
        if session != nil { current.resumeRecording() }
        current.resort = resort
        do { try saveActive(current) }
        catch {
            status = "Could not save the ski day. Try again."
            return
        }
        resortDeparture.reset()
        session = current
        outbox.activeSince = current.startedAt
        recording = true
        status = "Waiting for GPS…"
        manager.allowsBackgroundLocationUpdates = true
        manager.startUpdatingLocation()
        refreshComplication(current, isRecording: true, force: true)
    }

    func finish() {
        guard var current = session else { return }
        let now = Date.now
        current.pauseRecording(at: now)
        current.finishRun()
        current.endedAt = now
        do { try outbox.save(current) }
        catch {
            status = "Could not save this ski day. Tap End Ski Day to retry."
            return
        }
        manager.stopUpdatingLocation()
        manager.allowsBackgroundLocationUpdates = false
        recording = false
        session = nil
        outbox.activeSince = nil
        if FileManager.default.fileExists(atPath: activeFile.path) {
            do { try FileManager.default.removeItem(at: activeFile) }
            catch {
                // Mark the checkpoint as finalized if it could not be removed.
                try? saveActive(current)
            }
        }
        refreshComplication(current, isRecording: false, force: true)
        status = "Ski day saved."
        refreshMapLibrary()
    }

    private func saveActive(_ session: SkiSession) throws {
        try FileManager.default.createDirectory(at: activeFile.deletingLastPathComponent(), withIntermediateDirectories: true)
        try JSONEncoder().encode(session).write(to: activeFile, options: .atomic)
    }

    private func refreshComplication(_ session: SkiSession, isRecording: Bool, force: Bool = false) {
        let snapshot = ComplicationSnapshot(isRecording: isRecording, runs: session.visibleRuns.count,
                                            topSpeed: session.bestSpeed * 2.23694, vertical: session.vertical * 3.28084)
        guard force || (snapshot != latest && Date.now >= nextComplicationUpdate) else { return }
        latest = snapshot
        snapshot.store()
        WidgetCenter.shared.reloadTimelines(ofKind: ComplicationSnapshot.statsKind)
        nextComplicationUpdate = .now.addingTimeInterval(180)
    }

    func locationManagerDidChangeAuthorization(_ manager: CLLocationManager) {
        guard manager.authorizationStatus != .notDetermined else { return }
        if awaitingPermission {
            awaitingPermission = false
            startOrResume()
        } else if recording && (manager.authorizationStatus == .denied || manager.authorizationStatus == .restricted) {
            resortDeparture.reset()
            manager.stopUpdatingLocation()
            recording = false
            session?.pauseRecording()
            status = "Location access ended. Allow location to resume."
            if let session {
                try? saveActive(session)
                refreshComplication(session, isRecording: false, force: true)
            }
        }
    }

    func locationManager(_ manager: CLLocationManager, didUpdateLocations locations: [CLLocation]) {
        let fixes = locations.compactMap { item -> SkiFix? in
            guard CLLocationCoordinate2DIsValid(item.coordinate), item.horizontalAccuracy > 0,
                  abs(item.timestamp.timeIntervalSinceNow) < 90 else { return nil }
            return SkiFix(latitude: item.coordinate.latitude, longitude: item.coordinate.longitude,
                          elevation: item.altitude, speed: max(0, item.speed), time: item.timestamp,
                          accuracy: item.horizontalAccuracy, verticalAccuracy: item.verticalAccuracy)
        }.sorted { $0.time < $1.time }
        if checkingResort {
            checkingResort = false
            guard let fix = fixes.last,
                  let resort = Resort.resortForRecording(at: fix, preferred: session?.resort) else {
                resortRequired = true
                status = ""
                return
            }
            begin(at: resort)
        }
        guard recording, var current = session else { return }
        let lastFix = current.lastFix
        for fix in fixes {
            if let resort = current.resort {
                if resortDeparture.observe(fix, resort: resort) {
                    session = current
                    finish()
                    if !recording { status = "Session ended after leaving the resort." }
                    return
                }
                // Do not let suspect outside fixes contaminate ride statistics.
                if resort.shouldEndSession(at: fix) { continue }
            }
            current.record(fix)
        }
        guard current.lastFix != lastFix else { return }
        let runsChanged = current.runs.count != session?.runs.count
        session = current
        status = "GPS active"
        if runsChanged || Date.now >= nextCheckpoint {
            do {
                try saveActive(current)
                nextCheckpoint = .now.addingTimeInterval(10)
            } catch { status = "Could not save recent GPS points." }
        }
        refreshComplication(current, isRecording: true)
    }

    func locationManager(_ manager: CLLocationManager, didFailWithError error: Error) {
        if checkingResort {
            checkingResort = false
            resortRequired = true
            status = ""
        } else if recording {
            resortDeparture.reset()
            status = "Waiting for a usable GPS fix…"
        }
    }
}
