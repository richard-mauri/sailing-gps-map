# CURRENT_WORK — Sailing GPS Map

**Updated:** 2026-11-23  
**Repository:** https://github.com/richard-mauri/sailing-gps-map  
**Integration branch:** `gh-pages`  
**Verified merged base before this work:** `ace316ed517ae1e57741cd10865745b6252e0a17` — [PR #16](https://github.com/richard-mauri/sailing-gps-map/pull/16) merged and Issue #15 closed.  
**Active development:** [Issue #17](https://github.com/richard-mauri/sailing-gps-map/issues/17), [draft PR #18](https://github.com/richard-mauri/sailing-gps-map/pull/18), branch `feature/issue-17-track-show-export`, targeting `gh-pages` (verify exact-head checks and current GitHub state).  
**Other open work:** [Issue #13](https://github.com/richard-mauri/sailing-gps-map/issues/13), [draft docs-only PR #14](https://github.com/richard-mauri/sailing-gps-map/pull/14), branch `docs/issue-13-post-merge-handoff`. PR #14 was opened before the last two runtime feature PRs; its docs may conflict and must be reconciled separately before its FINISH. Do not automatically merge it or replace its contents.

## Verified baseline and owner observations

- The application is a static Leaflet/PMTiles offline map, with an existing NOAA raster PMTiles chart native z14–15, GPS follow modes, saved views, bottom-left SOG/latlon and imperial scale, Info track recorder, draft recovery, selective Delete/Discard, and disabled zoom controls at native/chart-scale limits. After merged PR #16 the Info version is **1.0.0** and the chart + limit is derived from a 300-foot scale; at about 38°N chart zoom is capped at z17.
- Owner reported a **successful first road-trip GPS recording and Save** in Safari. This confirms recording and saving worked in that session, but neither track shape nor GPX output has been inspected. The saved road-trip points are in the owner's **browser localStorage**, not in GitHub, the repository or the public website. A local checkout or Cloudflare branch preview has a **different origin** and will not automatically contain the user's saved record.
- The owner's earlier screenshot on production `https://gps.themauris.org` confirmed the corrected track sampling explanation and GPS/scale readout. The full merged zoom behavior on iPhone, Cloudflare deployment state, and offline/locked-screen reliability remain unverified.
- GPS track sampling records first valid fix then displacement >=10 m or elapsed >=30 s after last accepted fix, when browser delivers location updates and reported accuracy is not worse than 30 m. Safari foreground and location permissions still matter; this is not an independent 30-second GPS poll.

## Issue #17 — current NEXT

- Add saved-track **Show track** / **Hide track** actions and select any older saved track from the existing Info dialog. The existing red Leaflet polyline remains the only track overlay; selecting a saved recording changes an **in-memory copy** of points. Hiding clears only rendered line geometry. Reopening Info preselects the currently shown saved route. The saved records are **not modified, migrated or deleted**.
- During an active or stopped **unsaved** recording, Show/Hide is disabled and calls are rejected to protect the working buffer/draft. The existing Start/Stop/Save/Discard, confirmed Delete, GPS panel, follow mode and auto-recovery remain. After page load, newest saved track is still displayed unless an unsaved draft must be recovered as stopped.
- Add **Export GPX** for the selected named saved track. Serialize validated `[lat, lon, epochMs]` points in time order into standards-based GPX 1.1 with ISO 8601 UTC timestamps and XML-escaped names. Download as a sanitized `.gpx` file using a Blob URL and temporary anchor (suitable for Safari Downloads/Files, subject to owner platform acceptance). Export works independently of show/hide, including while another track is recording, and never transmits or modifies stored data.
- Advance Info app version from merged `1.0.0` to **`1.1.0` candidate** for this next feature merge; **not** a tag, released version or production deployment until owner FINISH.
- Changes: `assets/js/app.js`, `assets/css/app.css`, `tests/map-view.test.cjs`, `service-worker.js` Workbox JS/CSS revisions, `ARCHITECTURE.md`, `DEVELOPMENT.md`, `CURRENT_WORK.md`. `README.md` and `AGENTS.md` reviewed unchanged. Authoritative Homepage `main` [`SUITE_DEVELOPMENT_POLICY.md`](https://github.com/richard-mauri/homepage/blob/main/SUITE_DEVELOPMENT_POLICY.md) v1.1.0 was read in full this session.
- Tests cover show/hide/switch/delete without modifying `gpsSavedTracks`, protecting unsaved `gpsTrackDraft`, XML escaping, UTC timestamps, GPX 1.1 schema elements, sanitized filenames and Blob URL download setup, plus all previous GPS/map/track regressions. Verify latest head and GitHub Actions **after** final commit; older successful CI does not count.

## Data safety, acceptance and limitations

- Never clear Safari website data during testing. Preserve owner's road-trip record and other browser storage: `maps/saved_maps` localForage IndexedDB, `map`, `savedMapView`, `namedMapViews`, `gpsFollowMode`, `gpsTrackDraft`, `gpsSavedTracks`, and Workbox assets. No NOAA PMTiles archive, Cloudflare/DNS, credentials, service process, semantic release/tag, or separate SailingGo cache `~/projects/sailing-go/cache/nautical_tiles/` was modified. There is no server-side export and no new location watch.
- Owner Mac local checkout/dirty state is **inaccessible via GitHub**; `~/projects/sailing-gps-map` is an assumed path to confirm. Stop if `git status --porcelain` is nonempty. Never overwrite a dirty tree or force checkout.
- User acceptance on iPhone Safari HTTPS remains pending. With a disposable sample saved under the same **test origin**, verify Show/Hide and selecting older tracks, download GPX to Files/Downloads, no loss on reload, and untouched original recording. A branch preview will not show the production-origin road-trip track. GPX output in other apps, long track names, permissions and offline Safari downloads require actual device testing.

## Handoff and approval boundary

This is **NEXT**, not FINISH. Maintain new Issue #17 and an open draft PR; do **not** merge, close Issues #17/#13, delete active remote branches, publish Cloudflare Pages, modify DNS, create tags/releases, or automatically merge docs-only PR #14. After final CI success, provide Mac clean-tree fetch/checkout/pull and Node tests/optional local static preview from `DEVELOPMENT.md`. Owner may issue a separate named `FINISH` only after acceptance.
