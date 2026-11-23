# CURRENT_WORK — Sailing GPS Map

**Updated:** 2026-11-23  
**Repository:** https://github.com/richard-mauri/sailing-gps-map  
**Integration branch / Cloudflare Pages production source:** `gh-pages`  
**Verified pre-Issue #8 merged baseline:** `4845afb56831afbddc046b87a20b445c8a577e3a` (documentation PR #7 merge)  
**Current feature closeout:** [Issue #8](https://github.com/richard-mauri/sailing-gps-map/issues/8) / [PR #9](https://github.com/richard-mauri/sailing-gps-map/pull/9) — owner issued explicit **FINISH** on 2026-11-23. Changes were implemented on `feature/issue-8-gps-follow-indicator` targeting `gh-pages`. Verify final merge SHA, Issue state and remote branch status on GitHub; this document does not substitute for those live records.

## Merged application baseline

- [PR #5](https://github.com/richard-mauri/sailing-gps-map/pull/5) merged into `gh-pages` at `b65b41abfd505719569a5c84662051a7fe9e30a0`; [Issue #2](https://github.com/richard-mauri/sailing-gps-map/issues/2) is closed. GPS bullseye recenter without zoom change, GPS Follow Off/Edge/Continuous, manual drag suspension, bottom-right discrete +/− chart zoom, saved automatic center/zoom, eight-slot Saved Views popup, and removal of misleading four-arrow Chart Coverage button are included.
- [PR #7](https://github.com/richard-mauri/sailing-gps-map/pull/7) merged at `4845afb56831afbddc046b87a20b445c8a577e3a`; [Issue #6](https://github.com/richard-mauri/sailing-gps-map/issues/6) is closed. It corrected the prior handoff record only; no runtime changes.
- Browser data: imported raster PMTiles remain in localForage/IndexedDB; `map`, `savedMapView`, `gpsFollowMode` and `namedMapViews` are independent per-origin localStorage settings. Preserve the validated NOAA `sailinggo-noaa-z14-z15.pmtiles` archive (native z14–z15 only); separate SailingGo and its `~/projects/sailing-go/cache/nautical_tiles/` remain out of scope. Chart overview tiles below z14 have not been generated.
- Owner reported Cloudflare Pages and `https://gps.themauris.org`; an actual new production deployment and updated-feature acceptance there have not been independently verified. No Cloudflare, DNS, tunnel, version or release changes are authorized.
- Owner personally confirmed Saved Views persist in Mac Safari after stopping/restarting local web server and closing/reopening Safari tab. iPhone Safari baseline NOAA offline/GPS behavior was previously confirmed, but new Issue #2 features on iPhone and offline have **not** received equivalent acceptance. Do not conflate CI with iPhone or live-site behavior.

## Issue #8 delivered feature: visible GPS follow suspension

- Owner observed the GPS bullseye **black and no location marker** before activation, then **blue with location marker** after activation and location permission. With Follow at Edge selected, user dragging pauses follow, but the bullseye remained blue without indicating it.
- Implemented a **red bullseye with pause badge** only when GPS control is active and automatic following was suspended by user map drag. Keep black (GPS inactive) and blue (GPS active, not suspended). Mode Off deliberately disables auto-follow but should remain blue while GPS is on. Clicking the bullseye clears suspension and resumes auto-follow in Edge/Continuous, with zoom and GPS location behavior unchanged. GPS deactivate must clear red and return black. Tooltip/aria-label must announce state.
- Implemented as part of Issue #8 / PR #9: state-derived control class and accessibility labels in `assets/js/app.js`, local CSS for red/pause badge, tests in `tests/map-view.test.cjs`, Workbox JS/CSS cache revisions, and updated architecture and Safari acceptance guidance. The vendor Locate Control is left untouched.
- **Regression risks and remaining owner acceptance:** Leaflet Locate Control click/stop behavior, cached GPS fixes, GPS mode Off, service worker updates, Safari geolocation permission, the marker continuing during suspended mode, and iPhone CSS rendering. Owner Mac/iPhone acceptance of this new UI is pending.
- Issue #8 does **not** implement new track recording, live speed displays or latitude/longitude UI.

## Next requested features — separately scoped after Issue #8

- A lightweight **track Start/Stop** control with foreground recording, optional route line, safe persistence and eventually GPX export (design decisions pending).
- **Speed** (GPS SOG) with units and stale-fix behavior; avoid falsely implying stationary device movement.
- **Current latitude/longitude**, likely in Info or a compact on-demand panel to avoid covering the nautical chart.
- Optional genuine low-zoom chart overview generated separately without touching the native NOAA archive or operational SailingGo cache.
- These are agenda items, **not implemented or approved as part of PR #9 FINISH**. Future features require new scoped Issues and owner NEXT.

## Verification and workflow

- Exact current Homepage policy: [`SUITE_DEVELOPMENT_POLICY.md` on Homepage `main`](https://github.com/richard-mauri/homepage/blob/main/SUITE_DEVELOPMENT_POLICY.md), v1.1.0 verified 2026-11-23. `AGENTS.md` references it, `DEVELOPMENT.md` gives Node-only verification and Safari test instructions, `README.md` retains upstream background.
- Owner explicitly authorized **FINISH for PR #9**. Its feature-head CI passed at `a1d97512ba5bec21a00eaf54db355dd63643bf60` ([PR run #45256154309](https://github.com/richard-mauri/sailing-gps-map/actions/runs/45256154309), [push run #45256142742](https://github.com/richard-mauri/sailing-gps-map/actions/runs/45256142742)). The documentation commit that updates this file changes the head: confirm **new exact-head passing CI and merge safety again** before completing FINISH. Report the final merge, Issue closure, and branch cleanup separately; no new approval is required for the already-authorized PR #9 closeout.
- GitHub connector cannot inspect owner Mac working tree. On Mac inspect `git status --short --branch` before any checkout/pull; protect all uncommitted and unpushed changes. Assumed checkout `~/projects/sailing-gps-map` is not verified.
- Owner test: activate GPS and observe black→blue, drag with Edge/Continuous to see red + pause, tap to resume blue without zoom change, switch Off to verify blue while active, deactivate GPS to black; test iPhone Safari and offline after approval. A chart image is not required to exercise the state indicator.

This file is a post-implementation closeout handoff. Consult PR #9 and Issue #8 directly for their final states and SHA; do not infer Cloudflare deployment, browser acceptance or remote branch deletion from the merge alone.
