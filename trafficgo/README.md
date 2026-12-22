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

## Login startup

After the first successful foreground launch, use the existing macOS login job. From the checkout at `~/projects/sailing-gps-map`, run `bash trafficgo/install-startup.sh` once. It does not start or stop processes. It backs up `~/projects/startall.sh` beside the original, checks Bash syntax and inserts one call after the standalone `./scrapergo.sh` line. Leading whitespace and a trailing shell comment are allowed. An ambiguous layout, conflicting entry or parser error stops installation without replacing the original. If the older installer reported a nonterminated character class, update the checkout and rerun this command. Keep the checkout at this path on a trusted branch. If the launcher is absent the hook skips it.

At login the existing `org.themauris.startup` job needs RunAtLoad and AbandonProcessGroup enabled so detached services survive its exit. The hook runs [trafficgo.sh](trafficgo.sh), which uses [start.sh](start.sh) to build for Apple Silicon and launch in the background on loopback port 8090. It needs Go on the login PATH or in /usr/local/go/bin, /opt/homebrew/bin or /usr/local/bin and the existing catalog. Check `~/Library/Logs/TrafficGo.log` for failures. The launcher checks the listener and health endpoint, leaves a running instance alone and refuses a busy port. It does not supervise crashes or change cloudflared.

For preview testing now, stop the foreground process with Ctrl-C **only after installation succeeds**, then run the following in the checkout. This command grants preview access for this process only. The installed hook contains no preview setting. After a new login the default production origin applies. To test the preview again, first identify and stop only the verified TrafficGo listener.

```bash
TRAFFICGO_PREVIEW_ORIGIN=https://feature-issue-76.sailing-gps-map.pages.dev bash trafficgo/trafficgo.sh &&
curl -fsS http://127.0.0.1:8090/health
```

After login, confirm a single PID with `lsof -nP -t -iTCP:8090 -sTCP:LISTEN` and repeat the health check. Remove only the managed startup entry with `bash trafficgo/install-startup.sh --remove`. Removal does not stop an existing process or erase any data. Do not rerun the entire suite to test TrafficGo.

## Limits

A stale or invalid publication suppresses the district. Full mainline closure mileposts mask colors. Missing reports retain barriers on disk, and matching clearance requires a subsequent speed interval. Unlocatable closures can suppress a whole route. The service does not yet draw closure symbols. Check milepost alignment and local persistence on Mac during integration. An empty result cannot certify a clear road. Keep the listener bound to loopback behind the existing tunnel.
