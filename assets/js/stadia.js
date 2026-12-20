// Stadia browser transport. Search and explicit single-destination routing.
(function (root) {
  "use strict";

  function check(ok) {
    if (!ok) throw new Error("invalid-response");
  }

  // Valhalla returns lat/lon deltas in millionths of a degree.
  function pathFromShape(shape) {
    check(typeof shape === "string");
    let offset = 0, lat = 0, lon = 0;
    const path = [];
    function delta() {
      let n = 0;
      for (let shift = 0; shift <= 25; shift += 5) {
        const digit = shape.charCodeAt(offset++) - 63;
        check(digit >= 0 && digit <= 63);
        n += (digit & 31) * 2 ** shift;
        if (digit < 32) return n % 2 ? -(n + 1) / 2 : n / 2;
      }
      throw new Error("invalid-response");
    }
    while (offset < shape.length) {
      check(path.length < 100000);
      lat += delta();
      lon += delta();
      path.push({lat: lat / 1e6, lon: lon / 1e6});
    }
    return path;
  }

  async function request(path, signal, maxBytes, body) {
    const controller = new AbortController();
    const cancel = () => controller.abort();
    if (signal.aborted) throw new DOMException("Cancelled", "AbortError");
    signal.addEventListener("abort", cancel, {once: true});
    const timer = setTimeout(cancel, 15000);
    try {
      const response = await fetch("https://api.stadiamaps.com/" + path, {
        credentials: "omit", cache: "no-store", redirect: "error",
        referrerPolicy: "strict-origin", signal: controller.signal,
        ...(body ? {method: "POST", headers: {"Content-Type": "application/json"},
          body: JSON.stringify(body)} : {})
      });
      if (!response.ok) {
        await response.body?.cancel();
        throw new Error(response.status === 429 ? "rate-limited" : "HTTP " + response.status);
      }
      check(response.body && /^application\/(geo\+)?json\b/i.test(response.headers.get("content-type")));
      const reader = response.body.getReader();
      const decoder = new TextDecoder("utf-8", {fatal: true});
      let total = 0, text = "";
      for (;;) {
        const {done, value} = await reader.read();
        if (done) break;
        total += value.byteLength;
        if (total > maxBytes) {
          await reader.cancel();
          throw new Error("response-too-large");
        }
        text += decoder.decode(value, {stream: true});
      }
      return JSON.parse(text + decoder.decode());
    } catch (error) {
      if (controller.signal.aborted && !signal.aborted) throw new Error("timeout");
      if (error instanceof SyntaxError) throw new Error("invalid-response");
      throw error;
    } finally {
      clearTimeout(timer);
      signal.removeEventListener("abort", cancel);
    }
  }

  async function search({query, limit, bias, signal}) {
    const params = new URLSearchParams({text: query, size: String(limit)});
    if (bias) {
      params.set("focus.point.lat", bias.lat);
      params.set("focus.point.lon", bias.lon);
    }
    const data = await request("geocoding/v1/search?" + params, signal, 512 * 1024);
    check(Array.isArray(data?.features) && data.features.length <= limit);
    return data.features.map(feature => {
      const {properties, geometry} = feature || {};
      check(properties && geometry?.type === "Point" && Array.isArray(geometry.coordinates));
      const [lon, lat] = geometry.coordinates;
      return {name: properties.name || properties.label, address: properties.label || "",
        position: {lat, lon}};
    });
  }

  async function route({origin, destination, mode, optimization, signal}) {
    check(mode === "car" && optimization === "fastest");
    const data = await request("route/v1", signal, 3 * 1024 * 1024, {
      locations: [origin, destination], costing: "auto",
      costing_options: {auto: {use_distance: 0}}, date_time: {type: 0},
      directions_type: "none", units: "km", shape_format: "polyline6"
    });
    const trip = data?.trip;
    check(trip?.status === 0 && trip.units === "kilometers" &&
      Array.isArray(trip.legs) && trip.legs.length === 1 && Number.isFinite(trip.summary?.length));
    return {path: pathFromShape(trip.legs[0]?.shape), meters: trip.summary.length * 1000,
      seconds: trip.summary.time, optimization, traffic: "unavailable"};
  }

  if (typeof module === "object" && module.exports) module.exports = {search, route};
  else root.StadiaMaps = {search, route};
})(globalThis);
