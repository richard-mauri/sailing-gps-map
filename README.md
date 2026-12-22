# Sailing GPS Map
[Open the application](https://gps.themauris.org/) · [User guide](guide.html) · [Administrator guide](ADMIN_GUIDE.md)

Forked from [gpsmap.app](https://gpsmap.app).

A browser-based recreational mapping application for live GPS, interactive online street maps, downloadable offline charts, track recording, waypoints and favorite map views. With Wi-Fi or cellular internet, select Street Map directly; for offline use download the available NOAA nautical or USGS topographic archives covering selected San Francisco Bay Area locations at native zooms 14–15. No token is required for public maps or local navigation. An individual access token enables private remote navigation records from an authorized, trusted origin. The 2.4.0 Worker source supports canonical project preview aliases only after owner trust verification and project-wide enablement; otherwise use production for private records. Never enter real tokens into unreviewed preview code. Preview origins have independent local records, maps, settings and caches; a branch migration does not transfer them.

## Features
- **Simple** - Static browser application served through Cloudflare Pages, with public map services and optional private remote navigation storage
- **Cross Platform** - PWA support across all modern browsers, including iOS Safari and Android Chrome
- **Works Offline** - Service workers used to pre-cache all application assets, maps saved to IndexedDB

## Functionality
- View your GPS position on a custom map without having to pre-build a custom app or website
- Load and save custom raster maps ([PMTiles](https://docs.protomaps.com/pmtiles/)) and view GeoJSON overlays directly from the device, common cloud storage providers (iCloud, Dropbox, GDrive), or files hosted on the web (PMTiles only).

## How It's Built
With simplicity in mind, I wanted to include as few dependencies as possible. Everything is written in vanilla JavaScript, HTML, and CSS, referencing the minified vendor files separately without any build tooling. These are the open source libraries used:

- [Leaflet](https://leafletjs.com/) - open-source JavaScript library for mobile-friendly interactive maps
- [Leaflet.Locate](https://github.com/domoritz/leaflet-locatecontrol/) - leaflet control to geolocate the user (plugin)
- [Protomps PMTiles](https://docs.protomaps.com/pmtiles/) - cloud-optimized + compressed single-file tile archives for vector and raster maps
- [localForage](https://github.com/localForage/localForage/) - IndexedDB wrapper for storing tile archive files
- [Workbox](https://github.com/GoogleChrome/workbox/) - service worker utilities for Progressive Web Apps
- [sweetalert2](https://sweetalert2.github.io/) - customizable modals for easily extending the UI

The [service worker script](service-worker.js) is hand crafted for simplicity and to make it easier to update dependencies without forcing the user to download a complete app bundle. All the assets to be precached are explicitly listed and include a revision date, which is modified to initiate an update.

The web app [manifest file](manifest.json) includes all the required elements for how the app should behave when 'installed' (name, display, colors, app icon). This is the file used by Chrome to display the 'Add to Home Screen' prompt.

## How It Works
When you open https://gps.themauris.org/ for the first time, the service worker file is registered and the *install* listener downloads all the application assets to your browser's cache storage, making future offline access possible.

The 'Add to Home Screen' banner is displayed in Chrome, which allows you to give the app first class access to you home screen and app drawer on Android. Unfortunately iOS/Safari doesn't automatically prompt users, but it can still be accomplished by tapping the share button and swiping over to the 'Add to Home Screen' button.

Tapping on the app icon will launch the app in standalone mode, running in its own window, separate from the browser, and hiding standard browser UI elements like the URL bar, etc.

### Loading Custom Maps & Vector Files
To load maps, open Info → Maps → Search for saved maps, select a map and choose Load. The manual file picker is no longer offered. Existing map formats and the underlying decoder remain supported.

- [**PMTiles**](https://docs.protomaps.com/pmtiles/) - a modern single-file archive format for pyramids of tiled data. A pmtiles archive can be hosted on a storage platform like S3, and enables low-cost, zero-maintenance map applications. PMTiles readers use HTTP Range Requests to fetch only the relevant tile or metadata inside a PMTiles archive on-demand. When saved in browser IndexedDB the FileAPISource slice method is used to efficiently load only the relevant data needed without having to load the entire file into memory. The [PMTiles CLI](https://github.com/protomaps/go-pmtiles) can be used to convert [MBTiles](https://github.com/mapbox/mbtiles-spec) into PMTiles archives. There is plenty of open source tooling for generating raster MBTiles ([GDAL](https://gdal.org/drivers/raster/mbtiles.html), [QGIS](https://qgis.org/en/site/forusers/visualchangelog38/index.html#feature-generate-raster-xyz-tiles), [TileMill](https://tilemill-project.github.io/tilemill/)) plus an excellent standalone freemium tool - [MapTiler Desktop](https://www.maptiler.com/desktop/).

- **Vector Files (GeoJSON)** - while raster maps typically help to convey a fuller picture (terrain, imagery, labels, legends, additional context, etc.), vector files are much easier to edit and make excellent overlays to highlight trails and other assets. There are lots of [Awesome GeoJSON Utilities](https://github.com/tmcw/awesome-geojson) for working with this incredibly popular data format.

The existing desktop drag-and-drop decoder and explicit PMTiles URL loading remain supported. The Info map chooser uses the public catalog; there is no manual navigation-file picker.

You can also append the `map` parameter to load a PMTiles file hosted on the web. This is a great way to quickly and easily share a map with others:

- https://gpsmap.app/?map=https://pmtiles.io/usgs-mt-whitney-8-15-webp-512.pmtiles

## Leaflet Configurations & Other Niceties
Below are a few of the Leaflet configurations I found useful on this project.

- **Disabling Map Zoom Snapping** - Setting the map `zoomSnap` value to `0` makes pinch zooming on mobile much more fluid.

- **Auto-scaling Tile Layers** - Loaded raster charts overzoom within the chart-specific 300-foot scale ceiling and native zoom floor; Street Map supports z0–19.

- **Disabling *updateWhenIdle*** - By default on mobile, tile layers are only loaded once a map pan has ended. This is set to prevent too many web requests impacting navigation. Setting `updateWhenIdle` to `false` on tile layers makes them load quicker for more seamless navigation.

- **GeoJSON Renderer** - Specifying the canvas renderer and bumping up the `tolerance` setting value extends the clickable area around objects, making it easier to tap and select features, particularly lines/paths.

- **Vector Styles** - Basic support for the GeoJSON [simplestyle-spec](https://github.com/mapbox/simplestyle-spec), which allows you to style features using special properties at the feature level.

- **Vector Properties & Hyperlinks** - Feature key/value properties (attributes) are displayed in popups with clickable hyperlinks.

- **Drag and Drop Support** - While this is primarily meant to be a mobile app, it also works great as an impromptu map viewer on a desktop or laptop. Simply drag and drop your files directly onto the page.

## Notes & Limitations
Building a functional and useful mapping application on modern web technology is indeed possible! It may not necessarily be the best platform and certainly isn't as robust or powerful as the many native mapping applications available today, but it does showcase how far browser technology has advanced.

Pre-rendered image tiles are still one of the absolute best mapping formats available. PMTiles package everything up in a nice portable format designed specifically for the web & browser.

### Offline waypoints
Right-click the chart on Mac or hold it on iPhone to add a named pin. Info → Waypoints offers visibility/category filters and saved/online browsing. Tap a chart marker to inspect, edit, move, remove or save where applicable. Waypoints remain in the current browser origin independently of charts and recorded tracks. Use the Online Navigation Library for backup or transfer; no automatic synchronization. The native Add/Edit category selector lists marker symbols beside alphabetically ordered labels; the Show on chart picker displays colored marker icons. Waypoint symbols and colors are determined by 15 fixed categories: anchorage, fishing, hazard, marina, general, boat ramp, marine fuel, pumpout, restaurant, coffee, grocery, fuel, EV charging, parking and lodging. Waypoints and tracks use native versioned JSON, not navigation files; saved views retain their JSON contract. New online track saves use version 2 (points only) or version 3 (optional diagnostics), with compressed point data with coordinates rounded to seven decimal places and exact millisecond timestamps. Existing version 1 tracks remain readable without migration. Recording, loaded browser storage and chart rendering retain native numeric arrays.

Manual navigation file import/export controls have been removed. Use Save and Saved Tracks, or Browse saved waypoints/views, to transfer private records. Map loading uses the public catalog; desktop drag/drop remains supported.

Explicit Stop automatically loads a nonempty recording into Loaded Tracks under a unique date/time name (first fix, UTC, with a numeric suffix if necessary) and keeps the track displayed. Edit the name in the review or keep the default. No token or network is required and no remote Save occurs. Use Remove to delete an unwanted loaded track after confirmation, or Save to retain a remote copy when authenticated. GPS acquisition defaults On at startup (browser permission required); Info → Settings → GPS & Orientation has a persistent On/Off selection separate from GPS Follow. Off is remembered; tapping the bullseye or Start explicitly re-enables GPS. Stop recording before switching acquisition off. Startup respects the saved follow mode and never starts recording automatically. Track Recording has one Start/Stop button; Start activates the existing GPS watch when needed. Panning pauses following, not recording. Double-tap/click the GPS bullseye for a themed Start/Stop confirmation; single taps retain recentering. Load and Discard appear only for a stopped draft, including recovery, automatic safety stops or failed automatic loading. Stopping with no fixes creates no track and returns recording to idle; the phase 2 review can still show recorded diagnostic history.

Info → Tracks → Manage Tracks contains Loaded Tracks and Saved Tracks, each with a native track selector and Select an action. Loaded actions: Show, Hide, Save, Remove, Inspect / Edit, Tracking Diagnostics. Saved actions: Load, Load and Show, Inspect / Edit, Delete. Load preserves chart visibility; Load and Show displays an imported or already matching track and closes Info, and is disabled during active or unresolved recording. Saved selectors are disabled while signed out or internet; help remains available. On expansion, one authenticated listing and at most one checked record per loaded track establish snapshot labels Saved, Not saved, Changed or Unknown (matching track ID, decoded points with v2/v3 quantization and diagnostic equality; uncertain/duplicate/corrupt history is Unknown). Saved Tracks displays the inverse local-copy status: Loaded for a verified match, Not loaded for no matching local track ID, Changed for differing contents, Unknown for ambiguous/unverified matches or unreadable storage. Reuses the same checked payloads, with no additional network calls. Manage Tracks help groups status and action definitions into separate bold-keyword rows; its content scrolls independently of the title and Close button. Reopening after explicit actions refreshes; no polling, persistent status or automatic writes. Save is disabled for a confirmed exact match. A bounded page-session acknowledgment retains a full matching successful Save through listing lag; token changes, confirmed deletion and contradictory current metadata invalidate it. A points-only save of a track with retained diagnostics remains Changed when verified, permitting explicit diagnostic saving. Remove/Delete retain confirmations and optional combined exact-match deletion. UI terms: Loaded = browser, Saved = online, Load/Save change storage, Show/Hide change visibility, Remove/Delete affect loaded/saved respectively. Post-stop review offers an editable name with the date/time default, plus Keep Loaded and, when connected and authenticated, Save Online.

Info starts with five collapsed sections: Maps, Tracks, Waypoints, Views and Settings. Tracks contains independently collapsible Track Recording and Manage Tracks; Settings contains GPS & Orientation and General Settings. Open any combination of sections or panes; collapsing does not stop GPS or track recording. Tap ⓘ next to Track Recording for recording and Pocket Mode advice.

Info → Views offers Show, Load current view, Load updated view, Save and Remove. Saved Views is available exclusively in Info. Online imports preserve the local limit of 100 views and reject duplicate names or identical viewports.

The right-edge tab reveals Info, GPS, instrument visibility and zoom controls. Hover with a mouse or tap on a touchscreen; tap the chart or wait five seconds when not interacting to retract. The navigation instrument defaults to the lower-left and includes the true-north indicator and active REC badge. Double-tap or double-click the North icon in Detail mode to toggle North-up and Track-up.

Info → Waypoints → Show on chart opens a dedicated compact alphabetical category picker with colored marker icons, independent checkboxes, a Select all / Deselect all button affecting every category even during search, a scrollable list and a Done button. The selected count is visible in Info; larger category lists have search. Changes apply immediately. Browse saved waypoints and Browse online waypoints remain in Info; inspect a chart marker for its saved status and actions. Check any combination; uncheck all to hide every pin without deleting records. Settings → Automatically show newly created waypoints defaults on and checks the new waypoint’s category without hiding other selected categories. Disable this preference for manual visibility only. Editing, cancelling and loading saved waypoints do not change visibility.

### Wind & Current

Tap open space on Street Map or a downloaded chart to see a single popup at that point. Wind is an observation. Current is a tidal prediction from a separately chosen station. Check station distances and local times, especially where channels meet. The popup shows speeds in knots, direction the wind comes from and mean direction the current flows toward when known. Tap another point to replace it or × to close.

Each lookup sends the selected coordinates to SailingGo over the internet. It works with GPS off and without a library account. Results are temporary. Nothing refreshes in the background. If the controls are open, the first chart tap closes them. Hold or right-click still creates a waypoint.

### Regional traffic (v2.9.0)

On Street Map, open the right drawer and tap the car. Show Traffic keeps your view. View region frames the area from Napa to Monterey and east to Tracy. View SR-4 frames Concord to Antioch. Both shortcuts enable traffic and pause GPS follow without stopping recording. Tap the bullseye to resume following.

TrafficGo checks for slowdowns every five minutes while traffic is enabled. Orange, red and dark red show increasing congestion. Tap a line for highway, direction, station speed, observation time and estimated free-flow speed. Tap the notice above the map credits to see observation times and unavailable districts. Speeds are marked delayed at 15 minutes and disappear at 45 minutes. If closure reports reach 15 minutes, the affected district disappears sooner. Traffic retries automatically. A blank road can mean normal speeds or missing data. Colored lengths are estimates. Closure reports can suppress speeds without displaying a closure symbol. Turn off Show Traffic or switch maps to remove the overlay. Routing and ETA are unchanged. Data from [Caltrans PeMS](https://pems.dot.ca.gov/) and the State Highway Network.

### Street Map destination search (v2.8.0)

Open the right drawer on Street Map and select the magnifying glass. Submit an address, name or category. Distances are straight-line miles from the map center. Choose a result to pause GPS follow and inspect a temporary pin. Change reopens the search. No waypoint is saved. Recording continues. With live GPS, Fastest Route sends the current position and destination directly to Stadia for one time-optimized drive. The blue line, miles, duration and ETA are temporary and exclude live traffic. The controls close when the route fits on the map. The magnifying glass restores your query, results, destination and estimates without a new request. Dismiss hides the controls. Clear Route keeps the pin. Clear Destination removes both pin and route. There is no automatic rerouting.

Stadia Maps receives the submitted text and center. Supported whole categories such as “boat ramp” also use the existing SailingGo public waypoint API. Either source can return partial category results. Named searches need Stadia access for the exact hostname. See [provider evaluation](DEVELOPMENT.md#issue-74--provider-evaluation) for limits and origin checks.

### Hybrid map sources (v1.8.0)

Info → Maps → Maps available for loading selects Street Map (online) or a loaded offline NOAA/USGS/other raster map. Street Map can be selected without downloading any archive. Remove is a direct button for the selected loaded offline map and retains deletion confirmation. The selected source is identified on the map. Street tiles use the public SailingGo XYZ API without an access token and are subject to network availability; the browser manages ordinary HTTP caching. If tiles fail or time out, Retry street tiles appears in Maps; retry when connected or explicitly select an offline map. The retry control is hidden when no tiles have failed. Reconnection refreshes only the selected street layer. No street tiles are stored as archives or acquired in bulk; online street imagery is not a nautical chart and is never substituted automatically. Existing loaded archives and private navigation records remain independent.

### Map Library (v1.6.0)
In Info → Maps, select Search for saved maps, choose a verified NOAA or USGS archive, then Load. Sizes appear in the selector. Internet is needed for catalog retrieval, archive download and new online street tiles; cancel before installation to leave existing maps unchanged. The app checks the downloaded byte count and SHA-256 before using the normal local PMTiles import. Use normal Safari; browser storage limits apply. Downloaded maps remain local to this browser origin.

The online library checks existing stored map contents, including local imports, and marks identical archives Installed. Download is disabled for an exact match; existing duplicates are never removed automatically. Info follows the system light/dark appearance using locally bundled Homepage-inspired styling.

After an online installation the Maps dialog stays open, marks the archive Installed and selects the next available map. All application-owned SweetAlert dialogs use the same offline Homepage-derived appearance; ordinary buttons have neutral resting states and teal hover/focus, destructive actions remain red.

The navigation instrument, compass, scale, retractable map controls and dialogs share the locally bundled Homepage palette and subtle ambient teal illumination, following the system appearance. GPS status, recording, speed/distance units and map data remain unchanged.

The circular gauge button cycles Hidden, Detail and Large Speed; Detail is the default and legacy visibility preferences are respected. Large Speed emphasizes extra-large digits with small mph beside them, groups GPS status and REC below, and shows the track summary only when available. It omits coordinates, compass and range scale. Detail shows approximate geographic View width × height in statute miles (feet for very small spans), derived from Leaflet's actual bounding rectangle at its midpoint latitude, updated on load/move/zoom/resize/rotation independently of GPS. The existing Leaflet scale node and Large Speed/Hidden behavior are preserved. GPS and recording continue when hidden. The Detail panel shows track distance and elapsed time during recording. For completed tracks, Inspect / Edit shows recorded distance and first-to-last fix time. Gaps over 60 seconds are dashed, excluded from distance and flagged as incomplete. Keep Screen Awake shows actual browser lock status; recording and Pocket Mode request temporary wake protection. Use Info → Tracks → Track Recording → Pocket Mode while recording to prevent accidental app touches; hold exit for 1.5 seconds. Never manually lock the iPhone or assume background GPS capture. Attribution floats compactly at bottom-right; recognized NOAA/USGS metadata uses short tappable source labels with complete active archive credits available offline. Other archives and visible OSM attribution are unchanged.

Drag the small grip at the top of the navigation instrument to reposition it. The position is remembered locally, and Settings → Reset Instrument Position restores the original lower-left location. The focused grip also accepts arrow keys.

### Tracking Diagnostics (Issue #64)
During recording, Pocket Mode includes a scrollable, newest-first history of significant location errors, callback interruptions, inferred JavaScript timer gaps, accuracy/filtering anomalies, and recording, visibility, wake-lock and Pocket Mode transitions. Routine callbacks and heartbeat ticks are not displayed, logged or saved. Timer gaps are retrospective observations, not proof of suspension. The existing recording and wake-lock rules are unchanged. Stop opens a review with track metrics and diagnostic history. Loaded Tracks and stopped recovery drafts expose the same history. Significant events are retained in the draft and loaded record where storage permits, with bounded local history and an explicit warning when storage cannot retain it. Normal ticks generate no writes. Online Save remains explicit; choose Include tracking diagnostics (default checked for warning/error history) to save bounded history with the track when the compatible Worker enables writes. Unchecked saves points only; replacement warns before dropping remote history. Old clients see points-only projections and cannot change a diagnostic-bearing track. Fixed status and hold-to-exit controls remain outside the scroll area.

### Navigation storage (v1.7.1)

On an online launch at gps.themauris.org, GPS Map offers sign-in or Continue as guest. Use your existing access token once and open Settings → General Settings → Manage passkeys → Add a passkey. On later launches, choose Sign in with a passkey. The same online tracks, waypoints and views are available. Sign Out ends the current session. Token sign-in remains available for recovery and branch previews. Offline launches and guest use keep maps, GPS and loaded records available.
Sign in to Browse, Load, Save or Delete remote tracks, waypoints and views. Guests can use loaded records. Public maps can be browsed and loaded by anyone; only the owner publishes or deletes public catalog assets administratively. Both sign-in methods resolve to the same stable user ID and owner-scoped access. Reload or Sign Out clears the browser session without removing loaded records. Use Save or Save also and Browse saved in each section; updating an existing saved copy requires explicit Replace. No automatic synchronization; recent changes may take a minute or longer to appear. See [user guide](guide.html) and [administrator guide](ADMIN_GUIDE.md).

Local deletion offers an unchecked Also delete saved copy option only when a unique matching online record has been verified. If selected, online deletion is acknowledged before the local copy is removed; local-only deletion remains available offline.

Names are fixed after creation for saved views and waypoints. Use Inspect / Edit in either list to see the track ID, recording date and time, point count, elapsed time, distance and average speed in mph, or change that copy’s name. Tracking Diagnostics in Inspect / Edit opens the recorded history for either copy. Back returns to the editor with the unsaved name and notes. Inspect / Edit has a multiline Notes field for short track notes. Save changes applies the name and notes to the selected loaded or saved copy. Online notes travel with the track when another browser loads it. Names can repeat. The selectors add an ID suffix for repeated names, and loaded and saved copies can keep different names. Waypoint coordinates, category and notes remain editable; Save also retains the existing name and replacement confirmation. Previously created mismatched copies are not automatically renamed or removed.

Use Move from waypoint inspection to drag a temporary marker and use Load or Cancel in the single styled map panel, optionally checking Save also before Load. Cancel leaves the original record unchanged. Edit accepts decimal-degree latitude and longitude.

Loaded tracks and Loaded views identify records in this browser; waypoints are accessed directly on the chart. Saved Tracks in Manage Tracks, Browse saved waypoints and Browse saved views list the separate online collections on demand.

Settings → Save by default is off initially and persists per browser. When signed in, it preselects Save also in manual recovery-track loading, new/edited/moved waypoints, and new/updated views. Explicit Stop always loads locally first and offers a separate online save choice in the review; it never automatically saves online. Each save can override the default. Without a token the options default unchecked; deletion checkboxes always default unchecked. No background synchronization; Worker authentication and replacement confirmation remain required. Show navigates to the view; Load updated view replaces its center/zoom under the same name, with Save also optional.

Current UI vocabulary (supersedes earlier terminology): Load creates or updates a browser record; Save creates or updates a remote record; Show/Hide affect visibility only; Remove affects loaded records; Delete affects saved records. Tracks uses Manage Tracks with parallel selectors; waypoint/view controls retain their established layouts. Save also and Save by default retain their existing semantics. Personal navigation controls distinguish loaded from saved; online waypoint browsing is an explicitly temporary read-only exception. Replacement remains explicitly confirmed with Replace. Public saved maps offer Load, never Delete or Save. Internal identifiers, track-point wire format and storage keys are unchanged; local tracks may carry the optional diagnostic history.



### Authentication-aware controls (Issue #44)

Guest UI: private Browse saved navigation records and Save are disabled while signed out; public maps and online POIs remain available. Save also and Save by default are unavailable. The saved default preference is retained on sign-out. Local actions and public maps are unchanged. A token entered is not proof of authentication; the Worker verifies every private request.

Large Speed's existing grip has a larger 44px touch target inside the panel without increasing its visual height. The movable instrument avoids bottom-right map attribution when their footprints intersect (above preferred, left fallback in short viewports). Reset restores the native anchor subject to this avoidance; no preference is written merely to avoid a credit.

### Online waypoint browsing
Info → Waypoints → Browse online waypoints displays temporary online markers for up to four available categories within the current chart area. Select categories and press Load to retrieve the transient online layer, not the personal loaded collection. A complete retrieval remains in memory while zooming or panning inside its geographic bounds, with no new request. A move outside that region, category change or changed viewport after truncated/partial results requests a replacement; no accumulated collection. Show on chart controls visibility of both personal and online categories; changing visibility redraws the current online results without another Load or request. Tap a marker for read-only inspection using the same dialog as editable waypoints; Edit, Move, Remove and Save are disabled. Close and a valid source website link (if available) remain usable. No token is required to browse; no online POI is added to local or remote personal storage. Selector shows the same current View dimensions and a conservative approximate target width × height, derived from current angular aspect ratio, latitude and the existing span/area limits. Actual outward-rounded geographic bounds remain the eligibility gate; no degree units in user-facing guidance, no automatic zoom, no provider limit change. Load remains disabled until eligible. A themed Info status reports loading, loaded/shown counts, empty results, zoom guidance or errors. Nearby online markers form counted clusters; tap a cluster to zoom or choose an individual member when close together. The two Info counts mean records retained in memory and records shown (including cluster members). The Unload button names the retained count, clears all online records and stops retrieval, and reports how many were unloaded. Other loaded records are unaffected. Offline or failed retrieval clears the online cache. All five inspection actions share a compact bottom row. Internet required; regional nautical categories are available when the provider has its existing marine asset configured. Pumpout is unavailable. If browsing is interrupted, reopen Browse online waypoints when connected. Required source credit uses the existing bottom-right attribution area and opens Open Source Credits, with a single link to full data attribution, licenses and notices.
