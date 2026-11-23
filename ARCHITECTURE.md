# Sailing GPS Map — implemented architecture

**Repository:** https://github.com/richard-mauri/sailing-gps-map  
**Upstream:** https://github.com/bmcbride/gps-map  
**Status:** Static offline map viewer; GPS follow/zoom/Saved Views and GPS suspension indicator merged into `gh-pages`. Bottom-left GPS panel and track recording are scoped together in draft PR #11, not yet merged or deployed.

## Components and data flow

`index.html` loads vendor JavaScript/CSS assets and `assets/js/app.js`; it also registers `service-worker.js`.

`assets/js/app.js` initializes a Leaflet map, a Leaflet Locate Control for browser geolocation, a layer selector, map import and deletion controls, and optional screen wake lock. The application does not have a server-side API or account system.

Raster **PMTiles** are loaded from selected local files or URLs. The PMTiles library exposes them as Leaflet raster tile layers. Local imports are persisted by **localForage** in the `maps` database / `saved_maps` store (browser IndexedDB-backed storage); the chosen base-map key is stored in browser **localStorage** under `map`. GeoJSON imports become in-memory Leaflet overlays. Neither an application database server nor cloud synchronization is used.

`service-worker.js` uses a vendored **Workbox** implementation to precache the static application and vendor assets. It does **not** include imported PMTiles archives in the precache; those remain in browser storage. Service-worker revision entries need deliberate review when changing precached code or assets.

`manifest.json` specifies PWA metadata, icons and root-relative `start_url` / `scope`. These root paths may not work correctly when hosting this fork at a GitHub Pages **project subpath**; verify before changing deployment or hosting settings.

## Runtime behavior and constraints

- The initial map view invokes `map.fitWorld()`. Saved map selection can invoke `map.fitBounds()` through base-layer selection. The saved center/zoom are restored **after** asynchronously loading and selecting a saved map, avoiding startup fit-bounds overrides. Explicit `?map=` URL requests take precedence over the stored view.
- The Locate control keeps geolocation watching and drawing its marker/accuracy circle, but has `setView: false`. Application handling of `locatelocationfound` implements user-selectable `Off` (stationary map), `Follow at Edge` (default; pan to GPS only inside a 10%-of-viewport edge margin), and `Continuous Follow` (pan on each fix). These modes are saved under `localStorage.gpsFollowMode`. Manually dragging suspends following until the bullseye is clicked again; clicking always recenters once without changing zoom. Continuous geolocation requires Safari permission and an active foreground browser. No fixed GPS zoom is imposed. These changes are under review in [Issue #2](https://github.com/richard-mauri/sailing-gps-map/issues/2), not yet merged into `gh-pages`.
- The existing Leaflet Locate Control retains its **black** GPS-inactive bullseye and **blue** active indicator. A small application-managed `gps-follow-suspended` class colors it **red** and shows a pause badge only when the location watch is active, mode is Edge or Continuous, and the user drags the map, suspending automatic following. Tapping the bullseye clears suspension; deactivation returns to black, and mode Off remains blue while GPS is active. Tooltips and accessible labels announce the real state. No extra chart overlay or controls, and no GPS coordinates/zoom are changed by the indicator itself. This Issue #8 refinement is only on its development branch until owner FINISH.
- The chart layer still uses `fitChartCoverage()` on selection/import to constrain initial fit-to-bounds to the archive's saved native minimum zoom (14 for NOAA). The former four-arrow Chart Coverage button was **removed** because midpoint-of-bounds at minimum native zoom only showed an arbitrary-looking partial area rather than the archive's actual tile coverage. An overview pyramid is separate future work; no lower-resolution tiles were created. The previous movement `setMaxBounds()` restriction remains removed.
- A separate **bottom-right discrete + / − zoom control**, grouped beneath the GPS control, jumps to the next whole Leaflet zoom level per tap (about 2× scale per level). With an active chart, **−** stops at the recorded minimum native zoom (14 for NOAA), while **+** permits raster overzoom up to Leaflet level 22. From a previously saved below-native view, **+** jumps directly to the lowest supported chart level. Pinch zoom remains optional. Zoom buttons do not change the geographic center or follow mode.
- A separate **bottom-right discrete + / − zoom control** jumps to the next whole integer Leaflet level per tap (about 2× scale per level). On the active chart, **−** stops at the recorded minimum native zoom (14 for the NOAA archive), while **+** permits deliberate overzoom up to Leaflet maxZoom 22. From a previously saved lower-than-native view, **+** jumps straight to the minimum covered zoom. Fractional pinch zoom remains optional. Zoom buttons do not change map center or GPS-follow mode.
- User-tested iPhone Safari bookmark startup, GPS positioning, imported NOAA raster PMTiles and offline reopening form the baseline. Standalone Home Screen PWA geolocation was denied during testing; do not conflate that behavior with Safari.
- Continuous position tracking after iOS Safari is backgrounded or the phone locks is **not guaranteed**. This is a recreational sailing aid, not a certified navigation system.

## Bottom-left GPS navigation strip (Issue #10 development)

A compact Leaflet control at `bottomleft` displays GPS speed-over-ground in **knots** (geolocation speed in meters/second × 1.9438444924), current latitude/longitude in decimal degrees to five places, and **the original Leaflet **imperial-only** distance scale (feet/miles)**. The scale's existing live DOM node is *moved* into the panel after both controls initialize; it remains owned and updated by the Leaflet scale control on zoom/pan. The panel does not duplicate distance calculations or create a separate GPS watch.

The instrument listens to Leaflet's raw `locationfound` events from the existing Locate Control watch, so even stationary fixes refresh the panel; the plugin's `locatelocationfound` event is still used independently for map-follow panning. No separate GPS watch is created. Before activation/no fix show GPS off/acquiring and placeholders. Missing, invalid, or negative geolocation speed displays `—` rather than inventing speed. After 60 seconds without a newly received fix, show **GPS stale** with fix age, retain last coordinates visibly labeled stale and hide speed; a periodic 5-second UI refresh detects stale fixes without changing map/permissions. GPS stop clears all measurements. These are GPS observations, not the map center or any saved view. The position/speed panel does not persist or transmit telemetry. Track recording now independently retains explicitly requested local fixes in browser storage; see below.

## Track recording: Info popup Start / Stop / Save (Issues #10 and #12, PR #11)

The existing Info dialog contains three 44px minimum controls: **Start**, **Stop**, and **Save**, with explicit button disabling and a status line. The bottom-left instrument panel shows a red **REC** indicator during a recording. A single red Leaflet polyline displays the recorded route; recording uses the same raw `locationfound` events as the GPS instrument, without a second geolocation watch. Pressing Start requires an active GPS control; the info dialog may close without stopping recording. Stop freezes capture while retaining the line; Save prompts for a name and stores the track in `localStorage.gpsSavedTracks` (maximum twelve distinct names, 5000 timestamped points per track). Tracks do not silently overwrite existing names, and storage failures keep the working draft.

Every accepted fix first writes the working draft to `localStorage.gpsTrackDraft`, then updates the in-memory line. On reload a nonempty draft is recovered in a **stopped/unsaved** state and must be saved before starting a new track; there is no automatic resume without owner action. After saving, the last track remains drawn and is restored on subsequent loads until a new recording starts. Saved tracks stay local to the browser origin; they are not synchronized or exported yet. **GPX export and saved-track management remain future scope**. Safari background/locked-screen updates are not guaranteed and a browser tab closure cannot capture the unseen movement.

## Saved Views

A single 56px bookmark control in the bottom-right group opens a dismissible **SweetAlert2 popup**; there is no always-visible panel or new service. A fixed eight-slot circular list of named map views lives under `localStorage.namedMapViews`, separate from `savedMapView` (automatic last view), `gpsFollowMode` (tracking preference) and the `map` selected-layer key. Each record stores a validated name (at most 40 characters), latitude, longitude and numeric Leaflet zoom. Controls browse previous/next with wraparound without moving the map; **Go** applies the selected center/zoom and closes the dialog. Save, explicit Replace, Rename and Delete manage entries. Full capacity disables ordinary Save rather than evicting an earlier position. Replacing and deleting require confirmation. The app uses `textContent` for user-provided names to avoid HTML injection. Invalid/malformed stored data is rejected safely; blocked localStorage writes fail without mutating the archive. Going to a view suspends automatic GPS following until the next bullseye click. It does not import or reselect a PMTiles archive.

Browser storage remains per-origin, so local preview saved views are distinct from those at `gps.themauris.org`. These changes are implemented on the draft PR branch but are **not yet merged or deployed**.

## Hosting

The owner reports the static app deployed through Cloudflare Pages with the hostname `gps.themauris.org`. This is not a server process or a Cloudflare Tunnel. Production-branch `gh-pages` merges may automatically trigger Pages deployment; verify before merging. A new hostname has separate browser IndexedDB/localStorage, so archived charts imported on other origins do not transfer automatically. Owner acceptance of the new hostname and future runtime changes remains a separate test.

## Dependencies and builds

Vendor files are checked into `assets/vendor/`: Leaflet 1.9.4, Leaflet Locate Control 0.90.0, PMTiles 4.4.1, localForage 1.10.0, Workbox 7.4.0, SweetAlert2, and icon assets. The app has no required npm package manifest, bundler, Go build, or service process. GitHub Actions validates syntax, JSON and required assets; see [`DEVELOPMENT.md`](DEVELOPMENT.md).

## Future architecture — not yet implemented

The requested compact GPS instrument overlay (coordinates, time, SOG and fix status), foreground trip recorder, local trip persistence and GPX export are future work. They are not current features. The existing NOAA archive `sailinggo-noaa-z14-z15.pmtiles` must not be regenerated as part of these changes. Separate SailingGo data/cache is outside this repository.
