# SlopeBuddy Buddies — Studio implementation review

Reviewed December 19, 2026. The Studio's live Review & export displayed no
changes from its preselected SlopeBuddy baseline. The companion JSON records
those selections from the same published Studio configuration. Only Buddies
and the existing off-slopes notification preference are in scope.

## Changes on this branch

- Session start and explicit acceptance now atomically leave every other live
  membership, as required by the one-session rule. A selected existing room
  and pending recipients are preserved during a same-resort solo-inviter
  redirect. Other accepted members remain; stale GPS in the former room is
  cleared, including for previously inconsistent legacy membership.
- Shared web friendship links ask for explicit acceptance on the updated iOS
  app; Camera buddy QR links continue to add automatically. The landing page
  no longer requests Safari's Smart App Banner and uses the reviewed copy.
  A sender display name remains in the fragment (not HTTP request URL or
  trusted identity); the app's authenticated preview verifies the inviter.
  Existing bare-token links are recognized. App QR/share still open the App Store.
- The roster uses "Remove Buddy". The invite and assistance toast fallback
  uses the existing snowball art when no buddy portrait is available, preserving
  the previous notification-review preference for real buddy portraits.
  Acceptance buttons are disabled during an in-flight session request.

## Existing behavior intentionally retained and assessed

- Persistent mutual roster, resort-presence online indicator, four-button
  invitation panel, device camera only, existing profile identity and no
  duplicate name prompt; single-use friendship tokens, 14-day expiry, expired
  token cleanup on new invite, no scheduled purge or browser friendship UI.
- Accept or decline session invitations before arrival; start recording still
  requires physical resort presence. 60-second resend cooldown, same-resort
  group redirect, established group switching, individual consent, equal
  permissions, independent departure, and separate resort sessions.
- Native fresh-fix/resort containment checks before sending positions;
  backend checks accepted session and publishing generation. Stop/clear on
  leaving or hiding, stale-fix expiry, buddies-only resort presence; safety
  notifications and acknowledgments remain available when hidden. No widening
  of location-sharing permission or changes to recorder, fences or map engine.
  Opening an accepted invitation away from a resort does not itself publish
  a fix. iOS execution and authorization still constrain background arrival.
- Default off-slopes silence is off; toggle remains persisted and suppresses
  invitation alerts, not invitations. APNs safety override and foreground
  notification deduplication remain. Existing emergency red UI, Found You,
  session panel, avatars, persistent map toggle (off by default), names,
  status markers and supported speed/relative-elevation labels remain.
- Profile and Avatars (other than Buddy invite routing from a saved profile),
  recording, watch app, map production, and unrelated screens are unchanged.

## Verification and release

Run the existing QR, invite-silence and notification-review checks plus the
session-direction and authenticated-service integration checks. These tests
exercise legacy/new invitation landing links, QR vs share routes, membership
switches and legacy duplicates, stale writes, hidden location, safety and
mock APNs. The isolated branch also triggers the dedicated compile-only
validation workflow (no signing, deployment, or TestFlight upload).

No deployment or TestFlight upload is part of this branch review. Before
publishing the native app, deploy the backward-compatible landing handler
first; previous app builds ignore the confirmation parameter and retain their
existing direct-join behavior. To roll back before release, close the review
PR or discard the branch. If released, revert the session/UI changes and
retain the additive fragment parser on the landing page until outstanding
new-format 14-day share links have expired. No storage migration or destructive
change is required. Verify on physical iPhones using a new and an existing
profile, Camera QR, shared link, accepted-before-arrival, and hidden state
before promoting this build.

## Universal Link correction (December 19)

The Studio already selects Universal Links. The implementation now associates the exact invitation service domain with the native iPhone app and handles HTTPS /join fragment invitations during cold and warm launches. Shared invites open Buddies for explicit acceptance; QR links retain direct joining. The website remains the fallback for devices without the app or where the user has chosen browser handling. Only /join is associated, not the API. The release validates the signed Associated Domains entitlement and live association file; physical iPhone testing is still required.


## December 19 follow-up — Profile Avatars and invitation presentation

Studio version 15 exports Profile, Avatars and Buddies. Restore a direct Profile
Avatars panel that opens the original native cartoon headshot gallery without
changing its artwork, stored portraits, original photo, consent, StoreKit
product or paid fulfillment. No reset or new provider setup.

A single global invitation toaster appears on every tab, including Buddies.
Remove the duplicate session and friendship invitation panels. Use sender
portrait (snowball fallback), cream card, orange Accept Invite and X. On
other tabs X dismisses the reminder; visiting Buddies shows pending invitations
again in the same toaster, where X declines. Keep direct QR acceptance and
OS push behavior unchanged. The authenticated friendship token preview can
return an optional selected avatar; old backend responses still work.

Native and backend changes require deployment and device validation separately.
