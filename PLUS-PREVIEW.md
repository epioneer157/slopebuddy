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
