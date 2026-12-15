import CoreLocation
import SwiftUI
import UIKit
import UserNotifications

@MainActor
final class ChairliftReminder: NSObject, ObservableObject, @preconcurrency CLLocationManagerDelegate {
    static let notificationID = "slopebuddy.start-ski-session"
    static let openSession = Notification.Name("slopebuddy.open-session-reminder")
    private static let enabledKey = "slope.chairliftReminder.enabled"
    private static let dayKey = "slope.chairliftReminder.days"

    @Published private(set) var enabled = UserDefaults.standard.bool(forKey: ChairliftReminder.enabledKey)
    @Published private(set) var status = ""
    @Published private(set) var needsSettings = false

    private let arrival = CLLocationManager()
    private let precise = CLLocationManager()
    private var recording = false
    private var recordingResort: Resort?
    private var notificationAllowed = false
    private var monitoring = false
    private var scanning = false
    private var scanStarted = Date.distantPast
    private var scanCooldown = Date.distantPast
    private var latestFix: SkiFix?
    private var detector = LiftAscentDetector()
    private var detectionResort: String?
    private var promptLocation = false
    private var requestedWhenInUse = false
    private var scheduling = false
    private var awaitingArrivalFix = false
    private var permissionTask: Task<Void, Never>?

    override init() {
        super.init()
        arrival.delegate = self
        arrival.desiredAccuracy = kCLLocationAccuracyKilometer
        precise.delegate = self
        precise.activityType = .fitness
        precise.desiredAccuracy = kCLLocationAccuracyBest
        precise.distanceFilter = kCLDistanceFilterNone
        precise.pausesLocationUpdatesAutomatically = false
        precise.showsBackgroundLocationIndicator = true
    }

    func setEnabled(_ value: Bool) {
        enabled = value
        UserDefaults.standard.set(value, forKey: Self.enabledKey)
        permissionTask?.cancel()
        if !value {
            promptLocation = false
            stopMonitoring()
            cancelNotification()
            status = ""
            needsSettings = false
            return
        }
        promptLocation = true
        requestedWhenInUse = false
        status = "Checking notification and location access…"
        permissionTask = Task { [weak self] in
            guard let self else { return }
            let center = UNUserNotificationCenter.current()
            let settings = await center.notificationSettings()
            guard !Task.isCancelled, self.enabled else { return }
            if settings.authorizationStatus == .notDetermined {
                _ = try? await center.requestAuthorization(options: [.alert, .sound])
            }
            guard !Task.isCancelled, self.enabled else { return }
            await self.checkPermissions()
        }
        if recording, let recordingResort { markForToday(recordingResort.id) }
    }

    func refresh() {
        guard enabled else { return }
        permissionTask?.cancel()
        permissionTask = Task { [weak self] in
            guard let self else { return }
            await self.checkPermissions()
        }
    }

    private func checkPermissions() async {
        let settings = await UNUserNotificationCenter.current().notificationSettings()
        guard enabled, !Task.isCancelled else { return }
        notificationAllowed = settings.authorizationStatus == .authorized ||
            settings.authorizationStatus == .provisional || settings.authorizationStatus == .ephemeral
        configure()
    }

    func setRecording(_ value: Bool, resort: Resort?) {
        recording = value
        recordingResort = value ? resort : nil
        if value {
            if enabled, let resort { markForToday(resort.id) }
            stopMonitoring()
            cancelNotification()
        }
        if enabled { configure() }
    }

    private func configure() {
        guard enabled else { return }
        let authorization = arrival.authorizationStatus
        if !notificationAllowed {
            stopMonitoring()
            status = "Allow notifications in Settings to receive reminders."
            needsSettings = true
            return
        }
        if promptLocation, UIApplication.shared.applicationState == .active {
            if authorization == .notDetermined, !requestedWhenInUse {
                requestedWhenInUse = true
                arrival.requestWhenInUseAuthorization()
            } else if authorization == .authorizedWhenInUse {
                promptLocation = false
                arrival.requestAlwaysAuthorization()
            } else if authorization == .authorizedAlways || authorization == .denied || authorization == .restricted {
                promptLocation = false
            }
        }
        guard authorization == .authorizedAlways || authorization == .authorizedWhenInUse else {
            stopMonitoring()
            status = "Allow location access to detect chairlift rides."
            needsSettings = authorization == .denied || authorization == .restricted
            return
        }
        guard precise.accuracyAuthorization == .fullAccuracy else {
            stopMonitoring()
            status = "Turn on Precise Location for chairlift detection."
            needsSettings = true
            return
        }
        needsSettings = authorization != .authorizedAlways
        status = recording ? "Recording is active. Reminders are paused." :
            authorization == .authorizedAlways ? "Ready to detect chairlift rides at ski resorts." :
            "Allow Always Location in Settings for reminders when SlopeBuddy is not open."
        if recording { stopMonitoring(); return }
        if authorization == .authorizedAlways && CLLocationManager.significantLocationChangeMonitoringAvailable() {
            if !monitoring {
                monitoring = true
                arrival.startMonitoringSignificantLocationChanges()
            }
        } else if monitoring {
            arrival.stopMonitoringSignificantLocationChanges()
            monitoring = false
        }
        if let latestFix, abs(latestFix.time.timeIntervalSinceNow) < 30 {
            observe(latestFix)
        } else if !monitoring, !awaitingArrivalFix, UIApplication.shared.applicationState == .active {
            // Wi-Fi-only devices and When In Use authorization may not support
            // background arrival detection; seed a scan while the app is open.
            awaitingArrivalFix = true
            arrival.requestLocation()
        }
    }

    private func stopMonitoring() {
        if monitoring { arrival.stopMonitoringSignificantLocationChanges(); monitoring = false }
        if awaitingArrivalFix { arrival.stopUpdatingLocation(); awaitingArrivalFix = false }
        stopPrecise()
    }

    private func stopPrecise() {
        if scanning { precise.stopUpdatingLocation(); precise.allowsBackgroundLocationUpdates = false; scanning = false }
        detector.reset()
        detectionResort = nil
    }

    private func startPrecise() {
        guard !scanning, Date.now >= scanCooldown else { return }
        let authorization = precise.authorizationStatus
        guard authorization == .authorizedAlways ||
              (authorization == .authorizedWhenInUse && UIApplication.shared.applicationState != .background) else { return }
        scanning = true
        scanStarted = .now
        precise.allowsBackgroundLocationUpdates = true
        precise.startUpdatingLocation()
    }

    private func alreadyReminded(_ resortID: String) -> Bool {
        let days = UserDefaults.standard.dictionary(forKey: Self.dayKey) as? [String: Date] ?? [:]
        return days[resortID].map { Calendar.current.isDateInToday($0) } ?? false
    }

    private func markForToday(_ resortID: String) {
        var days = UserDefaults.standard.dictionary(forKey: Self.dayKey) as? [String: Date] ?? [:]
        days = days.filter { Calendar.current.isDateInToday($0.value) }
        days[resortID] = .now
        UserDefaults.standard.set(days, forKey: Self.dayKey)
    }

    private func cancelNotification() {
        let center = UNUserNotificationCenter.current()
        center.removePendingNotificationRequests(withIdentifiers: [Self.notificationID])
        center.removeDeliveredNotifications(withIdentifiers: [Self.notificationID])
    }

    func observe(_ fix: SkiFix) {
        guard enabled, !recording, !scheduling, notificationAllowed, precise.accuracyAuthorization == .fullAccuracy,
              abs(fix.time.timeIntervalSinceNow) < 30, fix.accuracy > 0, fix.accuracy <= 1000 else { return }
        latestFix = fix
        if scanning, Date.now.timeIntervalSince(scanStarted) >= 2 * 60 * 60 {
            stopPrecise()
            scanCooldown = Date.now.addingTimeInterval(30 * 60)
            return
        }
        let candidates = Resort.nearby(fix).filter { !alreadyReminded($0.id) }
        guard !candidates.isEmpty else {
            if fix.accuracy <= 65 { stopPrecise() }
            return
        }
        startPrecise()
        let inside = candidates.filter { $0.containsForStart(fix) }
        guard inside.count == 1, let resort = inside.first else {
            detector.reset()
            detectionResort = nil
            return
        }
        if detectionResort != resort.id {
            detectionResort = resort.id
            detector.reset()
        }
        guard detector.observe(fix), !scheduling, !alreadyReminded(resort.id) else { return }
        scheduling = true
        stopPrecise()
        let content = UNMutableNotificationContent()
        content.title = "Ready to ski?"
        content.body = "Looks like you’re riding a lift at \(resort.name). Start your ski session before your first run."
        content.sound = .default
        let request = UNNotificationRequest(identifier: Self.notificationID, content: content, trigger: nil)
        Task { [weak self] in
            guard let self else { return }
            defer { self.scheduling = false }
            guard self.enabled, !self.recording else { return }
            do {
                try await UNUserNotificationCenter.current().add(request)
                if self.enabled, !self.recording { self.markForToday(resort.id) }
                else { self.cancelNotification() }
            } catch {
                self.scanCooldown = Date.now.addingTimeInterval(60)
            }
        }
    }

    func locationManagerDidChangeAuthorization(_ manager: CLLocationManager) {
        if enabled, notificationAllowed { configure() }
    }

    func locationManager(_ manager: CLLocationManager, didUpdateLocations locations: [CLLocation]) {
        if manager === arrival { awaitingArrivalFix = false }
        for item in locations.sorted(by: { $0.timestamp < $1.timestamp }) {
            guard CLLocationCoordinate2DIsValid(item.coordinate) else { continue }
            let fix = SkiFix(latitude: item.coordinate.latitude, longitude: item.coordinate.longitude,
                             elevation: item.altitude, speed: item.speed, time: item.timestamp,
                             accuracy: item.horizontalAccuracy, verticalAccuracy: item.verticalAccuracy)
            observe(fix)
        }
    }

    func locationManager(_ manager: CLLocationManager, didFailWithError error: Error) {
        if manager === arrival { awaitingArrivalFix = false }
        if let locationError = error as? CLError, locationError.code == .denied { stopMonitoring() }
    }
}
