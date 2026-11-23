# CURRENT_WORK — Sailing GPS Map

**Updated:** 2026-11-23  
**Repository:** https://github.com/richard-mauri/sailing-gps-map  
**Default integration branch:** `gh-pages`  
**Active scoped branch:** `docs/issue-3-agent-development-guide`  
**Active Issue:** [#3 — Adopt agent policy entry point and static-app docs](https://github.com/richard-mauri/sailing-gps-map/issues/3)  
**Active PR:** [Draft PR #4 — policy entry point and project docs](https://github.com/richard-mauri/sailing-gps-map/pull/4), base `gh-pages`, head `docs/issue-3-agent-development-guide` (verify current SHA and checks live)  
**Next runtime Issue:** [#2 — Restore last map view and limit GPS locate zoom](https://github.com/richard-mauri/sailing-gps-map/issues/2), open and not implemented.

## Current verified baseline

- [PR #1](https://github.com/richard-mauri/sailing-gps-map/pull/1) (initial CI and earlier handoff) **merged** into `gh-pages` at merge commit `94e8fbf22ed65dd85592a5defd942b82f88f50f0`. Its initial YAML syntax error was fixed before merge, and exact-head CI passed.
- `gh-pages` is the integration/default branch; this is a separate fork of [bmcbride/gps-map](https://github.com/bmcbride/gps-map). Existing additional upstream branches must be preserved.
- The static Leaflet + raster PMTiles + localForage/IndexedDB + Workbox application has no Go or npm build. `.github/workflows/ci.yml` checks JavaScript syntax, manifest JSON and required files.
- Previously verified on **iPhone Safari**: the `sailinggo-noaa-z14-z15.pmtiles` NOAA raster archive imports, displays offline, survives Safari bookmark reopening, and GPS locate works. Safari standalone Home Screen PWA geolocation was denied. Do not revisit that known limitation unless requested.
- The archive contains 11,693 PNG chart tiles (zoom 14 and 15, approximately 56 MB); do not regenerate it. Preserve `~/projects/sailing-go/cache/nautical_tiles/` and the separate SailingGo application.
- Browser-stored charts, preferences, service-worker cache and the owner's uncommitted/unpushed Mac files must remain intact. Remote GitHub reads do **not** inspect the owner's local working tree. Exact clone location is not independently verified.

## Active documentation change (Issue #3)

Scope: add root `AGENTS.md`, `ARCHITECTURE.md`, `DEVELOPMENT.md`; refresh this `CURRENT_WORK.md`. No runtime, build, deployed site, NOAA data or browser storage changes.

- `AGENTS.md` instructs agents to retrieve and read the **current full** [Homepage `main` policy](https://github.com/richard-mauri/homepage/blob/main/SUITE_DEVELOPMENT_POLICY.md) before any development changes, and read all five local project docs. The definitions of `BEGIN`, `NEXT`, `FINISH` remain authoritative only in Homepage, not copied here.
- Homepage policy version 1.1.0 names five apps; this repository's owner-directed adoption is documented in Issue #3. A later Homepage policy scope change, if approved, belongs in a separate Homepage Issue/PR.
- `DEVELOPMENT.md` documents the static-site Mac checkout, Node syntax/JSON checks, optional local preview and required Safari offline acceptance. `ARCHITECTURE.md` describes only implemented components.
- `README.md` remains the original upstream user guide, unchanged in this documentation PR.
- Latest PR SHA, reviews and **exact-head** GitHub Actions check must be verified live before owner handoff; don't treat earlier passing results as verification for the current PR. Owner Mac/iPhone testing is **unverified** for this documentation branch.
- This is a **draft PR**. No merge, Issue closure, branch deletion, GitHub Pages change, release or deployment is authorized by `NEXT`. Await explicit scoped `FINISH`.

## Next actions

1. Verify the Issue #3 draft PR on GitHub, inspect its final changed-file inventory and CI run against the exact latest PR head. Fix any failures within this scope.
2. Owner reviews the draft and follows `DEVELOPMENT.md` handoff steps; seek a separate `FINISH` for this PR when ready.
3. Only after that, implement Issue #2 on an independent feature branch: save/restore Leaflet center/zoom despite `fitWorld`/`fitBounds`; adjust locate-control zoom, including `keepCurrentZoomLevel`; update Workbox revision and test on iPhone Safari offline.
4. Later phases, not implemented: GPS instrument panel, foreground trip recorder and GPX export.

For procedures, start with [`AGENTS.md`](AGENTS.md), [`DEVELOPMENT.md`](DEVELOPMENT.md), and the **live** Homepage policy. This document is a current snapshot, not an authority over GitHub.
