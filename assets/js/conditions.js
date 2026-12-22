/* One transient, online reading for a deliberate short chart tap. */
(function () {
  "use strict";

  const points = "N NNE NE ENE E ESE SE SSE S SSW SW WSW W WNW NW NNW".split(" ");
  const valid = n => Number.isFinite(n) && n >= 0;
  const bearing = n => valid(n) && n <= 360 ?
    points[Math.round(n / 22.5) % 16] + " " + Math.round(n) + "°" : "";
  const instant = value => typeof value === "string" && Number.isFinite(Date.parse(value));
  const clock = value => new Date(value).toLocaleTimeString(undefined, {hour:"numeric", minute:"2-digit"});
  const station = data => {
    const name = [data.station_name, data.station_id].find(v => typeof v === "string" && v.trim());
    return [name?.trim().replace(/^\d{7}\s+-\s+(?=\S)/, "").slice(0, 120), valid(data.distance_nm) && data.distance_nm.toFixed(1) + " nm"]
      .filter(Boolean).join(" · ");
  };

  function readings(data, time = clock) {
    const w = data?.observed_wind, c = data?.predicted_current;
    const wind = {label:"Observed wind"}, current = {label:"Predicted current"};
    if (valid(w?.speed_kt) && instant(w.observed_at) && valid(w.age_minutes) && w.age_minutes <= 30) {
      wind.value = w.speed_kt.toFixed(1) + " kt";
      const from = bearing(w.from_deg);
      wind.details = [from && "From " + from, valid(w.gust_kt) && "Gust " + w.gust_kt.toFixed(1) + " kt"];
      wind.site = station(w);
      wind.when = time(w.observed_at) + " · " + w.age_minutes + " min ago";
    }
    if (valid(c?.speed_kt) && instant(c.predicted_at) && ["ebb","flood","slack"].includes(c.phase)) {
      const phase = c.phase[0].toUpperCase() + c.phase.slice(1);
      current.value = phase + " · " + c.speed_kt.toFixed(2) + " kt";
      const toward = c.phase !== "slack" && bearing(c.mean_toward_deg);
      current.details = [toward && "Mean flow toward " + toward];
      current.site = station(c);
      current.when = time(c.predicted_at);
      if (instant(c.next_slack)) {
        current.when += " · Next slack " + time(c.next_slack);
      }
    }
    return [wind, current];
  }

  function content(message, rows) {
    const root = document.createElement("section");
    root.className = "conditions-card";
    root.setAttribute("aria-live", "polite");
    function add(parent, tag, text) {
      const el = document.createElement(tag);
      el.textContent = text;
      parent.append(el);
      return el;
    }
    add(root, "h2", "Wind & Current");
    if (message) add(root, "p", message);
    for (const row of rows || []) {
      const section = add(root, "div", "");
      const header = add(section, "header", row.label);
      add(header, "strong", row.value || "Unavailable");
      if (row.value) {
        const line = row.details.filter(Boolean).join(" · ");
        if (line) add(section, "p", line);
        if (row.site) add(section, "small", row.site.replace(/ (\d+\.\d) nm$/, " $1\u00a0nm"));
        add(section, "small", row.when);
      }
    }
    return root;
  }

  function install(chart, leaflet, api, host, busy) {
    let pending, active;
    function cancelTap() {
      host.clearTimeout(pending);
      pending = undefined;
    }
    function dismiss() {
      cancelTap();
      if (active) active.popup.remove();
    }
    async function select(position) {
      if (busy()) return;
      const point = chart.wrapLatLng(position);
      if (!Number.isFinite(point.lat) || Math.abs(point.lat) > 90 ||
          !Number.isFinite(point.lng) || Math.abs(point.lng) > 180) return;
      dismiss();
      const popup = leaflet.popup({
        className:"conditions-popup", maxWidth:300, minWidth:0,
        autoPanPadding:leaflet.point(16, 24), closeOnClick:true
      }).setLatLng(position);
      const request = {popup, controller:new AbortController()};
      active = request;
      popup.once("remove", () => {
        if (active === request) active = null;
        host.clearTimeout(request.timer);
        request.controller.abort();
      });
      const offline = "Connect to the internet, then tap the map again.";
      const online = host.navigator.onLine !== false;
      popup.setContent(content(online ? "Checking nearby stations…" : offline)).openOn(chart);
      if (!online || active !== request) return;
      const {signal} = request.controller;
      request.timer = host.setTimeout(() => {
        request.controller.abort();
        if (active === request) popup.setContent(content("Request timed out. Tap again to retry."));
      }, 12000);
      try {
        const data = await api.conditions(host.fetch.bind(host), point.lat, point.lng, signal);
        if (active !== request || signal.aborted) return;
        const rows = readings(data);
        popup.setContent(rows.some(row => row.value) ? content(null, rows) :
          content("No recent conditions available here."));
      } catch (error) {
        if (active !== request || signal.aborted) return;
        popup.setContent(content(host.navigator.onLine === false ? offline :
          error.code === "limited" ? "Service busy. Wait a moment and tap again." :
          error.code === "unavailable" ? "No recent conditions available here." :
          "Couldn’t load conditions. Tap again to retry."));
      } finally {
        host.clearTimeout(request.timer);
      }
    }
    chart.on("click", event => {
      cancelTap();
      const e = event.originalEvent;
      if (event.drawerDismissed || !event.latlng || !e?.target?.closest || e.defaultPrevented || e.button > 0 ||
          e.detail > 1 || e.ctrlKey || e.shiftKey || e.altKey || e.metaKey || busy() ||
          e.target.closest(".leaflet-interactive,.leaflet-marker-icon,.leaflet-popup,.leaflet-control,.traffic-lines,.map-control-drawer,.gps-status-panel,button,a,input,dialog")) return;
      // Wait for Leaflet's double-tap zoom before submitting a point.
      pending = host.setTimeout(() => select(event.latlng), 350);
    });
    chart.on("dblclick dragstart zoomstart contextmenu", cancelTap);
    chart.getContainer().addEventListener("pointerdown", cancelTap, {capture:true, passive:true});
    chart.on("baselayerchange", dismiss);
    chart.on("layerremove", e => { if (e.layer instanceof leaflet.GridLayer) dismiss(); });
    host.addEventListener("pagehide", dismiss);
  }

  if (typeof module === "object" && module.exports) module.exports = {readings, install};
  else install(map, L, GpsOnlineWaypoints, window, () => pocketActive || Swal.isVisible() ||
    !!document.querySelector(".waypoint-move-panel,dialog[open]"));
})();
