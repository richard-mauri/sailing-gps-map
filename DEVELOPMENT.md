# Sailing GPS Map — development and verification

Shared workflow: current merged Homepage [SUITE_DEVELOPMENT_POLICY.md](https://github.com/richard-mauri/homepage/blob/main/SUITE_DEVELOPMENT_POLICY.md) via [AGENTS.md](AGENTS.md). Current source version 2.9.0. See CURRENT_WORK.md and the active PR for exact-head verification. This document defines current app-specific procedures; earlier GPX, obsolete branch deployments, and historical releases are in Git/PR history.

## Static Pages package

**Pages packaging implemented.** Run `bash build-pages.sh` with Node 22.12+ from the checkout root. It replaces ignored `dist/` with 47 files listed in `pages-files.txt`. No Go toolchain or service files are needed to publish the app. CI builds and checks dependencies and rejects symlinked inputs. Local Chromium loaded the packaged map and all 215 historical paths offline. The test also verified stale output removal, exclusion of a mock Go source and symlink rejection.

**Pages settings saved by the owner.** The shared command below builds the allowlist on this branch. The current production branch lacks the script, so its fallback copies only app entry points and static assets into `dist`. Keep that fallback until the script exists on all publishing branches. The prior dashboard values were not independently recorded. Verify the preview by comparing response bodies because a missing file can return the app shell with HTTP 200.

```bash
if [ -f build-pages.sh ]; then bash build-pages.sh; else mkdir dist && cp -R index.html guide.html manifest.json service-worker.js assets dist/; fi
```

## Local TrafficGo

Run `bash trafficgo/startup-test.sh` for isolated [Mac login launcher](trafficgo/README.md#login-startup) tests with temporary paths, mock processes and no tunnel or network access. Check the real login job separately on macOS.

[Setup and endpoints](trafficgo/README.md) · Run `(cd trafficgo && go vet ./... && go test -race ./...)`. CI also cross-builds the ARM64 Mac binary. Never place the binary, catalog or closure files inside Pages output. After deployment, compare the app shell to the body returned for /trafficgo/main.go and /trafficgo/go.mod. A 200 SPA fallback matching index.html is expected on the current preview.

## Issue #76 — regional traffic

The [development-only traffic survey](tools/traffic-survey/README.md) uses Node built-ins. Run `node --test tools/traffic-survey/survey.test.mjs` offline. The separate manual collection requires network access. Raw downloads stay outside the Pages tree. The preview defaults to the static regional sample. Run `node tools/traffic-survey/verify.mjs` with Node 22+ and curl to compare the six saved rolling captures with the December 20 daily archives. The December 21 replay passed using lane flags to reconstruct rolling precision while checking the whole-percent archive total. Exit 2 means pending, exit 1 means failure, and exit 0 requires all 30 comparisons to match. See the survey guide for limitations.

### Phase 5 incident survey

Run `node --test tools/traffic-survey/closures.test.mjs`. The [survey guide](tools/traffic-survey/README.md) describes the optional D4 query, comparison with CHP and 511 and limits of the offline closure test. Eight tests cover direction, geometry, data quality, the saved SR-4 reference and synthetic status transitions. Follow the [repeatable comparison](tools/traffic-survey/README.md#check-for-an-explicit-end) to test a fresh D4 publication. On December 21, the 05:08 Pacific D4 publication confirmed the T4TA end at 15:48:15 Pacific on December 20. The regression replays the relevant fields offline after the public report rotates out. The diagnostic uses the same segment projection as snapshot generation and shares the browser’s speed segmentation. Its network request is manual. The closure fixture is test-only.

### Phase 4 validation

Run `node --test tests/traffic-live.test.mjs tests/traffic.test.cjs tests/street-map.test.cjs tools/traffic-survey/*.test.mjs` with Node 22.12+ or newer. The tests simulate the Worker, cache and map without calling PeMS. They cover origin and request restrictions, time zones, quality, expiry during outages, recovery, late responses and switching layers. The site index omits historical speeds and quality. Regenerate it by projecting each archive station to id, dir, meters and baseline in order. Expand only after validating additional baselines.

### Historical Worker harness (local only)

The [standalone API configuration](worker/wrangler.traffic.jsonc) has no routes. For an isolated test, use [stage.mjs](tools/traffic-preview/stage.mjs). It builds a temporary package outside the checkout with the Worker and an allowlist of public assets in sibling directories. The disposable map uses the same Traffic control as GPS Map. Only its copy requests the API. The Worker starts disabled, with workers.dev and preview URLs off. No hostname is configured. The regular Pages preview remains historical.

Run these checks from a clean, current feature branch. The dry run and local server do not provision Cloudflare resources.

```bash
cd ~/projects/sailing-gps-map &&
node --test tests/traffic-preview.test.mjs &&
cfg="$(node tools/traffic-preview/stage.mjs)" &&
npx --yes wrangler@4.176.1 deploy --dry-run --config "$cfg" &&
npx --yes wrangler@4.176.1 dev --local --config "$cfg" --ip 127.0.0.1 --port 8791 --inspector-port 9237
```

Open http://127.0.0.1:8791/ and select Traffic → View SR-4. Reopen Traffic and expect unavailable. Verify 404 for /api/traffic/sr4, /assets/js/traffic-archive.json and /assets/js/app.js. Stop with Ctrl-C. Regenerate the package after source changes.

The Worker remains a historical test fixture. Production uses TrafficGo. See [provider terms](tools/traffic-survey/README.md#provider-terms).

### Regional traffic checks

Use the [Mac launcher](trafficgo/README.md). Confirm the approved origin gets Access-Control-Allow-Origin on the regional GET, disallowed origins return 403 and requests without Origin still work. The browser must never fetch the historical file. Confirm that unavailable districts clear independently and cached navigation remains unchanged.

#### Historical fixture reproduction

Use Node 22.12+ and the [regional inputs](tools/traffic-survey/AREA.md#reproduce). Run `node tools/traffic-survey/area.mjs "$dir" --slowdowns` with the December 17–20 data. Compare the output with `cmp "$dir/traffic-regional.json" assets/js/traffic-regional.json`. The export uses the simplified rule, preserves each station on same-color runs and breaks disjoint geometry. Direction follows the SHN odometer, which increases westward on I-580. Geometry derives from tenth-mile points and can diverge from street tiles on bends.

Test on Mac and iPhone Safari. On Street Map verify Show Traffic keeps the viewport, View region and View SR-4 recenter, tap details identify the nearest highway, colors clear immediately during zoom and return after movement, and switching maps removes traffic. Confirm GPS recording and the blue route remain intact. Verify district times and partial availability. No closure replay or archive selector is present.

### Original SR-4 test fixtures

Run `node --test tests/traffic.test.cjs tests/street-map.test.cjs`. Rebuild offline with `node tools/traffic-survey/snapshot.mjs "$INPUT_DIR/d04_text_station_5min_2026_12_19.txt.gz" "$EMPTY_DIR" "$INPUT_DIR"/area*.osm`. Use an existing empty output directory. Compare both JSON files to assets/js. Inputs are the [D4 daily archive](https://pems.dot.ca.gov/feeds/clhouse/d04/2026/12/text/station_5min/) and six local OSM XML clips from December 20. Keep source exports outside the repo. Current OSM edits may change results.

The [directional road extract](assets/js/traffic-roads.json) is © OpenStreetMap contributors under [ODbL 1.0](https://www.openstreetmap.org/copyright). Bounding boxes (west, south, east, north) for reproduction from an OSM extract:

- -122.038, 38.005, -121.988, 38.023
- -121.990, 38.012, -121.938, 38.029
- -121.940, 38.012, -121.888, 38.026
- -121.890, 38.001, -121.838, 38.020
- -121.840, 37.993, -121.795, 38.011
- -121.798, 37.980, -121.746, 38.002

Join 118 one-way CA 4 motorway ways by node ID. Exclude links, ramps and other routes. Project each mainline site to the matching direction within 75 m and check ordering against absolute postmile. All 75 pilot sites fell within 27 m. At 17:00 Pacific use 29 fully observed and 10 partly estimated readings with at least 50% observed and 144 qualifying daily intervals. The provisional free-flow proxy is the station's 85th percentile that day. Color by speed ratio at 80/60/40/20 percent. Interpolate speed and baseline by distance between consecutive qualifying same-direction readings at most three miles apart. Split colors where their ratio crosses a threshold. Test speed continuity without closures, estimated tap details, and an open gap for synthetic separations above three miles. Cap outer coverage at a quarter mile across larger gaps. These lengths are display estimates. No live traffic or routing claim.

The older closure demonstration is covered by regression tests only.

## Issue #74 — provider evaluation

Street Map uses the shared adapters for search and explicit driving routes. From the repository root run `for file in assets/js/{street-directions,stadia,street-search,street-search-ui}.js; do node --check "$file" || break; done` and `node --test tests/*.test.cjs tests/*.test.mjs`. Fixtures exercise the adapters, UI handlers, cancellation, ranking and loopback server without live keys.

On the target hostname verify the version in Info. Select Street Map, center near Antioch, open the drawer and search for boat ramp with GPS off. Check both Antioch ramps. Verify a separate Stadia name or address result to establish host access. Check distant Portland airport, keyboard, dark/light themes, replacement, dismissal, map switching and uninterrupted recording on Mac and iPhone Safari. Tap Fastest Route before GPS activation and check that the pin remains. With GPS live, request a drive while parked. Check the blue line, both endpoints, distance, duration, ETA and no-live-traffic label. Verify Cancel, Clear Route, replacement and dismissal, including with a request pending. Repeat the Del Valle Launch Ramp test. Successful routing must hide the card and dialog and fit the entire route. Reopen with the magnifying glass and verify the previous query, results, selection and estimates without a fresh provider request. Dismiss and reopen twice. The line and pin must remain. Clear Route should leave the pin. Clear Destination should remove both. Switch away from Street Map and back to check for stale results. Recheck saved view and loaded markers after selecting a destination. No live configuration changes without owner approval.

### Candidate review (19 December 2026)

- **TomTom — do not activate under standard terms.** [Portal terms](https://docs.tomtom.com/legal/terms-and-conditions) dated 1 December 2026, §20.2.5 requires professional or business use. The owner's personal project cannot assume an exception, even for evaluation. §§1–2 distinguish a single route overview from real-time turn directions and limit the production grant to qualifying solutions. §§3, 9, 11–12, 17–18 cover data separation, credential protection, caching, end-user terms, Copyright API attribution and confidential keys. Third-party basemap display and a shared browser key remain unconfirmed. [Domain and product restrictions](https://docs.tomtom.com/platform/documentation/api-best-practices/api-key-management-best-practices) do not hide a key. [Pricing](https://docs.tomtom.com/pricing) lists monthly free volumes of 2,500 legacy Search and 20,000 Routing requests. These counts do not grant production rights.
- Technically, [Fuzzy Search](https://docs.tomtom.com/search-api/documentation/search-service/fuzzy-search) offers soft geobias and entry points. Confirm car access independently of the display pin. [Orbis v3](https://docs.tomtom.com/routing-api/documentation/tomtom-orbis-maps/v3/calculate-route) uses car, fast and live for time optimization with congestion and closures. Leg paths are GeoJSON longitude/latitude. Do not infer live coverage from zero delay.
- [AWS §82.5(b)](https://aws.amazon.com/service-terms/) prohibits displaying HERE routes over another provider's map. [Geoapify](https://www.geoapify.com/tutorial/how-to-use-route-directions-api/) offers short, balanced or fewer maneuvers and [approximated traffic](https://apidocs.geoapify.com/how-to/routing/traffic-route-times). None meets the fastest requirement. [Geoapify search](https://apidocs.geoapify.com/docs/places/) with [origin-restricted browser keys](https://myprojects.geoapify.com/help/api-keys/) is a separate candidate. [Mapbox product terms](https://www.mapbox.com/legal/product-terms) (October 20, 2026, §§2.7.5 and 2.10.1) limit POI results to Mapbox maps and prohibit storing navigation responses. [Driving traffic](https://docs.mapbox.com/api/navigation/directions/) remains a possible separately licensed routing service. Direct [HERE plans](https://www.here.com/get-started/pricing/rps-limits-excluded-use-cases) exclude asset management, with language covering people and route calculations. Confirm applicability before relying on them.

### Stadia Maps • first candidate for live testing

- The [FAQ](https://stadiamaps.com/faqs) permits independently supplied basemaps and personal noncommercial use. [Terms](https://stadiamaps.com/terms-of-service/) §30.2 covers traffic-based route display and ETA with an appropriate subscription. Keep the existing OSM attribution, credit Stadia and [link its sources](https://docs.stadiamaps.com/attribution/). Traffic requires additional Stadia and TomTom credits and the full legal notice. Do not proxy this service through SailingGo under standard terms. The owner's fallback remains a separate option for providers that allow it.
- [Pricing](https://stadiamaps.com/pricing/) currently includes 200,000 monthly Free credits, 20 per [forward search](https://docs.stadiamaps.com/geocoding-search-autocomplete/search/) and 20 per [standard route](https://docs.stadiamaps.com/routing/standard-routing/). Standard auto with [use_distance set to zero](https://docs.stadiamaps.com/guides/getting-the-best-routes-with-valhalla-turn-by-turn-directions-apis/) prioritizes time. The free profile always reports no live traffic. Traffic profiles require Standard ($80/month) or higher. No paid plan, traffic coverage, live closures or automatic fallback assumed.
- [Browser authentication](https://docs.stadiamaps.com/authentication/) uses the browser's Origin and Referer. The probe sends only the referring origin. Loopback development is rate-limited and keyless. For deployment obtain owner approval before registering the verified preview hostname and production hostname individually. Verify allowed and unrelated origins separately and remove the preview registration after acceptance. Never simulate headers, use wildcards or embed keys.

#### Mac Safari test without an account

Run `node tools/street-probe/serve.cjs` from this branch and open the printed loopback URL in Safari. The [local test server](tools/street-probe/serve.cjs) serves the isolated page on a temporary port. The app does not load the probe. It stays disabled on hosted pages. No GPS permission, token, app storage or account required.

- Search **boat ramp** first. A whole supported category or alias initiates two independent lookups. [Stadia](assets/js/stadia.js) receives the text and fixed Antioch bias directly from the browser. SailingGo receives only public POI status, category metadata and a single bounded category/area query. Safari on localhost lacks the deployed app's CORS permission, so the Node test server reads only these fixed, allowlisted resources. No browser credentials, arbitrary coordinates, arbitrary URLs or Stadia requests go through it. The preview uses the existing browser POI client directly on approved HTTPS origins. No SailingGo change.
- The [hybrid test](assets/js/street-search.js) uses a provisional 10-mile radius around the fixed center. A bounding rectangle is filtered to the circle locally. Category records precede keyword hits, each sorted by straight-line distance. Up to ten results are shown. Equal normalized names within 50 m collapse to the first match. Distinct names and distant branches remain separate. Provider truncation or failure is reported. Check labels, source, distance and nearby ramp results. Category membership does not guarantee public access.
- Test both Antioch launch ramps using **Test route**. Only the fixed starting coordinates and the selected coordinates go to Stadia for routing. Check miles, minutes, ETA, point count and distance from the last point to the pin. A small gap alone cannot establish car access. The free profile has no live traffic.
- Recheck **Antioch Marina**, **Costco**, the street address and distant airport. These retain Stadia's name matching and soft bias without the category radius. Report relevance and redacted summaries only. Stop on 429. Close the tab and press Ctrl-C. This does not establish hosted origin access, map rendering or device GPS acceptance.

### Interface and verification

Create a StreetDirections session with an injected provider. Only submit calls search(text, bias). The adapter receives a trimmed query and optional map center (can reveal location), limit 10 and abort signal. Return a list with name, address, position and optional driving accessPoint. Points use lat/lon degrees. Display as text. Calculate and label straight-line distances locally against the stated reference. Keep a distant explicitly named destination eligible.

Only Fastest Route calls fastestRoute(origin, selection). Check live GPS status and age using the existing watch before passing a fix. The Stadia request carries only two coordinates and fixed driving, departure and response options. The client records request time for ETA. The adapter maps replies to optimization, path, meters, seconds and actual traffic basis (live, historical or unavailable). Return null for no route. Report historical or unconfirmed coverage explicitly. ETA uses the request time plus duration. Cancel on dismissal, replacement or source change and ignore AbortError. Keep requests bounded with transport timeouts, no redirects, credentials omitted, no-store, no logs of request details and no persistent results. Keep provider secrets and private navigation data out of the browser transport.

1. Verify consumer use, OSM display, attribution, charging limits and separate restricted browser access before live testing. Verify exact production and trusted preview origins and rejection of unrelated origins. No wildcard or live configuration changes. Revoke temporary access after testing.
2. Compare a public full street address, Antioch Marina, Costco, boat ramp and a named distant city. Verify relevance, car access, route geometry, distance, duration, ETA, live traffic and closure handling. Record redacted observations only. Test offline, denial, empty, no route, cancellation and rate limits using fixtures where appropriate.
3. Before UI acceptance, check that programmatic centering and route fitting cannot persist provider results via the last-view handler or discard existing online markers via viewport refresh. Preserve GPS, recording, loaded data and credits. Verify Mac and iPhone Safari separately as specified in [#74](https://github.com/richard-mauri/sailing-gps-map/issues/74).

## Issue #54 — native JSON navigation records

The browser and Worker use versioned JSON envelopes with singular discriminators `waypoint` and `track`: waypoints remain version 1, and new browser online track saves use version 2 compressed points or version 3 with explicitly included diagnostic history. Version 1 tracks remain readable at original precision; the Worker also accepts explicit v1 JSON API writes for compatibility. No automatic conversion of stored records. Saved views retain their existing JSON contract. Waypoints contain exactly id, lat, lon, name, category, notes and created. Category keys determine labels, symbols and colors from the fixed client lookup. Existing browser records with a symbol remain readable; no automatic migration, rewrite or eviction occurs. New and explicitly edited records omit symbol. Remote identity comparisons include the stable local ID; remote metadata includes waypointId for owner/type-scoped duplicate ID detection without reading all stored payloads. Explicit same-name replacement retains the remote record UUID and checks the previous checksum. Tracks preserve native ordered timestamp triples locally and in memory; v2 remote data uses seven-decimal-place integer coordinates, signed delta-varints, exact unsigned millisecond deltas, gzip and Base64. Coordinate quantization is intentionally lossy, but encoding is lossless over the quantized coordinates; all samples and timestamps remain. Gaps and observed distance are derived, not stored as additional fields. No manual navigation file transfer or GPX support remains.

The JSON transport introduced in 2.0.0 replaced GPX. Legacy incompatible records fail closed; owner-only backup/cleanup is a separate operation, not required by this PR. Local keys, views, auth, CORS, public maps and KV namespace remain unchanged. Do not deploy the new Worker or merge into gh-pages without the applicable separate owner authorization. See [API design](NAVIGATION_API_DESIGN.md).

### Track compression acceptance (Issue #57)

Use synthetic records only in CI. Test both v1/v2 records in one private collection, old full-precision reads, new browser v2 Save, explicit replacement by track ID, exact deletion eligibility and no draft or local record mutation. Test coordinate bounds, antimeridian, repeated timestamps, long gaps, maximum 5,000 points, malformed Base64/varints, gzip CRC, decoded size and count, and metadata/envelope mismatch. The Node 22 navigation-library test emits TRACK_CODEC_BENCH with actual UTF-8 envelope sizes and encode/decode milliseconds. Timings are host-dependent; no fixed timing threshold. On Mac/iPhone Safari separately check CompressionStream and DecompressionStream, time codec encode/decode using synthetic data in developer tools, record browser/device and point count, verify normal UI responsiveness and all existing recording and rendering behavior. Do not benchmark or commit private coordinates in CI. Use a compatible updated standalone Worker before testing v2 writes. Old v1-only clients cannot list a collection containing v2 records; refresh cached browser assets. Do not delete or migrate existing v1 records. No live deployment, data changes or promotion during NEXT.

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
- Short-lived Issue-linked development branches and draft PRs target `gh-pages`; follow the current merged shared naming and migration rules. PR #66 / Issue #64 records the canonical migration and 2.4.0 source integration; PR #65 retains historical evidence. Verify exact-head Pages preview before testing any future branch. Preview origins have independent browser-local records, charts, settings and service-worker caches. Retain the legacy branch/origin until owner data and checkout are accounted for; do not copy credentials or clear site data. Private Worker and public POI origin authorization remain separate.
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

Use an HTTPS preview with a disposable locally recorded/loaded track; a private remote load requires an already authorized origin and token. With no token, verify Manage Tracks pane with Loaded Tracks and Saved Tracks, separate Show and Hide in Select an action, selection-specific enabled states, selected summary, repeated toggles, unchanged stored data and local Remove confirmation. Repeat with a token, after sign-out, offline using an already installed chart, and with remote controls pending if applicable. Confirm active/stopped/recovered recording disables visibility with explanatory guidance until Load/Discard, and empty selection disables both visibility options. Verify Mac/iPhone Safari portrait and landscape, existing single-overlay behavior, no data clearing, no Worker/CORS changes. Existing Node CI includes actual local menu handler/state and token-control isolation tests. Explicit Stop with fixes: verify automatic local Load, unique first-fix UTC name, newly loaded selection, visible line/metrics, Hide/Show/Remove, and immediate Start availability. Explicit Stop opens a post-stop review after automatic local Load; no automatic remote Save, even with token and Save also preference. Test collisions, full collection, blocked read/write, malformed collection and reload recovery; failed automatic load retains draft/line and disables Start until manual Load or confirmed Discard. Never corrupt real storage for testing. Zero-fix Stop creates no record; automatic GPS/limit/storage stops retain their recovery drafts. Verify one Start/Stop button, no recovery controls in idle/recording, GPS activation from Start without a second watch, panning/zooming while fixes continue, and Stop without GPS deactivation. Double-tap on iPhone/double-click on Mac: confirm or cancel Start/Stop with themed dialog in both light/dark modes, no zoom, no duplicate dialogs, first single tap still recenters. Keyboard single clicks retain recentering. Recovery buttons appear on automatic stop/failure/reload. Test default startup GPS permission, no automatic recording, persisted acquisition Off on reload, explicit On/bullseye/Start re-enable, independent Follow Off, no forced initial recenter, single tap during acquisition does not stop watch, double-tap before first fix, denied permission without retry loop, and disabled GPS setting during recording. Recording shortcut was integrated in v2.1.0 through PR #59; preserve this behavior in later releases. Actual final device results were not reported.

### Manage Tracks acceptance (Issue #64)

After a successful full Save, verify Save is disabled immediately on reopening/reselection, during a stale listing and after the listing catches up; verify changed/unsaved tracks and points-only saves with retained history remain eligible, and sign-out/token replacement and deletion invalidate acknowledgments. Use disposable records.
Info → Tracks → Manage Tracks contains Loaded Tracks and Saved Tracks, each with a native track selector and Select an action. Loaded actions: Show, Hide, Save, Remove, Inspect / Edit, Tracking Diagnostics. Saved actions: Load, Load and Show, Inspect / Edit, Delete. Load preserves chart visibility; Load and Show displays an imported or already matching track and closes Info, and is disabled during active or unresolved recording. Saved selectors are disabled without a session token or internet; help remains available. On expansion, one authenticated listing and at most one checked record per loaded track establish snapshot labels Saved, Not saved, Changed or Unknown (matching track ID, decoded points with v2/v3 quantization and diagnostic equality; uncertain/duplicate/corrupt history is Unknown). Saved Tracks displays the inverse local-copy status: Loaded for a verified match, Not loaded for no matching local track ID, Changed for differing contents, Unknown for ambiguous/unverified matches or unreadable storage. Reuses the same checked payloads, with no additional network calls. Manage Tracks help groups status and action definitions into separate bold-keyword rows; its content scrolls independently of the title and Close button. Reopening after explicit actions refreshes; no polling, persistent status or automatic writes. Save is disabled for a confirmed exact match. A bounded page-session acknowledgment retains a full matching successful Save through listing lag; token changes, confirmed deletion and contradictory current metadata invalidate it. A points-only save of a track with retained diagnostics remains Changed when verified, permitting explicit diagnostic saving. Remove/Delete retain confirmations and optional combined exact-match deletion. UI terms: Loaded = browser, Saved = online, Load/Save change storage, Show/Hide change visibility, Remove/Delete affect loaded/saved respectively. Post-stop review offers an editable name with the date/time default, plus Keep Loaded and, when connected and authenticated, Save Online.

On the exact preview build, verify Manage Tracks help bold definition rows, headings, native touch/keyboard scrolling and accessible fixed Close on small iPhone portrait/landscape in both themes, with focus returned to help on close; verify Saved Tracks labels for matching, absent, changed, ambiguous and unreadable local copies, refresh after Load/Remove, and no additional payload requests; verify both native selectors, empty/guest/offline states, accessible help, rejected tokens, duplicates and changed records, current and stale online listings, round-trip v2/v3 including points-only local history, no network while collapsed, pending/failure recovery, late-response fencing, no duplicate Load and Show, active/recovered draft guards, explicit independent/combined deletion, and ordinary Show/Hide while guest. Check narrow portrait/landscape in both themes. No Worker change in this UI phase; use the already compatible Worker. Owner reported successful v3 Save, Load, Show and diagnostics on build 11.29.26.6; full acceptance remains separate.

## Issue #50 — pocket recording and instrument acceptance
Use isolated HTTPS preview and disposable tracks on Mac/iPhone Safari. Verify wake lock actual status, denial/release, foreground reacquisition and unchanged manual preference after Stop/exit; manual side-button lock cannot be overridden. Record with screen awake and then lock/unlock for over 60 seconds; compare dashed connectors and gap-flagged incomplete distance, live elapsed ticks and frozen stopped/loaded first-to-last fix duration. Test no-fix Stop, recovered draft, Load/Discard, storage failure and existing records. Enter Pocket Mode while recording: attempt taps, swipes, long press and short/moved hold; only deliberate hold or keyboard/accessibility exit restores map. Confirm no extra GPS watch or accidental marker/paste interaction, and report any system prompts separately. Cycle Hidden → Detail → Large Speed, reload, move/reset and rotate; inspect stale GPS, REC, scale and statistics. Safari toolbar shown/hidden, safe areas, attribution/source switches, offline and private-record regression. Preserve full unknown archive credits until source-specific shortening is verified. No storage clearing, Worker or provider changes. CI extends existing map-view tests; browser behavior requires owner acceptance.

### Issue #64 — Tracking diagnostics acceptance
Run `node --test tests/tracking-diagnostics.test.cjs` within the full Node 22 CI suite. Synthetic clocks/timers verify 5s cadence, ordinary ticks and stationary fixes produce no events/render changes, >15s timer gaps and >60s callback gaps/recovery with overlap uncertainty, clock anomalies, error code/count, accuracy and filtering recovery, timer cleanup, bounded history, text-only rendering and scroll anchor. Check raw Leaflet errors before plugin handling; no additional watch, routine diagnostic writes or network activity. Only meaningful diagnostic events and existing accepted-point writes can persist local history. In isolated HTTPS preview on Mac and iPhone Safari, verify live scrolling, no chart gesture propagation, fixed status and hold exit in portrait/landscape, history across Pocket entry/exit, no false stationary errors, ordinary foreground recording, deliberate lock/unlock or switching apps only with a disposable test track, wake status unchanged, error persistence and recovery. Safari suspension cannot be proven solely by timer gaps; device acceptance remains owner-side. Verify explicit Stop from Info and shortcut opens summary/history, no-fix Stop creates no track but shows available diagnostics, Keep Loaded works offline/guest, Online Save is explicit, points-only unless diagnostics are selected, selection-specific Loaded Tracks history including old records with no diagnostics. Test recovered draft, reload, storage quota/corrupt optional payload, automatic stops and no automatic upload. Synthetic tests exercise local round-trip, bounds, quota fallback and points-only wire compatibility. Diagnostic codec tests run in navigation-library.test.cjs; existing Worker test compares the byte-identical codec block. Test v1/v2 compatibility, v3 identical point payload, bounded compressed and decoded history, invalid optional history strict rejection versus tolerant points-only decoding, and malformed points rejection. Negotiated v3 routes and UI are covered. Verify checkbox default for warnings/errors and unchecked for informational history, cancellation/Keep Loaded, points-only replacement warning, history restoration, capability disabled, malformed history, legacy points-only projections and blocked legacy mutations, checksum and two-owner isolation. Deploy compatible Worker with writes disabled first, verify production and preview, then separately authorize global enablement. Do not roll back to older Worker after v3 storage without a verified owner-approved backup/conversion. Device acceptance remains separate. Worker deployment and private data changes require separate approval.

### Owner refinement — Large Speed and compact credits
Verify Large Speed shows large high-contrast digits with small mph to the right on the same baseline, GPS status and REC immediately below, and a track summary only when applicable; no scale/range, coordinates or compass. Confirm no dedicated mph row or blank track row, long readings fit, and Detail restores the original layout and live scale. Check 0.0, unavailable dash, typical two/three-digit speed on portrait and landscape; resize, move/reset and reload. Select existing NOAA and USGS offline archives, tap compact credit label, verify exact original active archive credits and source links offline. Unknown/custom credit forms retain their original attribution; Street Map retains © OpenStreetMap contributors link. If an actual archive differs from recognized credit forms, report the original metadata text for review, do not strip it blindly. No new download or storage clearing required. Preview private Browse failure reported on immutable origin; likely existing CORS restriction, not independently confirmed, no Worker change authorized.

### Issue #50 — five-section Info and recording help acceptance

On Mac and normal iPhone Safari verify five top-level collapsed sections (Maps, Tracks, Waypoints, Views, Settings). Tracks contains independent Track Recording and Manage Tracks; Settings contains independent GPS & Orientation and General Settings. Verify controls remain functional, reopening from saved-track and token operations expands the correct pane, and multiple panes can remain open. Tap the separate ⓘ while Track Recording is collapsed and expanded; verify the recording and Pocket Mode advice appears only on demand, Close/Escape returns focus and retains expanded panes, selection and active recording/map operations. Test keyboard Tab, narrow portrait/landscape, light/dark, offline and live recording using disposable tracks. No data clearing, Worker/CORS changes or production promotion. Use current PR exact-head CI and actual preview.

## Issue #68 track naming acceptance

Use disposable tracks on Mac Safari and on iPhone Safari in portrait and landscape. Check Keep Loaded offline, default and blank-name behavior, closing the review, the iPhone keyboard, duplicate names, full ID display, and Inspect / Edit in each list. Open Tracking Diagnostics for a loaded track, a saved track with history, and one without. Back must retain the typed name and notes without saving. Verify local offline editing, multiline saved notes, download in a second browser, explicit reload of differing notes on an otherwise matching track, clearing notes, older clients, stale edits, and tracks with diagnostics. Verify independent selection, chart display, removal, reloading, ID matching across differing names, exact timestamps and diagnostic retention. Verify stale edit rejection, write failures and compatibility with legacy records. Preview online acceptance requires an already trusted origin and a compatible Worker. Worker deployment is separate from Pages.

## Issue #72 — orientation and average speed acceptance

On Mac and iPhone Safari in Detail mode, verify a single pointer tap leaves orientation alone and a double-tap or double-click toggles each way without zooming or triggering the GPS bullseye. Verify the mode label changes immediately while stationary, then verify chart rotation with a reliable moving GPS course. Verify keyboard activation, the orientation selector and persistence after reload. Use disposable tracks to check Inspect / Edit for both Loaded and Saved Tracks. Verify a stationary track with elapsed time shows 0.0 mph, a zero-duration track shows Unavailable, and a GPS gap excludes distance while elapsed time includes the gap.

## Issue #70 — passkey acceptance

The normal PR CI uses the checked-in Worker script. The synthetic ceremony test exercises the pinned verifier and schema through a SQLite-backed D1 test adapter. It verifies owner identity, enrollment authorization, replay rejection, revocation and existing records. For real Safari acceptance, use an isolated HTTPS test origin with a matching RP ID in a disposable test deployment and synthetic token/KV/D1 data. The shipped source fixes the origin to production. On Mac and iPhone check a fresh launch, passkey enrollment and sign-in, cancel, guest, offline and token fallback. Confirm that the same account can browse all three private record types and that the GPS starts independently. Live D1 setup and Worker deployment require separate authorization.

## Maps, local records and dialog safety

Retain both loaded NOAA/USGS archives; switch without resetting center/scale except clamping, then reload offline. For new disposable map, use Maps → Search for saved maps; test catalog, known size/hash, Installed exact-byte duplicate detection, sequential installation, cancellation and failures, especially USGS 186115818 bytes (NOAA 58594534). Whole-Blob Web Crypto memory and storage estimates not guarantees. Normal iPhone Safari; historical Private Browsing 58.6 MB UnknownError does not establish precise cause. Preserve existing archives even if display fails; no automatic deletion. Manual map-picker UI removed; desktop drag/drop/explicit map URL supported. No acquisition/regeneration of NOAA/USGS or SailingGo caches.

Local waypoint creation by right-click/hold, cancel, name validation, category glyphs, Edit/Move/cancel, stable name/ID/time, no accidental creation from pan/zoom/drawer, original data until guarded Load, optional Save also. Shared Show on chart 15 categories, search, alphabetical glyph labels, Select all/Deselect all across hidden search rows, empty/legacy selections, persisted filters and failure rollback. Auto-show adds category only after creation, not edit/load/cancel. No token required for local actions or public browsing. Older incompatible Worker/client for saved new categories requires separate approved coordinated deployment; no waypoint schema or credential operation in 2.4.0.

Views: Info only, max 100, Show applies center/zoom, Load current/updated view preserves names, no duplicate name/viewport, explicit Save/Remove, local/remote copies separate, no GPX or manual navigation import/export. Test empty local collection with Browse saved, blocked storage, snapshot guards and explicit replacement; no eviction. Guest private Browse/Save disabled; a token alone is not proof of authorization. Optional Save also/default local first, unchecked combined deletion only for verified exact match and separate confirmation, failure retains local record. Reopen Browse after cancel/pending/failed reads without reentering token. Use synthetic/disposable records only, never production data clearing. Light/dark, 44px controls, focus return, narrow scroll, five collapsed sections, neutral/teal/danger styles, drawer grip and no accidental chart gestures; verify Learn More separate offline guide tab and full source credits.

## Hybrid street / offline basemap acceptance

Use the current Node syntax and eight CI test files (see .github/workflows/ci.yml). No Go build or new dependency. Verify the exact CI-tested GPS Map revision and running SailingGo provider version. A single normal GET without query or token, e.g. `curl --max-time 15 -sS -D - -o /dev/null 'https://weather.themauris.org/api/maps/street/14/2690/6323.png'`, should return 200 image/png with cache headers. A Cloudflare HIT may be an earlier response; a single tile does not prove interactive acceptance. Do not use HEAD, query parameters, synthetic live bursts, cache bypass or bulk requests.

On Mac and iPhone Safari, use a secure HTTPS origin. Preserve loaded archives, settings, GPS/recording state and private records. With no active basemap, check Choose a map and No map selected; select Street Map (online) directly without an archive. Reopen Info and verify Maps available for loading reflects the actual active layer. Remove is disabled for street/empty and enabled for an active loaded offline archive. Cancel removal preserves the archive; test confirmation only with a disposable archive. Check visible © OpenStreetMap contributors attribution/link, online status, z0–19, viewport and selection persistence. Pan and zoom normally, including track-up. Inspect ordinary image requests for success, failures, no token/query/CORS fetch, and no runtime Cache Storage street tiles. Capture fresh failures with HTTP status, Retry-After, CF-Cache-Status, X-Sailing-Street-Source/Result/Admission-Ms without credentials.

Disconnect/reconnect with street active: note offline/error/timeout status, keep GPS and recording active; Retry street tiles is hidden without failures and disabled offline. One active-layer reconnect redraw or explicit Retry restores available tiles; no automatic per-tile retry or fallback. Switch explicitly to NOAA/USGS, verify offline map native floor and chart zoom ceiling, GPS follow, tracks, waypoints, views, instruments, map library, settings and reload/offline reopen. Do not clear site data. Preview origins have separate browser storage; private API requires an allowed trusted origin (canonical project-wide opt-in in Issue #64). Production https://gps.themauris.org is explicitly authorized by the existing Worker; use production for private-record smoke checks when owner elects not to authorize a temporary preview origin. Confirm Saved Tracks in Manage Tracks, Browse saved waypoints and Browse saved views with an existing individual token, without modifying real records. No Worker, KV, credential or CORS change required for this production-origin test. Use disposable records for any writes or deletion and verify isolation. Record actual results and outstanding checks, not inferred acceptance. Provider defects belong in separately authorized SailingGo work; consumer promotion follows owner-confirmed provider startup and smoke checks.

## Worker deployment and access boundary

Pages and Workers are separate. The 2.4.0 Worker source implements private CORS: fixed production and canonical project preview origins only with NAVIGATION_ENABLE_CANONICAL_PREVIEWS=1 after verified owner trust gate in [ADMIN_GUIDE.md](ADMIN_GUIDE.md); otherwise preview denied, legacy allowlist ignored. No credential, binding, record schema or public catalog changes. Verify the exact reviewed Worker source independently of the browser version. Owner must inspect contributor/deployment/alias lifecycle controls before enabling; no dashboard action authorized by NEXT. For separate approved activation copy full worker/sailing-map-library.mjs into existing sailing-map-library editor, preserve NAVIGATION_DATA/sailing-navigation-data and encrypted NAVIGATION_USERS, record active version/config for rollback, retain obsolete NAVIGATION_ALLOWED_ORIGINS during rollback window. One-time text variable enables only the trusted project, no per-branch entries. Only owner-authorized deployment changes active version to 100%; Ready/editor test is not proof. Verify production independently, catalog and both map HEAD routes 200, unauthenticated valid navigation GET 401, canonical OPTIONS GET with authorization header 204 when enabled and 403 when disabled, denied legacy/hash/lookalike origin, then synthetic two-owner isolation/CRUD on all types after separate approval. No secrets in logs/screenshots. See [NAVIGATION_API_DESIGN.md](NAVIGATION_API_DESIGN.md). Global disable or rollback separately authorized; revoke disposable tokens only with separate approval, preserve KV. No production private write necessary for POI acceptance.

## Issue #62 — online waypoint consumer and unified provider

SailingGo 1.19.0/v446 source merged via PR #53 at acb292d139441722c12d68cfb516ecc9931aa9bb; owner verified live combined provider status and bounded Pittsburg Marina query with exact preview CORS. Running binary version not independently verified. Ordinary production https://gps.themauris.org and canonical branch previews use the same fixed provider https://weather.themauris.org; no credentials or special transport capability. SailingGo #57 / PR #58 merged 1.20.1/v452; owner verified live canonical-origin bounded EV query HTTP 200 with exact CORS. Running version unverified. Private Worker authorization is independent. Do not use arbitrary hash-preview origins or bypass browser security. Owner authorized FINISH and automatic GPS Map publication. Prior Mac preview observed 24/63 marinas, cluster zoom/member list and loaded count. Verify current themed feedback, range target, disabled Load, no floating box, clusters, read-only inspection and attribution. Cache acceptance: complete contained zoom/pan must not start new /api/poi/bbox requests, loaded count stable while shown changes; outside coverage or changed incomplete view fetches replacement; visibility no fetch, unload count/confirmation and late reply fence, offline/error clears. Test current and target View dimensions on Mac/iPhone, rotation/resize/track-up and GPS off/offline, Large Speed hides range, native scale unchanged. No live bursts or storage clearing. Device/network checks not independently verified.

Run Node 22 syntax checks and node --test tests/*.test.cjs tests/*.test.mjs. The optional isolated standard-library Go harness remains a test utility (not a separate provider mode), using exact local static allowlist, verified child PID and loopback socket, isolated scratch HOME/cwd, no secrets/activity, bounded four GET routes, no arbitrary upstream, no cookies/Origin/auth forwarding, ordinary cache/ETag, fixed response cap and timeout. Stop via Ctrl-C; only its child is stopped. No production data clearing or private remote writes from the harness. Synthetic check:

```sh
go test -race tools/poi-preview/main.go tools/poi-preview/main_test.go
```

If separately authorized to start the disposable processes, first clean-check and pull the exact integrated provider and consumer source (or the verified candidate heads when testing future development); build SailingGo once using ./devbuild.sh. From ~/projects/sailing-gps-map:
```sh
go run tools/poi-preview/main.go -provider-binary "$HOME/projects/sailing-go/sailing-go" -generation "$HOME/projects/sailing-go/private/poi-california-2026-11-18.0/generation" -website-sha256 7ba2c379c876d51bc702e4865e041e0ace0b4a149103f38da69b6e52f71f4206 -marine-asset "$HOME/projects/sailing-go/assets/marine_places.json"
```
Open http://127.0.0.1:8765 only after verified readiness. Expected combined counts 199940, 234 marina, 151 boat ramp, 80 marine fuel, pumpout disabled; no rebuild of source data. Both optional asset flags may be omitted for base-only testing. No preview-specific capability.

Acceptance on approved Cloudflare branch preview and production: Mac/iPhone portrait and landscape, initially off, 1–4 categories Load, mixed nautical/terrestrial markers, filter toggling without fetch or storage change, read-only inspection with website if present, compact action row, editable marker actions and guarded Save, chart attribution and full notice including DBW/OSM at every origin, duplicate precedence, Unload online waypoints, pan/zoom/rotation, zoom-out/offline/error clears markers, reopen picker to recover (no standalone Retry), normal GPS/recording/views/offline/street regression. Do not write live private records in tests without approval. Existing source dataset and website enrichment unchanged; no new acquisition. Provider protected UI regression and combined latency/RSS remain unmeasured. Normal Pages publication follows the authorized integration merge; any provider launch/data changes or Worker/KV deployment require separate approval. See CURRENT_WORK.md and POI_BROWSER_PLAN.md.
