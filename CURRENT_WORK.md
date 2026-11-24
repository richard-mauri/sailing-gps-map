# CURRENT_WORK — Sailing GPS Map

**Updated:** 2026-11-24
**Release candidate / FINISH:** v1.4.0 — [PR #29](https://github.com/richard-mauri/sailing-gps-map/pull/29), [Issue #28](https://github.com/richard-mauri/sailing-gps-map/issues/28), integration branch `gh-pages`, feature branch `feature/issue-28-offline-waypoints`. Owner explicitly authorized FINISH. Prior merged baseline v1.3.0 at b62458d66c8563a60a9a031667bc25316813c5eb (PR #27). Final merge state, exact head, CI and Issue closure are authoritative in GitHub PR #29; verify them rather than assuming this pre-merge snapshot proves completion.

**Delivered scope:** Offline waypoint pins, five categories, GPS marking, inspection/edit/confirmed deletion, visibility, individual and collection GPX exchange, bounded validation and duplicate-safe merge. Separate waypoint keys; no existing track/map migration or network dependency. PMTiles import error handling now clears the loader and distinguishes read, storage and display failures. Changed files: waypoint model/UI, app.js, CSS, index.html, service-worker.js, CI, regression tests and affected documents.

**Version:** 1.3.0 → 1.4.0 (MINOR, backward-compatible waypoint functionality). Authoritative app.version, literal regression assertion and Workbox app.js revision 11.24.26.7 → 11.24.26.8 synchronized at FINISH. Homepage policy v1.2.2 verified.

**Verification:** Pre-version exact head 669511dac00fb8c43c8b89053c970c26202d9f6e passed CI #296 and Cloudflare preview deployment. Owner confirmed normal iPhone Safari imports successfully; Private Browsing 58.6 MB import returned UnknownError, persistent error dialog and stopped loader confirmed. Comparison isolates failure to private storage environment, not exact internal cause. Remaining waypoint gestures, persistence, filtering, actual GPX exchange, offline and Mac acceptance are not independently confirmed. Final exact-head CI required before merge; see PR #29 for result. Production saved-track retention remains unverified.

**Data safety:** Preserve NOAA/USGS archives, localForage maps, saved tracks/drafts/views/preferences and browser state; never clear Safari site data. Owner-local tree inaccessible. No separate deployment, tag, release, DNS/tunnel or SailingGo changes authorized. Integration merges may automatically trigger configured Cloudflare Pages production deployment; verify separately.
