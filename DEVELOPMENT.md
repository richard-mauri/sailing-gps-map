# Sailing GPS Map — development and verification

Shared workflow: current merged Homepage [SUITE_DEVELOPMENT_POLICY.md](https://github.com/richard-mauri/homepage/blob/main/SUITE_DEVELOPMENT_POLICY.md) via [AGENTS.md](AGENTS.md). Current source baseline 2.3.0; see CURRENT_WORK.md and PR #63 for exact-head evidence. This document defines current app-specific procedures; earlier GPX, obsolete branch deployments, and historical releases are in Git/PR history.

## Issue #54 — native JSON navigation records

The browser and Worker use versioned JSON envelopes with singular discriminators `waypoint` and `track`: waypoints remain version 1, and new browser remote track saves use version 2 compressed data (Issue #57, incorporated in PR #55). Version 1 tracks remain readable at original precision; the Worker also accepts explicit v1 JSON API writes for compatibility. No automatic conversion of stored records. Saved views retain their existing JSON contract. Waypoints contain exactly id, lat, lon, name, category, notes and created. Category keys determine labels, symbols and colors from the fixed client lookup. Existing browser records with a symbol remain readable; no automatic migration, rewrite or eviction occurs. New and explicitly edited records omit symbol. Remote identity comparisons include the stable local ID; remote metadata includes waypointId for owner/type-scoped duplicate ID detection without reading all stored payloads. Explicit same-name replacement retains the remote record UUID and checks the previous checksum. Tracks preserve native ordered timestamp triples locally and in memory; v2 remote data uses seven-decimal-place integer coordinates, signed delta-varints, exact unsigned millisecond deltas, gzip and Base64. Coordinate quantization is intentionally lossy, but encoding is lossless over the quantized coordinates; all samples and timestamps remain. Gaps and observed distance are derived, not stored as additional fields. No manual navigation file transfer or GPX support remains.

The JSON transport introduced in 2.0.0 replaced GPX. Legacy incompatible records fail closed; owner-only backup/cleanup is a separate operation, not required by this PR. Local keys, views, auth, CORS, public maps and KV namespace remain unchanged. Do not deploy the new Worker or merge into gh-pages without the applicable separate owner authorization. See [API design](NAVIGATION_API_DESIGN.md).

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

Run the existing app-specific Node 22 syntax checks and all eight test files; exact-head PR and push CI required. Test only isolated storage/synthetic users. On Mac and iPhone Safari, check all fifteen category graphics, create/edit/move/cancel, stable identity and UTC creation time, offline reload with preexisting local records, optional Save also, duplicate/changed-name conflicts and explicit replacement, Browse/Load, independent and optional combined deletion, sign-out and token rejection. Do not clear production site data. Test ordered track samples and gaps, distance/elapsed time, stopped and recording draft protection, existing views, PMTiles, public catalog, GPS and street map. A private online test requires an authorized compatible Worker and exact HTTPS origin; do not modify Worker or production records for this release. Earlier owner confirmed converted and newly recorded tracks saved/loaded; actual current Worker compatibility for new categories and final device checks are separate. Pages may auto-publish on merge.



## Repository and branches

- Fork: https://github.com/richard-mauri/sailing-gps-map
- Upstream: https://github.com/bmcbride/gps-map
- Default integration branch: **`gh-pages`** (the policy's target-repository `main` equivalent).
- Short-lived Issue-linked development branches and draft PRs target `gh-pages`; follow the current merged shared naming and migration rules. Issue #64's active canonical branch is `feature/issue-64` ([PR #66](https://github.com/richard-mauri/sailing-gps-map/pull/66)); original PR #65 retains historical evidence. Confirm exact latest head and actual Pages bot preview before testing. The new origin has independent browser-local records, charts, settings and service-worker caches. Keep the legacy origin and branch until owner data and checkout are accounted for; do not copy credentials or clear site data. Private Worker and public POI origin authorization remain separate; no temporary CORS change authorized by branch migration.
- A `gh-pages` branch may be a GitHub Pages publishing source. Verify publishing configuration before any merge or runtime/deployment changes; a branch name alone does not establish that Pages is enabled.

## Owner Mac checkout and inspect

Owner checkout:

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

The browser has no Go build, devbuild.sh, package.json requirement or generated bundle. Go 1.22 is used only for optional isolated harness race tests. GitHub Actions runs `.github/workflows/ci.yml` on PRs to `gh-pages`, certain branch pushes, and manual dispatch using Node.js 22.

Run the CI-equivalent local checks from the repository root:

```bash
node --check assets/js/app.js
node --check assets/js/tracking-diagnostics.js
node --check assets/js/map-library.js
node --check service-worker.js
node --check assets/js/waypoints.js
node --check assets/js/waypoints-ui.js
node --check assets/js/navigation-library.js
node --check assets/js/street-map.js
node --check worker/sailing-map-library.mjs
node --check assets/js/online-waypoints.js
node --check assets/js/online-waypoints-ui.js
node --test tests/*.test.cjs tests/*.test.mjs
go test -race tools/poi-preview/main.go tools/poi-preview/main_test.go
node -e "JSON.parse(require('node:fs').readFileSync('manifest.json','utf8')); console.log('manifest.json: valid JSON')"
```

Check required app files exist, using the inventory in `.github/workflows/ci.yml`. Review `git diff --check`, `git status --short --branch`, staged paths and ahead/behind before local commits. For documentation-only changes also verify Markdown content, local relative links and accuracy of copy-paste commands. GitHub CI checks must be verified against the **latest PR head SHA**, not earlier passing commits.

## Optional local browser preview

For development only, with the owner's existing Node.js installation (Python is not required):

```bash
cd ~/projects/sailing-gps-map
npx --yes http-server . -a 127.0.0.1 -p 8000 -c-1
```

This uses a prebuilt npm package if not already cached; only run with existing owner approval for that dependency. Ordinary Cloudflare preview is preferred for POI tests. If network access or npm is unavailable, use a previously configured local static file server rather than changing runtime dependencies.

Then browse to `http://127.0.0.1:8000/` on the **Mac**; stop the foreground server with Ctrl-C. This is not a deployment. Browser service worker/offline and geolocation behavior must be assessed separately. For **iPhone** testing, use an explicitly configured HTTPS preview/site rather than assuming a plain `http://<Mac-LAN-IP>` page supports geolocation or service workers.

## Development build identification

Owner-approved for PR #55: every NEXT candidate push intended for testing must update the public source-controlled app.build identifier to a new calendar revision (MM.DD.YY.N, increasing suffix on the same date). Keep semantic app.version unchanged during NEXT. Use that same identifier for the app.js and guide.html Workbox revisions, and the guide footer's Build suffix; bump other affected asset revisions independently. Record the label and actual commit SHA in PR evidence. This preserves the existing no-build static Pages setup, works offline and in the local checkout, and does not require a Git-private counter, generated SHA, hosting settings or dependencies. CI checks that the Info and guide labels agree with the two cache revisions and that an empty build produces no suffix. At FINISH clear app.build to the empty string, remove the guide Build suffix, increment semantic version as required, synchronize version assertion and bump affected cache revisions. Info then shows only the semantic version; preview of the FINISH candidate also shows only semantic version. Do not mistake a cached old label for a fresh build or clear Safari site data to force refresh.

## Cloudflare Pages preview and production safety

The owner reports Cloudflare Pages now serves this repository, with a custom domain `https://gps.themauris.org`. The repository `gh-pages` branch is configured as the production branch (owner-reported). Treat a merge to `gh-pages` as **potentially triggering an automatic live deployment**; `NEXT` does not authorize such promotion. Cloudflare Pages preview builds, if available, may be used for isolated testing; preview URLs are different origins and do not share stored PMTiles with production.

## Owner iPhone/Safari acceptance for runtime changes

For changes affecting browser behavior, explicitly test a secure-context build in Mac and iPhone Safari: retain or Load NOAA raster PMTiles, switch layers, manually set a chart scale (for example ~3,000 feet), click GPS bullseye and verify **the center changes but the scale does not**, then choose all three **GPS Follow** options in the Info dialog: Off keeps the map stationary; Follow at Edge (default) pans only when GPS reaches the 10%-edge margin; Continuous Follow pans at every fix. Confirm that manual dragging suspends following and a bullseye tap resumes it. Verify the selected mode survives reload. The former four-arrow Chart Coverage control has been removed; it misleadingly centered on the archive's bounding box without providing a whole-chart overview. Confirm the right-edge drawer includes Info, GPS, instrument modes, and the + / − buttons. Test the bottom-right **+ / −** buttons: each click advances one integer Leaflet zoom level; at NOAA z14, **−** cannot zoom out to a blank level, while **+** advances 14 → 15 → 16 (16 is raster overzoom). After a fractional pinch zoom, verify **+** rounds up and **−** rounds down to the next integer; neither button moves the center. If an old saved view is below z14, **+** should return directly to z14. Then pan/zoom and reload to verify the last center/zoom restore *after* the chart. Restart from a Safari bookmark while offline and verify maps remain available. Also exercise first use without saved view, and incoming `?map=` links. Protect existing IndexedDB maps, localStorage and service-worker caches; do not clear browser data merely to test. The installed Home Screen PWA has a known separate geolocation denial. Safari background/locked-screen continuous tracking is not guaranteed.

## GPS and instrument regression

Verify neutral inactive, blue active, red suspended with pause badge and correct aria/title; tap red recenters without zoom, Off remains blue. Actual GPS permission and stale status independent of follow preference. Detail displays decimal coordinates five places, mph (missing dash vs measured zero), original imperial scale and approximate View dimensions; after 60 s no fix stale retains last position and hides speed. GPS off clears position/speed, not chart range. No second GPS watch. Native NOAA z14 floor and latitude-dependent 300-foot/100px max zoom, approximately z17 near 38°N; test wheel/pinch, fractional snap and buttons. Compass/track-up use valid moving course; safe passenger operation, low speed holds and GPS off returns north. Loopback testTrackUp(90/180/270/null) with GPS off tests rendering only. No fake GPS fixes.

## Issue #58 — guest loaded-track visibility acceptance

Use an HTTPS preview with a disposable locally recorded/loaded track; a private remote load requires an already authorized origin and token. With no token, verify Loaded Tracks pane (no duplicate label), separate Show and Hide in Loaded track actions, selection-specific enabled states, selected summary, repeated toggles, unchanged stored data and local Remove confirmation. Repeat with a token, after sign-out, offline using an already installed chart, and with remote controls pending if applicable. Confirm active/stopped/recovered recording disables visibility with explanatory guidance until Load/Discard, and empty selection disables both visibility options. Verify Mac/iPhone Safari portrait and landscape, existing single-overlay behavior, no data clearing, no Worker/CORS changes. Existing Node CI includes actual local menu handler/state and token-control isolation tests. Explicit Stop with fixes: verify automatic local Load, unique first-fix UTC name, newly loaded selection, visible line/metrics, Hide/Show/Remove, and immediate Start availability. Phase-2 development candidate opens a post-stop review after automatic local Load; no automatic remote Save, even with token and Save also preference. Test collisions, full collection, blocked read/write, malformed collection and reload recovery; failed automatic load retains draft/line and disables Start until manual Load or confirmed Discard. Never corrupt real storage for testing. Zero-fix Stop creates no record; automatic GPS/limit/storage stops retain their recovery drafts. Verify one Start/Stop button, no recovery controls in idle/recording, GPS activation from Start without a second watch, panning/zooming while fixes continue, and Stop without GPS deactivation. Double-tap on iPhone/double-click on Mac: confirm or cancel Start/Stop with themed dialog in both light/dark modes, no zoom, no duplicate dialogs, first single tap still recenters. Keyboard single clicks retain recentering. Recovery buttons appear on automatic stop/failure/reload. Test default startup GPS permission, no automatic recording, persisted acquisition Off on reload, explicit On/bullseye/Start re-enable, independent Follow Off, no forced initial recenter, single tap during acquisition does not stop watch, double-tap before first fix, denied permission without retry loop, and disabled GPS setting during recording. Recording shortcut was integrated in v2.1.0 through PR #59; preserve this behavior in later releases. Actual final device results were not reported.

## Issue #50 — pocket recording and instrument acceptance
Use isolated HTTPS preview and disposable tracks on Mac/iPhone Safari. Verify wake lock actual status, denial/release, foreground reacquisition and unchanged manual preference after Stop/exit; manual side-button lock cannot be overridden. Record with screen awake and then lock/unlock for over 60 seconds; compare dashed connectors and gap-flagged incomplete distance, live elapsed ticks and frozen stopped/loaded first-to-last fix duration. Test no-fix Stop, recovered draft, Load/Discard, storage failure and existing records. Enter Pocket Mode while recording: attempt taps, swipes, long press and short/moved hold; only deliberate hold or keyboard/accessibility exit restores map. Confirm no extra GPS watch or accidental marker/paste interaction, and report any system prompts separately. Cycle Hidden → Detail → Large Speed, reload, move/reset and rotate; inspect stale GPS, REC, scale and statistics. Safari toolbar shown/hidden, safe areas, attribution/source switches, offline and private-record regression. Preserve full unknown archive credits until source-specific shortening is verified. No storage clearing, Worker or provider changes. CI extends existing map-view tests; browser behavior requires owner acceptance.

### Issue #64 — Tracking diagnostics acceptance
Run `node --test tests/tracking-diagnostics.test.cjs` within the full Node 22 CI suite. Synthetic clocks/timers verify 5s cadence, ordinary ticks and stationary fixes produce no events/render changes, >15s timer gaps and >60s callback gaps/recovery with overlap uncertainty, clock anomalies, error code/count, accuracy and filtering recovery, timer cleanup, bounded history, text-only rendering and scroll anchor. Check raw Leaflet errors before plugin handling; no additional watch, routine diagnostic writes or network activity. Only meaningful diagnostic events and existing accepted-point writes can persist local history. In isolated HTTPS preview on Mac and iPhone Safari, verify live scrolling, no chart gesture propagation, fixed status and hold exit in portrait/landscape, history across Pocket entry/exit, no false stationary errors, ordinary foreground recording, deliberate lock/unlock or switching apps only with a disposable test track, wake status unchanged, error persistence and recovery. Safari suspension cannot be proven solely by timer gaps; device acceptance remains owner-side. Phase 2: verify explicit Stop from Info and shortcut opens summary/history, no-fix Stop creates no track but shows available diagnostics, Keep Locally works offline/guest, Cloud Save is explicit and points-only, selection-specific Loaded Tracks history including old records with no diagnostics. Test recovered draft, reload, storage quota/corrupt optional payload, automatic stops and no automatic upload. Synthetic tests exercise local round-trip, bounds, quota fallback and points-only wire compatibility. Phase 3a candidate codec tests run in navigation-library.test.cjs; existing Worker test compares the byte-identical codec block. Test v1/v2 compatibility, v3 identical point payload, bounded compressed and decoded history, invalid optional history strict rejection versus tolerant points-only decoding, and malformed points rejection. No live v3 route or UI; coordinated client/Worker rollout, owner acceptance and rollback protection remain Phase 3b. No Worker deployment, private data changes or production promotion.

### Owner refinement — Large Speed and compact credits
Verify Large Speed shows large high-contrast digits with small mph to the right on the same baseline, GPS status and REC immediately below, and a track summary only when applicable; no scale/range, coordinates or compass. Confirm no dedicated mph row or blank track row, long readings fit, and Detail restores the original layout and live scale. Check 0.0, unavailable dash, typical two/three-digit speed on portrait and landscape; resize, move/reset and reload. Select existing NOAA and USGS offline archives, tap compact credit label, verify exact original active archive credits and source links offline. Unknown/custom credit forms retain their original attribution; Street Map retains © OpenStreetMap contributors link. If an actual archive differs from recognized credit forms, report the original metadata text for review, do not strip it blindly. No new download or storage clearing required. Preview private Browse failure reported on immutable origin; likely existing CORS restriction, not independently confirmed, no Worker change authorized.

### Issue #50 — five-section Info and recording help acceptance

On Mac and normal iPhone Safari verify five top-level collapsed sections (Maps, Tracks, Waypoints, Views, Settings). Tracks contains independent Track Recording and Loaded Tracks; Settings contains independent GPS & Orientation and General Settings. Verify controls remain functional, reopening from saved-track and token operations expands the correct pane, and multiple panes can remain open. Tap the separate ⓘ while Track Recording is collapsed and expanded; verify the recording and Pocket Mode advice appears only on demand, Close/Escape returns focus and retains expanded panes, selection and active recording/map operations. Test keyboard Tab, narrow portrait/landscape, light/dark, offline and live recording using disposable tracks. No data clearing, Worker/CORS changes or production promotion. Use current PR exact-head CI and actual preview.

## Maps, local records and dialog safety

Retain both loaded NOAA/USGS archives; switch without resetting center/scale except clamping, then reload offline. For new disposable map, use Maps → Search for saved maps; test catalog, known size/hash, Installed exact-byte duplicate detection, sequential installation, cancellation and failures, especially USGS 186115818 bytes (NOAA 58594534). Whole-Blob Web Crypto memory and storage estimates not guarantees. Normal iPhone Safari; historical Private Browsing 58.6 MB UnknownError does not establish precise cause. Preserve existing archives even if display fails; no automatic deletion. Manual map-picker UI removed; desktop drag/drop/explicit map URL supported. No acquisition/regeneration of NOAA/USGS or SailingGo caches.

Local waypoint creation by right-click/hold, cancel, name validation, category glyphs, Edit/Move/cancel, stable name/ID/time, no accidental creation from pan/zoom/drawer, original data until guarded Load, optional Save also. Shared Show on chart 15 categories, search, alphabetical glyph labels, Select all/Deselect all across hidden search rows, empty/legacy selections, persisted filters and failure rollback. Auto-show adds category only after creation, not edit/load/cancel. No token required for local actions or public browsing. Older incompatible Worker/client for saved new categories requires separate approved coordinated deployment; no new schema or credential operation in 2.3.0.

Views: Info only, max 100, Show applies center/zoom, Load current/updated view preserves names, no duplicate name/viewport, explicit Save/Remove, local/remote copies separate, no GPX or manual navigation import/export. Test empty local collection with Browse saved, blocked storage, snapshot guards and explicit replacement; no eviction. Guest private Browse/Save disabled; a token alone is not proof of authorization. Optional Save also/default local first, unchecked combined deletion only for verified exact match and separate confirmation, failure retains local record. Reopen Browse after cancel/pending/failed reads without reentering token. Use synthetic/disposable records only, never production data clearing. Light/dark, 44px controls, focus return, narrow scroll, five collapsed sections, neutral/teal/danger styles, drawer grip and no accidental chart gestures; verify Learn More separate offline guide tab and full source credits.

## Hybrid street / offline basemap acceptance

Use the current Node syntax and eight CI test files (see .github/workflows/ci.yml). No Go build or new dependency. Verify the exact CI-tested GPS Map revision and running SailingGo provider version. A single normal GET without query or token, e.g. `curl --max-time 15 -sS -D - -o /dev/null 'https://weather.themauris.org/api/maps/street/14/2690/6323.png'`, should return 200 image/png with cache headers. A Cloudflare HIT may be an earlier response; a single tile does not prove interactive acceptance. Do not use HEAD, query parameters, synthetic live bursts, cache bypass or bulk requests.

On Mac and iPhone Safari, use a secure HTTPS origin. Preserve loaded archives, settings, GPS/recording state and private records. With no active basemap, check Choose a map and No map selected; select Street Map (online) directly without an archive. Reopen Info and verify Maps available for loading reflects the actual active layer. Remove is disabled for street/empty and enabled for an active loaded offline archive. Cancel removal preserves the archive; test confirmation only with a disposable archive. Check visible © OpenStreetMap contributors attribution/link, online status, z0–19, viewport and selection persistence. Pan and zoom normally, including track-up. Inspect ordinary image requests for success, failures, no token/query/CORS fetch, and no runtime Cache Storage street tiles. Capture fresh failures with HTTP status, Retry-After, CF-Cache-Status, X-Sailing-Street-Source/Result/Admission-Ms without credentials.

Disconnect/reconnect with street active: note offline/error/timeout status, keep GPS and recording active; Retry street tiles is hidden without failures and disabled offline. One active-layer reconnect redraw or explicit Retry restores available tiles; no automatic per-tile retry or fallback. Switch explicitly to NOAA/USGS, verify offline map native floor and chart zoom ceiling, GPS follow, tracks, waypoints, views, instruments, map library, settings and reload/offline reopen. Do not clear site data. Preview origins have separate browser storage; private API requires an allowed trusted origin (canonical project-wide opt-in in the undeployed Issue #64 candidate). Production https://gps.themauris.org is explicitly authorized by the existing Worker; use production for private-record smoke checks when owner elects not to authorize a temporary preview origin. Confirm Browse saved tracks, waypoints and views with an existing individual token, without modifying real records. No Worker, KV, credential or CORS change required for this production-origin test. Use disposable records for any writes or deletion and verify isolation. Record actual results and outstanding checks, not inferred acceptance. Provider defects belong in separately authorized SailingGo work; consumer promotion follows owner-confirmed provider startup and smoke checks.

## Worker deployment and access boundary

Pages and Workers are separate. Issue #64 includes a separately scoped private CORS Worker candidate: fixed production and canonical project preview origins only with NAVIGATION_ENABLE_CANONICAL_PREVIEWS=1 after verified owner trust gate in [ADMIN_GUIDE.md](ADMIN_GUIDE.md); otherwise preview denied, legacy allowlist ignored. No credential, binding, record schema or public catalog changes. Verify exact candidate head and source; browser build label unchanged for Worker-only phase because no precached app files change. Owner must inspect contributor/deployment/alias lifecycle controls before enabling; no dashboard action authorized by NEXT. For separate approved activation copy full worker/sailing-map-library.mjs into existing sailing-map-library editor, preserve NAVIGATION_DATA/sailing-navigation-data and encrypted NAVIGATION_USERS, record active version/config for rollback, retain obsolete NAVIGATION_ALLOWED_ORIGINS during rollback window. One-time text variable enables only the trusted project, no per-branch entries. Only owner-authorized deployment changes active version to 100%; Ready/editor test is not proof. Verify production independently, catalog and both map HEAD routes 200, unauthenticated valid navigation GET 401, canonical OPTIONS GET with authorization header 204 when enabled and 403 when disabled, denied legacy/hash/lookalike origin, then synthetic two-owner isolation/CRUD on all types after separate approval. No secrets in logs/screenshots. See [NAVIGATION_API_DESIGN.md](NAVIGATION_API_DESIGN.md). Global disable or rollback separately authorized; revoke disposable tokens only with separate approval, preserve KV. No production private write necessary for POI acceptance.

## Issue #62 — online waypoint consumer and unified provider

GPS Map 2.3.0 is the intended integrated source version (MINOR from 2.2.0, PR #63); release app.build empty, app/guide/online UI/transport/CSS precache revision 11.28.26.8. SailingGo 1.19.0/v446 source merged via PR #53 at acb292d139441722c12d68cfb516ecc9931aa9bb; owner verified live combined provider status and bounded Pittsburg Marina query with exact preview CORS. Running binary version not independently verified. Ordinary production https://gps.themauris.org and canonical branch previews use the same fixed provider https://weather.themauris.org; no credentials or special transport capability. SailingGo #57 / PR #58 merged 1.20.1/v452; owner verified live canonical-origin bounded EV query HTTP 200 with exact CORS. Running version unverified. Private Worker authorization is independent. Do not use arbitrary hash-preview origins or bypass browser security. Owner authorized FINISH and automatic GPS Map publication. Prior Mac preview observed 24/63 marinas, cluster zoom/member list and loaded count. Verify current themed feedback, range target, disabled Load, no floating box, clusters, read-only inspection and attribution. Cache acceptance: complete contained zoom/pan must not start new /api/poi/bbox requests, loaded count stable while shown changes; outside coverage or changed incomplete view fetches replacement; visibility no fetch, unload count/confirmation and late reply fence, offline/error clears. Test current and target View dimensions on Mac/iPhone, rotation/resize/track-up and GPS off/offline, Large Speed hides range, native scale unchanged. No live bursts or storage clearing. Device/network checks not independently verified.

Run Node 22 syntax checks and node --test tests/*.test.cjs tests/*.test.mjs. The optional isolated standard-library Go harness remains a test utility (not a separate provider mode), using exact local static allowlist, verified child PID and loopback socket, isolated scratch HOME/cwd, no secrets/activity, bounded four GET routes, no arbitrary upstream, no cookies/Origin/auth forwarding, ordinary cache/ETag, fixed response cap and timeout. Stop via Ctrl-C; only its child is stopped. No production data clearing or private remote writes from the harness. Synthetic check:

```sh
go test -race tools/poi-preview/main.go tools/poi-preview/main_test.go
```

If separately authorized to start the disposable processes, first clean-check and pull the exact integrated provider and consumer source (or the verified candidate heads when testing future development); build SailingGo once using ./devbuild.sh. From ~/projects/sailing-gps-map:
```sh
go run tools/poi-preview/main.go -provider-binary "$HOME/projects/sailing-go/sailing-go" -generation "$HOME/projects/sailing-go/private/poi-california-2026-11-18.0/generation" -website-sha256 7ba2c379c876d51bc702e4865e041e0ace0b4a149103f38da69b6e52f71f4206 -marine-asset "$HOME/projects/sailing-go/assets/marine_places.json"
```
Open http://127.0.0.1:8765 only after verified readiness. Expected combined counts 199940, 234 marina, 151 boat ramp, 80 marine fuel, pumpout disabled; no rebuild of source data. Both optional asset flags may be omitted for base-only testing. No preview-specific capability.

Acceptance on approved Cloudflare branch preview and production: Mac/iPhone portrait and landscape, initially off, 1–4 categories Load, mixed nautical/terrestrial markers, filter toggling without fetch or storage change, read-only inspection with website if present, compact action row, editable marker actions and guarded Save, chart attribution and full notice including DBW/OSM at every origin, duplicate precedence, Unload online waypoints, pan/zoom/rotation, zoom-out/offline/error clears markers, reopen picker to recover (no standalone Retry), normal GPS/recording/views/offline/street regression. Do not write live private records in tests without approval. Existing source dataset and website enrichment unchanged; no new acquisition. Provider protected UI regression and combined latency/RSS remain unmeasured. Current publication authorized; any further provider launch/data changes or Worker/KV deployment require separate approval. See CURRENT_WORK.md and POI_BROWSER_PLAN.md.
