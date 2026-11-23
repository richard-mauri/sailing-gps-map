# CURRENT_WORK — Sailing GPS Map

**Updated:** 2026-11-23  
**Repository:** https://github.com/richard-mauri/sailing-gps-map  
**Default / production integration branch:** `gh-pages`  
**Active branch:** `feature/issue-2-preserve-map-view`  
**Active Issue:** [#2 — Restore last map view and preserve GPS zoom](https://github.com/richard-mauri/sailing-gps-map/issues/2)  
**Active PR:** [Draft PR #5 — preserve zoom and restore last view](https://github.com/richard-mauri/sailing-gps-map/pull/5), base `gh-pages`, head `feature/issue-2-preserve-map-view` (verify latest head SHA and checks live)

## Verified baseline and operations

- Initial CI [PR #1](https://github.com/richard-mauri/sailing-gps-map/pull/1) and agent/documentation [PR #4](https://github.com/richard-mauri/sailing-gps-map/pull/4) were merged. Last verified `gh-pages` base before Issue #2: `a3fb5d41550729f3fd7624caee487fa6fafde689`.
- Current policy: [Homepage `main` `SUITE_DEVELOPMENT_POLICY.md`](https://github.com/richard-mauri/homepage/blob/main/SUITE_DEVELOPMENT_POLICY.md), read in full on 2026-11-23. `AGENTS.md` is the mandatory repository entry; `DEVELOPMENT.md` supplies static-site instructions, with no Go build.
- Owner reports Cloudflare Pages is configured for `sailing-gps-map`, with custom hostname `https://gps.themauris.org`; Mac Safari successfully loaded the app and permitted location. **Independent new-domain and iPhone acceptance are unverified**. A merge to `gh-pages` may automatically deploy, so **do not merge without explicit scoped `FINISH`**.
- Existing static Leaflet / raster PMTiles / localForage / Workbox architecture and NOAA chart remain unchanged. Mac Safari located position at a 100-foot scale after GPS bullseye click when the prior scale was ~3,000 feet: this is the Issue #2 reproduction.
- Previously verified on iPhone Safari bookmark: imported `sailinggo-noaa-z14-z15.pmtiles` charts display and reopen offline, GPS works. Standalone installed Home Screen PWA geolocation had a separate denial; don't revisit unless requested. iOS Safari background/lock continuous GPS tracking is not guaranteed.
- Protect imported browser IndexedDB archives, localStorage and service-worker caches; separate SailingGo cache `~/projects/sailing-go/cache/nautical_tiles/` and original NOAA PMTiles archive are not modified. Owner-local Git working tree and exact checkout directory are inaccessible to the GitHub connector; never overwrite uncommitted or unpushed work.

## Issue #2 change under review — not deployed

- `assets/js/app.js`: set `keepCurrentZoomLevel: true` so the GPS bullseye pans to current position at the **exact current scale**. No fixed zoom 15/18; `locateOptions.maxZoom: 18` removed.
- `assets/js/app.js`: save center and numeric zoom in localStorage key `savedMapView` after post-initialization moves. During startup wait until localForage saved maps have been processed and selected `fitBounds()` has finished before restoring view. Reject malformed stored coordinates/zoom and tolerate storage errors. An explicit `?map=` URL takes priority.
- `service-worker.js`: revise the application JS precache entry so a later approved deployment updates offline code.
- `tests/map-view.test.cjs` and `.github/workflows/ci.yml`: add dependency-free Node regression tests of saved view and locate-control invariants and run them in CI.
- `ARCHITECTURE.md`, `DEVELOPMENT.md`, this file: describe implemented behavior, hosting and owner testing.
- **Risk:** session storage permissions, service-worker update timing, asynchronous map load and GeoJSON/import bounds, Safari location and chart coverage. CI checks are not equivalent to actual Mac/iPhone GPS and offline tests.

## Verification / handoff state

- Owner Mac and iPhone Safari acceptance of the **Issue #2 feature branch** is **not yet performed**.
- The branch passed Node syntax, JSON, required-file and new view-state regression checks in initial exact-head GitHub Actions push/PR runs on 2026-11-23. After any further push, reverify latest-head results live. Owner Mac tests and Safari/offline acceptance remain unverified.
- The README remains the upstream usage guide and was reviewed, not changed.
- Owner local directory is **not verified**; likely `~/projects/sailing-gps-map`. Review `git status --short --branch` and preserve all local work before checkout. See `DEVELOPMENT.md`.

## Immediate next actions

1. Validate GitHub Actions checks against the **latest exact head SHA** of the Issue #2 draft PR, and fix any failures on that same branch.
2. Owner retrieves the branch safely on Mac, tests on an isolated secure-context preview (Cloudflare Pages preview if available), and verifies bullseye **recenter without zoom**, restart center/zoom restoration, NOAA import, and offline Safari behavior on Mac and iPhone. Do **not** assume a production `gps.themauris.org` code change until approved deployment.
3. After owner approval, `FINISH` the scoped PR: verify exact head, merge, close completed Issue #2, safely clean up only this branch, and give owner restoration commands. GitHub Pages/Cloudflare promotion implications require owner awareness/approval.
4. Later, separate Issues: GPS instrument overlay, foreground trip recording and GPX export.

Do not treat drafted, CI-passed, locally tested, merged, automatically deployed, and released as interchangeable states.
