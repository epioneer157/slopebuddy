import SwiftUI
import UIKit

@MainActor
final class SlopeBuddyAppDelegate: NSObject, UIApplicationDelegate {
    let recorder = Recorder()

    func application(_ application: UIApplication, didFinishLaunchingWithOptions options: [UIApplication.LaunchOptionsKey: Any]? = nil) -> Bool {
        recorder.receiveWatchRecordings()
        return true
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
                .onOpenURL { url in
                    guard url.scheme == "slopebuddy", url.host == "invite",
                          let code = URLComponents(url: url, resolvingAgainstBaseURL: false)?.queryItems?
                            .first(where: { $0.name == "code" })?.value else { return }
                    invitation = PrototypeView.SlopeInvitation(code: code)
                }
                .ignoresSafeArea()
                .preferredColorScheme(.dark)
        }
    }
}
