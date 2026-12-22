# TrafficGo local integration

This Go 1.22+ module listens on 127.0.0.1. It makes fixed requests for Caltrans PeMS and lane closure reports in districts 3, 4, 5 and 10 at startup and every five minutes. It receives no GPS or navigation data. The GPS Map preview reads the regional endpoint over HTTPS. Do not publish a checkout containing this directory from the repository root.

## Setup on Apple Silicon

Use native Go 1.22+ and Node 22.12+. With the feature branch checked out, run the following from the repository.

```bash
cd ~/projects/sailing-gps-map &&
test -z "$(git status --porcelain)" &&
TRAFFICGO_PREVIEW_ORIGIN=https://feature-issue-76.sailing-gps-map.pages.dev bash trafficgo/start.sh
```

Stop the previous foreground process with Ctrl-C before restarting. The production origin https://gps.themauris.org is allowed by default. The command enables a single trusted GPS Map issue alias for this preview session. Omit TRAFFICGO_PREVIEW_ORIGIN and restart to remove that grant. No wildcard, arbitrary Pages project or credentials are allowed. CORS governs browser reads only. The endpoints remain public through the tunnel.

The first launch prepares the station catalog from the December 17–20 [regional inputs](../tools/traffic-survey/AREA.md#reproduce). To reuse a complete external survey directory, set TRAFFICGO_SURVEY_DIR to its absolute path before launching. Otherwise the launcher downloads archives and highway metadata into a temporary directory. These inputs supply station locations and baseline speeds only. TrafficGo fetches recent speeds on startup. Subsequent launches reuse the catalog under `~/Library/Application Support/TrafficGo`. Review the catalog when detector locations change.

The launcher builds an ARM64 executable and stores it with the catalog and closure state outside the checkout. Set TRAFFICGO_PORT to change port 8090. Stop with Ctrl-C. Run only one process per data directory. Check the default endpoints in another terminal.

```bash
curl -fsS http://127.0.0.1:8090/health
curl -sS http://127.0.0.1:8090/api/traffic/status
curl -sS http://127.0.0.1:8090/api/traffic/regional
```

Health indicates process liveness. The regional response groups station speeds and directional paths by district. Each district includes the speed interval end and closure publication in UTC. Missing districts are explicitly listed. HTTP 503 means no districts are usable. The map flags speeds as delayed at 15 minutes. Both client and server discard speeds at 45 minutes from interval end and closure reports at 15 minutes from publication. Keep cleared events for 50 minutes to cover the oldest five-minute interval. Speeds at or above 60% of baseline leave roads uncolored. Neighboring slow stations share a midpoint within three miles. Isolated ends extend up to a quarter mile. There is no joining across districts. Lines are estimated extents, not measured queues.

## Limits

A stale or invalid publication suppresses the district. Full mainline closure mileposts mask colors. Missing reports retain barriers on disk, and matching clearance requires a subsequent speed interval. Unlocatable closures can suppress a whole route. The service does not yet draw closure symbols. Check milepost alignment and local persistence on Mac during integration. An empty result cannot certify a clear road. Keep the listener bound to loopback behind the existing tunnel.
