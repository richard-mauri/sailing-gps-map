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

- `assets/js/app.js`: GPS bullseye pans to current position at the **exact current scale**, without fixed GPS zoom 15/18. The Locate plugin keeps the GPS marker/accuracy circle and watchPosition active, but **does not auto-pan**; application follow modes are `Off`, default `Follow at Edge` (10%-viewport margin), and `Continuous Follow`, selectable in the Info dialog and persisted in `localStorage.gpsFollowMode`. Dragging the map pauses follow until next bullseye click. First click requests permission and recenters on the next GPS fix; cached fixes allow subsequent one-shot recentering. A location outside archive bounds is allowed (white chart is possible where no tiles exist).
- `assets/js/app.js` + `assets/css/app.css`: New 56px **+ / −** zoom controls in the **bottom-right stack beneath GPS** let Mac and iPhone Safari jump between **whole Leaflet zoom levels**, about 2× per click. With active NOAA chart, zoom-out stops at native z14; zoom-in can overzoom beyond z15. Fractional pinch positions round to the next integer on +/−. Existing chart coverage and GPS controls remain separate. Workbox JS and CSS precache revisions were refreshed. The owner has **not yet tested this control**.
- `assets/js/app.js`: The prior four-arrow **Chart Coverage button has been removed** because centering the archive-wide geographic bounding box at native zoom showed only a confusing partial chart. The bounded initial chart-fit helper remains for import/layer selection, and genuine low-zoom overview tiles are a separately scoped future project; no tiles were regenerated. The previous `setMaxBounds` restriction remains removed.
- `assets/js/app.js`: save center and numeric zoom in localStorage key `savedMapView` after post-initialization moves. During startup wait until localForage saved maps have been processed and selected `fitBounds()` has finished before restoring view. Reject malformed stored coordinates/zoom and tolerate storage errors. An explicit `?map=` URL takes priority.
- `service-worker.js`: revise the application JS precache entry so a later approved deployment updates offline code.
- `tests/map-view.test.cjs` and `.github/workflows/ci.yml`: add dependency-free Node regression tests of saved view, locate-control invariants, GPS mode persistence/edge behavior/manual-pan pause and chart minimum zoom safeguards; run via GitHub CI.
- `ARCHITECTURE.md`, `DEVELOPMENT.md`, this file: describe implemented behavior, hosting and owner testing.
- **Risk:** session storage permissions, service-worker update timing, asynchronous map load and GeoJSON/import bounds, Safari location and chart coverage. Owner screenshot on 2026-11-23 confirmed the old bottom-right four-arrow button displayed a geographically arbitrary-looking partial view, prompting its retirement and move of +/− from upper-left. CI checks are not equivalent to actual Mac/iPhone GPS and offline tests.

## Saved Views popup — owner-approved current development phase

- A **single bottom-right bookmark icon** opens a compact SweetAlert2 popup. The underlying chart remains unobstructed whenever the popup is closed.
- Up to **eight named center/zoom locations** are saved per browser origin in `localStorage.namedMapViews`. Previous/Next wrap around without moving the map; **Go** applies exact saved center/zoom, closes the popup and suspends automatic GPS following until bullseye is tapped.
- Save Current prompts for a name, does not overwrite when full. Explicit Replace/Delete require confirmation, and Rename is available. Names are displayed through `textContent` for injection safety. Invalid storage is ignored, and storage errors do not destroy imported charts.
- Added regression tests for persistence, wraparound, exact restoration, capacity, safe replacement, deletion, bad records, and popup wiring; revised Workbox JS/CSS cache entries.
- This is **part of existing Issue #2 and draft PR #5**, not a separately merged or deployed feature. Owner Mac/iPhone UI, GPS and offline acceptance **not yet performed for this revision**.

## Verification / handoff state

- Owner reports local Mac test of the *earlier* GPS keep-zoom version: bullseye preserved zoom but sometimes snapped back; button below it reset to a blank zoomed-out view. This new follow-mode and chart-floor revision **has not been tested by the owner** on Mac or iPhone Safari. Requested behavior and PR are revised accordingly.
- Earlier commits passed Node syntax but newly extended tests exposed `Cannot access 'map' before initialization`. That defect has been fixed, and subsequent PR/push CI passed at a later head. Always reverify the exact latest PR head SHA, current run ID, and conclusion from GitHub after the final documentation change. Owner Mac tests and Safari/offline acceptance remain unverified.
- The README remains the upstream usage guide and was reviewed, not changed.
- Owner local directory is **not verified**; likely `~/projects/sailing-gps-map`. Review `git status --short --branch` and preserve all local work before checkout. See `DEVELOPMENT.md`.

## Immediate next actions

1. Validate GitHub Actions checks against the **latest exact head SHA** of Issue #2 draft PR #5, including the new eight-slot Saved Views regression tests; fix any failures on that same branch. Node regression tests previously exposed and corrected a map-construction ordering bug. The new zoom-control tests also caught an overview-test boundary mismatch, corrected without weakening tests; final exact-head CI must pass. A passing check on any earlier commit is not sufficient for the current revision.
2. Owner safely fetches the revised branch and tests Mac Safari plus secure iPhone preview (Cloudflare Pages branch preview if available): bottom-right +/− 1-level zoom stepping and NOAA z14 minimum, fractional pinch rounding, GPS Off/Edge/Continuous setting and persistence, first/repeated bullseye clicks at unchanged zoom, manual pan pause and resume, absence of the misleading four-arrow Chart Coverage control, last view restoration, PMTiles import and offline Safari. Do **not** assume a production `gps.themauris.org` code change until approved deployment.
3. After owner approval, `FINISH` the scoped PR: verify exact head, merge, close completed Issue #2, safely clean up only this branch, and give owner restoration commands. GitHub Pages/Cloudflare promotion implications require owner awareness/approval.
4. Later, separate Issues: GPS instrument overlay, foreground trip recording and GPX export.

Do not treat drafted, CI-passed, locally tested, merged, automatically deployed, and released as interchangeable states.
