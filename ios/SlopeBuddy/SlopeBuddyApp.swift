import CoreLocation
import FacebookCore
import SwiftUI
import UIKit
import UserNotifications

@MainActor
final class SlopeBuddyAppDelegate: NSObject, UIApplicationDelegate, UNUserNotificationCenterDelegate {
    let recorder = Recorder()

    func application(_ application: UIApplication, didFinishLaunchingWithOptions options: [UIApplication.LaunchOptionsKey: Any]? = nil) -> Bool {
        if FacebookPhoto.isConfigured {
            ApplicationDelegate.shared.application(application, didFinishLaunchingWithOptions: options)
        }
        // Cancel the removed feature's legacy notifications and monitoring on upgrade.
        let notifications = UNUserNotificationCenter.current()
        notifications.delegate = self
        notifications.removePendingNotificationRequests(withIdentifiers: ["slopebuddy.start-ski-session"])
        notifications.removeDeliveredNotifications(withIdentifiers: ["slopebuddy.start-ski-session"])
        if UserDefaults.standard.bool(forKey: "slope.chairliftReminder.enabled") {
            CLLocationManager().stopMonitoringSignificantLocationChanges()
        }
        UserDefaults.standard.removeObject(forKey: "slope.chairliftReminder.enabled")
        UserDefaults.standard.removeObject(forKey: "slope.chairliftReminder.days")
        return true
    }
    func application(_ application: UIApplication, didRegisterForRemoteNotificationsWithDeviceToken deviceToken: Data) {
        UserDefaults.standard.set(deviceToken.map { String(format: "%02x", $0) }.joined(), forKey: "slope.push.token")
    }

    // The in-app toaster is the foreground presentation; never show a duplicate system banner.
    nonisolated func userNotificationCenter(_ center: UNUserNotificationCenter,
        willPresent notification: UNNotification) async -> UNNotificationPresentationOptions { [] }

    nonisolated func userNotificationCenter(_ center: UNUserNotificationCenter,
        didReceive response: UNNotificationResponse) async {
        let kind = response.notification.request.content.userInfo["kind"] as? String ?? ""
        await MainActor.run {
            UserDefaults.standard.set(kind, forKey: "slope.push.open")
            NotificationCenter.default.post(name: Notification.Name("SlopeBuddyPushOpened"), object: nil)
        }
    }



}

@main
@MainActor
struct SlopeBuddyApp: App {
    @UIApplicationDelegateAdaptor(SlopeBuddyAppDelegate.self) private var appDelegate
    @State private var invitation: PrototypeView.SlopeInvitation?

    var body: some Scene {
        WindowGroup {
            PrototypeView(invitation: invitation, recorder: appDelegate.recorder)
                .onOpenURL { url in handleInviteURL(url) }
                .onContinueUserActivity(NSUserActivityTypeBrowsingWeb) { activity in
                    if let url = activity.webpageURL { handleInviteURL(url) }
                }
                .ignoresSafeArea()
                .preferredColorScheme(.dark)
        }
    }
    private func handleInviteURL(_ url: URL) {
        if let route = BuddyInviteRoute.parse(url) {
            invitation = PrototypeView.SlopeInvitation(code: route.code, direct: route.direct)
        } else if BuddyInviteRoute.isInviteURL(url) {
            invitation = PrototypeView.SlopeInvitation(code: "", direct: true)
        } else if url.scheme != "slopebuddy", FacebookPhoto.isConfigured {
            ApplicationDelegate.shared.application(.shared, open: url, options: [:])
        }
    }

}

