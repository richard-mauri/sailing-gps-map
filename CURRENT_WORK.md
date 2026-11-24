# CURRENT_WORK — Sailing GPS Map

**Updated:** 2026-11-23  
**Repository:** https://github.com/richard-mauri/sailing-gps-map  
**Integration branch:** `gh-pages`  
**Baseline before this work:** `55066953a154a9f8342030311fc87870dfc4e048` — [PR #18](https://github.com/richard-mauri/sailing-gps-map/pull/18) merged, Issue #17 closed.  
**Active scoped NEXT:** [Issue #20](https://github.com/richard-mauri/sailing-gps-map/issues/20), [draft PR #21](https://github.com/richard-mauri/sailing-gps-map/pull/21), branch `feature/issue-19-gpx-import-stats-mph`, targeting `gh-pages` (verify final head and CI on GitHub). The branch was named before the GitHub Issue number was returned; Issue #20 is the authoritative scope.  
**Concurrent work:** [draft docs-only PR #14](https://github.com/richard-mauri/sailing-gps-map/pull/14) / Issue #13 remains open and untouched. Its documentation may conflict with current feature docs; reconcile separately before that PR's FINISH.

## Current merged functionality and owner acceptance

- Static Leaflet/NOAA offline PMTiles browser map (NOAA native z14–15), GPX **export** from browser-local named saved tracks, Show/Hide previously saved routes, REC and foreground GPS recording, GPS follow Off/Edge/Continuous, saved views, imperial Leaflet scale, +/− disabled at native/300-foot chart-scale limits, and GPS panel. Merged Info version is **1.1.0** as of PR #18.
- Owner successfully recorded a first road trip and **exported GPX from iPhone Safari** at `https://gps.themauris.org`. The original saved recording resides in that iPhone origin's `localStorage.gpsSavedTracks`; the exported GPX file is a separate portable copy. Import on Mac is not in merged production code until owner FINISH and Cloudflare deployment are verified.
- Browser storage per origin means iPhone `gps.themauris.org` and Mac `gps.themauris.org` have independent storage despite identical hostname. Preview/localhost storage is also separate. Never clear Safari website data to troubleshoot.

## Issue #20 — current feature development

- New **Import GPX** file picker in Info > Saved tracks reads a local timestamped GPX XML track and adds it to existing `gpsSavedTracks` in one atomic storage write. Safeguards reject unsafe XML/DTD entities, invalid locations and timestamps, oversize files, too many fixes, duplicate track names, capacity exhaustion and storage failures. Existing tracks and unsaved `gpsTrackDraft` are preserved; imported track is displayed only if recorder is idle. No new map service, network API, cloud sync or imported PMTiles edits.
- Show **cumulative saved-trip distance in statute miles** (haversine sum across consecutive accepted points) and **elapsed time between first and last recorded timestamps** in the bottom-left panel and Info when a saved track is *displayed*. Hide route = hide stats; unsaved drafts are never confused with saved display stats.
- Change **GPS SOG from knots to mph**, using the browser geolocation speed in m/s × 2.2369362921; keep dash for missing/invalid speed and `0.0 mph` for actual zero. Imperial distance scale remains feet/miles, and record sampling still uses meters internally for accuracy and movement thresholds.
- **Version 1.2.0 candidate** for this NEXT; no tag/release. Workbox precache revisions advanced for JS/CSS. Feature files: `assets/js/app.js`, `assets/css/app.css`, `tests/map-view.test.cjs`, `service-worker.js`, `ARCHITECTURE.md`, `DEVELOPMENT.md`, `CURRENT_WORK.md`. `AGENTS.md` and `README.md` reviewed unchanged. Homepage merged-main policy `SUITE_DEVELOPMENT_POLICY.md` v1.1.0 read before changes.
- Tests cover mph conversion, legacy recording workflow, distance/time, XML validation, duplicate import rejection and cache syntax; exact latest PR head and GitHub Actions runs must be verified after final updates. CI cannot prove Safari file-picker behavior.

## Data safety and next acceptance

- Protect browser localForage `maps/saved_maps` NOAA archives, `map`, `savedMapView`, `namedMapViews`, `gpsFollowMode`, `gpsTrackDraft`, `gpsSavedTracks`, retained original exported GPX file, and separate SailingGo chart cache `~/projects/sailing-go/cache/nautical_tiles/`. Do not clear site data, migrate or overwrite records, change auth/DNS/Cloudflare or restart services.
- Owner Mac working-tree/unpushed state cannot be inspected through GitHub. Suggested directory `~/projects/sailing-gps-map` must be checked. No force checkout/reset. Review any distinct modifications before local pull.
- Owner Mac Safari: choose a copied disposable GPX track, import, display route and summary, verify mph, hide and show stats, reload, round-trip export and reject duplicate. Test stopped draft preservation. iPhone Safari import acceptance remains unverified. Mac and iPhone versions share the same URL but **not** their localStorage. GPX import is a *manual transfer*, not automatic synchronization.

## Potential future street maps and hybrid charts — ideas only, not approved implementation

Owner discussed the limitations of displaying road-trip GPS tracks on nautical raster imagery and wants to evaluate an optional **street-map** view. The current upper-right Leaflet base-layer selector already supports multiple imported **raster** PMTiles base maps, but does **not** include a built-in streets base map. The Import Map button accepts raster PMTiles and GeoJSON overlays, not street-map vector PMTiles directly. Do not imply any street-map provider, layer, cached tile backend, or hybrid mode already exists.

Candidate display modes for a future scoped design: **Nautical** (existing offline NOAA raster), **Streets** (online street-map tiles or a regional street dataset), and **Hybrid** (NOAA raster plus **transparent, selectively rendered OSM-derived vector** roads, road/bridge labels and land features; no opaque vector background). The GPS position and saved/red route should overlay either base map or hybrid layers, with selected mode and view handled without modifying browser-stored tracks or downloaded nautical PMTiles. The chart-native z14 floor and 300-ft scale ceiling must apply only where suitable for nautical imagery, not incorrectly constrain a street-only view. Evaluate label collisions, bridge/shore alignment, overlay legibility and priority of depth soundings/navigation aids before implementing hybrid.

Tile/data architecture options remain undecided: direct online Leaflet street tiles from a provider allowing the intended use; a separately authorized Go tile proxy with persistent disk cache/Cloudflare Tunnel and provider-approved caching; or regional OSM-derived vector PMTiles hosted by Cloudflare R2/object storage using HTTP range requests. Vector PMTiles require a suitable vector renderer (e.g. MapLibre integration or Protomaps Leaflet vector support), unlike today's raster-only archive integration. OpenStreetMap's public tile service has caching/proxy/bulk download usage restrictions; do not repurpose it as an unrestricted proxy cache. Offline street maps are a separate substantial task. Google Street View is photographic imagery and **not** equivalent to a street-map layer.

**Scope boundary:** these are discussion/design ideas only. No street-map implementation, server, provider contract, Cloudflare tunnel, R2 bucket, layer toggle or additional PR is authorized by FINISH #21. Start a separately scoped Issue/branch only upon owner NEXT for that feature. Existing draft docs PR #14 remains distinct and may need reconciliation with the merged CURRENT_WORK.

## Handoff and approval

Owner has explicitly requested **FINISH for PR #21**, subject to latest-head CI, protection/review and merge-safety verification. After verifying exact-head checks, merge **PR #21 only** into `gh-pages`, close **Issue #20 only**, and delete its short-lived branch only if safely merged and unused. The actual merge SHA, Issue state, branch-cleanup result and Cloudflare/owner Safari verification must be reported after observing them, not pre-claimed in this file. No tag, separate release, manual deployment, street-map work or changes to PR #14 are authorized. The Mac/iPhone browser data remains local and must not be cleared.
