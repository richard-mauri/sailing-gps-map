# CURRENT_WORK — Sailing GPS Map

**Updated:** 2026-11-25
**Baseline:** gh-pages v1.6.0 at 83656888e9c38ad24ff555ec6df9cf1c7e395c66; Issue #42, draft PR #43, feature/issue-42-navigation-worker. Homepage policy v1.2.2.
**Verified development checkpoint:** annotated tag v1.7.0-views-complete resolves to 74d08cf8db00ee362ba7c391f3e9b7926255eb0b; push CI 45678135670 and PR CI 45678150715 passed. Owner authorized continued development of both GPX types together, beginning with documentation reconciliation. Tag is not a release; runtime version 1.6.0, target 1.7.0 MINOR at FINISH.
**Observed acceptance:** owner installed both online maps; verified view export in KV, independent local and online deletion, online list, local import eligibility, and local save preserved without token. Worker version 15ff0630 promoted by owner; public GET preflight 204. Owner observed KV propagation delay and chose a disclaimer, not reconciliation or storage migration. Final Learn More visual and 100-view UI acceptance not independently reported.
**Current architecture:** shared Worker and KV, session-only individual token, JSON view records, POST/list/get/PUT/delete, local limit 100, explicit optional combined deletion and optional online save. Cache app 11.25.26.9, CSS 11.25.26.4, navigation module 11.25.26.3, waypoints UI 11.25.26.1. GPX adapters and shared browser UI implemented in candidate. Preview origin https://feature-issue-42-navigation.sailing-gps-map.pages.dev; owner-approved shared namespace. Owner-local state inaccessible.
**Next scope:** implement waypoint and saved-track GPX adapters and analogous browser controls together, preserving local formats and data; validate exact-head CI before combined acceptance. One separately owner-authorized Worker deployment after both types are ready. No production promotion, version change, merge, closure, deletion or release authorized.

**GPX backend candidate:** bounded native GPX parser, type-specific comparison and shared authenticated CRUD enabled for both types; browser transport supports GPX. Browser controls now implemented. No Worker deployment.

Initial GPX transport CI 45689139977 / 45689151170 failed on obsolete unsupported-track assertion; corrected fixture retains concurrency and unsupported-type guards. Corrected head b88cff2 passed push CI 45689784890 and PR CI 45689796835.

Combined GPX UI candidate adds selected export, optional online save, management, import eligibility, explicit replacement and guarded optional local deletion. Exact-head CI pending. No deployment. Owner Mac/Safari acceptance pending.
