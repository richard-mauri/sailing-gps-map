#!/usr/bin/env bash
# Manual historical study only. Keep provider downloads out of the Pages tree.
set -euo pipefail
umask 077
# In launcher mode only the generated filename goes to stdout.
if [[ ${1:-} == --trafficgo ]]; then
  exec 3>&1
  exec 1>&2
fi
src=$(cd "$(dirname "$0")" && pwd)
out=$(mktemp -d "${TMPDIR:-/tmp}/gps-area.XXXXXXXX")
echo "Survey directory $out"
cd "$out"
fetch() { curl -fsSL --retry 2 --max-time 180 "$@"; }
fetch https://pems.dot.ca.gov/feeds/vds_config.xml -o vds_config.xml
for d in 04 05 10 03; do
  for day in 17 18 19 20; do
    f=d${d}_text_station_5min_2026_12_${day}.txt.gz
    fetch "https://pems.dot.ca.gov/feeds/clhouse/d$d/2026/12/text/station_5min/$f" -o "$f"
  done
done
layer() {
  local prefix=$1 name=$2 fields=$3 size=$4 where=$5 count offset
  local args=(-G "https://caltrans-gis.dot.ca.gov/arcgis/rest/services/CHhighway/$name/FeatureServer/0/query"
    --data-urlencode 'geometry=-123.13,36.53,-121.28,38.36' -d geometryType=esriGeometryEnvelope
    -d inSR=4326 -d spatialRel=esriSpatialRelIntersects -d "where=$where")
  fetch "${args[@]}" -d returnCountOnly=true -d f=json -o "$prefix-count.json"
  count=$(node -p "require('./$prefix-count.json').count")
  [[ $count =~ ^[1-9][0-9]*$ ]] || exit 1
  for ((offset=0;offset<count;offset+=size)); do
    fetch "${args[@]}" -d "outFields=$fields" -d orderByFields=OBJECTID -d resultOffset="$offset" \
      -d resultRecordCount="$size" -d outSR=4326 -d f=geojson -o "$prefix$offset.json"
  done
}
layer c CRS_Functional_Classification OBJECTID,RouteID,F_System 1000 'F_System%3C%3D3'
layer p SHN_Postmiles_Tenth OBJECTID,Route,Direction,Odometer,RteSuffix,District,County,RouteType 2000 '1%3D1'
node "$src/area.mjs" "$out" "$@"
if [[ ${1:-} == --trafficgo ]]; then
  printf '%s\n' "$out/catalog.json" >&3
fi
