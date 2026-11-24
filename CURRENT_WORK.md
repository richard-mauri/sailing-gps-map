# CURRENT_WORK — Sailing GPS Map

**Updated:** 2026-11-24
**Repository:** https://github.com/richard-mauri/sailing-gps-map
**Integration branch:** `gh-pages`
**Verified baseline:** `bf4ab0d5cf25b4476fb24f4dbdffa4a5a59452d0` — PR #25 merged; Info still reports 1.2.1.
**Active scope:** [Issue #26](https://github.com/richard-mauri/sailing-gps-map/issues/26), branch `fix/issue-26-version-1.3.0`, version-only correction to 1.3.0 for the already merged MINOR feature increment. Owner explicitly authorized version update. No additional version increment at FINISH. Exact-head CI and owner-authorized merge pending; PR is authoritative for final SHA/run.

PR #25 (Issue #24 closed) delivered Track-up, north indicator, compact Info, owner boat photo, map selector/deletion and GeoJSON overlay controls in Info, loopback rotation diagnostic. CI #258 passed head 9c576686; owner confirmed North-up tracking on iPhone. Track-up live behavior and saved-track retention on production remain unverified. Previous track missing from preview dropdown may reflect separate origin storage; save code appends. No track logic change in this correction. Verify prior tracks in production before recording a uniquely named new one.

**Files:** app.js version 1.2.1 → 1.3.0; service-worker.js app revision 11.24.26.4 → 11.24.26.5; DEVELOPMENT.md, CURRENT_WORK.md and tests/map-view.test.cjs (literal version assertion synchronized to 1.3.0). No new behavior or storage migration. Current merged Homepage policy v1.2.0 read; no duplicate increment at FINISH.

**Protected data:** localForage maps/saved_maps, NOAA/USGS archives, gpsSavedTracks, gpsTrackDraft, map, savedMapView, namedMapViews, gpsFollowMode, mapOrientation, GPX backups and browser state. Never clear Safari site data. Mac owner-local status inaccessible. No Cloudflare/DNS/tunnel configuration, private credentials, SailingGo cache, tag or release changes.

**Verification:** CI #264 failed only on the prior literal version assertion; corrected in fd22b793. Required CI on exact final head, verify Info displays 1.3.0 after service worker update. Owner iPhone USGS import and viewport preservation previously confirmed; offline reopening remains unverified. Preview origin storage separate from production.

**Future scope:** optional online Streets, Hybrid vector road overlay, lower-zoom NOAA overview remain unapproved. Standalone USGS Go v6 archive 186.1 MB, 11,693 z14–15 tiles matching NOAA footprint; archives remain in owner Downloads, not committed.
