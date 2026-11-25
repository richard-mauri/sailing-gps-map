# CURRENT_WORK — Sailing GPS Map

**Updated:** 2026-11-25
**Verified integration baseline:** gh-pages v1.6.0 at 83656888e9c38ad24ff555ec6df9cf1c7e395c66. PR #41 merged, Issue #40 closed; exact integration CI 45628256039 passed.
**Implemented browser scope:** NOAA/USGS via existing Worker and maps-001, pinned digest/size, cancellation, duplicate detection, sequential install. Local offline maps and JSON/GPX transfers remain unchanged. Instrument visibility/position, waypoint eligibility and styling retained.
**Cache:** candidate index/app/navigation-library 11.25.26.1; other revisions unchanged.
**External Worker:** owner promoted version 87cfdeaf after preview catalog 200, disallowed origin 403, unauthorized POST 401 and four synthetic owner-scoped records verified in shared sailing-navigation-data KV (owner explicitly chose shared namespace). Production catalog, NOAA HEAD, USGS HEAD 200; unauthorized POST 401. HTTP 201 not observed in preview UI but KV writes confirmed. Full downloads/authenticated production export pending. NAVIGATION_USERS secret configured; rotate partially exposed token before ongoing use. No further deployment by agent.
**Current task:** Issue #42 / draft PR #43, feature/issue-42-navigation-worker, base 83656888. Browser token session management and selected Saved View export candidate, tests and CI. All phases stay in same PR by owner direction; Homepage policy v1.2.2 verified. Owner local state inaccessible.
**Mac acceptance:** owner screenshot verified controls, three local views and session token entry; authenticated browser export pending.
**Preview:** owner confirmed stable Pages alias https://feature-issue-42-navigation.sailing-gps-map.pages.dev; HTTP exception reverted before Worker deployment. Production Worker 87cfdeaf observed active before configuration; HTTPS allowlist configuration not yet independently verified.
**Next proposed phase:** exact-head CI and owner HTTPS preview authenticated export; then list/get/delete for views and later GPX adapters. No FINISH until integrated feature accepted. Semantic version remains 1.6.0 during development; target 1.7.0 MINOR.
**Other future ideas:** optional online Streets, Hybrid overlay, NOAA overview pyramid.
