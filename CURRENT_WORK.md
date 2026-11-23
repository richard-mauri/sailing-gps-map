# CURRENT_WORK — Sailing GPS Map

**Updated:** 2026-11-23  
**Repository:** https://github.com/richard-mauri/sailing-gps-map  
**Integration branch:** `gh-pages`  
**Verified merged baseline before this docs-only work:** `53b095acd4b003d2bd3af6dfe59f1f4c51739a91`  
**Active scope:** [Issue #13](https://github.com/richard-mauri/sailing-gps-map/issues/13), [draft PR #14](https://github.com/richard-mauri/sailing-gps-map/pull/14) from `docs/issue-13-post-merge-handoff` to `gh-pages` (verify exact latest head and CI on GitHub).

## Verified GitHub closeout and application state

- [PR #11](https://github.com/richard-mauri/sailing-gps-map/pull/11) was merged into `gh-pages` at `53b095acd4b003d2bd3af6dfe59f1f4c51739a91`; linked [Issues #10](https://github.com/richard-mauri/sailing-gps-map/issues/10) and [#12](https://github.com/richard-mauri/sailing-gps-map/issues/12) are closed. Exact PR head `8f6f07adeca3db069c41f52f1051a6f70049f528` passed PR Actions run `45272812870` and push run `45272800371`. Earlier Issues #2 and #8 also merged. As of this cleanup session, `gh-pages` was the only remote branch and there were no open PRs before the docs-only branch was created; the old feature branch has already been deleted remotely.
- The static Safari-capable Leaflet/PMTiles viewer supports the imported NOAA raster chart, GPS follow Off/Edge/Continuous, manual drag suspension indicated by a red GPS bullseye, discrete zoom controls respecting NOAA native z14 minimum, automatic last-view restore and eight Saved Views. A compact bottom-left GPS instrument displays GPS lat/lon, SOG in knots and the **original dynamic Leaflet scale in imperial feet/miles only**.
- Info contains GPS track Start/Stop/Save, confirmed Discard of a stopped nonempty unsaved draft, named saved-track selector and confirmed Delete of a named track, plus a red REC indicator and visible track polyline. No extra GPS watch. Track sampling accepts the first valid fix and then fixes with >=10m displacement from the last accepted position OR >=30s since the last recorded fix, subject to reported horizontal accuracy <=30m (missing accuracy is eligible). Browser GPS reports drive the recording; no independent 30s geolocation poll. Stopping with zero accepted fixes returns immediately to idle. Local draft (`gpsTrackDraft`) and saved tracks (`gpsSavedTracks`) are isolated from other settings; nonempty drafts recover stopped rather than automatically recording.
- GPX export and browsing/loading older saved tracks onto the chart are **not implemented**. Continuous geolocation after iPhone Safari is backgrounded or screen-locked is not guaranteed.

## Owner acceptance and pending verification

- Mac Safari owner screenshot on 2026-11-23 showed GPS coordinates and imperial-only scale operating; a subsequent screenshot showed that the zero-fix Discard behavior had been corrected (Start enabled, Discard disabled). Another screenshot still displayed the *old* explanatory Info text despite GitHub's merged JS containing the replacement: **“Records are collected every 30 seconds or after 10 meters of movement while the app is running in the foreground.”** The local checkout/build/service worker/Safari cache discrepancy has **not** been independently diagnosed. Avoid claiming that owner Safari acceptance of the final wording is complete.
- Owner previously verified Saved Views survive closing/reopening Safari and restarting local Node server. Previous iPhone Safari bookmark/GPS/imported NOAA offline baseline was verified before these newer changes. **Current merged feature iPhone Safari, track-recording under motion, storage recovery and Cloudflare Pages live acceptance remain unverified.** The owner reports `https://gps.themauris.org` hosted by Cloudflare Pages and `gh-pages` as production branch; a merge may auto-deploy but no manual deploy is authorized or confirmed.
- The validated `sailinggo-noaa-z14-z15.pmtiles` includes only native z14–z15; do not regenerate/replace the archive during ordinary UI work. Browser IndexedDB localForage saved maps, localStorage keys `map`, `savedMapView`, `namedMapViews`, `gpsFollowMode`, `gpsTrackDraft`, `gpsSavedTracks`, and the separate SailingGo app/cache `~/projects/sailing-go/cache/nautical_tiles/` are protected. Browser-origin storage does **not** automatically transfer between local preview and Cloudflare host. Do not clear Safari website data to fix cache without separate data-safe owner approval.
- Owner's local Mac checkout/dirty changes cannot be inspected via GitHub; `~/projects/sailing-gps-map` is an unverified suggested directory. Stop checkout/pull if `git status --porcelain` reports changes; no destructive reset.

## Issue #13 — docs-only NEXT

- Reconcile stale `CURRENT_WORK.md`, `ARCHITECTURE.md` and `DEVELOPMENT.md` references to draft Issues #2/#8/#10/#12 and post-merge branch state. Preserve accurate user-visible behavior, Safari limitations, feature backlog and local commands. `AGENTS.md` and upstream `README.md` reviewed unchanged. Retrieve the **current full** [Homepage `SUITE_DEVELOPMENT_POLICY.md` from `main`](https://github.com/richard-mauri/homepage/blob/main/SUITE_DEVELOPMENT_POLICY.md) before further development; policy v1.1.0 was read for this session, never copied into this repository.
- Documentation-only changes have no intended runtime, browser storage, offline asset, app version, deployment, DNS or release impact. Verify Markdown links/claims, GitHub exact-head CI and owner checkout handoff. **NEXT does not authorize merging draft PR, closing Issue #13, deleting its branch or deploying.** Use explicit scoped `FINISH` for final merge and closeout.

## Next development scope

Potential future features: GPX export and saved-track browse/load controls, outdoor/iPhone follow/speed/recording acceptance, and an independently authorized lower-zoom chart overview pyramid. Keep those separate from docs-only cleanup.

## Handoff

After creating the draft PR and verifying exact-head CI, owner Mac preview if desired: ensure a clean tree, `git fetch origin`, `git checkout --track origin/docs/issue-13-post-merge-handoff` (or existing local branch), `git pull --ff-only`, `node --check assets/js/app.js`, `node --check service-worker.js`, `node --test tests/map-view.test.cjs`, `git diff --check origin/gh-pages...HEAD`, and optional static server `npx --yes http-server . -a 127.0.0.1 -p 8000 -c-1`. Documentation-only branch does not correct or change Safari runtime behavior.
