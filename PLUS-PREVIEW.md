# SlopeBuddy Plus experience preview

This branch deliberately does not configure billing, subscriptions, entitlements, pricing, paywalls, first-session trials, analytics collection, App Store metadata or release automation. All preview features remain accessible.

## Test paths

- Runs → a completed session (or a bundled sample session) → Replay your runs. The 3D marker follows recorded downhill GPS samples with play/pause, restart, seek and speed controls. Real native recordings use timestamps; sample routes use illustrative timing. Pauses/lifts/GPS gaps are not counted as downhill playback.
- Runs → Stats → select a July–June ski season or Lifetime; Overview, Personal bests and Recap. Private test-resort and demo entries are excluded, and multiple sessions on one date count as one ski day. Recap shares a summary image and text via the iOS share sheet.
- Buddies → join a live buddy session → Buddy leaderboard → Share my stats. Completed-run totals only (vertical, distance and runs, not a speed competition) are shared to the joined room while location sharing is active, and require each person's opt-in. The server returns only fresh location-associated scores and no saved GPS routes. Opt-out clears scores; rows expire.
- Runs → Offline maps → search approved resorts → Download; disk-backed 3D map package.

## Rollback and deployment

Keep this branch isolated until reviewed. Main is not changed by this branch. Backend changes add one independent, nullable/optional score-sharing table and response fields; previous clients keep working. No changes to the existing location, run, saved-history, invitation or billing data schemas are required. Deploy an isolated backend before testing the leaderboard on physical devices. Do not point preview devices to a live worker until approved. The branch can be discarded; if ever merged, revert its commit rather than resetting main history; the additive score table is inert with the old backend.

Offline downloads are validated approved 3D packages, stored separately from temporary caches and excluded from backup. Sugar and Beech are bundled; third-party official trail imagery, live conditions, and network tile downloads are not included in this explicit download feature. Live buddy locations always require connectivity.

## Verification

Run `node scripts/check-plus-experience.cjs` plus JS syntax checks. A macOS build, actual iPhone/iPad rendering, low-connectivity tests, replay at large resorts, and two-device isolated backend testing are required before claiming production readiness.

## Cinematic replay beta
- Runs → saved session → Cinematic replay. Cinema transitions through three angles; Follow, Flyover, Overhead and Buddies are available. Select Full day or a run, seek, restart, pause and play at 1×, 2×, 5× or 10×. Recorded speed/elevation are in MPH/feet; missing sample data is shown as unavailable. Descent sums recorded downward changes only in valid downhill intervals.
- Classic switches back to build 122's original replay. The cinema camera/overlay is independent of live map tracking. No production backend or subscription changes.
- Buddies: each consenting skier shares a JSON route file with the iOS share sheet; the recipient explicitly imports the file from Files. Routes must match resort and overlap in absolute GPS timestamps. No archived buddy GPS upload or automatic sharing. Up to four additional routes, held in memory until you leave the session. Share files only with intended recipients; recipients can retain copies.
- Export 15s video starts playback from the beginning of the selected run/day and renders the terrain and trail into a video via device-supported MediaRecorder (MP4 preferred). The iOS share sheet is shown for the resulting file; no cloud upload. Device capability checks display a clear failure when unsupported. Test on physical iPhone/iPad; simulator compilation does not establish encoder support or visual quality.
- Roll back through Classic in-app or reinstall archived TestFlight build 122. Keep the pre-cinematic git commit as an independent branch.

## Replay UX refinement
Saved Runs opens on the original mountain overview with all recorded trails; **Watch replay** explicitly opens playback. **Done** returns to the prior overview/selected run. Each downhill leg uses its overall course heading, not the skier's instantaneous turns. Camera angles ease across runs and modes with a wall-clock rotation limit; follow position is smoothed independently. Overhead remains fixed and Flyover sweeps gradually in one direction.

## Replay controls
Inline replay and full-screen replay have +/− zoom controls. Full-screen cinematic pinch gestures also change the camera's zoom without changing its course or losing its automatic follow; zoom changes ease with the camera. The last user-selected playback speed is saved on the device in both Classic and Cinematic; temporary highlight video speed does not change the preference. The full-screen replay dock reserves 100px plus the bottom safe area, rather than covering the map. Additional run and recording options are available through the ellipsis.

## Buddy competition preview
Buddies → Buddy leaderboard → Live / Challenges / Season / Recaps. The live list animates rank changes and lets you compare fresh opted-in scores, open the current Runs map, see provisional awards and opt into in-app milestone/ranking banners. The room creator may create one challenge for runs, distance or vertical (group total, individual goal or two teams); each participant opts in and chooses a team where applicable. Progress is the sum of fresh, shared completed-run totals, not a separate run counter from challenge creation. Offline scores drop from live standings; no stale scores are shown as live.

Before leaving the resort, explicitly save the latest shared results (at least one completed run). A recording is counted once; saving again updates the same result. Saved results are aggregate-only, available to current friends for season rankings and other group members who also saved a result for the same room for group recaps. Users may remove individual recent results or all saved results; server retains up to 400 days. No precise tracks are uploaded. Recaps have a native share sheet, image and text; each user confirms before sharing. Open a past buddy recording directly from Buddies into group replay mode; buddies still explicitly share/import matching route files with timestamp alignment. In-app alerts run only while the app is open, not background push. Unique named-trail awards need reliable trail attribution and are not included.

Backend additions are guarded by SLOPE_PLUS_PREVIEW and native commands by PreviewIsolation. No production changes or subscriptions. Rollback branch: rollback/plus-before-buddy-competition; prior TestFlight build 126 remains unchanged. Test on two internal devices at a real resort with fresh GPS; the synthetic backend integration test uses separate disposable preview accounts.

## QR invitation handoff
The preview QR is a single-use invite valid for 10 minutes. A query fallback preserves the code when the iOS Camera/Universal Link handoff drops the URL fragment, and the landing page strips the query from browser history before its native scheme fallback. Both SwiftUI URL and browsing activity callbacks are handled and duplicate delivery is suppressed. Successful acceptance goes directly to Buddies with feedback; failures offer a retry. Shared text links remain fragment-only. Production domain/backend remain unchanged. Verify with two devices on the same preview build (cold and warm launch), not with one's own QR code.

## Field-test labeling
The app-wide beta banner is removed. The small PLUS badge identifies replay (including Classic and full-screen modes), advanced statistics/personal bests/recap, offline downloads, and the buddy competition hub. Core ski recording, history, normal maps, buddy connections/location sharing and safety remain unmarked (free). Profile explains that all labeled features are unlocked for field testing. These are display-only tier markers, not subscription or entitlement enforcement.

## Permanent Achievements
Runs → Achievements (also accessible from Buddies). All 12 initial badges are unlocked for testing (no subscription enforcement); earned badges, dates and progress are separate from live provisional awards. Personal milestones use completed real downhill sessions, aggregate across seasons, deduplicate recordings, and exclude demo/zero-run/Marshall Hills sessions. Season Veteran repeats for each July–June season; previous earned editions stay in the collection. Earned dates are merged into isolated native preferences and survive normal app updates, history removal and season rollover on the same installation; reinstall or cross-device sync is not implemented for personal badge memory. Competition milestones are authenticated, permanent preview-backend counters (not subject to the 400-day recap retention), deduplicated by challenge or room. Join an opted-in challenge to count its completion; save results before leaving to qualify for category wins, finalized once all participants leave or the room expires. Ties count; each room counts at most once per skier. Results withdrawal after finalization does not revoke a badge. No new precise-location retention. Rollback branch: rollback/plus-before-achievements. Prior builds and production untouched.
