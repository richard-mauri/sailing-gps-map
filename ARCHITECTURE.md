# Sailing GPS Map — implemented architecture

**Repository:** https://github.com/richard-mauri/sailing-gps-map  
**Upstream:** https://github.com/bmcbride/gps-map  
**Status:** Existing static offline map viewer; navigation enhancements are not yet implemented.

## Components and data flow

`index.html` loads vendor JavaScript/CSS assets and `assets/js/app.js`; it also registers `service-worker.js`.

`assets/js/app.js` initializes a Leaflet map, a Leaflet Locate Control for browser geolocation, a layer selector, map import and deletion controls, and optional screen wake lock. The application does not have a server-side API or account system.

Raster **PMTiles** are loaded from selected local files or URLs. The PMTiles library exposes them as Leaflet raster tile layers. Local imports are persisted by **localForage** in the `maps` database / `saved_maps` store (browser IndexedDB-backed storage); the chosen base-map key is stored in browser **localStorage** under `map`. GeoJSON imports become in-memory Leaflet overlays. Neither an application database server nor cloud synchronization is used.

`service-worker.js` uses a vendored **Workbox** implementation to precache the static application and vendor assets. It does **not** include imported PMTiles archives in the precache; those remain in browser storage. Service-worker revision entries need deliberate review when changing precached code or assets.

`manifest.json` specifies PWA metadata, icons and root-relative `start_url` / `scope`. These root paths may not work correctly when hosting this fork at a GitHub Pages **project subpath**; verify before changing deployment or hosting settings.

## Runtime behavior and constraints

- The initial map view invokes `map.fitWorld()`. Saved map selection can invoke `map.fitBounds()` through base-layer selection; other imports may also fit bounds. **Last-view persistence is not implemented yet.**
- The Locate control uses `locateOptions.maxZoom: 18` and `keepCurrentZoomLevel: [15, 18]`. Reducing excessive locate zoom and restoring view are tracked in [Issue #2](https://github.com/richard-mauri/sailing-gps-map/issues/2).
- User-tested iPhone Safari bookmark startup, GPS positioning, imported NOAA raster PMTiles and offline reopening form the baseline. Standalone Home Screen PWA geolocation was denied during testing; do not conflate that behavior with Safari.
- Continuous position tracking after iOS Safari is backgrounded or the phone locks is **not guaranteed**. This is a recreational sailing aid, not a certified navigation system.

## Dependencies and builds

Vendor files are checked into `assets/vendor/`: Leaflet 1.9.4, Leaflet Locate Control 0.90.0, PMTiles 4.4.1, localForage 1.10.0, Workbox 7.4.0, SweetAlert2, and icon assets. The app has no required npm package manifest, bundler, Go build, or service process. GitHub Actions validates syntax, JSON and required assets; see [`DEVELOPMENT.md`](DEVELOPMENT.md).

## Future architecture — not yet implemented

The requested compact GPS instrument overlay (coordinates, time, SOG and fix status), foreground trip recorder, local trip persistence and GPX export are future work. They are not current features. The existing NOAA archive `sailinggo-noaa-z14-z15.pmtiles` must not be regenerated as part of these changes. Separate SailingGo data/cache is outside this repository.
