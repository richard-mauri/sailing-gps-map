// Street Map only. All result text is untrusted and rendered as text nodes.
(function () {
  "use strict";
  const panel = document.getElementById("map-control-panel");
  const launch = document.createElement("button");
  launch.className = "street-search-toggle";
  launch.type = "button";
  launch.title = "Search Street Map";
  launch.setAttribute("aria-label", launch.title);
  launch.setAttribute("aria-haspopup", "dialog");
  launch.innerHTML = '<svg width="25" height="25" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><circle cx="10" cy="10" r="7"/><path d="m15 15 6 6"/></svg>';
  panel.insertBefore(launch, panel.querySelector(".gps-instrument-toggle"));

  const dialog = document.createElement("dialog");
  dialog.className = "gps-suite-dialog street-search";
  dialog.setAttribute("aria-labelledby", "street-heading");
  dialog.innerHTML = `
    <header><h2 id="street-heading">Search Street Map</h2>
      <button type="button" class="gps-dialog-button" aria-label="Close search">×</button></header>
    <div class="street-selection" hidden></div>
    <form autocomplete="off">
      <input type="search" maxlength="200" placeholder="Address, place or category"
        aria-label="Address, place or category" enterkeyhint="search" autocapitalize="off"
        spellcheck="false" required>
      <button class="gps-dialog-button" type="submit">Search</button>
    </form>
    <p role="status" aria-live="polite"></p>
    <div class="street-results" aria-label="Search results" role="group"></div>
    <footer>Search sends your text and map center to
      <a href="https://stadiamaps.com/attribution/" target="_blank" rel="noopener noreferrer">Stadia Maps</a>.
      <a href="https://stadiamaps.com/terms-of-service/" target="_blank" rel="noopener noreferrer">Terms</a> · © OpenStreetMap contributors.
      Categories also send the area and category to
      <a href="https://weather.themauris.org/api/poi/attribution" target="_blank" rel="noopener noreferrer">SailingGo</a>.
      <span hidden>Overture Maps · Foursquare · AllThePlaces · DBW</span>
    </footer>`;
  document.body.append(dialog);
  const slot = dialog.querySelector(".street-selection");
  const form = dialog.querySelector("form");
  const input = form.querySelector("input");
  const submit = form.querySelector("button");
  const message = dialog.querySelector("[role=status]");
  const results = dialog.querySelector(".street-results");
  const credits = dialog.querySelector("footer span");
  const card = document.createElement("section");
  card.hidden = true;
  card.className = "gps-suite-dialog leaflet-control street-destination";
  card.setAttribute("aria-label", "Selected destination");
  card.innerHTML = `
    <button class="street-place gps-dialog-button" title="Center destination"><strong></strong><small></small></button>
    <p class="street-summary" role="status" aria-live="polite"></p>
    <div><button class="gps-dialog-button street-route">Fastest Route</button>
    <button class="gps-dialog-button street-change">Change</button>
    <button class="gps-dialog-button street-clear">Clear Destination</button>
    <button class="gps-dialog-button street-dismiss">Dismiss</button></div>`;
  map.getContainer().append(card);
  L.DomEvent.disableClickPropagation(card);
  L.DomEvent.disableScrollPropagation(card);

  const poi = GpsOnlineWaypoints;
  let generation = 0, marker = null, attribution = "", note = "";
  const active = () => !!streetMap?.active();
  async function read(path, signal) {
    const controller = new AbortController();
    const cancel = () => controller.abort();
    if (signal.aborted) throw new DOMException("Cancelled", "AbortError");
    signal.addEventListener("abort", cancel, {once: true});
    const timeout = setTimeout(cancel, 8000);
    try {
      return await poi.getJSON((url, options) => fetch(url, {...options, cache: "no-store"}),
        poi.endpoint(location.origin), path, controller.signal);
    } finally {
      clearTimeout(timeout);
      signal.removeEventListener("abort", cancel);
    }
  }
  const client = StreetDirections.create(StreetSearch.create(StadiaMaps, read, text => { note = text; }));

  const routeButton = card.querySelector(".street-route");
  const summary = card.querySelector(".street-summary");
  const prompt = "Fastest Route sends your location and destination to Stadia Maps.";
  const routeCredit = '<a href="https://stadiamaps.com/attribution/" target="_blank" rel="noopener noreferrer">© Stadia Maps and data sources</a>';
  const routing = StreetDirections.create(StadiaMaps);
  let locationFailed = false;
  map.on("locationerror", () => { locationFailed = true; });
  map.on("locationfound", () => { locationFailed = false; });
  let selection = null, line = null, pending = null;

  function clearRoute() {
    pending = null;
    routing.cancel();
    const previous = line;
    line = null;
    if (previous) {
      controls.attributionCtrl.removeAttribution(routeCredit);
      previous.remove();
    }
    routeButton.textContent = "Fastest Route";
    summary.textContent = prompt;
  }

  function inspect(move) {
    suspendGpsFollow();
    map.streetInspection = true;
    try { move(); } finally { map.streetInspection = false; }
  }

  function showRoute(result, origin) {
    const path = result.path.map(point => [point.lat, point.lon]);
    const miles = result.meters / 1609.344;
    const minutes = Math.max(1, Math.ceil(result.seconds / 60));
    const duration = minutes < 60 ? minutes + " min" :
      Math.floor(minutes / 60) + " hr " + minutes % 60 + " min";
    const eta = new Date(result.arrivalMs).toLocaleTimeString([], {hour:"numeric", minute:"2-digit"});
    const gap = StreetSearch.miles(selection.position, result.path[result.path.length - 1]);
    summary.textContent = miles.toFixed(miles < 10 ? 2 : 1) + " mi · " + duration +
      " · ETA " + eta + " · No live traffic" +
      (gap >= 0.1 ? " · Route ends " + gap.toFixed(1) + " mi from pin" : "");
    routeButton.textContent = "Clear Route";
    line = L.polyline(path, {color:"#1261ea", weight:6, opacity:0.92, interactive:false}).addTo(map);
    controls.attributionCtrl.addAttribution(routeCredit);
    const bounds = line.getBounds().extend([origin.lat, origin.lon]).extend(marker.getLatLng());
    const size = map.getSize();
    const panel = controls.gpsPanelCtrl.getContainer();
    const bottom = Math.min(size.y * 0.25, Math.max(38, panel.offsetHeight + 24));
    inspect(() => map.fitBounds(bounds, {animate:false, maxZoom:17,
      paddingTopLeft:[32, 55], paddingBottomRight:[54, bottom]}));
  }

  routeButton.onclick = async () => {
    if (pending || line) { clearRoute(); return; }
    if (!selection || !active()) return;
    const now = Date.now();
    const age = now - Math.min(gpsLastFixAt, gpsLastFix?.timestamp ?? gpsLastFixAt);
    if (locationFailed || !gpsLocateActive || !gpsLastFix || !Number.isFinite(age) || age < 0 || age > GPS_FIX_STALE_MS) {
      summary.textContent = "Allow location and tap the bullseye. Retry when GPS is live.";
      return;
    }
    if (navigator.onLine === false) {
      summary.textContent = "Offline. Reconnect and try again.";
      return;
    }
    const origin = {lat:gpsLastFix.latlng.lat, lon:gpsLastFix.latlng.lng};
    const current = {};
    pending = current;
    routeButton.textContent = "Cancel";
    summary.textContent = "Finding a driving route…";
    try {
      const result = await routing.fastestRoute(origin, selection);
      if (pending !== current || !active()) return;
      showRoute(result, origin);
      pending = null;
      dismiss();
    } catch (error) {
      if (pending !== current) return;
      clearRoute();
      summary.textContent = /429|limited/.test(error.message) ? "Too many requests. Try again later." :
        /401|403/.test(error.message) ? "Routing access is unavailable on this site." :
        /no-route|HTTP 400|HTTP 442/.test(error.message) ? "No driving route found. Try another destination." :
        "Could not load the route. Check your connection and retry.";
    }
  };

  let searching = false;
  function reset() {
    searching = false;
    generation++;
    client.cancel();
    results.replaceChildren();
    credits.hidden = true;
    submit.disabled = !input.value.trim();
    message.textContent = "Try a place name, a street address or “boat ramp”.";
  }
  // Keep completed results and their click handlers alive for this Street Map session.
  function dismiss() {
    if (pending) clearRoute();
    if (searching) reset();
    card.hidden = true;
    if (dialog.open) dialog.close();
    map.getContainer().focus({preventScroll:true});
  }
  function open() {
    if (!active() || dialog.open) return;
    if (pending) clearRoute();
    slot.hidden = !selection;
    if (selection) {
      // Share the same controls and estimates between the pin and the search dialog.
      slot.append(card);
      card.hidden = false;
      card.querySelector(".street-change").hidden = true;
    }
    input.autofocus = !selection && !input.value;
    dialog.showModal();
    dialog.scrollTop = 0;
    if (input.autofocus) input.focus();
  }
  function clear() {
    const previous = marker;
    marker = null;
    selection = null;
    slot.hidden = true;
    clearRoute();
    card.hidden = true;
    card.querySelector("strong").textContent = "";
    card.querySelector("small").textContent = "";
    if (attribution) controls.attributionCtrl.removeAttribution(attribution);
    attribution = "";
    previous?.remove();
  }
  function centerPin() {
    if (!marker || !active()) return;
    inspect(() => map.setView(marker.getLatLng(), Math.max(16, map.getZoom()), {animate:false}));
  }
  function select(place) {
    if (!active()) return;
    dialog.close();
    clear();
    map.getContainer().append(card);
    card.querySelector(".street-change").hidden = false;
    selection = place;
    const {lat, lon} = place.position;
    marker = L.marker([lat, lon], {
      title: place.name, alt: place.name, zIndexOffset: 1200, autoPanOnFocus: false,
      icon: L.divIcon({className: "street-pin", iconSize: [34, 44], iconAnchor: [17, 43],
        html: '<svg viewBox="0 0 34 44" aria-hidden="true"><path fill="#006a70" stroke="white" stroke-width="2" d="M17 42C14 37 2 26 2 17a15 15 0 1 1 30 0c0 9-12 20-15 25Z"/><circle cx="17" cy="17" r="6" fill="white"/></svg>'})
    }).addTo(map);
    marker.on("click", centerPin);
    card.querySelector("strong").textContent = place.name;
    card.querySelector("small").textContent = place.address && place.address !== place.name ?
      place.address : lat.toFixed(5) + ", " + lon.toFixed(5);
    card.hidden = false;
    attribution = place.source === "SailingGo" ?
      '<a href="https://weather.themauris.org/api/poi/attribution" target="_blank" rel="noopener noreferrer">Overture Maps · Foursquare · AllThePlaces · DBW</a>' :
      routeCredit;
    controls.attributionCtrl.addAttribution(attribution);
    centerPin();
    card.querySelector(".street-place").focus({preventScroll: true});
  }
  function addResult(place, bias, current) {
    const button = document.createElement("button");
    button.type = "button";
    button.className = "gps-dialog-button";
    const title = document.createElement("strong");
    title.textContent = place.name;
    const distance = document.createElement("span");
    const miles = StreetSearch.miles(bias, place.position);
    distance.textContent = miles < 0.1 ? Math.round(miles * 5280) + " ft" :
      miles.toFixed(miles < 10 ? 2 : 1) + " mi";
    const detail = document.createElement("small");
    detail.textContent = [place.address !== place.name && place.address, place.source].filter(Boolean).join(" · ");
    button.append(title, distance, detail);
    button.onclick = () => { if (current === generation && dialog.open) select(place); };
    results.append(button);
  }
  form.onsubmit = async event => {
    event.preventDefault();
    const text = input.value.trim();
    if (!text || !active() || !dialog.open || submit.disabled) return;
    reset();
    if (navigator.onLine === false) {
      message.textContent = "Offline. Reconnect and search again.";
      return;
    }
    const current = generation;
    const point = map.getCenter().wrap();
    const bias = {lat: point.lat, lon: point.lng};
    note = "";
    searching = true;
    submit.disabled = true;
    message.textContent = "Searching…";
    input.blur();
    try {
      const places = await client.search(text, bias);
      if (current !== generation || !dialog.open || !active()) return;
      credits.hidden = !places.some(place => place.source === "SailingGo");
      for (const place of places) addResult(place, bias, current);
      results.scrollTop = 0;
      message.textContent = [places.length ? "Straight-line distance from map center" :
        "No matches. Try another name or location.", note].filter(Boolean).join(" · ");
    } catch (error) {
      if (current !== generation || error.name === "AbortError") return;
      message.textContent = /429|limited/.test(error.message) ? "Too many searches. Wait and try again." :
        /401|403/.test(error.message) ? "Search access is unavailable on this site." :
        "Search unavailable. Check your connection and try again.";
    } finally {
      if (current === generation) { searching = false; submit.disabled = false; }
    }
  };
  input.oninput = reset;
  reset();
  launch.onclick = open;
  card.querySelector(".street-change").onclick = open;
  card.querySelector(".street-clear").onclick = clear;
  card.querySelector(".street-dismiss").onclick = dismiss;
  card.querySelector(".street-place").onclick = () => {
    if (dialog.open) dismiss();
    centerPin();
  };
  dialog.querySelector("header button").onclick = dismiss;
  dialog.oncancel = event => { event.preventDefault(); dismiss(); };
  dialog.onkeydown = event => event.stopPropagation();
  function sync() {
    launch.hidden = !active();
    if (launch.hidden && (marker || dialog.open || input.value)) {
      if (dialog.open) dialog.close();
      input.value = "";
      reset();
      clear();
    }
  }
  map.on("layeradd layerremove baselayerchange", sync);
  sync();
})();
