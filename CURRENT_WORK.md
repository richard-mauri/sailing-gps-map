# CURRENT_WORK — Sailing GPS Map

## [Issue #80](https://github.com/richard-mauri/sailing-gps-map/issues/80) · Wind & Current

Owner authorized NEXT under Homepage policy 2.0.0. Branch [feature/issue-80](https://github.com/richard-mauri/sailing-gps-map/tree/feature/issue-80) from gh-pages `48b83ceefe4e596b1bd55ea193c2feb0b70e85f0` (merged PR #79, v2.9.0). [Draft PR #81](https://github.com/richard-mauri/sailing-gps-map/pull/81) targets gh-pages. Development v2.9.0 Build 12.22.26.3. Expected MINOR at FINISH.

One short tap or click on open map space requests the selected point from SailingGo. Show observed wind and predicted tidal current in a single dismissible popup. Preserve double-tap zoom, waypoint holds, marker and traffic taps, GPS acquisition, recording, map storage, routes and offline maps. No station layer, background refresh, Worker, provider or service changes.

## Checkpoint

Implemented a single map point card and shared bounded SailingGo JSON reader. A 350 ms delay preserves double-tap zoom. New taps and dismissal invalidate earlier requests. The guide, application, index, reader, styles, popup and Workbox revisions are aligned. The static package now includes 48 files. A selector-order regression in the initial local CSS edit was corrected without changing waypoint tests. Local Node tests passed (264), including eight point cases. Desktop Chromium on the initial preview with GPS off confirmed one popup, replacement from Simmons Point to Antioch Point and dismissal. A long station label left the nautical mile unit on its own line. The update trims a leading NOAA number from display names and keeps the distance and unit together. Owner reported clipping on a small iPhone. The bundled rotation plugin skips Leaflet popup auto-pan when rotation is enabled, even north-up. The card now uses the visible map and safe-area margins, keeps × outside the scrollable readings and repositions on data, rotation and resize. Simulated small viewport cases passed. Check the owner’s device separately. See PR #81 for latest commit, CI and Pages evidence. Next check the preview on Mac and iPhone per DEVELOPMENT.md. Owner Mac state and Safari acceptance unverified. FINISH required for integration.

## Existing boundaries

Preserve the regional TrafficGo overlay, five-minute updates and 45-minute freshness cutoff. PR #79 removed only the old SR-4 experiment. Retain the live View SR-4 shortcut and route behavior. Uncolored roads may lack data. Startup hook installed by owner, login transition and full device checks remain unverified. Keep the separate navigation Worker and its access controls, diagnostic records, passkeys, local data and offline charts intact. Do not clear browser storage. Open issues #56 and #67 remain independent. Historical #50 and #64 branches have no unique commits and remain untouched.
