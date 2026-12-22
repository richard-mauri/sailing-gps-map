#!/bin/bash
# Edit only the suite's existing startup file, never run the other launchers.
set -euo pipefail
umask 077
target="$HOME/projects/startall.sh"
launcher="$HOME/projects/sailing-gps-map/trafficgo/trafficgo.sh"
fail() { echo "$*" >&2; exit 1; }
[[ $# == 0 || ( $# == 1 && $1 == --remove ) ]] || fail "Usage: bash trafficgo/install-startup.sh [--remove]"
[[ -f "$target" && ! -L "$target" && -O "$target" ]] || fail "Expected an owned regular file at $target"
hook='if [ -f "$HOME/projects/sailing-gps-map/trafficgo/trafficgo.sh" ]; then /bin/bash "$HOME/projects/sailing-gps-map/trafficgo/trafficgo.sh" || echo "Check ~/Library/Logs/TrafficGo.log" >&2; fi'
if [[ $# == 0 ]]; then
  [[ "$launcher" -ef "$(dirname "$0")/trafficgo.sh" ]] || fail "Run from the sailing-gps-map checkout under ~/projects"
  bash -n "$launcher"
fi
bash -n "$target"
tmp=$(mktemp "$target.tmp.XXXXXXXX")
trap 'rm -f "$tmp"' EXIT
cp -p "$target" "$tmp"
# Keep the exact original for rollback, including permissions.
backup=$(mktemp "$target.backup.XXXXXXXX")
cp -p "$target" "$backup"
HOOK="$hook" awk -v mode="${1:-install}" '
  BEGIN { hook=ENVIRON["HOOK"] }
  $0==hook { managed++; if (mode=="--remove") next }
  $0!=hook && index($0,"trafficgo.sh") { conflict=1 }
  { print }
  # Match a literal command field. A slash inside a bracket expression
  # terminates the regex on macOS awk.
  $1=="./scrapergo.sh" && (NF==1 || substr($2,1,1)=="#") {
    anchors++
    if (mode=="install") print hook
  }
  END {
    if (conflict || managed>1) exit 20
    if ((mode=="install" && managed==1) || (mode=="--remove" && !managed)) exit 21
    if (mode=="install" && anchors!=1) exit 20
  }
' "$backup" > "$tmp" || {
  code=$?
  rm -f "$backup"
  if [[ $code == 21 ]]; then echo "Startup already configured as requested."; exit 0; fi
  if [[ $code != 20 ]]; then fail "Could not process startall.sh (awk status $code). No change."; fi
  fail "Unexpected startall.sh layout or existing TrafficGo entry. No change."
}
bash -n "$tmp"
cmp -s "$target" "$backup" || fail "startall.sh changed during install. No change."
mv "$tmp" "$target"
echo "Updated $target. Backup at $backup"
