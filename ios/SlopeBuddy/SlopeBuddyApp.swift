import SwiftUI

@main
struct SlopeBuddyApp: App {
    var body: some Scene {
        WindowGroup {
            PrototypeView()
                .ignoresSafeArea()
                .preferredColorScheme(.dark)
        }
    }
}
