# CURRENT_WORK — Sailing GPS Map

## [Issue #80](https://github.com/richard-mauri/sailing-gps-map/issues/80) · Wind & Current

Owner authorized NEXT under Homepage policy 2.0.0. Branch [feature/issue-80](https://github.com/richard-mauri/sailing-gps-map/tree/feature/issue-80) from gh-pages `48b83ceefe4e596b1bd55ea193c2feb0b70e85f0` (merged PR #79, v2.9.0). Draft PR pending. Expected MINOR at FINISH.

One short tap or click on open map space requests the selected point from SailingGo. Show observed wind and predicted tidal current in a single dismissible popup. Preserve double-tap zoom, waypoint holds, marker and traffic taps, GPS acquisition, recording, map storage, routes and offline maps. No station layer, background refresh, Worker, provider or service changes.

## Checkpoint

Source review complete. Next implement and test the popup, reconcile the guide and cache revisions and verify CI and preview. Owner Mac state and Safari acceptance unverified. FINISH required for integration.

## Existing boundaries

Preserve the regional TrafficGo overlay, five-minute updates and 45-minute freshness cutoff. PR #79 removed only the old SR-4 experiment. Retain the live View SR-4 shortcut and route behavior. Uncolored roads may lack data. Startup hook installed by owner, login transition and full device checks remain unverified. Keep the separate navigation Worker and its access controls, diagnostic records, passkeys, local data and offline charts intact. Do not clear browser storage. Open issues #56 and #67 remain independent. Historical #50 and #64 branches have no unique commits and remain untouched.
