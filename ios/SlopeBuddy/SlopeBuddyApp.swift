import FacebookCore
import SwiftUI
import UIKit

@MainActor
final class SlopeBuddyAppDelegate: NSObject, UIApplicationDelegate {
    let recorder = Recorder()

    func application(_ application: UIApplication, didFinishLaunchingWithOptions options: [UIApplication.LaunchOptionsKey: Any]? = nil) -> Bool {
        if FacebookPhoto.isConfigured {
            ApplicationDelegate.shared.application(application, didFinishLaunchingWithOptions: options)
        }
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
                    guard url.scheme == "slopebuddy" else {
                        if FacebookPhoto.isConfigured {
                            ApplicationDelegate.shared.application(.shared, open: url, options: [:])
                        }
                        return
                    }
                    if url.host == "test-resort", let fragment = url.fragment {
                        let pin = fragment.split(separator: ",").compactMap { Double($0) }
                        if pin.count == 2 {
                            appDelegate.recorder.saveMarshallPin(latitude: pin[0], longitude: pin[1])
                        }
                        return
                    }
                    guard url.host == "invite",
                          let code = URLComponents(url: url, resolvingAgainstBaseURL: false)?.queryItems?
                            .first(where: { $0.name == "code" })?.value else { return }
                    invitation = PrototypeView.SlopeInvitation(code: code)
                }
                .ignoresSafeArea()
                .preferredColorScheme(.dark)
        }
    }
}
