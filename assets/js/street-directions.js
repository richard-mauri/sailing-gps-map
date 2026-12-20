// Session-only contract for Street Map. No provider, credentials, GPS or storage here.
(function (root) {
  "use strict";

  function requireValue(ok, code = "invalid-response") {
    if (!ok) throw new Error(code);
  }

  function point(value, code) {
    const {lat, lon} = value || {};
    requireValue(Number.isFinite(lat) && Math.abs(lat) <= 90 &&
      Number.isFinite(lon) && Math.abs(lon) <= 180, code);
    return {lat, lon};
  }

  function place(value) {
    const {name, address = "", position, accessPoint} = value || {};
    requireValue(typeof name === "string" && name.trim() && typeof address === "string");
    const source = value.source;
    requireValue(source === undefined || (typeof source === "string" && source.length <= 64));
    return {...(source ? {source} : {}), name: name.trim(), address: address.trim(), position: point(position),
      accessPoint: accessPoint == null ? null : point(accessPoint)};
  }

  function route(value, departureMs) {
    const {optimization, path, meters, seconds, traffic} = value || {};
    requireValue(optimization === "fastest", "unsupported-optimization");
    requireValue(Array.isArray(path) && path.length >= 2 && path.length <= 100000);
    requireValue(Number.isFinite(meters) && meters >= 0 &&
      Number.isFinite(seconds) && seconds >= 0);
    const arrivalMs = departureMs + Math.round(seconds * 1000);
    requireValue(Number.isSafeInteger(arrivalMs) && Math.abs(arrivalMs) <= 8640000000000000);
    requireValue(["live", "historical", "unavailable"].includes(traffic));
    return {path: Array.from(path, p => point(p)), meters, seconds, arrivalMs, traffic};
  }

  // Use one instance per dialog/session. A new intent supersedes either operation.
  function create(provider) {
    let active;
    function cancel() {
      const previous = active;
      active = null;
      previous?.abort();
    }

    async function run(request, normalize) {
      cancel();
      const current = new AbortController();
      active = current;
      try {
        const response = await request(current.signal);
        requireValue(active === current, "cancelled");
        return normalize(response);
      } catch (error) {
        if (active !== current) throw new DOMException("Cancelled", "AbortError");
        throw error;
      } finally {
        if (active === current) active = null;
      }
    }

    function search(text, bias = null) {
      return run(signal => {
        requireValue(typeof text === "string" && text.trim(), "invalid-query");
        return provider.search({query: text.trim(), bias: bias == null ? null :
          point(bias, "invalid-bias"), limit: 10, signal});
      }, results => {
        requireValue(Array.isArray(results) && results.length <= 10);
        return Array.from(results, place);
      });
    }

    function fastestRoute(origin, selection) {
      const departureMs = Date.now();
      return run(signal => provider.route({
        origin: point(origin, "gps-unavailable"),
        destination: point(selection?.accessPoint ?? selection?.position, "invalid-destination"),
        mode: "car", optimization: "fastest", traffic: "live", departureMs, signal
      }), result => {
        requireValue(result !== null, "no-route");
        return route(result, departureMs);
      });
    }

    return {search, fastestRoute, cancel};
  }

  if (typeof module === "object" && module.exports) module.exports = {create};
  else root.StreetDirections = {create};
})(globalThis);
