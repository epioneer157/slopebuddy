import Foundation

// The same parser handles both universal links and the existing Camera QR scheme.
// The sender text after "~" is decorative and never treated as identity.
struct BuddyInviteRoute: Equatable {
    let code: String
    let direct: Bool

    #if SLOPEBUDDY_PLUS_PREVIEW
    static let publicHost = "slopebuddy-plus-preview.epioneer-6a2.workers.dev"
    static let legacyHost = publicHost
    static let inviteScheme = "slopebuddy-plus"
    #else
    static let publicHost = "slope-buddy.com"
    static let legacyHost = "slopebuddy-sessions.epioneer-6a2.workers.dev"
    static let inviteScheme = "slopebuddy"
    #endif
    static let appInviteURL = URL(string: "https://slope-buddy.com/app")!

    static func inviteURL(code: String, direct: Bool) -> URL? {
        guard validCode(code) else { return nil }
        var url = URLComponents()
        url.scheme = "https"
        url.host = publicHost
        url.path = direct ? "/join/qr" : "/join"
        url.fragment = code
        return url.url
    }

    static func parse(_ url: URL) -> BuddyInviteRoute? {
        if url.scheme == "https", url.port == nil, url.user == nil, url.password == nil,
           ((url.host == publicHost && ["/join", "/join/qr"].contains(url.path)) ||
            (url.host == legacyHost && url.path == "/join")) {
            guard let fragment = url.fragment,
                  let code = fragment.split(separator: "~", maxSplits: 1, omittingEmptySubsequences: false).first.map(String.init),
                  validCode(code) else { return nil }
            return BuddyInviteRoute(code: code, direct: url.path == "/join/qr")
        }
        #if SLOPEBUDDY_PLUS_PREVIEW
        let nativeInvite = url.scheme == inviteScheme
        #else
        let nativeInvite = url.scheme == "slopebuddy"
        #endif
        guard nativeInvite, url.host == "invite",
              let items = URLComponents(url: url, resolvingAgainstBaseURL: false)?.queryItems,
              let code = items.first(where: { $0.name == "code" })?.value,
              validCode(code) else { return nil }
        let confirm = items.contains { $0.name == "confirm" && $0.value == "1" }
        return BuddyInviteRoute(code: code, direct: !confirm)
    }

    private static func validCode(_ code: String) -> Bool {
        let parts = code.split(separator: ".", omittingEmptySubsequences: false)
        return parts.count == 2 && parts.allSatisfy { UUID(uuidString: String($0)) != nil }
    }
}
