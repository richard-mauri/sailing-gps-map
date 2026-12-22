#!/usr/bin/env bash
# Create a private scratch directory. Keep source data outside the Pages tree.
set -euo pipefail
umask 077
cd "$(dirname "$0")"
work=$(mktemp -d "${TMPDIR:-/tmp}/pems.XXXXXXXX")
echo "Survey directory $work"
root=https://pems.dot.ca.gov/feeds
fetch() {
  curl --fail --silent --show-error --location --remote-time --retry 2 --max-time 180 \
    "$root/$1" -o "$work/$2.part"
  mv "$work/$2.part" "$work/$2"
}
fetch vds_config.xml vds_config.xml
for d in 4 10; do
  path="D$d/Data/5min"
  fetch "$path/" "index$d"
  names=$(grep -Eo '5minagg_[0-9]{14}\.txt' "$work/index$d" | sort -u | tail -3)
  for name in $names; do
    fetch "$path/$name" "D${d}_$name"
  done
done
if [[ $# == 0 ]]; then set -- 2026_12_17 2026_12_18; fi
for day in "$@"; do
  [[ $day =~ ^[0-9]{4}_[0-9]{2}_[0-9]{2}$ ]] || exit 2
  for district in d04 d10; do
    name="${district}_text_station_5min_$day.txt.gz"
    fetch "clhouse/$district/${day:0:4}/${day:5:2}/text/station_5min/$name" "$name"
  done
done
cp reference.json "$work/"
node survey.mjs "$work" "$work/coverage.geojson"
