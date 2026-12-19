import Foundation

let code = "11111111-1111-1111-1111-111111111111.22222222-2222-2222-2222-222222222222"
let host = "https://slopebuddy-sessions.epioneer-6a2.workers.dev"
func parse(_ text: String) -> BuddyInviteRoute? {
    BuddyInviteRoute.parse(URL(string: text)!)
}
for link in [host+"/join#"+code, host+"/join#"+code+"~Emily%20Marshall",
             "slopebuddy://invite?code="+code+"&confirm=1"] {
    precondition(parse(link) == BuddyInviteRoute(code: code, direct: false))
}
precondition(parse("slopebuddy://invite?code="+code) == BuddyInviteRoute(code: code, direct: true))
for link in [host+"/other#"+code, "https://other.example/join#"+code,
             host+"/join#~"+code, host+"/join#bad", host+"/join",
             "http://slopebuddy-sessions.epioneer-6a2.workers.dev/join#"+code,
             "slopebuddy://invite?code=bad"] {
    precondition(parse(link) == nil)
}
print("Verified shared HTTPS, legacy and Camera QR invitation routes, plus invalid links.")
