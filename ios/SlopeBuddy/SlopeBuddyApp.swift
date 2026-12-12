import SwiftUI

@main
struct SlopeBuddyApp: App {
    @State private var invitation: PrototypeView.SlopeInvitation?

    var body: some Scene {
        WindowGroup {
            PrototypeView(invitation: invitation)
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
