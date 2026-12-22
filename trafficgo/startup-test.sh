#!/bin/bash
# No login services, tunnel, real listeners or network needed.
set -euo pipefail
cd "$(dirname "$0")"
sandbox=$(mktemp -d)
trap 'if [[ -f "$sandbox/pid" ]]; then kill "$(cat "$sandbox/pid")" 2>/dev/null || true; fi; rm -rf "$sandbox"' EXIT
export HOME="$sandbox/User With Spaces" PATH="$sandbox:$PATH" sandbox
repo="$HOME/projects/sailing-gps-map"
startup="$HOME/projects/startall.sh"
data="$HOME/Library/Application Support/TrafficGo"
log="$HOME/Library/Logs/TrafficGo.log"
mkdir -p "$repo/trafficgo" "$data"
cp trafficgo.sh install-startup.sh "$repo/trafficgo/"
cd "$repo"
printf '#!/bin/bash\n./scrapergo.sh\necho done\n' > "$startup"
chmod 750 "$startup"
cp "$startup" "$sandbox/original"
install_hook() { /bin/bash trafficgo/install-startup.sh "$@"; }
install_hook
install_hook
[[ $(grep -c trafficgo.sh "$startup") == 1 && -x "$startup" ]]
cmp "$sandbox/original" "$startup".backup.*
install_hook --remove
cmp "$startup" "$sandbox/original"
install_hook --remove
printf '#!/bin/bash\n\t./scrapergo.sh  # service\necho done\n' > "$startup"
cp "$startup" "$sandbox/original"
install_hook
sed -n '3p' "$startup" | grep -Fq 'trafficgo/trafficgo.sh'
install_hook --remove
cmp "$startup" "$sandbox/original"
printf '#!/bin/bash\nexit 2\n' > "$sandbox/awk"
chmod +x "$sandbox/awk"
if install_hook > "$sandbox/error" 2>&1; then exit 1; fi
grep -Fq 'awk status 2' "$sandbox/error"
cmp "$startup" "$sandbox/original"
rm "$sandbox/awk"
for invalid in 'echo hello' './scrapergo.sh extra' '# ./scrapergo.sh' './scrapergo.sh#suffix' $'./scrapergo.sh\n./scrapergo.sh' $'./scrapergo.sh\nbash trafficgo.sh'; do
  printf '%s\n' "$invalid" > "$startup"
  if install_hook; then exit 1; fi
  [[ $(cat "$startup") == "$invalid" ]]
done
cat > "$sandbox/lsof" <<'MOCK'
#!/bin/bash
[[ -s "$sandbox/pid" ]] || exit 1
if [[ $1 == -a ]]; then [[ ! -f "$sandbox/foreign" ]]; else cat "$sandbox/pid"; fi
MOCK
cat > "$sandbox/curl" <<'MOCK'
#!/bin/bash
[[ ! -f "$sandbox/offline" ]] || exit 1
echo '{"ok":true}'
MOCK
chmod +x "$sandbox/lsof" "$sandbox/curl"
cat > trafficgo/start.sh <<'MOCK'
set -eu
[[ "$TRAFFICGO_PORT" == 8090 ]]
echo started >> "$sandbox/count"
echo "test launch" >&2
echo $$ > "$sandbox/pid"
exec sleep 90
MOCK
run_service() { /bin/bash trafficgo/trafficgo.sh; }
if run_service; then exit 1; fi
echo preserved > "$data/catalog.json"
run_service
run_service
kill -0 "$(cat "$sandbox/pid")"
touch "$sandbox/foreign"
if run_service; then exit 1; fi
rm "$sandbox/foreign"
touch "$sandbox/offline"
if run_service; then exit 1; fi
kill -0 "$(cat "$sandbox/pid")"
[[ $(cat "$sandbox/count") == started && $(cat "$data/catalog.json") == preserved ]]
grep -q 'test launch' "$log"
grep -q 'already running' "$log"
grep -q 'busy or unhealthy' "$log"
echo "TrafficGo startup checks passed"
