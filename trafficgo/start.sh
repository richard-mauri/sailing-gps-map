#!/usr/bin/env bash
set -euo pipefail
umask 077
cd "$(dirname "$0")"
if [[ $(uname -s) != Darwin || $(uname -m) != arm64 ]]; then
  echo "Use native ARM64 macOS for this launcher." >&2
  exit 1
fi
data="$HOME/Library/Application Support/TrafficGo"
mkdir -p "$data"
if [[ ! -s "$data/catalog.json" ]]; then
  echo "Preparing TrafficGo station catalog. This first run needs Node 22.12+ and regional inputs."
  if [[ -n ${TRAFFICGO_SURVEY_DIR:-} ]]; then
    node ../tools/traffic-survey/area.mjs "$TRAFFICGO_SURVEY_DIR" --trafficgo
    catalog="$TRAFFICGO_SURVEY_DIR/catalog.json"
  else
    echo "Downloading the December 17–20 station and road data into a temporary directory."
    catalog=$(bash ../tools/traffic-survey/area.sh --trafficgo)
  fi
  node -e 'if (!JSON.parse(require("node:fs").readFileSync(process.argv[1])).roads?.length) process.exit(1)' "$catalog"
  tmp=$(mktemp "$data/catalog.XXXXXXXX")
  trap 'rm -f "$tmp"' EXIT
  cp "$catalog" "$tmp"
  mv "$tmp" "$data/catalog.json"
fi
GOOS=darwin GOARCH=arm64 go build -o "$data/trafficgo" .
exec "$data/trafficgo" -data "$data" -port "${TRAFFICGO_PORT:-8090}"
