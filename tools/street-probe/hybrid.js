// Keep category lookup independent of the Browse online waypoints controller.
(function (root, factory) {
  if (typeof module === "object" && module.exports) {
    module.exports = factory(require("../../assets/js/online-waypoints.js"),
      require("../../assets/js/waypoints.js"));
  } else root.StreetSearch = factory(root.GpsOnlineWaypoints, root.GpsWaypoints);
})(globalThis, function (poi, waypoints) {
  "use strict";
  const center = Object.freeze({lat: 37.993, lon: -121.81});
  const radius = 10;
  const earthMiles = 3958.76;
  const rad = Math.PI / 180;
  const normalize = text => text.normalize("NFKC").toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, " ").trim();
  const aliases = new Map();
  for (const key of poi.KEYS) {
    for (const term of [key, waypoints.categories[key].label]) {
      aliases.set(normalize(term), key);
    }
  }
  for (const [key, terms] of Object.entries({
    boat_ramp: ["boat ramps", "boat launch", "boat launches", "launch ramp"],
    marina: ["marinas"], marine_fuel: ["fuel dock"], pumpout: ["pump out"],
    coffee: ["cafe", "coffee shops"], grocery: ["groceries", "supermarket"],
    restaurant: ["restaurants"], fuel: ["gas", "gas stations"],
    ev_charging: ["ev charger", "ev chargers"], lodging: ["hotel", "hotels"],
    parking: ["parking lot"]
  })) {
    for (const term of terms) aliases.set(term, key);
  }
  // Only match a whole category. A named place or explicit locality keeps its bias soft.
  function category(text) { return aliases.get(normalize(text)); }

  function miles(a, b) {
    const h = Math.sin((b.lat - a.lat) * rad / 2) ** 2 +
      Math.cos(a.lat * rad) * Math.cos(b.lat * rad) * Math.sin((b.lon - a.lon) * rad / 2) ** 2;
    return 2 * earthMiles * Math.asin(Math.sqrt(Math.min(1, h)));
  }

  function area(bias, key) {
    const angle = radius / earthMiles;
    const dy = angle / rad;
    const dx = Math.asin(Math.sin(angle) / Math.cos(bias.lat * rad)) / rad;
    return poi.query({west: bias.lon - dx, east: bias.lon + dx,
      south: bias.lat - dy, north: bias.lat + dy}, [key]);
  }

  async function nearby(read, bias, key, signal) {
    const q = area(bias, key);
    if (!q) throw new Error("outside supported bounds");
    const status = await read("status", signal);
    const meta = poi.metadata(status, await read("categories", signal));
    if (!meta.available || !meta.keys.includes(key)) throw new Error("category unavailable");
    const data = poi.result(await read("bbox?" + q.query, signal), meta, q, waypoints);
    if (data.unavailable.includes(key)) throw new Error("category unavailable");
    return {truncated: data.truncated, places: data.records.map(w => ({
      name: w.name, address: waypoints.categories[key].label,
      position: {lat: w.lat, lon: w.lon}, source: "SailingGo"
    }))};
  }

  function combine(bias, local, matches, limit) {
    const rows = [];
    for (const group of [local, matches]) {
      const sorted = group.map(place => ({place, distance: miles(bias, place.position)}))
        .filter(row => row.distance <= radius).sort((a, b) => a.distance - b.distance);
      for (const {place} of sorted) {
        const name = normalize(place.name);
        if (rows.some(p => normalize(p.name) === name &&
            miles(p.position, place.position) * 1609.344 <= 50)) continue;
        rows.push(place);
        if (rows.length === limit) return rows;
      }
    }
    return rows;
  }

  function create(stadia, read, report) {
    async function search(request) {
      const {bias, query, limit, signal} = request;
      const key = category(query);
      const textSearch = async () => (await stadia.search(request)).map(place => {
        if (typeof place.name !== "string" || !place.name.trim() ||
            typeof place.address !== "string" ||
            !waypoints.coordinate(place.position?.lat, place.position?.lon)) {
          throw new Error("invalid result");
        }
        return {...place, source: "Stadia"};
      });
      if (!key || !bias) {
        report("");
        return textSearch();
      }
      const [local, matches] = await Promise.allSettled([
        nearby(read, bias, key, signal), textSearch()
      ]);
      if (signal.aborted) throw new DOMException("Cancelled", "AbortError");
      const notes = ["Within " + radius + " mi • category matches before text matches"];
      for (const [response, label] of [[local, "SailingGo"], [matches, "Stadia"]]) {
        if (response.status === "rejected") notes.push(label + " unavailable (" + response.reason.message + ")");
      }
      if (local.status === "rejected" && matches.status === "rejected") throw new Error(notes.slice(1).join(" • "));
      if (local.value?.truncated) notes.push("Partial category results");
      report(notes.join(" • "));
      return combine(bias, local.value?.places || [], matches.value || [], limit);
    }
    return {search, route: stadia.route};
  }
  return {center, radius, category, miles, area, nearby, combine, create};
});
