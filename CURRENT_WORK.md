# CURRENT_WORK — Sailing GPS Map

**Updated:** 2026-11-24
**Verified baseline:** gh-pages v1.4.0 at 7055492894c52474fb16a96efa6ce837ead1d691 (PR #29 merged; CI #306 passed final PR head 8deba2540e37a8dc188bf85dd339a1143806f5a2; Issue #28 closed; remote feature branch removed).
**Active scope:** [Issue #30](https://github.com/richard-mauri/sailing-gps-map/issues/30), branch `fix/issue-30-gpx-file-picker`. Owner reported saved-track Import GPX did not open a chooser. Dropdown-driven scripted activation is a plausible cause, not proven on device. NEXT authorizes this fix and draft PR; no merge until FINISH.

**Candidate:** Separate visible native track and waypoint file inputs in Info, directly activated and explicitly labeled. No hidden input or dropdown-triggered click for GPX. No restrictive accept filter; existing extension, size, parser, duplicate and storage validation unchanged. Waypoint picker disabled for unreadable storage. Existing inputs reset for retry. CSS keeps touch targets compact. Changed files: app.js, waypoints-ui.js, app.css, service-worker.js, existing regression tests and affected docs. App version remains 1.4.0; PATCH 1.4.1 at FINISH. Precache revisions app.js 11.24.26.9, waypoint UI 11.24.26.2, CSS 11.24.26.4.

**Verification:** Existing regression suite plus native control and actual handler cancel/retry tests. Exact PR head/CI authoritative in PR description. Normal iPhone/Mac Safari picker, actual file selection, persistence and offline testing pending. Previous normal iPhone Safari map import passed; private storage 58.6 MB import failed UnknownError with loader cleanup confirmed. Production saved-track retention still unverified.

**Data safety:** No storage schema, parser, chart archive, GPS, sync or network change. Preserve existing tracks/drafts, waypoints, PMTiles, preferences and browser state; never clear Safari data. Owner-local tree inaccessible; owner checks local changes. Homepage merged policy v1.2.2 read. No production promotion, tag or release authorized.
