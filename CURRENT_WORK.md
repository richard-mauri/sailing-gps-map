# CURRENT_WORK — Sailing GPS Map

**Updated:** 2026-11-23
**Repository:** https://github.com/richard-mauri/sailing-gps-map
**Upstream:** https://github.com/bmcbride/gps-map
**Default / publishing branch:** `gh-pages`
**Development branch:** `ci/initial-validation`
**Current phase:** Initial CI validated; draft PR #1 awaiting explicit merge approval; Issue #2 queued for next feature branch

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
- This branch adds `.github/workflows/ci.yml` and `CURRENT_WORK.md` in **draft PR #1**: https://github.com/richard-mauri/sailing-gps-map/pull/1 (base `gh-pages`, head `ci/initial-validation`; not merged at this handoff).
- Initial workflow YAML parsing failed on line 36 due to an unquoted colon inside the inline `run:` value. Fixed using a YAML block scalar in commit `2947aa56b0f347d0a5c61d3196ff86f3aa30576e`.
- **CI subsequently passed:** GitHub Actions showed green checks for both the push workflow (11 s) and PR workflow (25 s) for the corrected commit, confirmed in user-provided screenshot on 2026-11-23. Earlier failed runs are superseded by these passes.
- **GitHub Issues access is now working.** Created **Issue #2**: https://github.com/richard-mauri/sailing-gps-map/issues/2, "Restore last map view and limit GPS locate zoom". Issue remains open; implementation has not started.
- Initial CI validates JavaScript syntax, manifest JSON and presence of essential static assets using a GitHub-hosted runner and Node.js 22. Runs on PRs targeting `gh-pages`, pushes to `ci/**`, `feature/**`, `fix/**`, and manual dispatch.
- CI does not automatically merge or deploy. **Do not merge the CI PR without user approval.**
- User's November 23 screenshot shows that a local clone of `sailing-gps-map` completed and branch `ci/initial-validation` was checked out in Terminal. Exact local directory path has **not** been independently verified; intended location is `~/projects/sailing-gps-map`. The ChatGPT GitHub connector can modify remote branches/PRs/Issues but does not directly access local Mac files.

## Immediate next actions

1. Review **draft PR #1** (CI already passed for the corrected workflow); obtain explicit user approval before merging into `gh-pages`.
2. After approval, merge PR #1 and verify resulting `gh-pages` state. Do not assume it has merged.
3. Address **Issue #2** on a separate feature branch: implement save/restore of map center and Leaflet zoom in local storage, accounting for `map.fitWorld()` and map-selection `map.fitBounds()`.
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
