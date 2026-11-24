# CURRENT_WORK — Sailing GPS Map

**Updated:** 2026-11-24  
**Repository:** https://github.com/richard-mauri/sailing-gps-map  
**Integration branch:** `gh-pages`  
**Verified merged baseline:** `70cbc677a8228786f53ccccefac939209159310a` — PR #23 merged, v1.2.1.  
**Scoped work:** [Issue #24](https://github.com/richard-mauri/sailing-gps-map/issues/24), `feature/issue-24-track-up`, target `gh-pages`. Owner NEXT authorizes Track-up orientation and compact Info dialog, including owner-provided sailboat image. Draft [PR #25](https://github.com/richard-mauri/sailing-gps-map/pull/25) active; final exact-head CI pending. No merge authorization.

## Current feature and evidence

- Existing raster PMTiles import and independent layer selection already support USGS Topo as well as NOAA. Owner successfully imported and rendered USGS on Mac Safari under v1.2.0; switching reset the viewport.
- Standalone USGS Topo Go v6 generated `sailinggo-usgs-topo-z14-z15.pmtiles` (186.1 MB decimal / 177 MiB), 11,693 tile coordinates (11,685 native, eight nearest-neighbor parent-derived with provenance), JPEG 90, z14–15, matching NOAA footprint. Both archives reside in owner Downloads. Acquisition utility, data and caches are outside this repository; bulk export experiments are separate.
- Runtime correction commit `0315c343b76b784757abbd3cc553240dfa2815d6` removes coverage fitting from ordinary baselayerchange, retains import fitting and existing chart zoom restrictions, sets Info v1.2.1 and Workbox app.js revision 11.24.26.1. Owner reported syntax and all 47 regression tests passed. Static assertion prevents the original recentering call; owner subsequently confirmed iPhone import and viewport preservation after stale cached code refreshed.
- Scope includes app.js, service-worker.js, tests/map-view.test.cjs and affected architecture/development/handoff documentation. Existing branch was created before Issue registration; Issue #22 and PR #23 reconcile that workflow departure. No additional runtime feature or archive upload.
- PR #23 exact-head CI #222 passed; Issue #22 closed and remote branch deleted.

## Protected data and owner acceptance

Preserve localForage `maps/saved_maps`, NOAA/USGS archives, `gpsSavedTracks`, `gpsTrackDraft`, `map`, `savedMapView`, `namedMapViews`, `gpsFollowMode`, GPX backups and all other browser data. Mac and iPhone storage are origin/device-specific. Never clear Safari site data for updates. Separate SailingGo app/cache, Cloudflare/DNS/tunnel configuration, credentials and publishing settings remain untouched. Owner last reported clean synchronized feature branch; live Mac filesystem cannot be inspected by connector.

Owner confirmed iPhone USGS import and center preservation. USGS offline reopening and corrected Mac switching remain unverified. No separate deployment, tag or release is authorized. Cloudflare Pages may publish automatically from gh-pages.

## Existing functionality and future scope

PRs #11, #16, #18 and #21 delivered GPS follow, recording, Saved Views, imperial scale/chart zoom limits, saved-track Show/Hide, GPX export/import, mileage/time and mph SOG. Owner previously recorded a road trip in iPhone Safari and imported GPX on Mac. GPS background/locked-screen tracking is not guaranteed. PR #14 documentation reconciliation is merged; no longer active.

Optional online Streets, transparent Hybrid vector road overlays and a lower-zoom overview pyramid remain separate future ideas, not approved implementation. No OSM proxy, vector renderer or server is introduced by Issue #22.

## Issue #24 development scope

Investigate pinned, licensed Leaflet rotation support with no online runtime dependency. Track-up uses valid GPS COG, not magnetic heading; preserve viewport, overlays, follow modes and touch gestures. Compact Info header, orientation selector and state-aware recording/saved-track actions; replace Info logo only with optimized owner photo. Runtime implementation, local MIT vendor bundle/license, compact CSS and owner sailboat JPEG (inline) committed. Tests cover GPS orientation threshold, smoothing, preference, harness viewport invariance, selector guards and offline loading. CI #236 passed syntax, 49/50 tests; isolated GPS harness lacked orientation callback, corrected in 400e0d43 with callback assertion. Final head CI and actual Mac/iPhone rendering/rotation remain unverified. Version remains 1.2.1 under NEXT; branch preview must not be confused with production.

Owner Mac UI feedback after CI #247 (head 16cbbd47): compact Info and photo rendered; relocate map chooser to Info to reclaim upper-right chart area. Live Track-up difficult on stationary Mac. Follow-up adds map/confirmed deletion and GeoJSON visibility in Info, explicit baselayerchange dispatch, loopback-only rotation diagnostic and tests. Final exact-head CI and renewed owner UI acceptance pending.
