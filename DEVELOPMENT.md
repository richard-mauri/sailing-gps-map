# Sailing GPS Map — development and verification

Shared Issues, PRs, approval, **BEGIN**, **NEXT**, and **FINISH** procedures come only from the current merged Homepage [`SUITE_DEVELOPMENT_POLICY.md`](https://github.com/richard-mauri/homepage/blob/main/SUITE_DEVELOPMENT_POLICY.md), retrieved and read in full at the start of each session. See [`AGENTS.md`](AGENTS.md). This document defines only application-specific operations.


## Issue #54 — native JSON navigation records

The browser and Worker use versioned JSON envelopes with singular discriminators `waypoint` and `track`: waypoints remain version 1, and new browser remote track saves use version 2 compressed data (Issue #57, incorporated in PR #55). Version 1 tracks remain readable at original precision; the Worker also accepts explicit v1 JSON API writes for compatibility. No automatic conversion of stored records. Saved views retain their existing JSON contract. Waypoints contain exactly id, lat, lon, name, category, notes and created. Category keys determine labels, symbols and colors from the fixed client lookup. Existing browser records with a symbol remain readable; no automatic migration, rewrite or eviction occurs. New and explicitly edited records omit symbol. Remote identity comparisons include the stable local ID; remote metadata includes waypointId for owner/type-scoped duplicate ID detection without reading all stored payloads. Explicit same-name replacement retains the remote record UUID and checks the previous checksum. Tracks preserve native ordered timestamp triples locally and in memory; v2 remote data uses seven-decimal-place integer coordinates, signed delta-varints, exact unsigned millisecond deltas, gzip and Base64. Coordinate quantization is intentionally lossy, but encoding is lossless over the quantized coordinates; all samples and timestamps remain. Gaps and observed distance are derived, not stored as additional fields. No manual navigation file transfer or GPX support remains.

The change is breaking for waypoint/track remote transport. Local browser storage keys, views, authentication, CORS, public maps and the KV binding/namespace remain unchanged. Old remote GPX records must be removed separately by the owner before coordinated Worker/Pages cutover; no automatic fallback or conversion. Do not deploy the new Worker or merge into gh-pages without the applicable separate owner authorization. See [API design](NAVIGATION_API_DESIGN.md).

### Track compression acceptance (Issue #57)

Use synthetic records only in CI. Test both v1/v2 records in one private collection, old full-precision reads, new browser v2 Save, explicit same-name replacement, exact deletion eligibility and no draft or local record mutation. Test coordinate bounds, antimeridian, repeated timestamps, long gaps, maximum 5,000 points, malformed Base64/varints, gzip CRC, decoded size and count, and metadata/envelope mismatch. The Node 22 navigation-library test emits TRACK_CODEC_BENCH with actual UTF-8 envelope sizes and encode/decode milliseconds. Timings are host-dependent; no fixed timing threshold. On Mac/iPhone Safari separately check CompressionStream and DecompressionStream, time codec encode/decode using synthetic data in developer tools, record browser/device and point count, verify normal UI responsiveness and all existing recording and rendering behavior. Do not benchmark or commit private coordinates in CI. Use a compatible updated standalone Worker before testing v2 writes. Old v1-only clients cannot list a collection containing v2 records; refresh cached browser assets. Do not delete or migrate existing v1 records. No live deployment, data changes or promotion during NEXT.

For an owner-run browser console timing sample on the updated preview, no token or network writes are needed:

```js
(async () => {
  const codec = NavigationLibrary.trackCodec;
  const record = {name:"Synthetic benchmark",points:Array.from({length:5000},(_,i)=>[38+Math.sin(i/100)*0.001+i*0.00000123456789,-121.9+Math.cos(i/100)*0.001+i*0.00000234567891,1795791600000+i*30000+Math.floor(i/250)*120000])};
  const t0=performance.now(), text=await codec.encode(record), t1=performance.now();
  const decoded=await codec.decode(text), t2=performance.now();
  console.table({points:decoded.record.points.length,bytes:new TextEncoder().encode(text).length,encodeMs:t1-t0,decodeMs:t2-t1});
})();
```

### Current JSON acceptance and cutover boundary

Info layout: shared 10px section/control gaps, 14px panel padding, a one-row Show on chart launcher with selection count, a separate native modal with dense 44px touch rows (no vertical gaps), bounded independently scrolling list, fixed Done and search when there are eight or more categories. Verify no Info height growth, no keyboard on initial open, focus returns on Done/Escape, search preserves filtered-out selections, and synthetic 24-category usability in narrow portrait and landscape, Browse saved waypoints and Browse online waypoints without a waypoint list or action menu, and 44px checkbox label targets. Verify Browse → Cancel → Browse again without reentering the token, including after marker inspection checks complete; all shared online controls recover from pending reads, failed reads and cancellation without triggering a recursive status lookup. Verify tapping a different marker checks its status, closing/reopening inspection does not show stale results, identical copies disable Save, changed copies offer Update saved copy, and unauthenticated or failed checks never imply absence. Verify all five top-level sections, nested panes, native selects, scrolling and narrow portrait/landscape iPhone in both themes. Check category combinations, empty selection, additive auto-show, persisted legacy preferences and failed writes without changing any navigation records.

Waypoint inspection: with a valid token, verify unsaved local pin shows Save and a single click starts the guarded save without a redundant confirmation, exact saved copy disables it as Already saved, changed saved copy offers Update saved copy with explicit replacement confirmation, and guest/offline/busy states cannot write. Close inspection during a pending check; no stale dialog mutation. Keep Edit, Move, Remove and Close available. Both inline Move and Save must use the canonical gps-dialog-button class: neutral resting surface, teal enabled hover and keyboard focus, distinct opaque disabled surface, readable muted text and border using shared theme tokens, without hover highlight, 44px targets, light/dark appearance and shared tokens; no one-off button styles. Verify enabled and disabled cases separately on Mac Safari.

Run the existing app-specific Node 22 syntax checks and all six test files; exact-head PR and push CI required. Test only isolated storage/synthetic users. On Mac and iPhone Safari, check all fifteen category graphics, create/edit/move/cancel, stable identity and UTC creation time, offline reload with preexisting local records, optional Save also, duplicate/changed-name conflicts and explicit replacement, Browse/Load, independent and optional combined deletion, sign-out and token rejection. Do not clear production site data. Test ordered track samples and gaps, distance/elapsed time, stopped and recording draft protection, existing views, PMTiles, public catalog, GPS and street map. A private online test requires an authorized compatible Worker and approved HTTPS origin; do not use the incompatible production Worker from the candidate browser. Owner cleanup of old remote GPX data and coordinated production Worker/Pages deployment are separate operational approvals. Confirm old browser clients are refreshed to compatible cached assets; no legacy payload fallback. Owner FINISH sets v2.0.0 (MAJOR from v1.9.1) for the breaking remote contract; the development build suffix is cleared and app.js/guide precache revisions are 11.27.26.16. Owner reported the existing converted tracks and a newly recorded short track saved/loaded successfully; final release-origin checks and device-specific timings remain separate. Pages may auto-deploy upon merge, so resolve the operational approval/order before FINISH.

> Earlier numbered checkpoints below are historical. Their GPX/manual navigation file transfer and old Worker deployment instructions are superseded and must not be executed for Issue #54. Use the current acceptance above and API design instead.


## Repository and branches

- Fork: https://github.com/richard-mauri/sailing-gps-map
- Upstream: https://github.com/bmcbride/gps-map
- Default integration branch: **`gh-pages`** (the policy's target-repository `main` equivalent).
- Short-lived Issue-linked development branches and draft PRs target `gh-pages`.
- A `gh-pages` branch may be a GitHub Pages publishing source. Verify publishing configuration before any merge or runtime/deployment changes; a branch name alone does not establish that Pages is enabled.

## Owner Mac checkout and inspect

Suggested path (confirm actual location before executing):

```bash
cd ~/projects/sailing-gps-map
git status --short --branch
# STOP before switching or pulling if there are uncommitted changes.
git remote -v
git fetch origin
git checkout gh-pages
git pull --ff-only origin gh-pages
```

For an **existing** development PR branch, from a verified clean tree:

```bash
cd ~/projects/sailing-gps-map
git status --short --branch
# STOP if uncommitted work is present.
git fetch origin
git checkout --track origin/BRANCH-NAME
# If the branch already exists locally: git checkout BRANCH-NAME
git pull --ff-only origin BRANCH-NAME
git status --short --branch
```

Never force-reset, overwrite dirty files, or assume the owner's local clone matches the GitHub remote. The ChatGPT GitHub connector cannot inspect local Mac changes.

## Checks and CI

There is **no Go build**, no `devbuild.sh`, no `package.json` requirement, and no generated bundle. GitHub Actions runs `.github/workflows/ci.yml` on PRs to `gh-pages`, certain branch pushes, and manual dispatch using Node.js 22.

Run the CI-equivalent local checks from the repository root:

```bash
node --check assets/js/app.js
node --check assets/js/map-library.js
node --check service-worker.js
node --check assets/js/waypoints.js
node --check assets/js/waypoints-ui.js
node --check assets/js/navigation-library.js
node --check assets/js/street-map.js
node --check worker/sailing-map-library.mjs
node --test tests/map-view.test.cjs tests/waypoints.test.cjs tests/map-library.test.cjs tests/navigation-library.test.cjs tests/navigation-worker.test.mjs tests/street-map.test.cjs
node -e "JSON.parse(require('node:fs').readFileSync('manifest.json','utf8')); console.log('manifest.json: valid JSON')"
```

Check required app files exist, using the inventory in `.github/workflows/ci.yml`. Review `git diff --check`, `git status --short --branch`, staged paths and ahead/behind before local commits. For documentation-only changes also verify Markdown content, local relative links and accuracy of copy-paste commands. GitHub CI checks must be verified against the **latest PR head SHA**, not earlier passing commits.

## Optional local browser preview

For development only, with the owner's existing Node.js installation (Python is not required):

```bash
cd ~/projects/sailing-gps-map
npx --yes http-server . -a 127.0.0.1 -p 8000 -c-1
```

This uses a prebuilt npm package if not already cached; it is a development-only download, not an application build. If network access or npm is unavailable, use a previously configured local static file server rather than changing runtime dependencies.

Then browse to `http://127.0.0.1:8000/` on the **Mac**; stop the foreground server with Ctrl-C. This is not a deployment. Browser service worker/offline and geolocation behavior must be assessed separately. For **iPhone** testing, use an explicitly configured HTTPS preview/site rather than assuming a plain `http://<Mac-LAN-IP>` page supports geolocation or service workers.

## Development build identification

Owner-approved for PR #55: every NEXT candidate push intended for testing must update the public source-controlled app.build identifier to a new calendar revision (MM.DD.YY.N, increasing suffix on the same date). Keep semantic app.version unchanged during NEXT. Use that same identifier for the app.js and guide.html Workbox revisions, and the guide footer's Build suffix; bump other affected asset revisions independently. Record the label and actual commit SHA in PR evidence. This preserves the existing no-build static Pages setup, works offline and in the local checkout, and does not require a Git-private counter, generated SHA, hosting settings or dependencies. CI checks that the Info and guide labels agree with the two cache revisions and that an empty build produces no suffix. At FINISH clear app.build to the empty string, remove the guide Build suffix, increment semantic version as required, synchronize version assertion and bump affected cache revisions. Info then shows only the semantic version; preview of the FINISH candidate also shows only semantic version. Do not mistake a cached old label for a fresh build or clear Safari site data to force refresh.

## Cloudflare Pages preview and production safety

The owner reports Cloudflare Pages now serves this repository, with a custom domain `https://gps.themauris.org`. The repository `gh-pages` branch is configured as the production branch (owner-reported). Treat a merge to `gh-pages` as **potentially triggering an automatic live deployment**; `NEXT` does not authorize such promotion. Cloudflare Pages preview builds, if available, may be used for isolated testing; preview URLs are different origins and do not share stored PMTiles with production.

## Owner iPhone/Safari acceptance for runtime changes

For changes affecting browser behavior, explicitly test a secure-context build in Mac and iPhone Safari: import/retain NOAA raster PMTiles, switch layers, manually set a chart scale (for example ~3,000 feet), click GPS bullseye and verify **the center changes but the scale does not**, then choose all three **GPS Follow** options in the Info dialog: Off keeps the map stationary; Follow at Edge (default) pans only when GPS reaches the 10%-edge margin; Continuous Follow pans at every fix. Confirm that manual dragging suspends following and a bullseye tap resumes it. Verify the selected mode survives reload. The former four-arrow Chart Coverage control has been removed; it misleadingly centered on the archive's bounding box without providing a whole-chart overview. Confirm the right-edge drawer includes Info, GPS, instrument visibility, and the + / − buttons. Test the bottom-right **+ / −** buttons: each click advances one integer Leaflet zoom level; at NOAA z14, **−** cannot zoom out to a blank level, while **+** advances 14 → 15 → 16 (16 is raster overzoom). After a fractional pinch zoom, verify **+** rounds up and **−** rounds down to the next integer; neither button moves the center. If an old saved view is below z14, **+** should return directly to z14. Then pan/zoom and reload to verify the last center/zoom restore *after* the chart. Restart from a Safari bookmark while offline and verify maps remain available. Also exercise first use without saved view, and incoming `?map=` links. Protect existing IndexedDB maps, localStorage and service-worker caches; do not clear browser data merely to test. The installed Home Screen PWA has a known separate geolocation denial. Safari background/locked-screen continuous tracking is not guaranteed.

## GPS follow bullseye status acceptance (Issue #8, merged)

With an unchanged imported NOAA chart or even white map background, verify **theme-foreground GPS bullseye and no location marker** before location activation. Tap the bullseye and grant location access: the bullseye turns **blue** when GPS is active and the marker appears. In the Info dialog choose **Follow at Edge** or **Continuous Follow**; drag the map a little: the bullseye turns **red with a small pause symbol** to indicate deliberate suspension while the location marker can still update. Tapping red must recenter at the **same zoom** and return to blue. Selecting **Off** while GPS is active must show blue rather than red; the user-selected mode is preserved. If the plugin's stop action is used, the bullseye returns to the theme foreground without a displayed GPS marker. Check the title/aria label conveys state, including for keyboard/VoiceOver. Do not infer GPS movement-based edge triggering from static indoor Mac testing. On iPhone use a secure HTTPS preview; GPS permission, satellite accuracy and Safari foreground limitations apply. Ensure no new chart-occupying overlay, and no change to stored maps or saved views.

Future separate phases requested: a start/stop track recorder, speed readout with clear GPS source/units, and current latitude/longitude (possibly in Info). These are **not** implemented in Issue #8 and need separate design/Issue/owner NEXT.

## Historical Saved Views acceptance (Issue #2; superseded by PR #33)

The following describes the former standalone bookmark interface. For current testing use the Saved Views section in Info and the PR #33 acceptance procedure below.

On a Mac Safari local Node preview or an iPhone Safari HTTPS branch preview, tap the small bottom-right **bookmark** button to open Saved Views. Confirm the popup is compact and dismisses via close or outside tap; with zero views, Go/Previous/Next/Replace/Rename/Delete must be disabled. Save two views with clearly different locations and zoom levels; close and reopen the popup to check persistence. Use Previous/Next to wrap past first/last **without moving the map**; use Go to change **both center and zoom** and automatically close the popup. Verify saving an eighth view works but a ninth cannot silently overwrite one. Explicitly Replace, Rename and Delete and confirm their persistence across page reload. Dragging afterward and returning via Saved Views must not trigger unwanted GPS-follow snap-back; a GPS bullseye click resumes the selected follow mode. Imported PMTiles must remain intact. Saved Views are localStorage data per origin, so testing on localhost and `gps.themauris.org` uses different collections; don't clear Safari storage as a test shortcut. A browser with blocked localStorage should remain usable.

## Bottom-left instrument panel acceptance (Issue #10 draft PR)

Verify the **existing Leaflet distance scale is inside the bottom-left GPS panel**, not drawn again outside it. Zoom manually (including NOAA native 14→15→16 overzoom) and verify the original scale numbers/line still update; confirm **imperial feet/miles only**, without a second metric scale. On both Mac Safari and an HTTPS iPhone preview, confirm the strip fits safe areas without covering right-side GPS/zoom/Saved Views controls.

Before activating GPS the panel says **GPS off** and position and SOG show dashes. After tapping the bullseye it says **Acquiring GPS** until a fix. A live fix displays latitude and longitude as **decimal degrees with five digits** and GPS speed over ground in **mph** (since PR #21). No speed reported by browser must show `— mph`, *not* `0.0 mph`; actual zero speed can show `0.0 mph`. The readouts must reflect your **GPS position, not the map center**, so drag/zoom the chart, suspend following (red bullseye), and verify they still describe your GPS fix. When updates stop for 60 seconds, the panel says **GPS stale** with last-fix age and speed becomes a dash; GPS stop clears the measurements. Test with and without an imported NOAA chart and with existing saved views; do not clear site storage. The status must not initiate a new GPS permission request or new watch. iOS background behavior is not guaranteed.

### Info popup track recorder (related Issue #12, merged PR #11)

Enable GPS using the bullseye. Open Info and confirm **Track Recording** has Start, Stop and Save controls, with at least 44px touch targets. Before Start, Stop and Save are disabled. Tap **Start**: the Info dialog shows Recording and the bottom-left panel shows a red **REC** badge; closing Info must not stop recording. While moving in a secure Safari context, location fixes should add timestamped points to a red polyline. Tap **Stop** after recording one or more fixes: REC disappears, line stays, and Save becomes available. **With zero fixes**, Stop must instead return the recorder to idle, enable Start immediately, leave Save and Discard disabled, and not retain an empty draft. Tap **Save**, give a unique name, and confirm that the track is safely stored in browser localStorage. The saved line remains visible, including after refreshing the page. Starting another recording clears the displayed line but must **not** delete earlier saved tracks.

Test persistence: while recording with a few GPS fixes, refresh the page. The recovered draft should be **stopped, not recording**. Info should offer Save, and Start must remain disabled until the recovered draft is saved. A duplicate name must not overwrite an existing track, and failed saves must not clear the draft. If GPS tracking isn't active, Start must decline with a clear notice. Repeat in iPhone Safari HTTPS preview and check saved views/PMTiles are unaffected. Browser storage is separate by origin; do not delete site data to test recovery. Background Safari GPS cannot be assumed to provide continuous fixes. The recording remains in local storage; The Info popup explains the sampling rule in plain language: **"Records are collected every 30 seconds or after 10 meters of movement while the app is running in the foreground."** The browser still supplies the actual fix events; there is no independently scheduled GPS request. Track sampling acceptance: while GPS fixes arrive, the **first valid fix** is recorded, subsequent fixes require **10 m displacement from last accepted point or 30 s elapsed**. A reported GPS horizontal accuracy over **30 m** must be ignored. Verify speed/latlon keep updating even when track points are skipped, and follow mode, manual drag and imperial scale remain unchanged. The 30-second time condition permits occasional stationary fixes (not zero jitter). Without incoming GPS reports there is no artificial 30-second recorder sampling.

Open Info after saving two uniquely named tracks: the **Saved tracks** selector should list both. Choose one and **Delete saved track**, cancel confirmation to verify it stays intact, then confirm and verify only the selected track disappears. If a stopped *unsaved* draft exists, choose **Discard**, cancel to verify it remains, then confirm and verify only that draft disappears; saved tracks must be unaffected. Delete/Discard must be disabled as appropriate, and blocked storage must not appear as a successful deletion. Do not clear browser site data or imported PMTiles when testing. GPX Show/Hide, export, import and mileage/duration are merged; additional track-management features remain separate future work.


## Issue #15 semantic version and chart zoom acceptance (merged)

The Info popup previously displayed an upstream calendar string `2026.07.23.3`. The historical PR #21 baseline was **1.2.0**; verify the current merged runtime version against CURRENT_WORK.md and GitHub. The version is stored once in `assets/js/app.js` and is referenced in Info. For future merged changes, increment MAJOR/MINOR/PATCH *as part of the corresponding PR*, rather than relying on GitHub merges to silently update application files. No unapproved tag/release or Cloudflare deploy should occur.

Import and activate NOAA native z14–z15 PMTiles. At ~38°N the + chart control must stop at **z17**, with the existing **100px imperial scale** still at least **300 feet**; a button that cannot zoom in is visibly disabled. The − control must be visibly disabled at NOAA native z14. Intermediate +/− presses must advance exactly as before; if the view is restored below z14, + recovers at z14. Pinch/scroll wheel zoom beyond the 300-foot display-scale limit must also be prevented: this is enforced using Leaflet `map.setMaxZoom`, not only button click guards. Panning to a substantially different latitude must recalculate the maximum; switching to no chart restores the normal global z22 ceiling. Check all disabled buttons remain keyboard/VoiceOver descriptive and that zoom buttons remain touch sized. The live GPS-follow map center, named Saved Views and last-view restore must still function, with a formerly saved over-zoomed chart view clamped when the chart is active. Do not clear imported chart storage.

Mac Safari testing is pending. On iPhone Safari use a separately authorized HTTPS preview; the HTML/JS changes do not prove iPhone behavior. A stale service-worker cache may show a previous version until the new revision becomes active. Confirm the actual loaded version before interpreting failures; do not clear Safari site storage because it may remove browser-persisted NOAA charts and saved tracks.

## Issue #17 saved track Show/Hide and GPX acceptance (merged)

Owner's first saved road-trip route is existing user data in the **production-origin browser**. Never clear iPhone Safari site data, localStorage, IndexedDB, cache or PMTiles to test this enhancement. A local Mac `127.0.0.1` checkout and any Cloudflare preview have different origins: **the user's actual road-trip track will not automatically appear there**. Test new functionality using a deliberately created sample track in the preview origin, then verify the existing road-trip record only after owner-approved deployment.

With a saved track selected under Info > Saved tracks, tap **Hide track**: the red route should disappear; the saved entry and Export GPX must remain available. Tap **Show track** to redraw it. Save another track, then select the older one and Show; the map should display the selected route without overwriting either stored record or jumping the GPS/map position. With recording active or a stopped unsaved draft, Show/Hide must be disabled so a stored track cannot overwrite the recording line or draft. Saved-track Export GPX should still work while recording.

Select a named recording and tap **Export GPX**. In iPhone Safari, inspect Downloads in Safari or Files; the result should have a sanitized `.gpx` filename and contain GPX 1.1 track name, recorded coordinates and UTC timestamps in original order. Verify the file can be opened in an independent GPX-capable application if available. Exporting must not delete or change the stored track or existing chart. Cancel deleting a saved track, then confirm deletion of a *disposable sample* only: the selected line must disappear without displaying a different stored route unexpectedly. Avoid deleting the real road-trip track. Ensure long/unsafe names are correctly escaped in XML and cannot inject markup or unsafe filenames. The copy in Info is still event-driven; track recording continues to require incoming GPS fixes.

The Show/Hide and GPX-export feature merged in PR #18 at version 1.1.0; GPX import and mph SOG subsequently merged in PR #21 at version 1.2.0. Verify service-worker updates without deleting browser data. The owner confirmed GPX export on iPhone and import on Mac; other device behavior remains subject to independent testing.

## Issue #20 GPX import, trip mileage/time and mph acceptance (merged)

Test in Mac Safari on the scoped branch: **Info > Import GPX** and select an exported iPhone `.gpx` from Mac Files/Downloads. The imported route should appear among Saved tracks and on the map, with a line summary in both the bottom-left GPS strip and Info: consecutive recorded fix distance in **statute miles** and elapsed time from first to last timestamp. Show/Hide must hide/show both line and statistics. GPX export should round-trip with matching timestamps, coordinates and name; reload must retain the imported track. The original iPhone track stays on the iPhone production origin and is never synchronized automatically.

Test a duplicate-name GPX, invalid XML/DOCTYPE, missing or invalid timestamps/coordinates, missing track points, too many points, a file over 2 MB, full saved-track list and a blocked storage write. Failed imports must not replace existing saved recordings, the chart, or an active/stopped recording draft. When GPS is active, the live strip shows **SOG mph** (m/s × 2.2369362921), while missing speed remains a dash and zero is 0.0. The Leaflet chart scale remains imperial. Verify on both Mac and iPhone Safari when an authorized HTTPS preview is available; iOS file-picker acceptance remains unverified by CI.

Info version **1.2.0** and the Workbox revisions merged in PR #21. This documentation-only PR #14 does not authorize a new Cloudflare Pages deployment, release, tag or runtime change.

## Offline raster basemap switching — Issue #22 / PR #23

Use the existing Import Map picker to import `sailinggo-usgs-topo-z14-z15.pmtiles` independently of the existing NOAA archive. In Mac and iPhone Safari, pan to a recognizable location and set a valid zoom; use the upper-right selector to switch NOAA → USGS → NOAA. Verify identical center and scale in both directions, GPS and track display unchanged, reload persistence and offline reopening. Existing chart scale limits still apply. Confirm Info version 1.2.1 after the service worker updates, without clearing site data. Owner confirmed USGS rendering on Mac before the fix; corrected switching and iPhone acceptance remain pending. Do not commit either map archive. The standalone acquisition utility and caches are outside this repository.

## Storage, deployment and release safeguards

Do not modify the standalone NOAA archive or `~/projects/sailing-go/cache/nautical_tiles/`; never touch the separate SailingGo app. Do not change `manifest.json` root-relative hosting paths, GitHub Pages settings, runtime version, tag or deployment without separately approved scope. CI success is not proof of iPhone acceptance or publication.

For current Issue, branch, PR and exact-head CI see [`CURRENT_WORK.md`](CURRENT_WORK.md) **and verify directly on GitHub**. For completed PR cleanup use Homepage's FINISH procedure, substituting `gh-pages` for the target branch and preserving all local uncommitted work.

## Issue #24 / PR #25 — Track-up and compact Info acceptance

Test on the branch preview or Mac localhost (distinct browser storage from production). Import NOAA and USGS independently, open Info and verify photo, compact selectors, 44px touch targets and scroll access in portrait and landscape. Exercise Start/Stop/Save/Discard and saved-track Show/Hide/Export/Import/Delete; confirm destructive prompts, zero-fix behavior and iOS GPX picker. With GPS inactive choose Track-up: north stays up until valid moving course. With a passenger operating the device while moving safely, verify COG direction points up, north needle moves correctly, low-speed holds and GPS stop returns north. Switch North-up and Track-up; verify preference reload, map center/zoom, chart switching, overlays, edge follow, drag, pinch, zoom controls and offline reopen. Check actual branch build and service-worker update; never clear production site data. No new GPS watch or runtime network dependency. CI checks include vendor syntax and required files. No version promotion under NEXT.

Owner Mac feedback: test the relocated Map selector, deletion confirmation (cancel), overlay visibility and viewport preservation. With GPS off on localhost, Safari Web Inspector console: testTrackUp(90), testTrackUp(180), testTrackUp(270), testTrackUp(null) to restore the configured orientation. This verifies rendering only, not live course acquisition. Use the Cloudflare branch preview for iPhone live GPS; its storage is separate.

## Issue #26 — version correction

PR #25 merged the Track-up and compact Info feature set without incrementing 1.2.1. The owner-authorized correction sets Info to 1.3.0 and increments the app.js Workbox revision to 11.24.26.5. This is the MINOR increment for the previously merged functionality, not a second feature change. Under merged Homepage policy v1.2.0, verify rather than increment again at FINISH. Test production Info version, saved-track list and persistence without clearing Safari data. No track, chart or GPS behavior changes.

## Issue #28 — offline waypoint acceptance

Use isolated Mac localhost and iPhone HTTPS preview origins. Right-click/hold to add each category; cancel an addition; pan, pinch and tap existing markers without accidental additions. Mark current GPS only with a live fix; test off and stale GPS rejection. Inspect, edit, cancel deletion and delete disposable pins. Reload and reopen offline. Filter all/none/categories and switch NOAA/USGS, zoom and orientation with unchanged geographic coordinates. Export one/all to Files/Downloads and import in another preview browser; compare name, coordinates, category, symbol, notes and time. Reimport to verify skipped counts; import a mixed track/waypoint file, missing optional metadata, invalid coordinates/XML, DTD, >2 MB and >500 waypoints. Exercise text containing angle brackets and ampersands; verify literal display and valid XML. Confirm saved tracks, drafts, views, GPS controls and map archives remain intact. Test storage write failure using isolated test harness, never clear real site data. CI uses DOM fixtures for parser traversal; actual Safari XML parser, download and gestures remain owner acceptance.

### PMTiles import failure regression
On iPhone HTTPS preview, import a valid USGS or NOAA archive in normal Safari; confirm it saves and displays. If Private Browsing rejects the write, verify the progress stripe stops and a persistent dialog identifies the error class and archive size. Record the exact dialog text; do not clear site data. A malformed PMTiles file must report a read failure, a vector archive must be rejected, and previously saved charts must remain available. A saved archive that fails to render must not be reported as an unsaved archive. CI exercises simulated failures; actual Safari storage behavior requires device testing.

### v1.4.0 — Issue #28 / PR #29
FINISH increments 1.3.0 to 1.4.0 (MINOR: offline waypoint functionality) and app.js Workbox revision to 11.24.26.8; the semantic version assertion is synchronized. Owner confirmed normal iPhone Safari map import and the persistent error dialog/loader cleanup in Private Browsing; a 58.6 MB archive returned UnknownError in Private Browsing. Use normal Safari for offline acceptance; the precise internal storage cause is unverified. Other waypoint device acceptance remains unverified. Do not clear site data.

## Issue #30 — GPX file chooser acceptance
In normal iPhone Safari HTTPS preview and Mac Safari, open Info, tap the native file control under Import track GPX even with no saved tracks, cancel, reopen, select a valid local GPX file, and verify the track appears. Select the same file again and verify duplicate rejection. Repeat with Import waypoint GPX using a waypoint file, checking imported/skipped/rejected counts. Non-GPX and oversized files must be rejected after selection. Test existing tracks, drafts, waypoints and maps remain intact. Native chooser presentation and actual Safari user activation require owner acceptance; CI exercises the actual change handlers with test files. No data clearing.

### v1.4.1 — Issue #30 / PR #31
FINISH applies the PATCH increment from 1.4.0 to 1.4.1, synchronizes the version assertion, and increments the app.js Workbox revision to 11.24.26.10. The owner authorized FINISH; actual Safari native chooser acceptance was not separately reported. Verify on normal Safari without clearing site data. Final exact-head CI and merge evidence are recorded in PR #31.

## Issue #32 — compact Info acceptance
On Mac and normal iPhone Safari, verify both compact GPX buttons open the native picker by direct interaction and no native filename placeholder appears. Cancel and retry; import valid and invalid files, verify independent nearby success/error messages, same-file retry and saved-track selection after import. Select two tracks with different metrics while showing only one; Info must describe the selected record, while the map strip describes the displayed record. Hide the line and verify Info still shows selected metrics. Test keyboard focus, touch, scrolling and stored-data retention; no clearing site data.

### Collapsible Info acceptance (same Issue #32 / PR #33)
Open Info on Mac and iPhone Safari: all seven sections initially collapsed. Expand multiple sections independently, collapse/reopen and verify selections remain, keyboard activation/focus and scrolling with all sections expanded. Start recording with GPS active, collapse Track Recording, confirm REC remains and points continue; reopen to stop. Confirm Maps import opens native picker, cancellation leaves Info open, selected PMTiles/GeoJSON uses existing import path, and chart switching/overlay controls work. Verify saved track and waypoint import buttons and results, wake lock, orientation, credits and Learn More. No clearing site data.

### Saved Views Info and JSON transfer acceptance (PR #33)
All seven sections initially collapsed. In Saved Views, create two views, Go, cancel/confirm Replace and Delete on disposable views; verify the selected view is retained and no duplicate bookmark interface remains. Export JSON and import into a distinct preview origin; verify exact name/coordinates/zoom, duplicate counts, capacity and invalid-file rejection. Switch between chart/no chart and confirm previously stored higher zoom views remain listed; Go obeys existing chart limits. Cancel/reselect native JSON picker; check no map, track or waypoint changes. Actual Safari download and file handling require owner testing.

### Retractable controls and consolidated instruments (PR #33)
Mac Safari: hover right-edge tab, move away, reveal by keyboard and dismiss with Escape. iPhone: tap tab, use GPS and +/−, verify controls stay available during interaction and retract after inactivity, chart tap or pan. Check portrait/landscape safe areas, pinch, no intercepted chart gestures outside the tab/panel, and normal GPS follow/suspension/zoom. Verify compass in instrument panel in both orientations using existing local diagnostic and real GPS, REC remains visible with drawer hidden, scale remains imperial and live. Saved Views now exclusively in Info; no bookmark button or duplicate popup. Preserve all views, maps and tracks.

### Automatic waypoint visibility (PR #33)
Issue #54 supersedes the prior single-category selector. Verify five independent category checkboxes under Show on chart; check Marina and Anchorage together, uncheck either, uncheck all to hide every pin, check all to show every pin. Reload and verify selections persist; legacy all/none/single values retain meaning without automatic rewriting. With default-on Automatically show newly created waypoints, adding Anchorage while Marina is checked shows both. Disabled preference, cancellation, edit and loading saved waypoints do not change selection. Verify storage failure handling, saved records and unrelated data. Long-press the drawer tab must not create a waypoint. Browser acceptance remains owner-side.

### v1.5.0 — Issue #32 / PR #33
Owner FINISH authorizes the MINOR increment from 1.4.1 to 1.5.0 for Saved Views JSON transfer, consolidated map controls and automatic single-category waypoint visibility. Synchronize semantic version assertion and app.js Workbox revision 11.24.26.16. Prior exact head 457a8801452081bd613f4dba305abe193b0913b1 passed CI #404. Final exact-head CI and merge evidence belong in PR #33. Owner tested intermediate Safari builds and requested refinements; final corrected browser acceptance was not separately reported. No data clearing, schema migration, tag or release creation.

## Issue #34 — online map library acceptance
Owner Mac Safari proved the Worker catalog HTTP 200 and NOAA fetch 58,594,534 bytes after direct GitHub CORS failure. On branch preview open Maps, Load online maps, verify both names and sizes, download NOAA then USGS (186,115,818 bytes), check progress, checksum and successful local install. Reload and reopen offline; select each downloaded chart, verify existing maps, GPS, tracks and waypoints. Cancel during download or verification, close Info, disconnect network and retry; failed downloads must not install anything. Test actual normal iPhone Safari including the larger USGS memory/storage load; Web Crypto uses whole-file memory. Browser storage estimate is not a guarantee. Never clear site data. No Worker or GitHub release changes required for the tested catalog. Future archive additions require pinned digest review and app manifest update. Existing local import remains available.

### Duplicate prevention and Info style acceptance
Owner Mac Safari verified online NOAA installation and observed duplicate names. Test catalog load with preexisting local NOAA/USGS files, exact Installed labels and disabled download, same-size different-content archive, deletion of one disposable duplicate, and catalog reload. Existing duplicates are retained. Test light/dark OS appearance, all seven Info sections, native file activation, select focus, disabled buttons, keyboard/touch and narrow Safari viewport; no changes to chart pixels; subsequent refinements style the instrument. Sequential whole-file hashing may take time and memory on iPhone; verify with both archives. Cancel/close during checking must not install a map.

### Dialog audit acceptance
Owner confirmed checksum duplicate prevention on Mac and reported permanent teal button highlight, Info closure between installations and inconsistent Delete map modal. Verify neutral enabled button resting states, hover/focus teal, disabled state and red destructive actions. Install both archives sequentially without reopening Info, verify installed selector refresh and inline failure/success messages. Inspect map deletion (cancel without deleting), URL map download/update, GPS warnings, track save/delete/discard, saved view save/replace/delete, waypoint add/edit/inspect/export/delete, credits, validation errors and toasts in both appearance modes. Native Safari pickers remain native. Confirm storage write cannot be cancelled mid-commit and existing data remains intact. No automatic deletion.

### Navigation chrome acceptance
Owner Mac Safari confirmed restyled waypoint inspection; requested Homepage ambient glow and matching GPS instrument. Verify two subtle glows on dialogs, instrument and drawer, both system themes; check live/acquiring/stale/off status, recording indicator, unchanged speed/position/track metrics and native scale, compass rotation, zoom disabled states, GPS active/follow suspended colors, right-edge drawer hover/touch and narrow/landscape iPhone. Ensure charts and map interaction unchanged; offline reload retains styles. Compact instrument keeps distance and elapsed time in the existing combined summary to minimize obstruction.

### Final contrast and waypoint eligibility acceptance
Owner Mac screenshots confirm ambient dialog and instrument styling; reported unnamed waypoint Save enabled, red compass and black inactive bullseye. Verify blank/whitespace names disable Save, typing enables and clearing disables, existing valid names enable on edit. Verify teal compass and legible inactive LocateControl icon in both themes, blue active/amber following/red suspended and pause badge unchanged. Existing preConfirm validation remains.

### Instrument visibility acceptance
Toggle the new circular gauge between visible (teal) and hidden (neutral), verify the entire instrument including compass/scale disappears, then reload to verify preference persistence. Restore it while GPS or track recording is active and confirm current readings, recording state and compass/scale are intact. Check keyboard/touch and landscape iPhone drawer scrolling; verify offline operation and storage-denied fallback. Hiding the panel intentionally hides its REC readout but does not stop recording.

### Movable instrument and glow acceptance
Verify stronger teal glow and translucent sections in light/dark Safari, drag the grip on Mac/iPhone, clamp at edges, rotate/re-size, hide/show, reload, reset in Settings, and use keyboard arrows. Verify chart does not pan or suspend GPS following during drag; scale, compass and recording remain current. Check narrow landscape and safe-area boundaries. Regression fixtures cover bounds, normalized persistence, resizing, keyboard and reset; browser pointer behavior remains owner acceptance.

### v1.6.0 FINISH — Issue #34 / PR #35
Owner FINISH authorizes MINOR 1.5.0 → 1.6.0 for online map library, duplicate prevention, suite chrome, and movable/hideable instrument. Synchronize version assertion and app.js cache revision 11.24.26.23. Pre-version CI #513 passed at 970bc8e. Final exact-head CI #523 passed at 318e5622a637bb3af43e02e7a9811750f24951e5; PR #35 merged at 1fe72791c217c75deb20e5dfd2d72aa0f3b0d58b, Issue #34 closed and feature branch deleted. Full USGS download, final drag/touch, offline and iPhone acceptance not separately reported; owner authorized FINISH. No tag/release or separate deployment operation.

### Historical Online Navigation Library export proof of concept (Issue #38, documentation only)

Historical instructions only; do not deploy the obsolete route or secret. Follow the current Worker update procedure below.

Owner dashboard configuration and verification on 2026-11-25: existing sailing-map-library Worker version 2889d7e2 active, production KV binding NAVIGATION_DATA to sailing-navigation-data, encrypted NAVIGATION_EXPORT_TOKEN. Dashboard code editor reported zero diagnostics after specifying TextDecoder ignoreBOM: false. GET /catalog.json 200, POST /navigation/views without token 401, authorized synthetic JSON POST 201, and exact JSON verified via Workers KV → KV Pairs → inspect entry → Cancel. No separate save needed after successful POST. See [Worker source reconstruction and test procedure](WORKER_EXPORT_POC.md).

Before further testing rotate the partially exposed test token; never include it in screenshots, public issues, source, URLs or logs. Isolate preview storage before real records. Use synthetic fixtures. Verify NOAA and USGS HEAD and full download/install/offline regression without clearing site data; test invalid JSON, wrong token, missing/oversized body, invalid coordinates, storage failure and repeated exports. Browser integration requires separately approved CORS and authentication design with per-user isolation, unauthorized access tests, explicit export actions and preserved offline behavior. KV eventual consistency and concurrent writes need review. No online import UI yet. No runtime changes, semantic increment or precache revisions in this documentation phase.

### Unified online navigation API design (Issue #40)

See [NAVIGATION_API_DESIGN.md](NAVIGATION_API_DESIGN.md) for generic type-parameterized routes, owner/type-derived keys, shared metadata/checksum, JSON and GPX adapters, authentication/CORS, deletion semantics and phased synthetic acceptance (views first; waypoint and track adapters later). No Worker or browser code change in this documentation PR; actual deployment and per-user testing remain separately authorized.

### Historical Worker export candidate (Issue #42)

Run `node --check worker/sailing-map-library.mjs` and `node --test tests/navigation-worker.test.mjs` (Node 22). CI includes both. Source is an ES module for the existing dashboard Worker; no automatic deployment. Before separately authorized preview testing, isolate KV, rotate old test credential and provision encrypted NAVIGATION_USERS (JSON array of objects with userId and sha256 fields, never commit real values). Generate individual 32-byte tokens as lowercase hex; hash the literal 64-character token without a newline. Optional NAVIGATION_ALLOWED_ORIGINS is a JSON array of exact HTTPS origins. Production origin gps.themauris.org is fixed. Test with synthetic data and two users, verify existing catalog and both full map downloads; live acceptance remains pending. Do not copy credentials into public files. Legacy test route is disabled in candidate only. No browser UI or read/delete yet.

### Historical browser export acceptance (PR #43)
Run `node --check assets/js/navigation-library.js` and `node --test tests/navigation-library.test.cjs` plus existing checks. Use a Cloudflare HTTPS branch preview and explicitly allow its exact origin in NAVIGATION_ALLOWED_ORIGINS before live export. Use the owner-confirmed stable branch alias `https://feature-issue-42-navigation.sailing-gps-map.pages.dev` for both Mac and iPhone. Set production Worker NAVIGATION_ALLOWED_ORIGINS to `["https://feature-issue-42-navigation.sailing-gps-map.pages.dev"]`, retaining any other approved HTTPS entries if present. No Worker source deployment was required for the historical export-only browser change; subsequent Worker changes require the explicit deployment procedure below. The HTTP loopback exception was reverted before deployment. Localhost remains UI-only. Preview browser storage is separate from production and localhost. Set token in Info Settings, verify reload clears it, select a disposable saved view, cancel export then confirm once; inspect KV record and original local view. Test invalid token, network failure and local JSON export; never retry uncertain writes blindly. Owner elected shared namespace for single-user synthetic testing; do not delete existing records. Worker production checks reported catalog/NOAA HEAD/USGS HEAD 200 and unauthenticated POST 401. Owner subsequently confirmed both full map downloads and selected-view export. Rotate partially exposed test token before ongoing use.

### Cloudflare Worker update for feature-branch acceptance

**Pages and Workers are separate deployments.** Cloudflare Pages automatically builds the feature branch, but the existing `sailing-map-library` Worker does not automatically take its source from GitHub. Selecting a branch in Pages or saving a script in the Worker editor does not deploy that Worker version. Both production and feature preview currently call the same Worker endpoint and share the owner-approved KV namespace. Deploying candidate Worker code changes the public backend for both; obtain separate owner authorization before doing so. Do not change the Pages production branch, DNS, bindings, secrets or stored data.

#### 1. Identify the exact candidate and preview origin

Confirm the latest draft PR head has passing CI. In the GitHub repository, select the active feature branch (or exact verified commit) and open [`worker/sailing-map-library.mjs`](worker/sailing-map-library.mjs). Use the complete raw source, not a diff, rendered HTML, or a file from `gh-pages`. On subsequent changes check whether the Worker file actually changed; browser-only edits do not need a Worker update.

In Cloudflare → Workers & Pages → `sailing-gps-map` (Pages project) → Deployments, find the successful preview deployment for the feature branch. Use the stable branch alias shown there, not a guessed branch hostname. For Issue #42 the verified alias is:

```text
https://feature-issue-42-navigation.sailing-gps-map.pages.dev
```

#### 2. Check the existing Worker configuration

Open Cloudflare → Workers & Pages → `sailing-map-library` (Worker, not Pages) → Production → Settings. Retain `NAVIGATION_DATA` bound to `sailing-navigation-data`, the encrypted `NAVIGATION_USERS` registry, and all other existing settings. The Worker permits `https://gps.themauris.org` directly. If the preview origin is not already allowed, add its exact HTTPS origin to the plain-text `NAVIGATION_ALLOWED_ORIGINS` JSON array; preserve any other authorized entries. For this branch, the single-entry example is:

```json
["https://feature-issue-42-navigation.sailing-gps-map.pages.dev"]
```

No trailing slash, path, query string, wildcard or HTTP origin. Save/deploy an authorized configuration change as needed and verify its active version; do not recreate the token or KV namespace. If already configured, leave it alone.

#### 3. Update and test the Worker script

Open the Worker → Edit code. Replace the existing module contents with the complete verified `worker/sailing-map-library.mjs` source. Check editor diagnostics. Save the new version. In the editor HTTP panel, use GET `https://sailing-map-library.richard-ernest-mauri.workers.dev/catalog.json` and expect 200. For Saved Views management use GET `https://sailing-map-library.richard-ernest-mauri.workers.dev/navigation/v1/views`, with headers `Origin: https://feature-issue-42-navigation.sailing-gps-map.pages.dev` and `Authorization: Bearer YOUR_ACCESS_TOKEN` (substitute the real session token privately). Expect 200 and a JSON `records` array; without authorization expect 401. Do not expose the token in screenshots or logs. A successful editor HTTP test validates the candidate, not necessarily the publicly active deployment.

#### 4. Deploy the saved version explicitly

Return to the Worker's **Deployments** tab. Record the currently active version ID for rollback reference and identify the new `Updated Script` version. A green **Ready** status means the version exists; it does not mean it is serving traffic. With owner authorization, open the three-dot menu on the new version row, choose the deployment action and confirm 100% traffic to the new version. Refresh Deployments and verify **Active deployment** shows the new version ID and 100% traffic. Do not proceed on a different active ID. Retain the old version for separately authorized rollback if required.

#### 5. Verify the public Worker from Mac Terminal

Run the following non-mutating test (no token needed):

```bash
curl -i -X OPTIONS \
  'https://sailing-map-library.richard-ernest-mauri.workers.dev/navigation/v1/views' \
  -H 'Origin: https://feature-issue-42-navigation.sailing-gps-map.pages.dev' \
  -H 'Access-Control-Request-Method: GET' \
  -H 'Access-Control-Request-Headers: authorization'
```

Expected for the Saved Views management candidate: HTTP 204, `Access-Control-Allow-Origin` matching the preview origin, `Access-Control-Allow-Methods: GET, POST, OPTIONS`, and `Access-Control-Allow-Headers: Authorization, Content-Type`. Header case is immaterial. If 403 with `Origin denied`, check the exact origin/active allowlist; if 403 with `Preflight denied` and the correct allow-origin header, check the active script version first, then its method/header validation. If the editor GET succeeds but public OPTIONS fails, do not assume Safari or the token is at fault. In the export-only version GET was not an allowed preflight method.

Regression checks:

```bash
curl -i 'https://sailing-map-library.richard-ernest-mauri.workers.dev/catalog.json'
curl -I 'https://sailing-map-library.richard-ernest-mauri.workers.dev/maps/noaa'
curl -I 'https://sailing-map-library.richard-ernest-mauri.workers.dev/maps/usgs'
curl -i 'https://sailing-map-library.richard-ernest-mauri.workers.dev/navigation/v1/views'
```

Expect 200 for catalog and both map HEAD requests, and 401 for the unauthenticated navigation GET. For later API phases adapt the preflight method/path to the approved endpoint contract; item PUT/DELETE are distinct from collection GET/POST.

#### 6. Test the feature preview in Safari

Open the exact Pages preview alias, reload after its successful deployment, enter the token in Info → Settings, and select Saved Views → Manage Online Views. Confirm the expected list before exercising import/export/delete on disposable records. Never clear site data to resolve a deployment mismatch. Preserve local maps and views. Record the Git commit, active Worker version ID, public preflight result and browser acceptance in CURRENT_WORK.md / PR. No merge or FINISH is implied.

**Verified troubleshooting example (2026-11-25, PR #43):** Worker version `1ade3acb` (allowlist configuration on the old script) was active at 100%; new script `15ff0630` was Ready but inactive. Editor authenticated GET returned ten records while public OPTIONS GET returned 403 `Preflight denied`. After the owner deployed the updated version, public OPTIONS returned 204 with GET allowed, and Mac Safari displayed all ten online views. No token, KV or browser-storage change was required.

### Saved Views management acceptance
After separately authorized Worker deployment, use the HTTPS feature preview. Verify duplicate local save (case and spaces), file transfer labels, export progress and acknowledgment, identical online export rejection, changed-view replacement/cancellation, online list and import, duplicate local import, online deletion confirmation and independent storage. Existing duplicate names remain visible with record identifiers. Check KV after propagation; no automatic deletion or retry. Run existing Node checks plus navigation tests. New Worker source deployment is required for these endpoints; do not change bindings or credentials.

### Saved Views local eligibility and combined deletion acceptance
With an exact local copy, select the online view and verify Import is disabled, status says Already saved locally and Delete remains available. Check name conflict, matching viewport under another name, full collection, and ambiguous duplicates. On disposable matched copies, cancel deletion, then delete online with the checkbox unchecked and verify local remains; separately opt in to Also delete locally and verify both copies removed after online acknowledgment. Test online failure and changed local snapshot preserve local data. No Worker redeployment required for this browser-only change.

### Proactive export and deletion dialog acceptance
On Mac and iPhone Safari, select an identical online view for export: checking indicator precedes the confirmation, Export is disabled and status says Already saved online. Verify new-name export, changed viewport Replace, ambiguous duplicates, and failed list/retrieval (no write). Verify Delete Online Saved View title, selected name, Delete and Cancel, one readable unchecked Also delete locally checkbox for eligible matches, no checkbox for online-only/conflicting records, and light/dark contrast. No Worker update required.

### Info action consolidation acceptance
Verify Export Online appears only in Saved view actions, is disabled without a selected record, and retains token, eligibility, cancellation and replacement behavior. Verify Learn More matches Info controls in both themes, opens the fork in a new tab without closing Info, and Open Source Credits includes upstream attribution. No Worker change.

### Optional online save acceptance
Verify Save current map view has an unchecked Save online also option, local-only save works offline, checked save persists locally before online operations, new online names export without redundant confirmation, changed online names require Replace confirmation, and token/network failure retains the local copy with clear feedback. Verify Export Online label and the muted propagation note in populated and empty Online Saved Views dialogs. Reopen management to issue a new Worker list query; KV eventual consistency remains expected. No Worker redeployment.

### Saved Views capacity and Learn More acceptance
Local Saved Views capacity is 100, with the same storage schema and no eviction. Normal Info view shows no capacity wording; only full capacity or unreadable storage produces a status. Regression tests verify 100 saves/imports and rejection of overflow. Learn More shares the standard dialog button surface, retains its fork link, and must be checked visually in both Safari appearance modes. No Worker changes.

### Combined GPX development checkpoint
The annotated tag v1.7.0-views-complete identifies the CI-verified Saved Views baseline 74d08cf (not a release). Continue on feature/issue-42-navigation-worker in PR #43. Do not redeploy the Worker between waypoint and track implementation. Use the current Worker update procedure once both adapters and browser controls pass exact-head CI. Retain existing NAVIGATION_DATA, NAVIGATION_USERS and preview origin configuration; owner-approved shared namespace remains in use. No automatic deployment.

### Combined online GPX acceptance
After exact-head CI passes, deploy the single verified Worker module using the current procedure, retaining existing bindings and token. Check public OPTIONS GET on /navigation/v1/waypoints and /navigation/v1/tracks (204), then unauthenticated GET (401). In the HTTPS preview use disposable saved tracks and waypoints: test selected export, optional online save with/without token, identical export disabled, changed same-name replacement/cancel, online list and import eligibility, independent deletion and opt-in matched local deletion, local capacity and offline preservation. Confirm no active/stopped unsaved track is uploaded or altered by online import. Retest Saved Views and public map catalog/downloads. No production promotion.

Track retrieval regression: browser GET and POST share per-type byte limits (2,000,000 tracks; 65,536 views/waypoints). Retest an existing online track larger than 64 KiB, without deleting or re-exporting it. Worker 229812ba already supports this limit; no redeployment needed.

Local deletion symmetry acceptance: test each type with a unique matching remote copy, same-name different content, ambiguous names, no token, network failure and cancellation. Unchecked deletes locally only; checked deletes online first, then local if unchanged. Failed remote deletion retains local. No Worker update.

Name immutability acceptance: create a named waypoint; reopen Edit and verify Name is read-only, category/notes editable, and Save online also updates same-name online copy after replacement confirmation. Saved Views has no Rename action; Replace retains original name. Tracks continue without rename. Existing mismatched copies require explicit owner reconciliation; no automatic migration or Worker deployment.

Waypoint relocation acceptance: on Mac and iPhone Safari, select Move from marker inspection, drag temporary marker while panning/zooming, cancel and verify original position, repeat and confirm with unchecked or checked Save online also. Verify original name/ID/time/category/notes and visibility, offline persistence, stale snapshot rejection, invalid/empty coordinate rejection and decimal-degree edit. Check rotated chart, GPS following suspension, cancellation by Escape on Mac, native touch gestures, exports to local GPX/JSON and right-click/hold creation. No Worker redeployment.

Single-panel relocation refinement: verify matching suite appearance in light/dark Safari, live coordinates, unchecked optional online checkbox, direct Save (no second position confirmation), Cancel/Escape leaves original position, and online replacement confirmation still applies. Verify local waypoint count and all three Local selector labels with zero local records and existing online records.

Relocation surface acceptance: compare the actual floating panel to existing suite dialogs in dark and light Safari. Both share the stronger dual-gradient declaration and theme-specific glow tokens, border, radius and shadow; panel layout and interactions unchanged. CSS cache revision 11.25.26.7. No Worker changes.

Current navigation transfer acceptance supersedes historical manual GPX/JSON file-picker acceptance above: verify absence of local file import/export controls in Tracks, Waypoints, Views and waypoint inspection; verify online export/import, duplicate validation, offline local creation/edit/delete, and unchanged Maps native file import. Do not clear site data. No Worker changes.

Verify Default to saving online off initially, enable and reload, confirm it persists but save boxes remain unchecked until token set. Test each creation/edit/move/update dialog, manual uncheck, signout/invalid token, blocked preference storage, offline local save and online replacement confirmation. All deletion checkboxes remain unchecked. Verify renamed menus and unchanged waypoint visibility filter behavior. No Worker deployment.

Terminology acceptance: check Maps Search for saved maps/Import and Loaded status, no manual map picker, Tracks/Waypoints/Views loaded selectors and saved management, Save also and Save by default, loaded versus saved acknowledgments, explicit Remove versus Delete and optional combined removal. Existing maps and records remain intact. No Worker update.


### Load/Save terminology (current candidate)

Current UI vocabulary (supersedes earlier terminology): Load creates or updates a browser record; Save creates or updates a remote record; Show/Hide affect visibility only; Remove affects loaded records; Delete affects saved records. Loaded collections have Loaded … actions and Browse saved … opens the separate saved collection with Load and Delete. Save also and Save by default retain their existing semantics. Routine UI avoids online/browser/library and Import/Export. Replacement remains explicitly confirmed with Replace. Public saved maps offer Load, never Delete or Save. Internal identifiers, formats and storage keys are unchanged.

Safari acceptance: inspect each loaded selector and action menu; Browse saved tracks/waypoints/views must work with an empty loaded collection. Verify saved-only entries can be loaded or deleted, loaded-only entries saved or removed, Show/Hide leaves both copies unchanged, explicit Replace confirmation and unchecked combined deletion. Verify Maps Load/Remove, Settings access token and Save by default, status/error wording and both appearance modes. No Worker deployment.

### v1.7.0 FINISH — Issue #42 / PR #43

Owner FINISH authorizes MINOR 1.6.0 → 1.7.0 for authenticated navigation storage and waypoint relocation. Pre-version exact head c26ce766895591ec41c012666079e32d701a6ece passed push CI 45714883787 and PR CI 45714894927. Synchronize app.version, version assertion and app.js cache revision 11.25.26.19. Final CI and merge evidence recorded in PR #43. Final Safari acceptance not separately reported; owner authorized FINISH. Existing Worker 229812ba and configuration unchanged. No tag, release or separate deployment authorized.

## User guide and access policy — Issue #44

Verify Info → Learn More opens guide.html in a new tab without closing Info or stopping GPS/recording; check section links and GitHub link, no in-guide app launch links, responsive appearance and offline reopening after service-worker installation. Run existing CI and check public map/guest local access and authenticated owner isolation using existing tests. New preview origins may not permit private API access; do not modify CORS for guide review. Use production or separately authorized synthetic testing for live authentication; no Worker deployment for this change. See [ADMIN_GUIDE.md](ADMIN_GUIDE.md) for credential provisioning and rotation. Expected PATCH 1.7.0 → 1.7.1 at FINISH; development cache app 11.25.26.20, guide 11.25.26.1. No credentials or private records committed.


### Authentication-aware controls (Issue #44)

Guest UI: Browse saved and Save are disabled without a session token; Save also and Save by default are unavailable. The saved default preference is retained on sign-out. Local actions and public maps are unchanged. A token entered is not proof of authentication; the Worker verifies every private request.

### Phase 5 authorization regression (Issue #44)

Synthetic tests exercise two owners across views, waypoints and tracks; unauthorized list/read/create/replace/delete, cross-owner read/replace/delete, owner replacement, token rotation under stable userId, revocation and retained records. Transport rejects guest requests and clears rejected tokens. No real credentials, Worker changes or live deployment. Phase 4 fixture corrections retain authenticated relocation and add guest no-write checks. Run existing CI; owner Safari/live two-user acceptance remains separate.

### Phase 6 guide refinement (Issue #44)

Guide is reference-only: Learn More opens a separate tab; close it to return to the original app. No app-launch buttons or app hyperlinks remain in guide.html. Retain source repository link, section anchors and offline precaching. Check secondary header text contrast and verify the original app tab remains open; guide cache revision 11.25.26.3. No Worker or app.js changes.

### Phase 6A/B live authorization acceptance (Issue #44)

Owner updated the existing Worker's plain-text NAVIGATION_ALLOWED_ORIGINS to the stable Issue #44 HTTPS branch alias, replacing the obsolete Issue #42 preview origin. Owner-supplied terminal preflight returned HTTP 204, exact Access-Control-Allow-Origin, Authorization allowed. Existing owner registry identity retained during encrypted secret replacement with a second individual credential. Owner reported all prescribed two-user UI checks passed, including private collection isolation, disposable view save/browse/load/delete, independent loaded copy, owner record preservation and guest controls on sign-out. No credential values recorded; no Worker source change. Automated tests cover all navigation types; actual live GPX writes, iPhone/offline tests and active Worker version ID were not separately reported. At FINISH review removal of obsolete preview origins and disposable test credential revocation as separately authorized Cloudflare operations. Screenshots deferred until authentication UI stable; use actual current UI and demonstration data only.

### v1.7.1 FINISH — Issue #44 / PR #45

Owner explicitly authorizes FINISH and defers actual UI screenshot collection/integration to a separate follow-up PR. Prior exact-head 6337fdd passed push CI 45732570388 and PR CI 45732574494. PATCH 1.7.0 → 1.7.1 for guide and authentication-aware controls; app.js precache revision 11.25.26.22 and version assertion synchronized. Final exact-head CI and merge evidence in PR #45. Owner accepted two-user UI tests; live GPX write, iPhone and offline checks not separately reported. No new Worker source, credential, KV, tag, release or separate configuration change authorized. Follow-up agent starts from merged gh-pages, reads shared policy and all project MD files; see CURRENT_WORK.md.


## Hybrid street / offline basemap acceptance

Use the current Node syntax and six CI test files (see .github/workflows/ci.yml). No Go build or new dependency. Verify the exact CI-tested GPS Map revision and running SailingGo provider version. A single normal GET without query or token, e.g. `curl --max-time 15 -sS -D - -o /dev/null 'https://weather.themauris.org/api/maps/street/14/2690/6323.png'`, should return 200 image/png with cache headers. A Cloudflare HIT may be an earlier response; a single tile does not prove interactive acceptance. Do not use HEAD, query parameters, synthetic live bursts, cache bypass or bulk requests.

On Mac and iPhone Safari, use a secure HTTPS origin. Preserve loaded archives, settings, GPS/recording state and private records. With no active basemap, check Choose a map and No map selected; select Street Map (online) directly without an archive. Reopen Info and verify Maps available for loading reflects the actual active layer. Remove is disabled for street/empty and enabled for an active loaded offline archive. Cancel removal preserves the archive; test confirmation only with a disposable archive. Check visible © OpenStreetMap contributors attribution/link, online status, z0–19, viewport and selection persistence. Pan and zoom normally, including track-up. Inspect ordinary image requests for success, failures, no token/query/CORS fetch, and no runtime Cache Storage street tiles. Capture fresh failures with HTTP status, Retry-After, CF-Cache-Status, X-Sailing-Street-Source/Result/Admission-Ms without credentials.

Disconnect/reconnect with street active: note offline/error/timeout status, keep GPS and recording active; Retry street tiles is hidden without failures and disabled offline. One active-layer reconnect redraw or explicit Retry restores available tiles; no automatic per-tile retry or fallback. Switch explicitly to NOAA/USGS, verify offline map native floor and chart zoom ceiling, GPS follow, tracks, waypoints, views, instruments, map library, settings and reload/offline reopen. Do not clear site data. Preview origins have separate browser storage; private API requires exact origin authorization. Production https://gps.themauris.org is explicitly authorized by the existing Worker; use production for private-record smoke checks when owner elects not to authorize a temporary preview origin. Confirm Browse saved tracks, waypoints and views with an existing individual token, without modifying real records. No Worker, KV, credential or CORS change required for this production-origin test. Use disposable records for any writes or deletion and verify isolation. Record actual results and outstanding checks, not inferred acceptance. Provider defects belong in separately authorized SailingGo work; consumer promotion follows owner-confirmed provider startup and smoke checks.


## Issue #50 — pocket recording and instrument acceptance
Use isolated HTTPS preview and disposable tracks on Mac/iPhone Safari. Verify wake lock actual status, denial/release, foreground reacquisition and unchanged manual preference after Stop/exit; manual side-button lock cannot be overridden. Record with screen awake and then lock/unlock for over 60 seconds; compare dashed connectors and gap-flagged incomplete distance, live elapsed ticks and frozen stopped/loaded first-to-last fix duration. Test no-fix Stop, recovered draft, Load/Discard, storage failure and existing records. Enter Pocket Mode while recording: attempt taps, swipes, long press and short/moved hold; only deliberate hold or keyboard/accessibility exit restores map. Confirm no extra GPS watch or accidental marker/paste interaction, and report any system prompts separately. Cycle Hidden → Detail → Large Speed, reload, move/reset and rotate; inspect stale GPS, REC, scale and statistics. Safari toolbar shown/hidden, safe areas, attribution/source switches, offline and private-record regression. Preserve full unknown archive credits until source-specific shortening is verified. No storage clearing, Worker or provider changes. CI extends existing map-view tests; browser behavior requires owner acceptance.

### Owner refinement — Large Speed and compact credits
Verify Large Speed shows large high-contrast digits with small mph to the right on the same baseline, GPS status and REC immediately below, and a track summary only when applicable; no scale/range, coordinates or compass. Confirm no dedicated mph row or blank track row, long readings fit, and Detail restores the original layout and live scale. Check 0.0, unavailable dash, typical two/three-digit speed on portrait and landscape; resize, move/reset and reload. Select existing NOAA and USGS offline archives, tap compact credit label, verify exact original active archive credits and source links offline. Unknown/custom credit forms retain their original attribution; Street Map retains © OpenStreetMap contributors link. If an actual archive differs from recognized credit forms, report the original metadata text for review, do not strip it blindly. No new download or storage clearing required. Preview private Browse failure reported on immutable origin; likely existing CORS restriction, not independently confirmed, no Worker change authorized.

### Issue #50 — five-section Info and recording help acceptance

On Mac and normal iPhone Safari verify five top-level collapsed sections (Maps, Tracks, Waypoints, Views, Settings). Tracks contains independent Track Recording and Saved Tracks; Settings contains independent GPS & Orientation and General Settings. Verify controls remain functional, reopening from saved-track and token operations expands the correct pane, and multiple panes can remain open. Tap the separate ⓘ while Track Recording is collapsed and expanded; verify the recording and Pocket Mode advice appears only on demand, Close/Escape returns focus and retains expanded panes, selection and active recording/map operations. Test keyboard Tab, narrow portrait/landscape, light/dark, offline and live recording using disposable tracks. No data clearing, Worker/CORS changes or production promotion. Exact-head CI and preview in PR #51.

### v1.9.0 FINISH — Issue #50 / PR #51

Owner explicitly authorized FINISH; MINOR 1.8.1 → 1.9.0 for backward-compatible gap-aware recording, Pocket Mode, wake-lock status, tri-state instrument and five-section Info. Pre-FINISH head 01ba568851e28922b6fabf989884e4c18bc8cc1c passed PR CI 45898352903 and push CI 45898345933. Synchronize app.version, version assertion and guide footer; app.js/guide cache revisions 11.26.26.10/11.26.26.9, CSS unchanged 11.26.26.6. Final exact-head and integration checks, merge and publishing evidence in PR #51. Owner tested intermediate Mac builds; final physical Mac/iPhone acceptance not separately reported. No Worker/config/data change, tag, release or separate deployment action.

### Issue #52 — iPhone instrument touch and attribution acceptance

On normal iPhone Safari and Mac, move Detail and Large Speed repeatedly, including touching the upper Large Speed panel rather than precisely the visible grip. Verify no unintended map panning or footprint increase. Drag toward bottom-right with full and compact attribution, switch maps, rotate, resize, reload and reset; verify both readings and credits visible (where physically possible), no spontaneous preference rewrite, no extra GPS watch, recording and existing data retained. Confirm the owner-observed USGS label is compact, full original credit opens offline, unknown and OSM credits remain. Use disposable tracks; preview origin storage is separate, no data clearing or Worker/CORS changes. Exact-head CI and preview in linked Issue/PR, device acceptance owner-side.

### v1.9.1 FINISH — Issue #52 / PR #53

Owner explicitly authorized FINISH; PATCH 1.9.0 → 1.9.1 for Large Speed touch target, attribution collision avoidance and exact observed USGS credit recognition. Pre-FINISH head 6c591b522fbe1bd2c6e995ce6d421cb578e3af86 passed PR CI 45902155617 and push CI 45902148803. Synchronize app.version, version assertion and guide footer; app.js/guide cache revisions 11.26.26.12/11.26.26.11, CSS unchanged 11.26.26.7. Final exact-head CI, merge and publication evidence in PR #53. Post-fix physical Mac/iPhone acceptance not separately reported. No Worker/config/data change, release tag or separate deployment action.

## Issue #58 — guest loaded-track visibility acceptance

Use an HTTPS preview with a disposable locally recorded/loaded track; a private remote load requires an already authorized origin and token. With no token, verify Loaded Tracks pane (no duplicate label), separate Show and Hide in Loaded track actions, selection-specific enabled states, selected summary, repeated toggles, unchanged stored data and local Remove confirmation. Repeat with a token, after sign-out, offline using an already installed chart, and with remote controls pending if applicable. Confirm active/stopped/recovered recording disables visibility with explanatory guidance until Load/Discard, and empty selection disables both visibility options. Verify Mac/iPhone Safari portrait and landscape, existing single-overlay behavior, no data clearing, no Worker/CORS changes. Existing six-file Node CI includes actual local menu handler/state and token-control isolation tests. Explicit Stop with fixes: verify automatic local Load, unique first-fix UTC name, newly loaded selection, visible line/metrics, Hide/Show/Remove, and immediate Start availability. No prompt or automatic remote Save, even with token and Save also preference. Test collisions, full collection, blocked read/write, malformed collection and reload recovery; failed automatic load retains draft/line and disables Start until manual Load or confirmed Discard. Never corrupt real storage for testing. Zero-fix Stop creates no record; automatic GPS/limit/storage stops retain their recovery drafts. Verify one Start/Stop button, no recovery controls in idle/recording, GPS activation from Start without a second watch, panning/zooming while fixes continue, and Stop without GPS deactivation. Double-tap on iPhone/double-click on Mac: confirm or cancel Start/Stop with themed dialog in both light/dark modes, no zoom, no duplicate dialogs, first single tap still recenters. Keyboard single clicks retain recentering. Recovery buttons appear on automatic stop/failure/reload. Test default startup GPS permission, no automatic recording, persisted acquisition Off on reload, explicit On/bullseye/Start re-enable, independent Follow Off, no forced initial recenter, single tap during acquisition does not stop watch, double-tap before first fix, denied permission without retry loop, and disabled GPS setting during recording. FINISH target v2.1.0 (MINOR from 2.0.0), app.build cleared, app.js/guide/app.css revisions 11.27.26.23. Exact-head CI and integration evidence in PR #59. Owner authorized FINISH; actual device test results remain separate and unreported for the final candidate.

## Issue #60 — static POI categories acceptance

Use isolated preview/local storage. Verify all 15 categories in create/edit, marker and move preview, searchable Show on chart picker and selected-record display; existing five retain original icons/colors. Existing explicit filter arrays retain selected keys; absent or legacy all selects all 15, none remains none. Verify offline reopen, no rewrite of old records or preferences. For authenticated online CRUD with new categories use only a separately approved compatible Worker and authorized HTTPS preview; deploy compatible Worker before publishing/using new browser categories, refresh stale clients before saving them, never clear site data or rewrite KV. Older clients reject collections with new categories. No provider browsing yet; pure provider import mapping tested, strict saved-record validation rejects unknown keys. No SailingGo change. Build 11.27.26.24 / semantic 2.1.0 until FINISH, anticipated MINOR 2.2.0 for additive capability with coordinated client compatibility.

Owner preview feedback on build 11.27.26.24: category picker showed insertion order, no marker icons and lacked bulk selection. Candidate 11.27.26.25 sorts visible labels alphabetically, shows native marker icon/color, and adds Select all / Deselect all beside count. Verify search hides nonmatching rows, bulk applies to all categories even during search, count/label update immediately, persisted preference and rollback on failure, narrow portrait/landscape and light/dark. Creation/edit select sorted too. No Worker changes in this refinement; production Worker still requires separate coordinated upgrade from prior baseline.

Owner Mac preview feedback on 11.27.26.25: Add waypoint dropdown alphabetical order observed, requested icons there too. Candidate 11.27.26.26 uses native option text with registry glyph and label (not colored background badges); verify all 15 glyphs, selected value/default, keyboard/touch and existing Edit behavior in Safari. No Worker changes.

## v2.2.0 FINISH — Issue #60 / PR #61

Owner explicitly authorized FINISH. MINOR 2.1.0 → 2.2.0 for additive static categories and local picker improvements; no change to seven-field waypoint v1, existing data or auth. Pre-FINISH head 8da5ffc08b3a7316268aa9c8edc90e5030264a71 passed PR CI 46071566223 and push CI 46071559563 (173 tests). Semantic version and assertion synchronized, app.build cleared, guide suffix removed, app.js/guide revisions 11.27.26.27. Earlier Mac previews observed; final glyph rendering, iPhone and live remote new-category acceptance not separately reported. Production Worker compatibility not established; existing instruction to deploy compatible Worker before publishing/using new browser categories remains applicable, with separate authorization. Final CI, merge and cleanup status in PR #61. No runtime Worker operation, data changes, tag or release authorized.

## Issue #62 — online waypoint consumer
Run Node 22 syntax checks for assets/js/online-waypoints.js and assets/js/online-waypoints-ui.js plus node --test tests/online-waypoints.test.cjs and existing suites. Build 11.27.26.36 (semantic 2.2.0), matched Workbox revisions. Use the owner-approved loopback harness at http://127.0.0.1:8765; ordinary static preview cannot directly access the current CORS-restricted provider. Do not disable browser security. Safari acceptance and provider UI regression remain outstanding. See POI_BROWSER_PLAN.md.

## Issue #62 — isolated Mac integrated POI preview (development only)

The standard-library Go harness in `tools/poi-preview/main.go` is not browser runtime, a production service, or a generic file server. It binds only `127.0.0.1:8765`, serves a fixed snapshot of the explicitly listed application/Workbox files (rejects symlinks, other files, directories, encoded paths, other methods and foreign Host/Origin), and proxies only four public POI GET routes to the single disposable SailingGo child selected internally. It forwards only bounded conditional ETag requests, never credentials, cookies, Origin, Referer or arbitrary upstream URLs; response cap 512 KiB, four nonqueued admissions, four-second client timeout, no redirects, safe MIME types, ETag/cache/Retry-After preserved. The child uses the previously accepted loopback environment: temporary HOME/cwd/log, no inherited secrets/activity, disabled street upstream, empty nautical cache, existing reviewed generation. Exact PID/socket verified by lsof before HTTP, health and 199475-record status verified before browser service starts. Ctrl-C, child exit, or server error closes listener and stops/waits only for the child; scratch removed. No provider edits or production configuration changes. Existing browser code selects same-origin POI only at the exact preview origin; normal public map/catalog requests still use their existing endpoints. Do not enter a token, make private remote writes, or use this origin for real navigation. Origin-specific storage is isolated from production but persists across preview sessions. Do not clear production site data.

Local synthetic harness check (existing Go 1.22+ toolchain, no added dependency or app build):
```sh
go test -race tools/poi-preview/main.go tools/poi-preview/main_test.go
```
Before launching, owner must separately authorize disposable process starts, inspect both working trees for dirty/unpushed work and verify exact GPS Map PR head and provider PR #52 head 3df2f02a9c36027e2751794d3736d790055173f6. From the clean provider checkout at ~/projects/sailing-go run ./devbuild.sh once to verify/build the exact candidate; do not use sailgo.sh. From the clean GPS Map checkout at ~/projects/sailing-gps-map, with the existing reviewed generation directory, run:
```sh
go run tools/poi-preview/main.go -provider-binary "$HOME/projects/sailing-go/sailing-go" -generation "$HOME/projects/sailing-go/private/poi-california-2026-11-18.0/generation"
```
Only after readiness output open http://127.0.0.1:8765/ in Mac Safari; verify Info shows 2.2.0 Build 11.27.26.36. Use Street Map or an isolated local chart; no token. Test browse initially off; choose 1–4 available categories and press Load, marine disabled, zoom to bounded Bay Area viewport, category-driven marker display, read-only centered inspection near all chart edges, no individual Load, no change to personal loaded count/visibility, stop leaves existing personal pins, pan/zoom/rotation replaces transient results, zoom-out/offline/error clears them, reopen Browse online waypoints to recover after interruption, and verify compact chart attribution opens Open Source Credits and its fixed full attribution link works. Verify native visibility, recording, views, offline reopen, light/dark, GPS and no automatic remote Save. Stop via Ctrl-C, verify no listener remains; do not kill unrelated processes. Safari provider protected UI regression and iPhone HTTPS integration remain separate. Return aggregate outcomes and redacted screenshots only. Semantic 2.2.0 unchanged; updated browser build and affected cache revisions. CI includes Go race tests alongside existing Node 22 suite.

Owner refinement: no standalone POI Retry buttons; close and reopen the existing browse picker after an error or connectivity recovery. Confirm the selected categories are preserved, the cooldown is honored and no background polling occurs. The loopback harness has no overall time limit; per-request and startup deadlines remain. Stop the previous harness before pulling/launching the updated GPS Map candidate. SailingGo binary is unchanged and need not be rebuilt after the owner's successful exact-head devbuild.

Optional website acceptance: provider PR #52 supplies reviewed candidate index; after owner review pass `-website-sha256 <reviewed digest>` to the existing preview command. Without that flag base browsing remains available without links. Verify linked and absent website rows, deliberate user navigation only, existing Info footer retained and no repeated POI disclaimer. Provider must be rebuilt once for this coordinated candidate; no new source download or production launch.

Owner NEXT shared visibility acceptance: select online categories, press Load with at least one excluded by Show on chart, verify only checked categories render for both origins. Toggle one/all off and on, verify immediate redraw and accurate visible count without another Load or bbox request, duplicate precedence and unchanged retrieval selection; repeat after pan/zoom and after existing personal filter write failure. Preserve saved preferences and website enrichment. No SailingGo rebuild/extraction required.

Owner NEXT — regional nautical local preview (Build 11.27.26.36): explicit -marine-preview-asset flag points to existing SailingGo tracked asset 14, passed only to disposable provider with random per-run capability (not forwarded from browser, not persisted or logged); exact loopback and provider readiness verify pinned marine digest and 234 marina/151 boat ramp/80 marine fuel, total 199940 with terrestrial. No pumpout, no statewide marine claim. Marine responses no-store; source credits shown when regional metadata available, existing Info credits/visibility/website/viewport caps preserved. No new asset, download, personal storage, Worker, production CORS, deployment or merge. SailingGo PR #52 implements gated separate in-memory regional layer; source redistribution unresolved. Owner clean pull both candidates, provider devbuild once, launch existing harness with explicit marine asset and existing website digest; test mixed categories, native markers, visibility, optional links, marine attribution and disabled pumpout. Exact CI in PR #63; broader acceptance/rights pending.

Owner NEXT — chart-centric waypoint controls (Build 11.27.26.36): owner rejects separate Personal waypoint concept and redundant Loaded waypoints count/selector and Waypoint actions. Info retains Show on chart, Browse saved waypoints, Browse online waypoints, online status/Stop browsing and chart gesture help. Removed selected-list saved status checks and current-position menu; existing marker click inspection retains Edit/Move/Remove/explicit authenticated Save, right-click/hold creates. Shared saved controls refresh on marker inspection pending/completion; no implicit Info requests. Source POI inspection remains read-only. No storage/Worker/schema/provider/data/visibility behavior changes. Owner screenshots observed three nautical categories selectable and one online marker on chart; pumpout remains unavailable. Tests updated for chart actions, no implicit status fetch, existing filter and saved browser behavior. Exact-head CI in PR #63; owner clean pull and relaunch existing marine+website preview, verify build, marker controls and both browsers. Both PRs draft; public rights/pumpout and broader acceptance remain outstanding.

Owner NEXT — unified waypoint inspection (Build 11.27.26.36): owner clarified that instance editing/moving applies to user-created or loaded saved records, not provider POIs. Both sources now use one waypointInspectionOptions layout in app.js; Edit/Move/Remove/Save disabled for online source records, Close enabled/focused, no mutation callbacks or saved status requests; preConfirm/preDeny reject programmatic actions. Existing editable marker Edit/Move/Remove and guarded Save retained, source website only if valid and available, no repeat disclaimer. No storage, filter, provider, dataset, Worker or harness change. Tests exercise shared layout and disabled online controls, absent/present link, existing local actions, filter and persistence. Exact-head CI in PR #63. Owner clean pull/relaunch existing marine and website preview, verify both dialogs and keyboard/touch. Both PRs draft; pumpout/public redistribution and broader acceptance pending. No FINISH.

Owner NEXT — compact inspection footer and unload terminology (Build 11.27.26.37): owner screenshot of 11.27.26.36 editable fake marina confirms marker inspection and disabled unauthenticated Save; requested all five actions in a single compact bottom row and Unload online waypoints label. Shared SweetAlert action footer now contains Edit, Move, Save, Remove, Close in DOM order for both sources; scoped non-wrapping flex, 44px minimum touch targets and narrower spacing at small viewports, longer saved-copy labels may wrap inside their button. Online disabled states and website, editable guarded Save/Move/Remove, existing unload handler, data/filters/preferences unchanged. CI regression for footer order, state and label; exact-head checks in PR #63. Owner Mac/iPhone visual acceptance (especially narrow viewport and saved-copy labels) pending. No provider rebuild, no data regeneration, no FINISH/deployment.
