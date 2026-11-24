# CURRENT_WORK — Sailing GPS Map

**Updated:** 2026-11-24
**Verified baseline:** gh-pages v1.4.1 at 97957d91da4d053e202c4228cd4e34a163bf9794 (PR #31 merged, Issue #30 closed, final CI #326 passed, feature branch removed).
**Active scope:** [Issue #32](https://github.com/richard-mauri/sailing-gps-map/issues/32), branch `fix/issue-32-compact-info`. Owner confirmed GPX chooser/import works in v1.4.1 but reported misleading native filename placeholder and separated track statistics. Source confirms Info used displayed rather than selected track. NEXT authorizes scoped draft PR.

**Candidate:** Compact directly activated native file inputs with transparent overlay and visible focus, independent import result lines, selected-record statistics immediately below selector, unchanged displayed-track map strip. Existing validation, GPX parsing, storage and track state preserved. Successful track import selects imported record in Info. Changed app.js, waypoints-ui.js, CSS, service-worker, two test files and affected docs. App version stays 1.4.1; PATCH 1.4.2 at FINISH. Precache app.js 11.24.26.11, waypoint UI 11.24.26.3, CSS 11.24.26.5.

**Verification:** Existing tests retained with updated UI assertions, independent selected/displayed metrics, actual GPX change handler cancel/retry and status checks. Exact PR head and CI authoritative in PR description. Actual compact chooser, Mac/iPhone Safari touch and focus, layout and persistence require owner acceptance.

**Data safety:** No migration, data clearing, new dependency, chart archive, GPS or separate SailingGo change. Preserve saved tracks/drafts/waypoints/preferences and browser state. Owner-local tree inaccessible. Homepage policy v1.2.2 retrieved. No merge, production promotion, tag or release authorized under NEXT.
