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

## Handoff and approval

Owner said NEXT, **not FINISH**: prepare a draft PR targeting `gh-pages`, CI exact-head verification and Mac testing instructions. No merge, closing Issue #20, branch deletion, auto-deploy, tag or release authorized. Separate docs PR #14 stays untouched.
