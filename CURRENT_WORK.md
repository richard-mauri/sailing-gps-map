# CURRENT_WORK — Sailing GPS Map

**Updated:** 2026-11-23  
**Repository:** https://github.com/richard-mauri/sailing-gps-map  
**Integration / production source:** `gh-pages`  
**Verified merged baseline:** `b65b41abfd505719569a5c84662051a7fe9e30a0` (Issue #2 / PR #5 merge)  
**Active documentation work:** [Issue #6](https://github.com/richard-mauri/sailing-gps-map/issues/6), [draft PR #7](https://github.com/richard-mauri/sailing-gps-map/pull/7), branch `docs/issue-6-current-work-post-finish`, targeting `gh-pages` (verify latest head SHA and exact-head CI on GitHub).  
**Completed feature work:** [PR #5](https://github.com/richard-mauri/sailing-gps-map/pull/5) **merged**; [Issue #2](https://github.com/richard-mauri/sailing-gps-map/issues/2) **closed**. The old `feature/issue-2-preserve-map-view` remote branch is absent from the latest branch search.

## Current application baseline

Static Leaflet / raster PMTiles / localForage / Workbox browser application. The owner uses Cloudflare Pages and reports `https://gps.themauris.org` as the custom hostname; `gh-pages` is the configured production source. PR #5 was merged into `gh-pages` on 2026-11-23. This may initiate automatic Cloudflare deployment, **but the actual Cloudflare deployment outcome and live hostname version have not been independently verified**. No DNS/tunnel or release configuration was changed as part of FINISH.

Merged features from Issue #2:

- **GPS recenter** preserves the exact current zoom; selectable GPS following is **Off**, **Follow at Edge** (default, 10% viewport margin), or **Continuous Follow**. Manual dragging suspends automatic following until the GPS bullseye is tapped. GPS permissions and browser foreground restrictions still apply.
- **Discrete chart zoom buttons**: touch-sized +/− in the bottom-right controls, one integer Leaflet zoom level per tap. Zoom-out stops at the active PMTiles archive's recorded native minimum (14 for the existing NOAA z14–z15 archive); zoom-in may overzoom raster tiles. Fractional pinch zoom remains available.
- **Saved last view**: center and exact zoom in `localStorage.savedMapView`, restored after asynchronous map/layer selection; explicit `?map=` URL handling remains.
- **Saved Views**: one bottom-right bookmark icon opens a compact dismissible popup. Eight persistent, named lat/lng/zoom positions use `localStorage.namedMapViews`, with circular Previous/Next, Go, Save Current, Replace, Rename and Delete. Navigating to a saved view suspends automatic GPS follow. No existing view is silently overwritten at capacity.
- The previous misleading four-arrow **Chart Coverage** button was removed. The chart import/selection fit helper still observes the archive minimum native zoom. Genuine low-zoom chart overview tiles **have not been generated**.

## Verification and acceptance — keep distinctions

- **Exact merged feature head:** `929b984b7665f0b817faf832e5ac104035f96b6b` (PR #5). Both [PR CI #45246795216](https://github.com/richard-mauri/sailing-gps-map/actions/runs/45246795216) and [push CI #45246779751](https://github.com/richard-mauri/sailing-gps-map/actions/runs/45246779751) **passed** at that head before the merge. Merge commit: `b65b41abfd505719569a5c84662051a7fe9e30a0`.
- **Owner Mac Safari:** confirmed that Saved Views survive stopping/restarting the Node local server and closing/reopening the browser tab. Prior manual chart/GPS usability feedback led to changes included in PR #5. Do not infer full GPS-follow or zoom-button acceptance from persistence alone.
- **Previously verified iPhone Safari baseline:** imported `sailinggo-noaa-z14-z15.pmtiles` and reopened it offline with GPS in a Safari bookmark before these changes. **Updated feature acceptance on iPhone Safari, post-merge offline testing, and production-hostname verification remain unverified.**
- Browser origin storage is independent: saved views/PMTiles on `localhost`, preview domains and `gps.themauris.org` do not automatically transfer. Avoid clearing Safari site data during tests.
- No standalone PWA GPS fix is claimed; the previously observed Home Screen standalone geolocation denial is separate. iOS background/locked-screen continuous GPS remains unguaranteed.

## Data safety and workflow

- Preserve browser IndexedDB PMTiles, localStorage settings, offline service-worker cache, owner-local uncommitted/unpushed changes, and the validated `sailinggo-noaa-z14-z15.pmtiles` archive. Do **not** modify the independent SailingGo cache `~/projects/sailing-go/cache/nautical_tiles/`.
- The GitHub connector cannot inspect the owner's Mac checkout or local uncommitted files. Confirm the **actual** repo directory and run `git status --short --branch` before any fetch, checkout, pull or cleanup; never force reset.
- Current merged Homepage policy: [`richard-mauri/homepage` `main` `SUITE_DEVELOPMENT_POLICY.md`](https://github.com/richard-mauri/homepage/blob/main/SUITE_DEVELOPMENT_POLICY.md), v1.1.0 as verified 2026-11-23. `AGENTS.md` adopts that policy by reference; `DEVELOPMENT.md` documents Node-only tests and a Node local static server. `README.md` remains the upstream usage guide.
- Issue #6 is **documentation-only**. Its draft PR requires passing CI at the exact latest head and explicit owner **FINISH** before merge/Issue closure/branch deletion. No changes to application JS/CSS, chart data, browser storage, service-worker revisions, DNS, production settings, semantic version, tag or release are authorized.

## Pending work

1. **Current phase — Issue #6:** finish this factual documentation reconciliation, pass exact-head GitHub CI, hand off safe Mac review commands, and await separate owner FINISH. Do not treat a draft PR as merged.
2. **Owner acceptance:** verify the merged features on Mac/iPhone Safari with active NOAA charts: precise zoom preservation, all follow modes and manual pan behavior, bottom-right controls, Saved Views save/wrap/go/replace/delete, reload, and offline behavior. Check actual deployment at `gps.themauris.org` independently. A local server restart test proves Saved Views persistence, not a production deployment.
3. **Separate future scope, not implemented:** genuine low-zoom NOAA-derived overview tiles without changing the validated archive or SailingGo cache; a compact GPS instrument overlay (coordinates/time/SOG/fix status); foreground trip recorder with local trip persistence and GPX export.

For the next session, verify `gh-pages`, Issue #6 and its PR, head SHA and exact-head CI directly on GitHub; `CURRENT_WORK.md` is a snapshot rather than authority for live status.
