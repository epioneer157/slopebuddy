import CoreLocation
import SwiftUI

@MainActor
final class Recorder: NSObject, ObservableObject, CLLocationManagerDelegate {
    @Published private(set) var session: SkiSession?
    @Published private(set) var history: [SkiSession] = []
    @Published private(set) var authorization: CLAuthorizationStatus = .notDetermined
    @Published private(set) var location: SkiFix?
    @Published private(set) var candidates: [Resort] = []
    @Published private(set) var resort: Resort?
    @Published private(set) var recordingStatus = ""
    @Published private(set) var paused = false

    private struct Store: Codable {
        var active: SkiSession?
        var history: [SkiSession]
        var paused: Bool?
    }

    private let manager = CLLocationManager()
    private lazy var sharingManager: CLLocationManager = {
        let manager = CLLocationManager()
        manager.delegate = self
        manager.desiredAccuracy = kCLLocationAccuracyBest
        return manager
    }()
    private var requestingSharingLocation = false
    private var sharingLocation = false
    private let storeURL = URL.applicationSupportDirectory.appending(path: "SkiSessions.json")
    private var lastDetection: Date = .distantPast
    private var locating = false
    private var watchReceiver: WatchReceiver?

    override init() {
        super.init()
        if let data = try? Data(contentsOf: storeURL), let stored = try? JSONDecoder().decode(Store.self, from: data) {
            session = stored.active
            history = stored.history
            resort = stored.active?.resort
            paused = stored.active != nil && stored.paused == true
        }
        manager.delegate = self
        manager.activityType = .fitness
        manager.desiredAccuracy = kCLLocationAccuracyBest
        manager.distanceFilter = 4
        manager.pausesLocationUpdatesAutomatically = false
        manager.showsBackgroundLocationIndicator = true
    }

    func receiveWatchRecordings() {
        guard watchReceiver == nil else { return }
        watchReceiver = WatchReceiver { [weak self] in self?.importWatchSession($0) ?? false }
    }

    private func importWatchSession(_ recording: SkiSession) -> Bool {
        guard let updated = WatchTransfer.inserting(recording, into: history) else { return true }
        do {
            try write(Store(active: session, history: updated, paused: paused))
            history = updated
            return true
        } catch {
            recordingStatus = "Could not import the Watch recording. It is still saved on your Watch."
            return false
        }
    }

    func start() {
        guard session == nil else { return }
        if authorization == .denied || authorization == .restricted {
            recordingStatus = "Allow location access in Settings to record a ski session."
            return
        }
        session = SkiSession()
        session?.resort = resort
        save()
        resume()
    }

    func resume() {
        guard session != nil, !paused || sharingLocation else { return }
        switch manager.authorizationStatus {
        case .authorizedAlways, .authorizedWhenInUse:
            manager.distanceFilter = paused ? kCLDistanceFilterNone : 4
            manager.allowsBackgroundLocationUpdates = true
            manager.startUpdatingLocation()
            recordingStatus = "Waiting for a GPS fix…"
        case .notDetermined:
            manager.requestWhenInUseAuthorization()
        default:
            recordingStatus = "Allow location access in Settings to record a ski session."
        }
    }

    func locate() {
        locating = true
        if manager.authorizationStatus == .notDetermined { manager.requestWhenInUseAuthorization() }
        else if manager.authorizationStatus == .authorizedWhenInUse || manager.authorizationStatus == .authorizedAlways {
            manager.requestLocation()
        } else {
            locating = false
            recordingStatus = "Allow location access in Settings to identify the resort."
        }
    }

    func setBuddySharing(_ enabled: Bool) {
        guard sharingLocation != enabled else { return }
        sharingLocation = enabled
        if paused {
            if enabled { resume() }
            else { stopLocationUpdates() }
        }
    }

    func requestSharingLocation() {
        guard !requestingSharingLocation, session != nil, sharingLocation,
              authorization == .authorizedAlways || authorization == .authorizedWhenInUse else { return }
        // The recording manager filters by distance. Get a fresh fix while stopped
        // without changing which samples feed downhill run detection.
        requestingSharingLocation = true
        sharingManager.requestLocation()
    }

    func choose(_ resort: Resort) {
        self.resort = resort
        candidates = []
        session?.resort = resort
        if session != nil { save() }
    }

    func togglePause() {
        guard session != nil else { return }
        paused.toggle()
        if paused {
            session?.pauseTracking()
            if !sharingLocation { stopLocationUpdates() }
        }
        resume()
        save()
    }

    private func stopLocationUpdates() {
        manager.stopUpdatingLocation()
        manager.allowsBackgroundLocationUpdates = false
    }

    func end() {
        guard var finished = session else { return }
        stopLocationUpdates()
        finished.finishRun()
        finished.endedAt = .now
        history.insert(finished, at: 0)
        session = nil
        paused = false
        recordingStatus = ""
        save()
    }

    private func save() {
        do {
            try write(Store(active: session, history: history, paused: paused))
        } catch {
            recordingStatus = "Could not save the current recording."
        }
    }

    private func write(_ store: Store) throws {
        try FileManager.default.createDirectory(at: storeURL.deletingLastPathComponent(), withIntermediateDirectories: true)
        try JSONEncoder().encode(store).write(to: storeURL, options: [.atomic, .completeFileProtectionUntilFirstUserAuthentication])
    }

    func locationManagerDidChangeAuthorization(_ manager: CLLocationManager) {
        guard manager === self.manager else { return }
        authorization = manager.authorizationStatus
        if session != nil { resume() }
        else if locating, authorization != .notDetermined { locate() }
        else if authorization == .authorizedWhenInUse || authorization == .authorizedAlways { locate() }
    }

    func locationManager(_ manager: CLLocationManager, didUpdateLocations locations: [CLLocation]) {
        if manager !== self.manager {
            requestingSharingLocation = false
            guard session != nil, sharingLocation,
                  let fix = locations.compactMap(skiFix).max(by: { $0.time < $1.time }),
                  fix.accuracy <= 45, abs(fix.time.timeIntervalSinceNow) < 30,
                  fix.time >= (location?.time ?? .distantPast) else { return }
            location = fix
            return
        }
        for item in locations.sorted(by: { $0.timestamp < $1.timestamp }) {
            guard let fix = skiFix(item) else { continue }
            if fix.time >= (location?.time ?? .distantPast) { location = fix }
            if session != nil, !paused { session?.record(fix) }
            if (locating || resort == nil && fix.time.timeIntervalSince(lastDetection) >= 20) {
                lastDetection = fix.time
                candidates = Resort.nearby(fix)
                if candidates.count == 1, let match = candidates.first { choose(match) }
                if session == nil, candidates.isEmpty { recordingStatus = "No ski resort matched this location." }
                locating = false
            }
        }
        if !paused, let fix = session?.lastFix {
            recordingStatus = fix.time.formatted(date: .omitted, time: .standard)
            save()
        }
    }

    private func skiFix(_ item: CLLocation) -> SkiFix? {
        guard CLLocationCoordinate2DIsValid(item.coordinate), item.horizontalAccuracy > 0,
              item.horizontalAccuracy <= 90, abs(item.timestamp.timeIntervalSinceNow) < 90 else { return nil }
        return SkiFix(latitude: item.coordinate.latitude, longitude: item.coordinate.longitude,
            elevation: item.altitude, speed: max(0, item.speed), time: item.timestamp,
            accuracy: item.horizontalAccuracy, verticalAccuracy: item.verticalAccuracy)
    }

    func locationManager(_ manager: CLLocationManager, didFailWithError error: any Error) {
        if manager !== self.manager {
            requestingSharingLocation = false
            return
        }
        locating = false
        recordingStatus = "Waiting for a usable location…"
    }
}
