#!/usr/bin/env bash
# Manual only. The full inputs are large and change over time.
set -euo pipefail
umask 077
cd "$(dirname "$0")"
out=$(mktemp -d "${TMPDIR:-/tmp}/gps-region.XXXXXXXX")
echo "Private survey directory $out"
pems=https://pems.dot.ca.gov/feeds
shn=https://caltrans-gis.dot.ca.gov/arcgis/rest/services/CHhighway/SHN_Postmiles_Tenth/FeatureServer/0/query
fetch() { curl -fsSL --retry 2 --max-time 180 "$@"; }
fetch "$pems/vds_config.xml" -o "$out/vds_config.xml"
for day in 17 18 19 20; do
  for d in d04 d10; do
    file="${d}_text_station_5min_2026_12_$day.txt.gz"
    fetch "$pems/clhouse/$d/2026/12/text/station_5min/$file" -o "$out/$file"
  done
done
for route in 4 24 160 242 680 880 580 205 80 101; do
  low=0 high=77
  if [[ $route == 101 ]]; then low=379 high=431; fi
  fetch -G "$shn" --data-urlencode "where=route=$route AND odometer<$high AND odometer>=$low" \
    -d 'outFields=*' -d outSR=4326 -d f=geojson -o "$out/shn$route.json"
done
node region.mjs "$out"
