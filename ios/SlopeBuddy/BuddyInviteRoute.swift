import Foundation

// The same parser handles both universal links and the existing Camera QR scheme.
// The sender text after "~" is decorative and never treated as identity.
struct BuddyInviteRoute: Equatable {
    let code: String
    let direct: Bool

    static func parse(_ url: URL) -> BuddyInviteRoute? {
        if url.scheme == "https", url.host == "slopebuddy-sessions.epioneer-6a2.workers.dev",
           url.path == "/join", url.port == nil, url.user == nil {
            guard let fragment = url.fragment,
                  let code = fragment.split(separator: "~", maxSplits: 1, omittingEmptySubsequences: false).first.map(String.init),
                  validCode(code) else { return nil }
            return BuddyInviteRoute(code: code, direct: false)
        }
        guard url.scheme == "slopebuddy", url.host == "invite",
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
