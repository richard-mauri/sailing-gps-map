#!/bin/bash
# Background launcher for the existing suite login job. No tunnel management.
set -euo pipefail
umask 077
cd "$(dirname "$0")"
export PATH="${PATH:-/usr/bin:/bin}:/usr/sbin:/usr/local/go/bin:/opt/homebrew/bin:/usr/local/bin"
data="$HOME/Library/Application Support/TrafficGo"
log="$HOME/Library/Logs/TrafficGo.log"
mkdir -p "$HOME/Library/Logs"
exec >>"$log" 2>&1
echo "$(date) Checking TrafficGo"
bin="$data/trafficgo"
export TRAFFICGO_PORT=8090
listener() {
  lsof -nP -t -iTCP:8090 -sTCP:LISTEN
}
healthy() {
  curl --noproxy '*' -fsS --max-time 2 http://127.0.0.1:8090/health | grep -Fxq '{"ok":true}'
}
command -v lsof >/dev/null
if pid=$(listener); then
  if [[ "$pid" =~ ^[0-9]+$ ]] && lsof -a -p "$pid" -d txt "$bin" >/dev/null 2>&1 && healthy; then
    echo "TrafficGo already running (PID $pid)"
    exit 0
  fi
  echo "Port 8090 busy or unhealthy. Existing listener left alone."
  exit 1
fi
if [[ ! -s "$data/catalog.json" ]]; then
  echo "Run bash trafficgo/start.sh once to prepare the catalog."
  exit 1
fi
nohup /bin/bash ./start.sh </dev/null &
pid=$!
disown "$pid" || true
for ((i=0; i<60; i++)); do
  if ! kill -0 "$pid" 2>/dev/null; then
    echo "TrafficGo exited during startup"
    exit 1
  fi
  if [[ "$(listener || true)" == "$pid" ]] && healthy; then
    echo "TrafficGo ready (PID $pid)"
    exit 0
  fi
  sleep 1
done
echo "Startup unconfirmed after 60 seconds. Check PID $pid before retrying."
exit 1
