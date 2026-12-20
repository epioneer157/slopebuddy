import Foundation

let code = "11111111-1111-1111-1111-111111111111.22222222-2222-2222-2222-222222222222"
let host = "https://slope-buddy.com"
let legacy = "https://slopebuddy-sessions.epioneer-6a2.workers.dev"
func parse(_ text: String) -> BuddyInviteRoute? {
    BuddyInviteRoute.parse(URL(string: text)!)
}
for link in [host+"/join#"+code, host+"/join#"+code+"~Emily%20Marshall",
             legacy+"/join#"+code, legacy+"/join#"+code+"~Emily%20Marshall",
             "slopebuddy://invite?code="+code+"&confirm=1"] {
    precondition(parse(link) == BuddyInviteRoute(code: code, direct: false))
}
for link in [host+"/join/qr#"+code, "slopebuddy://invite?code="+code] {
    precondition(parse(link) == BuddyInviteRoute(code: code, direct: true))
}
precondition(BuddyInviteRoute.inviteURL(code: code, direct: false)?.absoluteString == host+"/join#"+code)
precondition(BuddyInviteRoute.inviteURL(code: code, direct: true)?.absoluteString == host+"/join/qr#"+code)
precondition(BuddyInviteRoute.appInviteURL.absoluteString == host+"/app")
precondition(BuddyInviteRoute.inviteURL(code: "bad", direct: true) == nil)
for link in [host+"/other#"+code, legacy+"/join/qr#"+code, host+"/app",
             "https://other.example/join#"+code, host+"/join#~"+code,
             host+"/join#bad", host+"/join", host+"/join/qr#bad",
             "http://slope-buddy.com/join#"+code, "https://slope-buddy.com:123/join#"+code,
             "slopebuddy://invite?code=bad"] {
    precondition(parse(link) == nil)
}
print("Verified public-domain shared, QR, download, legacy and invalid invitation routes.")
