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
    <form autocomplete="off">
      <input type="search" maxlength="200" placeholder="Address, place or category"
        aria-label="Address, place or category" enterkeyhint="search" autocapitalize="off"
        spellcheck="false" required autofocus>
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
    <div><button class="gps-dialog-button" disabled title="Routing is unavailable in this preview">Fastest Route</button>
    <button class="gps-dialog-button street-change">Change</button>
    <button class="gps-dialog-button street-clear">Dismiss</button></div>`;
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

  function reset() {
    generation++;
    client.cancel();
    results.replaceChildren();
    credits.hidden = true;
    submit.disabled = !input.value.trim();
    message.textContent = "Try a place name, a street address or “boat ramp”.";
  }
  function close() {
    reset();
    input.value = "";
    if (dialog.open) dialog.close();
  }
  function open() {
    if (!active() || dialog.open) return;
    reset();
    dialog.showModal();
    input.focus();
  }
  function clear() {
    const previous = marker;
    marker = null;
    card.hidden = true;
    card.querySelector("strong").textContent = "";
    card.querySelector("small").textContent = "";
    if (attribution) controls.attributionCtrl.removeAttribution(attribution);
    attribution = "";
    previous?.remove();
  }
  function centerPin() {
    if (!marker || !active()) return;
    suspendGpsFollow();
    // Leaflet fires view events synchronously for this non-animated inspection.
    map.streetInspection = true;
    try {
      map.setView(marker.getLatLng(), Math.max(16, map.getZoom()), {animate: false});
    } finally {
      map.streetInspection = false;
    }
  }
  function select(place) {
    if (!active()) return;
    close();
    clear();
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
      '<a href="https://stadiamaps.com/attribution/" target="_blank" rel="noopener noreferrer">© Stadia Maps and data sources</a>';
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
      if (current === generation) submit.disabled = false;
    }
  };
  input.oninput = reset;
  launch.onclick = open;
  card.querySelector(".street-change").onclick = open;
  card.querySelector(".street-clear").onclick = clear;
  card.querySelector(".street-place").onclick = centerPin;
  dialog.querySelector("header button").onclick = close;
  dialog.oncancel = event => { event.preventDefault(); close(); };
  dialog.onkeydown = event => event.stopPropagation();
  function sync() {
    launch.hidden = !active();
    if (launch.hidden && (marker || dialog.open)) { close(); clear(); }
  }
  map.on("layeradd layerremove baselayerchange", sync);
  sync();
})();
