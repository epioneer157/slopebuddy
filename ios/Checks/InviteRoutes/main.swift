import Foundation

let code = "11111111-1111-1111-1111-111111111111.22222222-2222-2222-2222-222222222222"
#if SLOPEBUDDY_PLUS_PREVIEW
let host = "https://slopebuddy-plus-preview.epioneer-6a2.workers.dev"
let legacy = host
let scheme = "slopebuddy-plus"
#else
let host = "https://slope-buddy.com"
let legacy = "https://slopebuddy-sessions.epioneer-6a2.workers.dev"
let scheme = "slopebuddy"
#endif
func parse(_ text: String) -> BuddyInviteRoute? {
    BuddyInviteRoute.parse(URL(string: text)!)
}
for link in [host+"/join#"+code, host+"/join#"+code+"~Emily%20Marshall",
             legacy+"/join#"+code, legacy+"/join#"+code+"~Emily%20Marshall",
             scheme+"://invite?code="+code+"&confirm=1"] {
    precondition(parse(link) == BuddyInviteRoute(code: code, direct: false))
}
for link in [host+"/join/qr#"+code, scheme+"://invite?code="+code] {
    precondition(parse(link) == BuddyInviteRoute(code: code, direct: true))
}
precondition(BuddyInviteRoute.inviteURL(code: code, direct: false)?.absoluteString == host+"/join#"+code)
#if SLOPEBUDDY_PLUS_PREVIEW
precondition(BuddyInviteRoute.inviteURL(code: code, direct: true)?.absoluteString == host+"/join/qr?code="+code+"#"+code)
precondition(parse(host+"/join/qr?code="+code) == BuddyInviteRoute(code: code, direct: true))
precondition(parse(host+"/join/qr?code="+code+"#"+code) == BuddyInviteRoute(code: code, direct: true))
precondition(parse(host+"/join/qr?code="+code+"#bad") == nil)
precondition(parse(host+"/join/qr?code="+code+"&code="+code) == nil)
precondition(parse(host+"/join?code="+code) == nil)
precondition(parse("slopebuddy://invite?code="+code) == nil)
precondition(parse("https://slope-buddy.com/join/qr#"+code) == nil)
#else
precondition(BuddyInviteRoute.inviteURL(code: code, direct: true)?.absoluteString == host+"/join/qr#"+code)
precondition(parse(legacy+"/join/qr#"+code) == nil)
#endif
precondition(BuddyInviteRoute.appInviteURL.absoluteString == "https://slope-buddy.com/app")
precondition(BuddyInviteRoute.isInviteURL(URL(string:host+"/join/qr")!))
precondition(!BuddyInviteRoute.isInviteURL(URL(string:"https://other.example/join/qr")!))
precondition(BuddyInviteRoute.inviteURL(code: "bad", direct: true) == nil)
for link in [host+"/other#"+code, host+"/app",
             "https://other.example/join#"+code, host+"/join#~"+code,
             host+"/join#bad", host+"/join", host+"/join/qr#bad",
             "http://slope-buddy.com/join#"+code, "https://slope-buddy.com:123/join#"+code,
             scheme+"://invite?code=bad"] {
    precondition(parse(link) == nil)
}
print("Verified public-domain shared, QR, download, legacy and invalid invitation routes.")

