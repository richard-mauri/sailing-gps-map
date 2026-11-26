/* Interactive XYZ street tiles; no persistent cache or prefetch. */
(function(root) {
  "use strict";
  const KEY = "street-map-online";
  const URL = "https://weather.themauris.org/api/maps/street/{z}/{x}/{y}.png";
  const MAX_ZOOM = 19;
  const TIMEOUT_MS = 12000;
  const ATTRIBUTION = '© <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener noreferrer">OpenStreetMap contributors</a>';

  function create({L, map, network, events, changed, schedule = setTimeout, cancel = clearTimeout}) {
    const pending = new Map();
    const tileState = new Map();
    const StreetLayer = L.TileLayer.extend({
      createTile(coords, done) {
        let timer, tile, settled = false;
        const stop = () => {
          if (settled) return false;
          settled = true;
          cancel(timer);
          pending.delete(tile);
          return true;
        };
        const finish = (error, element) => {
          if (stop()) done(error, element);
        };
        tile = L.TileLayer.prototype.createTile.call(this, coords, finish);
        pending.set(tile, stop);
        timer = schedule(() => {
          if (!stop()) return;
          done(new Error("Street tile timed out"), tile);
          tile.src = L.Util.emptyImageUrl;
        }, TIMEOUT_MS);
        return tile;
      }
    });
    const layer = new StreetLayer(URL, {
      key: KEY, onlineStreetMap: true, minZoom: 0, maxZoom: MAX_ZOOM,
      maxNativeZoom: MAX_ZOOM, tileSize: 256, detectRetina: false,
      updateWhenIdle: true, updateWhenZooming: false, keepBuffer: 1,
      attribution: ATTRIBUTION, referrerPolicy: "strict-origin-when-cross-origin"
    });
    const active = () => map.hasLayer(layer);
    const hasFailures = () => Array.from(tileState.values()).some(v => v === "error" || v === "timeout");
    function status() {
      if (!active()) return "";
      if (network.onLine === false) return "Offline — street tiles may be unavailable";
      const values = Array.from(tileState.values());
      const failures = hasFailures();
      const successes = values.includes("loaded");
      if (failures) {
        const detail = values.includes("timeout") ? " (timeout)" : "";
        return (successes ? "Some street tiles unavailable" : "Street tiles unavailable") + detail;
      }
      if (values.includes("loading")) return "Loading street tiles…";
      if (successes) return "Street tiles loaded";
      return "Waiting for street tiles…";
    }
    layer.on("tileloadstart", e => { tileState.set(e.tile, "loading"); changed(); });
    layer.on("tileload", e => { if (tileState.has(e.tile)) tileState.set(e.tile, "loaded"); changed(); });
    layer.on("tileerror", e => {
      if (tileState.has(e.tile)) tileState.set(e.tile, e.error?.message === "Street tile timed out" ? "timeout" : "error");
      changed();
    });
    layer.on("tileunload tileabort", e => {
      pending.get(e.tile)?.();
      tileState.delete(e.tile);
      changed();
    });
    layer.on("add", changed);
    layer.on("remove", () => {
      for (const stop of pending.values()) stop();
      tileState.clear();
      changed();
    });
    function retry() {
      if (!active() || network.onLine === false) return false;
      layer.redraw();
      changed();
      return true;
    }
    events.addEventListener("offline", changed);
    events.addEventListener("online", () => { if (!retry()) changed(); });
    return {layer, active, status, hasFailures, retry};
  }
  root.GpsStreetMap = Object.freeze({KEY, URL, MAX_ZOOM, TIMEOUT_MS, ATTRIBUTION, create});
})(globalThis);
