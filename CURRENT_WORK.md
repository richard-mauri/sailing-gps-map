# CURRENT_WORK — Sailing GPS Map

**Updated:** 2026-11-23
**Repository:** https://github.com/richard-mauri/sailing-gps-map
**Upstream:** https://github.com/bmcbride/gps-map
**Default / publishing branch:** `gh-pages`
**Development branch:** `ci/initial-validation`
**Current phase:** Initial GitHub Actions CI and project handoff documentation

## Goal

Develop a lightweight, offline-first iPhone nautical chart viewer for recreational sailing in the Sacramento–San Joaquin Delta and San Francisco Bay. Preserve the existing static Leaflet, PMTiles, IndexedDB and service-worker architecture. Avoid subscriptions, cloud accounts, unnecessary dependencies and native iOS development.

## Verified working baseline

- The fork uses `gh-pages` as its default branch. Upstream remains https://github.com/bmcbride/gps-map.
- The application uses `index.html`, `assets/js/app.js`, `manifest.json` and `service-worker.js` and has no required npm build process.
- On iOS 27.2.1, Safari bookmark launch works with imported NOAA raster PMTiles charts, offline reopening, chart display and GPS positioning.
- The standalone Home Screen PWA encountered a geolocation-denied error; do not revisit unless requested.
- Continuous GPS recording with Safari backgrounded or the screen locked is not guaranteed. Design initial trip recording for foreground use.

## Development and GitHub status

- GitHub connector **write access was restored and verified on 2026-11-23** by successfully creating branch `ci/initial-validation` from `gh-pages`.
- This branch introduces `.github/workflows/ci.yml` and this `CURRENT_WORK.md`; refer to GitHub for commit and PR status.
- Initial CI validates JavaScript syntax, manifest JSON and presence of essential static assets using a GitHub-hosted runner and Node.js 22. Runs on PRs targeting `gh-pages`, pushes to `ci/**`, `feature/**`, `fix/**`, and manual dispatch.
- CI does not automatically merge or deploy. **Do not merge the CI PR without user approval.**
- A local clone had **not yet been made** as of this handoff. Recommended local path: `~/projects/sailing-gps-map`. Keep distinct from SailingGo.

## Immediate next actions

1. Verify CI workflow executes and passes on the draft PR; diagnose any failures without touching `gh-pages`.
2. After review and explicit approval, merge CI.
3. On a separate feature branch implement save/restore of map center and Leaflet zoom in local storage, accounting for `map.fitWorld()` and map-selection `map.fitBounds()`.
4. Reduce GPS bullseye zoom from approximately 18 to approximately 15; validate actual scale on iPhone.
5. Confirm NOAA chart loading, GPS position and offline Safari startup still work.
6. Later: compact GPS instrument overlay with local date/time, coordinates, SOG, average speed and fix status; then foreground trip recording, incremental local storage and GPX export.

## Implementation notes

- `assets/js/app.js`: locate control includes `locateOptions: { enableHighAccuracy: true, maxZoom: 18 }` and `keepCurrentZoomLevel: [15, 18]`. Review their interaction before modifying GPS zoom.
- `manifest.json`: root-relative `start_url` and `scope` may be unsuitable for GitHub Pages under a repository subpath. Investigate before attempting fork deployment.
- `service-worker.js`: Workbox precaches application files. Evaluate cache revisions after application changes and retest offline.
- NOAA archive: `sailinggo-noaa-z14-z15.pmtiles`, PMTiles v3 PNG raster, 11,693 tiles, approximately 56 MB. Verified and imported on iPhone. **Do not regenerate unless requested.**
- Separate operational NOAA tile cache: `~/projects/sailing-go/cache/nautical_tiles/`. **Do not alter.**

## Working rules

- Keep `gh-pages` stable; use isolated branches and reviewable PRs.
- Maintain this file with current branch, latest verified commit or PR, test results, blockers and immediate next steps at meaningful handoff points.
- No automatic merge or deployment and no unrelated project modifications.
- Do not assert tests passed, a PR was merged, or a feature was deployed without verification.
