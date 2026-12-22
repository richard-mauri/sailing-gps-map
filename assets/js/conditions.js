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
    function add(parent, tag, text) {
      const el = document.createElement(tag);
      el.textContent = text;
      parent.append(el);
      return el;
    }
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

  // leaflet-rotate skips Popup._adjustPan on rotation-enabled maps, even
  // at zero bearing. Fit the card to the visible chart without moving GPS.
  function placement(x, y, width, height, cardWidth, cardHeight) {
    const gap = 12;
    const maxX = Math.max(0, width - cardWidth);
    const maxY = Math.max(0, height - cardHeight);
    const clamp = (v, limit) => Math.max(0, Math.min(v, limit));
    let left = clamp(x - cardWidth / 2, maxX);
    let top = clamp(y - cardHeight / 2, maxY);
    if (y >= cardHeight + gap) top = y - cardHeight - gap;
    else if (y + gap <= maxY) top = y + gap;
    else if (x + gap <= maxX) left = x + gap;
    else if (x >= cardWidth + gap) left = x - cardWidth - gap;
    return {left:clamp(left, maxX), top:clamp(top, maxY)};
  }

  function pointCard(chart, leaflet, host, position, close) {
    const mapNode = chart.getContainer();
    const frame = document.createElement("div");
    frame.className = "conditions-frame";
    const pin = document.createElement("span");
    pin.className = "conditions-point";
    const panel = document.createElement("section");
    panel.className = "conditions-popup";
    panel.setAttribute("aria-label", "Wind & Current");
    const title = document.createElement("h2");
    title.textContent = "Wind & Current";
    const button = document.createElement("button");
    button.type = "button";
    button.textContent = "×";
    button.setAttribute("aria-label", "Close popup");
    button.onclick = close;
    const body = document.createElement("div");
    body.className = "conditions-readings";
    body.setAttribute("aria-live", "polite");
    panel.append(title, button, body);
    frame.append(pin, panel);
    leaflet.DomEvent.disableClickPropagation(panel);
    leaflet.DomEvent.disableScrollPropagation(panel);
    mapNode.append(frame);
    const viewport = host.visualViewport;
    function layout() {
      const bounds = mapNode.getBoundingClientRect();
      // Intersect the visual viewport with the map before applying CSS safe insets.
      if (viewport) {
        frame.style.left = Math.max(0, viewport.offsetLeft - bounds.left) + "px";
        frame.style.top = Math.max(0, viewport.offsetTop - bounds.top) + "px";
        frame.style.right = Math.max(0, bounds.right - viewport.offsetLeft - viewport.width) + "px";
        frame.style.bottom = Math.max(0, bounds.bottom - viewport.offsetTop - viewport.height) + "px";
      }
      const rect = frame.getBoundingClientRect();
      const p = chart.latLngToContainerPoint(position);
      frame.style.visibility = p.x < 0 || p.x > bounds.width || p.y < 0 || p.y > bounds.height ?
        "hidden" : "visible";
      const x = p.x + bounds.left - rect.left;
      const y = p.y + bounds.top - rect.top;
      pin.style.left = x + "px";
      pin.style.top = y + "px";
      const size = panel.getBoundingClientRect();
      const fit = placement(x, y, rect.width, rect.height, size.width, size.height);
      panel.style.left = fit.left + "px";
      panel.style.top = fit.top + "px";
    }
    const escape = e => { if (e.key === "Escape") close(); };
    const events = "move zoom rotate resize";
    chart.on(events, layout);
    chart.on("preclick popupopen", close);
    host.addEventListener("keydown", escape);
    viewport?.addEventListener("resize", layout);
    viewport?.addEventListener("scroll", layout);
    const observer = host.ResizeObserver && new host.ResizeObserver(layout);
    observer?.observe(panel);
    observer?.observe(frame);
    return {
      setContent(node) {
        body.replaceChildren(node);
        body.scrollTop = 0;
        layout();
      },
      remove() {
        observer?.disconnect();
        viewport?.removeEventListener("resize", layout);
        viewport?.removeEventListener("scroll", layout);
        host.removeEventListener("keydown", escape);
        chart.off(events, layout);
        chart.off("preclick popupopen", close);
        frame.remove();
      }
    };
  }

  function install(chart, leaflet, api, host, busy) {
    let pending, active;
    function cancelTap() {
      host.clearTimeout(pending);
      pending = undefined;
    }
    function dismiss() {
      cancelTap();
      if (!active) return;
      const request = active;
      active = null;
      request.popup.remove();
      host.clearTimeout(request.timer);
      request.controller.abort();
    }
    async function select(position) {
      if (busy()) return;
      const point = chart.wrapLatLng(position);
      if (!Number.isFinite(point.lat) || Math.abs(point.lat) > 90 ||
          !Number.isFinite(point.lng) || Math.abs(point.lng) > 180) return;
      dismiss();
      chart.closePopup();
      const popup = pointCard(chart, leaflet, host, position, dismiss);
      const request = {popup, controller:new AbortController()};
      active = request;
      const offline = "Connect to the internet, then tap the map again.";
      const online = host.navigator.onLine !== false;
      popup.setContent(content(online ? "Checking nearby stations…" : offline));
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
          e.target.closest(".conditions-popup,.leaflet-interactive,.leaflet-marker-icon,.leaflet-popup,.leaflet-control,.traffic-lines,.map-control-drawer,.gps-status-panel,button,a,input,dialog")) return;
      // Wait for Leaflet's double-tap zoom before submitting a point.
      pending = host.setTimeout(() => select(event.latlng), 350);
    });
    chart.on("dblclick dragstart zoomstart contextmenu", cancelTap);
    chart.getContainer().addEventListener("pointerdown", cancelTap, {capture:true, passive:true});
    chart.on("baselayerchange", dismiss);
    chart.on("layerremove", e => { if (e.layer instanceof leaflet.GridLayer) dismiss(); });
    host.addEventListener("pagehide", dismiss);
  }

  if (typeof module === "object" && module.exports) module.exports = {readings, install, placement};
  else install(map, L, GpsOnlineWaypoints, window, () => pocketActive || Swal.isVisible() ||
    !!document.querySelector(".waypoint-move-panel,dialog[open]"));
})();
