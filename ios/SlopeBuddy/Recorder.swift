import Security
import CoreLocation
import SwiftUI

@MainActor
final class Recorder: NSObject, ObservableObject, @preconcurrency CLLocationManagerDelegate {
    @Published private(set) var session: SkiSession?
    @Published private(set) var history: [SkiSession] = []
    @Published private(set) var authorization: CLAuthorizationStatus = .notDetermined
    @Published private(set) var location: SkiFix?
    @Published private(set) var candidates: [Resort] = []
    @Published private(set) var resort: Resort?
    @Published private(set) var recordingStatus = ""
    @Published private(set) var paused = false
    @Published private(set) var marshallPin: Resort?
    @Published private(set) var marshallWatching = false
    @Published private(set) var marshallDetected = false
    @Published private(set) var marshallStatus = ""
    @Published private(set) var marshallAlignment = MarshallAlignment()
    enum MarshallLandmark { case entrance, house }

    struct MarshallAlignment: Codable {
        var entrance: SkiFix?
        var house: SkiFix?
    }

    private static let marshallAlignmentKey = "slopebuddy.marshall-hill.alignment"
    private var captureMarshallLandmark: (point: MarshallLandmark, requestedAt: Date)?
    var onMarshallAlignmentResult: ((String) -> Void)?
    @Published private(set) var historyStatus = ""
    private var deletedSessionIDs: Set<UUID> = []
    private static let marshallPinKey = "slopebuddy.marshall-hill.pin"
    // Only the internal build carries the driveway illustration. Never ship a pin.
    var marshallEnabled: Bool {
        Bundle.main.url(forResource: "marshall-hills-map", withExtension: "webp", subdirectory: "Web") != nil
    }

    private struct PrivateResort: Codable {
        let pin: Resort
        let alignment: MarshallAlignment
    }

    private var privateResortQuery: [String: Any] {
        [kSecClass as String: kSecClassGenericPassword,
         kSecAttrService as String: "com.epioneer.slopebuddy.internal" + PreviewIsolation.suffix,
         kSecAttrAccount as String: "private-resort-v1",
         kSecAttrSynchronizable as String: true]
    }

    private func storePrivateResort(_ value: PrivateResort, migrate: Bool = false) -> Bool {
        guard marshallEnabled, let data = try? JSONEncoder().encode(value) else { return false }
        let query = privateResortQuery
        var item = query
        item[kSecValueData as String] = data
        item[kSecAttrAccessible as String] = kSecAttrAccessibleWhenUnlocked
        var result = SecItemAdd(item as CFDictionary, nil)
        if result == errSecDuplicateItem && !migrate {
            result = SecItemUpdate(query as CFDictionary, [kSecValueData as String: data] as CFDictionary)
        }
        guard result == errSecSuccess else { return false }
        marshallPin = value.pin
        marshallAlignment = value.alignment
        PreviewIsolation.defaults.removeObject(forKey: Self.marshallPinKey)
        PreviewIsolation.defaults.removeObject(forKey: Self.marshallAlignmentKey)
        return true
    }

    func refreshPrivateResort() {
        guard marshallEnabled, captureMarshallLandmark == nil else { return }
        var query = privateResortQuery
        query[kSecReturnData as String] = true
        var item: CFTypeRef?
        let status = SecItemCopyMatching(query as CFDictionary, &item)
        if status == errSecSuccess, let data = item as? Data,
           let value = try? JSONDecoder().decode(PrivateResort.self, from: data),
           value.pin.key == "marshall-hill",
           CLLocationCoordinate2DIsValid(.init(latitude: value.pin.latitude, longitude: value.pin.longitude)) {
            if marshallPin != value.pin { marshallPin = value.pin }
            if marshallAlignment.entrance != value.alignment.entrance || marshallAlignment.house != value.alignment.house {
                marshallAlignment = value.alignment
            }
            PreviewIsolation.defaults.removeObject(forKey: Self.marshallPinKey)
            PreviewIsolation.defaults.removeObject(forKey: Self.marshallAlignmentKey)
        } else if status == errSecItemNotFound {
            #if SLOPEBUDDY_PLUS_PREVIEW
            var original = privateResortQuery
            original[kSecAttrService as String] = "com.epioneer.slopebuddy.internal"
            original[kSecReturnData as String] = true
            var legacy: CFTypeRef?
            if SecItemCopyMatching(original as CFDictionary, &legacy) == errSecSuccess,
               let data = legacy as? Data, let value = try? JSONDecoder().decode(PrivateResort.self, from: data),
               value.pin.key == "marshall-hill", storePrivateResort(value, migrate: true) { return }
            #endif
            marshallPin = nil
            marshallAlignment = MarshallAlignment()
            // Migrate a pin explicitly saved by this user. Never infer it from GPS history.
            if let data = PreviewIsolation.defaults.data(forKey: Self.marshallPinKey),
               let saved = try? JSONDecoder().decode(Resort.self, from: data),
               saved.key == "marshall-hill" {
                let pin = Self.marshallHills(latitude: saved.latitude, longitude: saved.longitude)
                _ = storePrivateResort(PrivateResort(pin: pin, alignment: legacyAlignment(for: pin)), migrate: true)
            }
        }
    }

    private func legacyAlignment(for pin: Resort) -> MarshallAlignment {
        guard let data = PreviewIsolation.defaults.data(forKey: Self.marshallAlignmentKey),
              let alignment = try? JSONDecoder().decode(MarshallAlignment.self, from: data),
              [alignment.entrance, alignment.house].compactMap({ $0 }).allSatisfy({ pin.containsMarshallLocation($0) })
        else { return MarshallAlignment() }
        return alignment
    }

    private lazy var marshallManager: CLLocationManager = {
        let manager = CLLocationManager()
        manager.delegate = self
        manager.desiredAccuracy = kCLLocationAccuracyBest
        manager.distanceFilter = 5
        return manager
    }()

    private var pinningCurrentLocation = false
    private var recordingDeparture = ResortDepartureGrace()
    private var invitePresence = ResortInvitePresence()

    #if SLOPEBUDDY_INTERNAL
    @Published private(set) var virtualResort: Resort?
    private var virtualFix: SkiFix?
    var virtualLocation: SkiFix? {
        guard let fix = virtualFix else { return nil }
        return SkiFix(latitude: fix.latitude, longitude: fix.longitude, elevation: 0, speed: 0,
                      time: .now, accuracy: fix.accuracy, verticalAccuracy: fix.verticalAccuracy)
    }
    func enterVirtualResort(index: Int) -> Bool {
        guard session == nil, !sharingLocation, let (match, fix) = Resort.virtualEntry(at: index) else { return false }
        stopLocationUpdates()
        virtualFix = fix
        virtualResort = match
        candidates = []
        locating = false
        recordingStatus = "Virtual resort · test mode"
        return true
    }
    func exitVirtualResort() {
        guard virtualResort != nil else { return }
        end()
        virtualFix = nil
        virtualResort = nil
        recordingStatus = ""
        refreshResortIfAuthorized()
    }
    #endif

    var isVirtualResort: Bool {
        #if SLOPEBUDDY_INTERNAL
        return virtualResort != nil
        #else
        return false
        #endif
    }

    var startResort: Resort? {
        #if SLOPEBUDDY_INTERNAL
        if let virtualResort { return virtualResort }
        #endif
        guard let fix = location, abs(fix.time.timeIntervalSinceNow) < 90 else { return nil }
        return verifiedStartResort(for: fix)
    }

    private func verifiedStartResort(for fix: SkiFix) -> Resort? {
        if let pin = marshallPin, isNearMarshall(fix, pin: pin) { return pin }
        if let active = session?.resort, active.containsForSession(fix) { return active }
        if let resort, resort.key != "marshall-hill", resort.containsForStart(fix) { return resort }
        let verified = Resort.nearby(fix).filter { $0.containsForStart(fix) }
        return verified.count == 1 ? verified.first : nil
    }

    var inviteResort: Resort? {
        guard !isVirtualResort, authorization == .authorizedAlways || authorization == .authorizedWhenInUse else { return nil }
        return invitePresence.resort()
    }

    var displayedResort: Resort? { session?.resort ?? inviteResort ?? startResort }

    private func updateInvitePresence(_ fix: SkiFix) {
        invitePresence.observe(fix, candidate: verifiedStartResort(for: fix))
    }

    var continuableSession: SkiSession? {
        guard !isVirtualResort, let last = history.first, let endedAt = last.endedAt,
              let startResort, Resort.sameSessionArea(last.resort?.id, startResort.id) else { return nil }
        var calendar = Calendar(identifier: .gregorian)
        calendar.timeZone = TimeZone(identifier: "America/New_York") ?? .current
        return calendar.isDate(endedAt, inSameDayAs: .now) ? last : nil
    }

    private struct Store: Codable {
        var active: SkiSession?
        var history: [SkiSession]
        var paused: Bool?
        var deletedSessionIDs: Set<UUID>?
    }

    private let manager = CLLocationManager()
    private lazy var resortFixManager: CLLocationManager = {
        let manager = CLLocationManager()
        manager.delegate = self
        manager.desiredAccuracy = kCLLocationAccuracyBest
        return manager
    }()
    private var requestingResortFix = false
    private var sharingLocation = false
    private let storeURL = PreviewIsolation.file("SkiSessions.json")
    private var lastDetection: Date = .distantPast
    private var locating = false

    override init() {
        super.init()
        #if SLOPEBUDDY_PLUS_PREVIEW
        // Seed completed sessions for testing, without importing any active production room.
        if !FileManager.default.fileExists(atPath: storeURL.path),
           let data = try? Data(contentsOf: URL.applicationSupportDirectory.appending(path: "SkiSessions.json")),
           let original = try? JSONDecoder().decode(Store.self, from: data) {
            var history = original.history
            for index in history.indices { history[index].buddySession = nil }
            try? write(Store(active: nil, history: history, paused: false, deletedSessionIDs: original.deletedSessionIDs))
        }
        #endif
        if let data = try? Data(contentsOf: storeURL), let stored = try? JSONDecoder().decode(Store.self, from: data) {
            session = stored.active
            history = stored.history
            deletedSessionIDs = stored.deletedSessionIDs ?? []
            resort = stored.active?.resort
            paused = stored.active != nil && (stored.paused == true || stored.active?.recordingPaused == true)
            if paused, let restored = session, !restored.recordingPaused {
                // Legacy builds stored only a pause flag, not the instant of pause.
                session?.pauseRecording(at: restored.lastFix?.time ?? restored.startedAt)
            } else if !paused {
                session?.resumeRecording()
            }
        }
        refreshPrivateResort()
        manager.delegate = self
        manager.activityType = .fitness
        manager.desiredAccuracy = kCLLocationAccuracyBest
        manager.distanceFilter = 4
        manager.pausesLocationUpdatesAutomatically = false
        manager.showsBackgroundLocationIndicator = true
    }

    func deleteSession(_ id: UUID) {
        guard session?.id != id, history.contains(where: { $0.id == id }) else { return }
        let remaining = history.filter { $0.id != id }
        let excluded = deletedSessionIDs.union([id])
        do {
            try write(Store(active: session, history: remaining, paused: paused, deletedSessionIDs: excluded))
            deletedSessionIDs = excluded
            history = remaining
            historyStatus = "Session deleted."
        } catch {
            historyStatus = "Could not delete the session. The recording is still saved."
        }
    }

    @discardableResult
    func start(resuming id: UUID? = nil) -> Bool {
        guard session == nil else { return false }
        #if SLOPEBUDDY_INTERNAL
        if let virtualResort {
            guard id == nil else { return false }
            var test = SkiSession()
            test.resort = virtualResort
            session = test
            paused = false
            recordingStatus = "Virtual session · not recorded"
            return true
        }
        #endif
        if authorization == .denied || authorization == .restricted {
            recordingStatus = "Allow location access in Settings to record a ski session."
            return false
        }
        guard let startResort else { return false }
        if let id {
            guard var saved = continuableSession, saved.id == id else {
                recordingStatus = "That session is no longer available to continue."
                return false
            }
            saved.resumeRecording()
            session = saved
        } else {
            session = SkiSession()
            session?.resort = startResort
        }
        recordingDeparture.reset()
        if let match = session?.resort { resort = match }
        candidates = []
        locating = false
        save()
        resume()
        return true
    }

    func attachBuddySession(_ id: UUID) {
        guard !isVirtualResort, session != nil else { return }
        session?.buddySession = id
        save()
    }

    func observeBuddies(skiing: Set<String>?, new: Set<String>) {
        guard PreviewIsolation.enabled, !isVirtualResort, session?.resort?.key != "marshall-hill", session != nil else { return }
        if session?.observeBuddies(skiing: skiing, new: new) == true { save() }
    }

    func canShareLocation(_ fix: SkiFix, resortID: String) -> Bool {
        guard !isVirtualResort else { return false }
        let match = [session?.resort, resort, marshallPin].compactMap { $0 }
            .first(where: { $0.id == resortID }) ?? Resort.byID(resortID)
        guard let match else { return false }
        return match.containsForBuddySharing(fix)
    }

    // Return true for suspect outside points, so they never enter recorded runs.
    private func checkBoundary(_ fix: SkiFix) -> Bool {
        guard let resort = session?.resort else { return false }
        let outside = resort.shouldEndSession(at: fix)
        if recordingDeparture.observe(fix, resort: resort) {
            end()
            recordingStatus = "Session ended after leaving the resort."
        }
        return outside
    }

    func useCurrentLocationForMarshall() {
        guard session == nil, marshallPin == nil, marshallEnabled else { return }
        if let fix = location, abs(fix.time.timeIntervalSinceNow) < 30, fix.accuracy <= 45 {
            saveMarshallPin(latitude: fix.latitude, longitude: fix.longitude)
            return
        }
        pinningCurrentLocation = true
        marshallStatus = "Getting your current location…"
        locate()
        if !locating {
            pinningCurrentLocation = false
            marshallStatus = recordingStatus
        }
    }

    func setMarshallLandmark(_ point: MarshallLandmark) {
        guard session == nil, captureMarshallLandmark == nil, let pin = marshallPin else {
            onMarshallAlignmentResult?("A resort pin is required and alignment is only available between sessions.")
            return
        }
        if let fix = location, abs(fix.time.timeIntervalSinceNow) < 4,
           fix.accuracy <= 15, isNearMarshall(fix, pin: pin) {
            saveMarshallLandmark(point, fix: fix)
            return
        }
        captureMarshallLandmark = (point, .now)
        locate()
    }

    private func saveMarshallLandmark(_ point: MarshallLandmark, fix: SkiFix) {
        guard session == nil, let pin = marshallPin, isNearMarshall(fix, pin: pin), fix.accuracy <= 15 else {
            onMarshallAlignmentResult?("Stand outside at the selected driveway landmark and try again with a clearer GPS signal.")
            return
        }
        var next = marshallAlignment
        switch point {
        case .entrance: next.entrance = fix
        case .house: next.house = fix
        }
        if let entrance = next.entrance, let house = next.house,
           entrance.distance(to: house) < max(8, entrance.accuracy + house.accuracy) {
            onMarshallAlignmentResult?("The points are too close for this GPS reading. Stand at the other end of the driveway and try again.")
            return
        }
        guard storePrivateResort(PrivateResort(pin: pin, alignment: next)) else {
            onMarshallAlignmentResult?("Could not save the driveway points to Keychain. Unlock your device and retry.")
            return
        }
        let complete = next.entrance != nil && next.house != nil
        onMarshallAlignmentResult?(complete ? "GPS is aligned to the driveway map." : "Saved. Capture the other end of the driveway to finish alignment.")
    }

    private static func marshallHills(latitude: Double, longitude: Double) -> Resort {
        Resort(name: "Marshall Hills", latitude: latitude, longitude: longitude, radius: 250, key: "marshall-hill")
    }

    private func isNearMarshall(_ fix: SkiFix, pin: Resort) -> Bool {
        pin.containsMarshallLocation(fix)
    }

    func saveMarshallPin(latitude: Double, longitude: Double) {
        guard marshallPin == nil, marshallEnabled else { return }
        guard CLLocationCoordinate2DIsValid(.init(latitude: latitude, longitude: longitude)) else {
            marshallStatus = "Enter valid latitude and longitude coordinates."
            return
        }
        let pin = Self.marshallHills(latitude: latitude, longitude: longitude)
        guard storePrivateResort(PrivateResort(pin: pin, alignment: legacyAlignment(for: pin)), migrate: true) else {
            refreshPrivateResort()
            if marshallPin == nil { marshallStatus = "Could not save the pin to Keychain. Unlock your device and retry." }
            return
        }
        marshallDetected = false
        marshallStatus = "Marshall Hills saved to Keychain."
    }

    func toggleMarshallTest() {
        if marshallWatching {
            marshallManager.stopUpdatingLocation()
            marshallWatching = false
            marshallDetected = false
            marshallStatus = "GPS test stopped."
            if session == nil, resort?.key == "marshall-hill" { resort = nil }
            return
        }
        guard marshallPin != nil else { return }
        marshallWatching = true
        marshallDetected = false
        updateMarshallAuthorization()
    }

    private func updateMarshallAuthorization() {
        guard marshallWatching else { return }
        switch marshallManager.authorizationStatus {
        case .authorizedAlways, .authorizedWhenInUse:
            marshallStatus = "Waiting for a GPS fix near Marshall Hills…"
            marshallManager.startUpdatingLocation()
        case .notDetermined:
            marshallManager.requestWhenInUseAuthorization()
        default:
            marshallWatching = false
            marshallStatus = "Allow SlopeBuddy to use Location in Settings."
        }
    }

    private func updateMarshallLocation(_ location: CLLocation) {
        guard marshallWatching, let pin = marshallPin, let fix = skiFix(location),
              abs(fix.time.timeIntervalSinceNow) <= 20 else { return }
        guard fix.accuracy <= 65 else {
            marshallStatus = "Waiting for a more accurate GPS fix…"
            return
        }
        let distance = location.distance(from: CLLocation(latitude: pin.latitude, longitude: pin.longitude))
        let detected = distance <= pin.radius + (marshallDetected ? 40 : 0)
        if marshallDetected != detected {
            marshallDetected = detected
            if detected, session != nil, session?.resort == nil { choose(pin) }
        }
        let status = detected ? "Marshall Hills detected" :
            "Marshall Hills not detected · \(Int(distance.rounded())) m away"
        if marshallStatus != status { marshallStatus = status }
    }

    func resume() {
        guard !isVirtualResort, session != nil || sharingLocation else { return }
        switch manager.authorizationStatus {
        case .authorizedAlways, .authorizedWhenInUse:
            manager.distanceFilter = paused ? kCLDistanceFilterNone : 4
            manager.allowsBackgroundLocationUpdates = true
            manager.startUpdatingLocation()
            if session != nil { recordingStatus = paused ? "Paused" : "Waiting for a GPS fix…" }
        case .notDetermined:
            manager.requestWhenInUseAuthorization()
        default:
            if session != nil, !paused {
                session?.pauseRecording()
                paused = true
                save()
            }
            recordingStatus = "Allow location access in Settings to record a ski session."
        }
    }

    private var lastLibraryCheck = Date.distantPast
    private var libraryRefreshRunning = false
    func refreshMapLibrary() {
        guard !isVirtualResort, session == nil, !sharingLocation, !libraryRefreshRunning,
              Date.now.timeIntervalSince(lastLibraryCheck) >= 300 else { return }
        lastLibraryCheck = .now
        libraryRefreshRunning = true
        Task { @MainActor [weak self] in
            let data = await Resort.downloadLibrary()
            guard let self else { return }
            defer { self.libraryRefreshRunning = false }
            guard self.session == nil, !self.sharingLocation, let data,
                  Resort.installLibrary(data) else { return }
            if let fix = self.location {
                self.candidates = Resort.nearby(fix)
                if self.resort?.key != "marshall-hill" {
                    self.resort = self.candidates.first(where: { $0.containsForStart(fix) })
                }
            }
            self.objectWillChange.send()
        }
    }

    func refreshResortIfAuthorized() {
        refreshMapLibrary()
        guard !isVirtualResort else { return }
        guard manager.authorizationStatus == .authorizedAlways || manager.authorizationStatus == .authorizedWhenInUse else { return }
        if session != nil || sharingLocation {
            requestResortFix()
        } else if !locating {
            locate()
        }
    }

    func locate() {
        guard !isVirtualResort else { return }
        // Refresh location without running resort selection during an active day.
        if session?.resort != nil {
            locating = false
            candidates = []
            requestResortFix()
            return
        }
        locating = true
        if manager.authorizationStatus == .notDetermined { manager.requestWhenInUseAuthorization() }
        else if manager.authorizationStatus == .authorizedWhenInUse || manager.authorizationStatus == .authorizedAlways {
            manager.requestLocation()
        } else {
            locating = false
            recordingStatus = "Allow location access in Settings to identify the resort."
            if captureMarshallLandmark != nil {
                captureMarshallLandmark = nil
                onMarshallAlignmentResult?("Allow location in Settings to align the map.")
            }
        }
    }

    func setBuddySharing(_ enabled: Bool) {
        guard !isVirtualResort || !enabled else { return }
        guard sharingLocation != enabled else { return }
        sharingLocation = enabled
        if enabled { resume() }
        else if session == nil { stopLocationUpdates() }
    }

    func requestResortFix() {
        guard !isVirtualResort, !requestingResortFix, session != nil || sharingLocation,
              authorization == .authorizedAlways || authorization == .authorizedWhenInUse else { return }
        // Refresh resort presence while stationary without feeding this fix into run detection.
        requestingResortFix = true
        resortFixManager.requestLocation()
    }

    func choose(_ resort: Resort) {
        guard !isVirtualResort else { return }
        if let active = session?.resort {
            // A map choice or a new detection can never transfer an active session.
            self.resort = active
            candidates = []
            return
        }
        self.resort = resort
        candidates = []
        session?.resort = resort
        if let fix = location, abs(fix.time.timeIntervalSinceNow) < 90 { updateInvitePresence(fix) }
        if session != nil { save() }
    }

    func setPaused(_ value: Bool) {
        guard session != nil, paused != value else { return }
        let now = Date.now
        paused = value
        if paused {
            session?.pauseRecording(at: now)
            recordingStatus = "Paused"
            // Location remains available for boundary enforcement and independent
            // buddy sharing, but no fixes enter the ski recorder.
        } else {
            session?.resumeRecording(at: now)
        }
        resume()
        save()
    }

    private func stopLocationUpdates() {
        manager.stopUpdatingLocation()
        manager.allowsBackgroundLocationUpdates = false
    }

    func end() {
        #if SLOPEBUDDY_INTERNAL
        if isVirtualResort {
            session = nil
            paused = false
            recordingStatus = "Virtual resort · test mode"
            return
        }
        #endif
        guard var finished = session else { return }
        recordingDeparture.reset()
        stopLocationUpdates()
        let now = Date.now
        finished.pauseRecording(at: now)
        finished.finishRun()
        finished.endedAt = now
        history.removeAll { $0.id == finished.id }
        history.insert(finished, at: 0)
        session = nil
        paused = false
        recordingStatus = ""
        if sharingLocation { resume() }
        save()
    }

    private func save() {
        guard !isVirtualResort else { return }
        do {
            try write(Store(active: session, history: history, paused: paused, deletedSessionIDs: deletedSessionIDs))
        } catch {
            recordingStatus = "Could not save the current recording."
        }
    }

    private func write(_ store: Store) throws {
        try FileManager.default.createDirectory(at: storeURL.deletingLastPathComponent(), withIntermediateDirectories: true)
        var persisted = store
        if isVirtualResort { persisted.active = nil; persisted.paused = false }
        try JSONEncoder().encode(persisted).write(to: storeURL, options: [.atomic, .completeFileProtectionUntilFirstUserAuthentication])
    }

    func locationManagerDidChangeAuthorization(_ manager: CLLocationManager) {
        if manager !== self.manager {
            if marshallWatching, manager === marshallManager { updateMarshallAuthorization() }
            return
        }
        authorization = manager.authorizationStatus
        if authorization == .denied || authorization == .restricted {
            invitePresence.reset()
            recordingDeparture.reset()
            location = nil
        }
        if session != nil || sharingLocation { resume() }
        else if locating, authorization != .notDetermined { locate() }
        else if authorization == .authorizedWhenInUse || authorization == .authorizedAlways { locate() }
    }

    func locationManager(_ manager: CLLocationManager, didUpdateLocations locations: [CLLocation]) {
        guard !isVirtualResort else { return }
        if marshallWatching, manager !== self.manager, manager === marshallManager {
            if let newest = locations.max(by: { $0.timestamp < $1.timestamp }) { updateMarshallLocation(newest) }
            return
        }
        if manager !== self.manager {
            requestingResortFix = false
            guard session != nil || sharingLocation,
                  let fix = locations.compactMap(skiFix).max(by: { $0.time < $1.time }),
                  abs(fix.time.timeIntervalSinceNow) < 30,
                  fix.time >= (location?.time ?? .distantPast) else { return }
            _ = checkBoundary(fix)
            location = fix
            updateInvitePresence(fix)
            return
        }
        if let capture = captureMarshallLandmark {
            captureMarshallLandmark = nil
            if let fix = locations.compactMap(skiFix).max(by: { $0.time < $1.time }),
               fix.time >= capture.requestedAt.addingTimeInterval(-4) {
                saveMarshallLandmark(capture.point, fix: fix)
            } else {
                onMarshallAlignmentResult?("Could not get a fresh position. Try again outdoors.")
            }
        }
        for item in locations.sorted(by: { $0.timestamp < $1.timestamp }) {
            guard let fix = skiFix(item) else { continue }
            let newest = fix.time >= (location?.time ?? .distantPast)
            let suspectOutside = newest ? checkBoundary(fix) : (session?.resort?.shouldEndSession(at: fix) ?? false)
            if newest {
                location = fix
                if pinningCurrentLocation {
                    pinningCurrentLocation = false
                    if fix.accuracy <= 65 {
                        saveMarshallPin(latitude: fix.latitude, longitude: fix.longitude)
                    } else {
                        marshallStatus = "GPS isn’t accurate enough to place the pin. Try again outdoors."
                    }
                }
            }
            if let pin = marshallPin, isNearMarshall(fix, pin: pin),
               session?.resort == nil, resort?.id != pin.id || session != nil {
                choose(pin)
            }
            if session != nil, !paused, !suspectOutside { session?.record(fix) }
            if session?.resort == nil, !marshallWatching,
               locating || resort == nil && fix.time.timeIntervalSince(lastDetection) >= 20 {
                lastDetection = fix.time
                candidates = marshallPin.flatMap { isNearMarshall(fix, pin: $0) ? [$0] : nil } ?? Resort.nearby(fix)
                if candidates.count == 1, let match = candidates.first { choose(match) }
                if session == nil, candidates.isEmpty {
                    resort = nil
                    recordingStatus = "No ski resort matched this location."
                } else if session == nil, recordingStatus == "No ski resort matched this location." {
                    recordingStatus = ""
                }
                locating = false
            }
            if newest { updateInvitePresence(fix) }
        }
        if let latest = locations.max(by: { $0.timestamp < $1.timestamp }),
           abs(latest.timestamp.timeIntervalSinceNow) < 30,
           latest.timestamp >= (location?.time ?? .distantPast), skiFix(latest) == nil {
            // A fresh but unusable GPS sample is not a publishable position.
            recordingDeparture.reset()
            invitePresence.interrupt()
            location = nil
        }
        if !paused, let fix = session?.lastFix {
            recordingStatus = fix.time.formatted(date: .omitted, time: .standard)
            save()
        }
    }

    private func skiFix(_ item: CLLocation) -> SkiFix? {
        guard CLLocationCoordinate2DIsValid(item.coordinate), item.horizontalAccuracy > 0,
              abs(item.timestamp.timeIntervalSinceNow) < 90 else { return nil }
        let fix = SkiFix(latitude: item.coordinate.latitude, longitude: item.coordinate.longitude,
            elevation: item.altitude, speed: max(0, item.speed), time: item.timestamp,
            accuracy: item.horizontalAccuracy, verticalAccuracy: item.verticalAccuracy)
        guard fix.accuracy <= 90 || marshallPin?.containsMarshallLocation(fix) == true else { return nil }
        return fix
    }

    func locationManager(_ manager: CLLocationManager, didFailWithError error: any Error) {
        guard !isVirtualResort else { return }
        if manager === self.manager, captureMarshallLandmark != nil {
            captureMarshallLandmark = nil
            onMarshallAlignmentResult?("Could not get your location. Try again outdoors.")
        }
        if manager === self.manager, pinningCurrentLocation {
            pinningCurrentLocation = false
            marshallStatus = "Could not get your location. Try again outdoors."
        }
        if marshallWatching, manager !== self.manager, manager === marshallManager {
            marshallStatus = "Waiting for a usable GPS fix…"
            return
        }
        if manager !== self.manager {
            requestingResortFix = false
            return
        }
        locating = false
        // Preserve resort/recording continuity, but do not publish a stale fix.
        recordingDeparture.reset()
        invitePresence.interrupt()
        location = nil
        recordingStatus = "Waiting for a usable location…"
    }
}

