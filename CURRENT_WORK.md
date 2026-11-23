# CURRENT_WORK — Sailing GPS Map

**Updated:** 2026-11-23  
**Repository:** https://github.com/richard-mauri/sailing-gps-map  
**Production integration branch:** `gh-pages`  
**Verified baseline:** `d9cfe3a69c0628ecfdf97945f411ee070c43d7e2` ([PR #9](https://github.com/richard-mauri/sailing-gps-map/pull/9) merged; [Issue #8](https://github.com/richard-mauri/sailing-gps-map/issues/8) closed)  
**Active development:** [Issue #10](https://github.com/richard-mauri/sailing-gps-map/issues/10), [draft PR #11](https://github.com/richard-mauri/sailing-gps-map/pull/11), branch `feature/issue-10-bottom-gps-panel`, targeting `gh-pages` (verify latest head/CI directly on GitHub).

## Merged functionality and verified limitations

- Static Leaflet / NOAA raster PMTiles / localForage / Workbox application. Issue #2 implemented GPS bullseye recenter preserving current zoom, GPS Follow Off/Edge/Continuous with drag suspension, touch-sized discrete zoom with native NOAA z14 floor, eight-slot Saved Views, automatic last-view restore, and removal of misleading Chart Coverage button. Issue #8 changed GPS bullseye black (inactive), blue (active) and red/pause (active but follow suspended) without modifying GPS watch/zoom.
- Mac Safari Saved Views persistence was owner-verified across closing the tab and restarting local web server. Owner updated-feature acceptance on iPhone/offline, complete GPS behavior and production deployment at `https://gps.themauris.org` remain **unverified**; older iPhone bookmark baseline imported NOAA offline/GPS successfully. Mac/iPhone tests must not be conflated with GitHub CI.
- The existing NOAA `sailinggo-noaa-z14-z15.pmtiles` has only native zoom levels 14 and 15. No lower-zoom chart pyramid. Chart archive, user browser-stored PMTiles, IndexedDB, per-origin `savedMapView`, `gpsFollowMode`, `namedMapViews`, and separate SailingGo cache `~/projects/sailing-go/cache/nautical_tiles/` are protected. No changes to chart files, browser storage, service configuration, Cloudflare, DNS, tags or versions.

## Issue #10 — active scoped NEXT

- Owner requested a **small bottom-left panel combining speed, current latitude/longitude and the preexisting map range/scale** instead of showing coordinates in Info. Track recording Start/Stop and GPX export are later separate work.
- Development branch changes: `assets/js/app.js` adds a compact bottom-left Leaflet GPS panel; displays latitude/longitude in five-decimal N/S E/W notation and GPS-reported SOG in knots (m/s × 1.9438444924) from raw Leaflet `locationfound` fixes supplied by the already-running Locate Control (including stationary updates), with honest `GPS off`, `Acquiring GPS`, `GPS live` and `GPS stale` states. Invalid/unavailable speeds show dash, not zero; 15-second stale timeout replaces speed with dash. GPS stop clears values. A five-second UI refresh rechecks freshness without creating another geolocation watch.
- The **original Leaflet scale DOM node** is moved inside the panel. It remains Leaflet-managed and responsive to pan/zoom, retaining native scale and metric/imperial choices. `assets/css/app.css` provides a responsive white translucent strip respecting the already-existing bottom-left iPhone safe area; does not add GPS controls to the right side. `tests/map-view.test.cjs` checks conversion, coordinates, unavailable speed, stale and inactive states and native scale placement. `service-worker.js` revises JS/CSS Workbox cache entries.
- `ARCHITECTURE.md` and `DEVELOPMENT.md` describe behavior and Mac/iPhone Safari acceptance checks. `AGENTS.md` and `README.md` remain unchanged. Current Homepage policy is [`SUITE_DEVELOPMENT_POLICY.md` on `richard-mauri/homepage` `main`](https://github.com/richard-mauri/homepage/blob/main/SUITE_DEVELOPMENT_POLICY.md), v1.1.0, read in full on 2026-11-23; shared policy is never copied here.
- **Risks/acceptance:** Leaflet live scale may move incorrectly or stop updating after DOM relocation, overflow of iPhone bottom controls, browser geolocation speed unavailable, indoor/stationary fix jitter, stale updates in background Safari, and service worker refresh. Test with and without NOAA PMTiles; preserve imported browser maps. Mac and iPhone Safari owner acceptance pending. This is **not merged or deployed** until explicit scoped owner FINISH.
- GitHub connector cannot see the owner's local Mac files, uncommitted or unpushed work. Assume checkout `~/projects/sailing-gps-map` only as a suggested directory; first run `git status --short --branch` and stop for local changes. Never reset or force checkout.

## Next future phase — not included in Issue #10

A foreground trip recorder with **Start/Stop**, optional live track line, local persistence and GPX export (requirements and platform reliability to be agreed). The GPS panel intentionally displays speed/position without requiring a recording session. Genuine low-zoom NOAA chart overview is separate and may not replace or regenerate the validated NOAA archive without approval.

## Handoff

After final code/documentation commit, verify the draft PR's exact head SHA and **passing** GitHub Actions checks before owner Mac test handoff; older green runs are not sufficient. Mac: branch checkout on a clean tree, Node syntax/JSON/tests and `npx --yes http-server . -a 127.0.0.1 -p 8000 -c-1` as described in `DEVELOPMENT.md`. On Mac/iPhone Safari test scale placement and zoom responsiveness, speed in knots, lat/lon from GPS independent of map drag, inactive/acquiring/stale/disabled speed and preservation of GPS follow and Saved Views. No merge, Issue closure, branch deletion, deployment, tag or release is authorized by NEXT.
