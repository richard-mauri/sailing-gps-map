# CURRENT_WORK — Sailing GPS Map

**Updated:** 2026-11-23  
**Repository:** https://github.com/richard-mauri/sailing-gps-map  
**Integration branch:** `gh-pages`  
**Latest verified merged code baseline:** `a8473d77225e5322565a02fe4f7e0406d8a94727` — [PR #21](https://github.com/richard-mauri/sailing-gps-map/pull/21), Issue #20 closed.  
**Active docs-only conflict resolution:** [Issue #13](https://github.com/richard-mauri/sailing-gps-map/issues/13), [draft PR #14](https://github.com/richard-mauri/sailing-gps-map/pull/14), branch `docs/issue-13-post-merge-handoff`, base `gh-pages`. Resolve historic documentation overlap; no runtime changes or merge authorization.

## Merged functionality and owner acceptance

- PR #11 merged GPS recording, SOG instrument, follow modes, Saved Views, and track saving/deletion. PR #16 merged semantic versioning and chart-specific zoom limits (NOAA native z14 and current-latitude upper bound corresponding to at least 300 ft on the 100px imperial scale). PR #18 merged Show/Hide saved routes and GPX export. PR #21 merged **GPX import, displayed saved-track statute miles and elapsed time, and mph SOG** (m/s × 2.2369362921). The Info version in merged `assets/js/app.js` is **1.2.0**; the map scale remains imperial feet/miles.
- Owner successfully recorded and saved a road-trip route in iPhone Safari on `https://gps.themauris.org`, exported a GPX file, and imported it on Mac Safari while testing PR #21 locally; owner supplied Mac screenshot showing the imported red route and track statistics. Final production deployment after PR #21 and iPhone GPX import remain unverified; GitHub CI passing is not Safari/Cloudflare acceptance. GPS position capture when Safari is in the background or iPhone locked is not guaranteed.
- The app loads NOAA raster PMTiles from browser-local `maps/saved_maps` (localForage/IndexedDB). The current selector supports imported raster base maps; imported GeoJSON overlays are in-memory. Neither an integrated Streets layer nor a vector PMTiles renderer currently exists.

## Protected browser and operational data

- Preserve `localStorage` keys `gpsSavedTracks`, `gpsTrackDraft`, `map`, `savedMapView`, `namedMapViews`, `gpsFollowMode`; existing NOAA PMTiles, original iPhone recording and exported GPX backup. Data is isolated by **device and browser origin**; Mac localhost, Mac production Safari, iPhone Safari and preview URL storage are not automatically synchronized.
- Never clear Safari website data to fix JavaScript/service-worker updates, replace the validated NOAA archive `sailinggo-noaa-z14-z15.pmtiles`, modify separate SailingGo cache `~/projects/sailing-go/cache/nautical_tiles/`, or alter Cloudflare/DNS/tunnel configuration as part of documentation work.
- Owner local Git state is inaccessible to GitHub connector. Suggested checkout `~/projects/sailing-gps-map` must be confirmed, and `git status --porcelain` must be clean before checkout/pull. No force reset or destructive merge.

## Issue #13 — current docs-only PR #14

- The original PR #14 was prepared against post-PR #11 baseline `53b095acd4b003d2bd3af6dfe59f1f4c51739a91`. Subsequent merged PRs #16, #18 and #21 changed `ARCHITECTURE.md`, `DEVELOPMENT.md` and `CURRENT_WORK.md`, causing GitHub PR conflicts. Reconcile these against current `gh-pages` without restoring obsolete statements such as SOG knots, GPX future work or Issue #2/#8 drafts.
- Resolve as docs-only changes, preserving shipped behavior and important Safari limitations, and record future Streets/Hybrid ideas below. Review `AGENTS.md` and upstream `README.md` unchanged. Homepage main `SUITE_DEVELOPMENT_POLICY.md` v1.1.0 was read fresh. Before testing or approval, verify the PR's actual head, mergeability and **exact-head CI** on GitHub.
- Scope is conflict resolution and accurate documentation only. **No FINISH has been issued for PR #14**: do not merge it, close Issue #13, delete its remote branch, deploy, bump version or create a tag/release.

## Potential future street maps and hybrid charts — ideas only, not approved implementation

Owner discussed the limitations of displaying road-trip GPS tracks on nautical raster imagery and wants to evaluate an optional **street-map** view. The current upper-right Leaflet base-layer selector already supports multiple imported **raster** PMTiles base maps, but does **not** include a built-in streets base map. The Import Map button accepts raster PMTiles and GeoJSON overlays, not street-map vector PMTiles directly. Do not imply any street-map provider, layer, cached tile backend, or hybrid mode already exists.

Candidate display modes for a future scoped design: **Nautical** (existing offline NOAA raster), **Streets** (online street-map tiles or a regional street dataset), and **Hybrid** (NOAA raster plus **transparent, selectively rendered OSM-derived vector** roads, road/bridge labels and land features; no opaque vector background). The GPS position and saved/red route should overlay either base map or hybrid layers, with selected mode and view handled without modifying browser-stored tracks or downloaded nautical PMTiles. The chart-native z14 floor and 300-ft scale ceiling must apply only where suitable for nautical imagery, not incorrectly constrain a street-only view. Evaluate label collisions, bridge/shore alignment, overlay legibility and priority of depth soundings/navigation aids before implementing hybrid.

Tile/data architecture options remain undecided: direct online Leaflet street tiles from a provider allowing the intended use; a separately authorized Go tile proxy with persistent disk cache/Cloudflare Tunnel and provider-approved caching; or regional OSM-derived vector PMTiles hosted by Cloudflare R2/object storage using HTTP range requests. Vector PMTiles require a suitable vector renderer (e.g. MapLibre integration or Protomaps Leaflet vector support), unlike today's raster-only archive integration. OpenStreetMap's public tile service has caching/proxy/bulk download usage restrictions; do not repurpose it as an unrestricted proxy cache. Offline street maps are a separate substantial task. Google Street View is photographic imagery and **not** equivalent to a street-map layer.

**Scope boundary:** these are discussion/design ideas only. No street-map implementation, server, provider contract, Cloudflare tunnel, R2 bucket, layer toggle or additional PR is authorized by the docs-only PR #14 conflict cleanup. Start a separately scoped Issue/branch only upon owner NEXT for that feature. The conflict resolution for docs-only PR #14 preserves these future design notes, but does not initiate implementation.


## Owner handoff

Safely check out the existing PR #14 feature branch on Mac, verify Node syntax/tests and documentation/links, then optionally run a local static preview. A documentation-only change should not modify web application behavior. Keep PR #14 draft until separate owner `FINISH`.
