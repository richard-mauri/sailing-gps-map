# CURRENT_WORK — Sailing GPS Map

**Updated:** 2026-11-24  
**Repository:** https://github.com/richard-mauri/sailing-gps-map  
**Integration branch:** `gh-pages`  
**Verified starting baseline:** `10dca97c08009b9d6bdaf9f4cae11e3fa1cd7bdd` — PR #14 merged, runtime v1.2.0 (PR #21).  
**Scoped work:** [Issue #22](https://github.com/richard-mauri/sailing-gps-map/issues/22), [PR #23](https://github.com/richard-mauri/sailing-gps-map/pull/23), `feature/offline-street-maps`, target `gh-pages`. Owner explicitly requested PR creation and FINISH on 2026-11-24; verify exact current PR head and CI on GitHub before merge. This checked-in snapshot precedes merge; GitHub PR and Actions records are authoritative for final disposition.

## Current feature and evidence

- Existing raster PMTiles import and independent layer selection already support USGS Topo as well as NOAA. Owner successfully imported and rendered USGS on Mac Safari under v1.2.0; switching reset the viewport.
- Standalone USGS Topo Go v6 generated `sailinggo-usgs-topo-z14-z15.pmtiles` (186.1 MB decimal / 177 MiB), 11,693 tile coordinates (11,685 native, eight nearest-neighbor parent-derived with provenance), JPEG 90, z14–15, matching NOAA footprint. Both archives reside in owner Downloads. Acquisition utility, data and caches are outside this repository; bulk export experiments archived separately.
- Runtime correction commit `0315c343b76b784757abbd3cc553240dfa2815d6` removes coverage fitting from ordinary baselayerchange, retains import fitting and existing chart zoom restrictions, sets Info v1.2.1 and Workbox app.js revision 11.24.26.1. Owner reported syntax and all 47 regression tests passed. Static assertion prevents the original recentering call; actual corrected browser viewport remains unverified.
- Scope includes app.js, service-worker.js, tests/map-view.test.cjs and affected architecture/development/handoff documentation. Existing branch was created before Issue registration; Issue #22 and PR #23 reconcile that workflow departure. No additional runtime feature or archive upload.
- GitHub exact-head CI must pass on the final documentation-inclusive head. Consult PR #23 for final head/run and merge state; do not confuse the earlier owner test result with final CI.

## Protected data and owner acceptance

Preserve localForage `maps/saved_maps`, NOAA/USGS archives, `gpsSavedTracks`, `gpsTrackDraft`, `map`, `savedMapView`, `namedMapViews`, `gpsFollowMode`, GPX backups and all other browser data. Mac and iPhone storage are origin/device-specific. Never clear Safari site data for updates. Separate SailingGo app/cache, Cloudflare/DNS/tunnel configuration, credentials and publishing settings remain untouched. Owner last reported clean synchronized feature branch; live Mac filesystem cannot be inspected by connector.

After authorized merge and normal Git cleanup, confirm Info v1.2.1 on secure Safari, import USGS independently on iPhone via Info > Import Map, retain NOAA, pan/zoom then switch both ways and verify center/scale, GPS/track state, reload and offline rendering. Mac corrected switching, iPhone import and live deployment are still unverified. No separate deployment, tag or release is authorized. Cloudflare Pages may publish automatically from gh-pages.

## Existing functionality and future scope

PRs #11, #16, #18 and #21 delivered GPS follow, recording, Saved Views, imperial scale/chart zoom limits, saved-track Show/Hide, GPX export/import, mileage/time and mph SOG. Owner previously recorded a road trip in iPhone Safari and imported GPX on Mac. GPS background/locked-screen tracking is not guaranteed. PR #14 documentation reconciliation is merged; no longer active.

Optional online Streets, transparent Hybrid vector road overlays and a lower-zoom overview pyramid remain separate future ideas, not approved implementation. No OSM proxy, vector renderer or server is introduced by Issue #22.
