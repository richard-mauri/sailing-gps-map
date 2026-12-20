"use strict";
if (location.hostname === "127.0.0.1" && location.protocol === "http:") {
  const center = {lat: 37.993, lon: -121.81};
  let note = "";
  function read(path, signal) {
    return GpsOnlineWaypoints.getJSON((url, init) => fetch(url, {
      ...init, cache: "no-store", headers: {"X-Street-Probe": "1"}
    }), location.origin, path, signal);
  }
  const client = StreetDirections.create(StreetSearch.create(StadiaMaps, read, text => { note = text; }));
  const form = document.querySelector("fieldset");
  const list = document.querySelector("ol");
  const status = document.querySelector("[role=status]");
  const select = document.querySelector("select");
  function reset() {
    list.replaceChildren();
    status.textContent = "Ready";
  }
  async function run(action) {
    form.disabled = true;
    status.textContent = "Requesting…";
    try {
      status.textContent = await action();
    } catch (error) {
      status.textContent = "Request failed • " + error.message;
    } finally {
      form.disabled = false;
    }
  }
  function showRoute(place) {
    return run(async () => {
      const result = await client.fastestRoute(center, place);
      const miles = (result.meters / 1609.344).toFixed(2);
      const minutes = Math.round(result.seconds / 60);
      const eta = new Date(result.arrivalMs).toLocaleTimeString();
      const end = result.path.at(-1);
      const gap = Math.round(Math.hypot((end.lat - place.position.lat) * 111000,
        (end.lon - place.position.lon) * 111000 * Math.cos(end.lat * Math.PI / 180)));
      return place.name + " • " + miles + " mi • " + minutes + " min • ETA " + eta +
        " • " + result.path.length + " route points • end about " + gap +
        " m from pin • no live traffic";
    });
  }
  select.onchange = reset;
  document.querySelector("button").onclick = () => run(async () => {
    list.replaceChildren();
    const places = await client.search(select.value, center);
    for (const place of places) {
      const item = document.createElement("li");
      const button = document.createElement("button");
      button.textContent = "Test route";
      button.onclick = () => showRoute(place);
      const distance = StreetSearch.miles(center, place.position).toFixed(2);
      const label = place.source === "SailingGo" ? place.name + " · " + place.address :
        (place.address || place.name);
      item.append(label + " · " + distance + " mi · " + place.source + " ", button);
      list.append(item);
    }
    return [places.length + " shown • straight-line miles from the Antioch test point", note]
      .filter(Boolean).join(" • ");
  });
  reset();
  form.disabled = false;
}
