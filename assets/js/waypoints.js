/* Offline waypoint records, separate from tracks and map storage. */
(function (root, factory) {
  const api = factory();
  if (typeof module === "object" && module.exports) module.exports = api;
  else root.GpsWaypoints = api;
})(globalThis, function () {
  "use strict";
  const KEY = "gpsWaypoints";
  const LIMIT = 500;
  const MAX_BYTES = 2000000;
  const NS = "http://www.topografix.com/GPX/1/1";
  const EXT = "urn:sailing-gps-map:waypoints:1";
  const categories = Object.freeze({
    anchorage: {label: "Anchorage", symbol: "Anchor", icon: "⚓", color: "#075985"},
    fishing: {label: "Fishing spot", symbol: "Fishing Hot Spot", icon: "🐟", color: "#166534"},
    hazard: {label: "Hazard", symbol: "Danger Area", icon: "!", color: "#b91c1c"},
    marina: {label: "Marina", symbol: "Marina", icon: "M", color: "#6d28d9"},
    general: {label: "General waypoint", symbol: "Waypoint", icon: "◆", color: "#374151"}
  });
  const owns = (obj, key) => Object.prototype.hasOwnProperty.call(obj, key);
  const validText = (s, max, required = false) => typeof s === "string" &&
    s.length <= max && (!required || !!s.trim()) &&
    !/[\u0000-\u0008\u000b\u000c\u000e-\u001f\ufffe\uffff]|[\ud800-\udbff](?![\udc00-\udfff])|(?<![\ud800-\udbff])[\udc00-\udfff]/u.test(s);
  const coordinate = (lat, lon) => Number.isFinite(lat) && Math.abs(lat) <= 90 &&
    Number.isFinite(lon) && Math.abs(lon) <= 180;
  const validId = id => typeof id === "string" && /^[a-zA-Z0-9_-]{1,80}$/.test(id);
  const validTime = time => typeof time === "string" &&
    /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,3})?Z$/.test(time) &&
    Number.isFinite(Date.parse(time)) && new Date(time).toISOString().replace(/\.000Z$/, "Z") ===
      time.replace(/(?:\.0{1,3})?Z$/, "Z").replace(/\.(\d{1,2})Z$/, (_, n) => "." + n.padEnd(3, "0") + "Z");
  function valid(w) {
    return !!w && validId(w.id) && coordinate(w.lat, w.lon) &&
      validText(w.name, 80, true) && owns(categories, w.category) &&
      validText(w.symbol, 80, true) && validText(w.notes, 1000) && validTime(w.created);
  }
  function validCollection(list) {
    return Array.isArray(list) && list.length <= LIMIT && list.every(valid) &&
      new Set(list.map(w => w.id)).size === list.length;
  }
  function read(storage) {
    try {
      const raw = storage.getItem(KEY);
      if (raw === null) return {ok: true, records: []};
      if (raw.length > MAX_BYTES) throw Error("size");
      const value = JSON.parse(raw);
      if (value.version !== 1 || !validCollection(value.records)) throw Error("format");
      return {ok: true, records: value.records};
    } catch (_) {
      return {ok: false, error: "Waypoint storage unreadable; existing data preserved", records: []};
    }
  }
  function write(storage, before, records) {
    if (!before.ok || !validCollection(records)) return {ok: false, error: "Invalid or full waypoint collection; nothing changed"};
    const current = read(storage);
    if (!current.ok || JSON.stringify(current.records) !== JSON.stringify(before.records)) {
      return {ok: false, error: "Waypoint collection changed or is unreadable; reopen and retry"};
    }
    try {
      const raw = JSON.stringify({version: 1, records});
      if (raw.length > MAX_BYTES) throw Error("size");
      storage.setItem(KEY, raw);
      return {ok: true, records};
    } catch (_) {
      return {ok: false, error: "Waypoint storage full or blocked; nothing changed"};
    }
  }
  function newId() {
    if (typeof globalThis.crypto.randomUUID === "function") return globalThis.crypto.randomUUID();
    const bytes = globalThis.crypto.getRandomValues(new Uint8Array(16));
    return Array.from(bytes, b => b.toString(16).padStart(2, "0")).join("");
  }
  function create(fields, id = newId(), created = new Date().toISOString()) {
    const w = {id, lat: fields.lat, lon: fields.lon, name: fields.name,
      category: fields.category, symbol: fields.symbol || categories[fields.category]?.symbol,
      notes: fields.notes || "", created};
    return valid(w) ? w : null;
  }
  function save(storage, before, record, editing = false) {
    if (!valid(record)) return {ok: false, error: "Invalid waypoint"};
    const exists = before.records.some(w => w.id === record.id);
    if (exists !== editing) return {ok: false, error: "Waypoint identity conflict; nothing changed"};
    return write(storage, before, editing ? before.records.map(w => w.id === record.id ? record : w) :
      [...before.records, record]);
  }
  function remove(storage, before, id) {
    if (!before.records.some(w => w.id === id)) return {ok: false, error: "Waypoint not found"};
    return write(storage, before, before.records.filter(w => w.id !== id));
  }
  function duplicateKey(w) {
    return JSON.stringify([w.name.trim().normalize("NFC").toLowerCase(), w.lat.toFixed(6), w.lon.toFixed(6)]);
  }
  function merge(storage, before, incoming, rejected = 0) {
    if (!before.ok || !Array.isArray(incoming) || incoming.length > LIMIT) return {ok: false, error: "Invalid import or unavailable storage", imported: 0, skipped: 0, rejected};
    const records = [...before.records], ids = new Set(records.map(w => w.id)), keys = new Set(records.map(duplicateKey));
    let skipped = 0, imported = 0;
    for (const w of incoming) {
      if (!valid(w)) { rejected++; continue; }
      const key = duplicateKey(w);
      if (ids.has(w.id) || keys.has(key)) { skipped++; continue; }
      if (records.length >= LIMIT) { rejected++; continue; }
      records.push(w); ids.add(w.id); keys.add(key); imported++;
    }
    if (imported) {
      const result = write(storage, before, records);
      if (!result.ok) return {...result, imported: 0, skipped, rejected: rejected + imported};
    }
    return {ok: true, imported, skipped, rejected, records};
  }
  function xmlText(s) {
    return s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;").replace(/'/g, "&apos;").replace(/\r/g, "&#13;");
  }
  // GPX latitude/longitude use XML Schema decimal, never exponent notation.
  function decimal(n) {
    const s = String(n);
    if (!/[eE]/.test(s)) return s;
    const [mantissa, exponent] = s.toLowerCase().split("e");
    const negative = mantissa.startsWith("-");
    const unsigned = negative ? mantissa.slice(1) : mantissa;
    const [whole, fraction = ""] = unsigned.split(".");
    const digits = whole + fraction;
    const position = whole.length + Number(exponent);
    const value = position <= 0 ? "0." + "0".repeat(-position) + digits :
      position >= digits.length ? digits + "0".repeat(position - digits.length) :
      digits.slice(0, position) + "." + digits.slice(position);
    return (negative ? "-" : "") + value;
  }
  function toGpx(records) {
    if (!validCollection(records) || !records.length) return null;
    const lines = ['<?xml version="1.0" encoding="UTF-8"?>',
      '<gpx xmlns="' + NS + '" xmlns:sgm="' + EXT + '" version="1.1" creator="Sailing GPS Map">'];
    for (const w of records) {
      lines.push('  <wpt lat="' + decimal(w.lat) + '" lon="' + decimal(w.lon) + '">',
        '    <time>' + w.created + '</time>', '    <name>' + xmlText(w.name) + '</name>',
        '    <desc>' + xmlText(w.notes) + '</desc>', '    <sym>' + xmlText(w.symbol) + '</sym>',
        '    <type>' + xmlText(categories[w.category].label) + '</type>',
        '    <extensions><sgm:id>' + w.id + '</sgm:id></extensions>', '  </wpt>');
    }
    return lines.concat('</gpx>', '').join("\n");
  }
  function parseGpx(xml, Parser = globalThis.DOMParser, now = new Date().toISOString(), idFactory = newId) {
    if (typeof xml !== "string" || !xml.trim() || xml.length > MAX_BYTES ||
        new TextEncoder().encode(xml).length > MAX_BYTES || /<!DOCTYPE|<!ENTITY/i.test(xml) || !Parser) {
      return {error: "Invalid or oversized GPX file"};
    }
    let doc;
    try { doc = new Parser().parseFromString(xml, "application/xml"); }
    catch (_) { return {error: "Invalid GPX XML"}; }
    const root = doc.documentElement;
    if (!root || root.localName !== "gpx" || ![NS, null, ""].includes(root.namespaceURI) ||
        doc.getElementsByTagNameNS("*", "parsererror").length) return {error: "Invalid GPX 1.1 XML"};
    const children = (el, name, ns = root.namespaceURI) =>
      Array.from(el.children).filter(n => n.localName === name && n.namespaceURI === ns);
    const text = (el, name) => children(el, name)[0]?.textContent;
    const nodes = children(root, "wpt");
    if (!nodes.length || nodes.length > LIMIT) return {error: "GPX must contain 1–500 waypoint elements"};
    const records = [];
    let rejected = 0;
    const number = v => typeof v === "string" && /^[+-]?(?:\d+(?:\.\d*)?|\.\d+)$/.test(v.trim()) ? Number(v) : NaN;
    for (const node of nodes) {
      const lat = number(node.getAttribute("lat")), lon = number(node.getAttribute("lon"));
      const type = (text(node, "type") || "").trim().toLowerCase();
      const sym = text(node, "sym")?.trim();
      const category = Object.keys(categories).find(k => type === k || type === categories[k].label.toLowerCase()) ||
        Object.keys(categories).find(k => sym?.toLowerCase() === categories[k].symbol.toLowerCase()) || "general";
      const time = text(node, "time")?.trim();
      let created = now;
      if (time) {
        if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:\d{2})$/.test(time) || !Number.isFinite(Date.parse(time))) { rejected++; continue; }
        created = new Date(time).toISOString();
      }
      const ext = children(node, "extensions")[0];
      const importedId = ext && children(ext, "id", EXT)[0]?.textContent;
      const name = text(node, "name")?.trim() || "Imported waypoint";
      const w = create({lat, lon, category, name, symbol: sym || categories[category].symbol,
        notes: text(node, "desc") ?? text(node, "cmt") ?? ""}, validId(importedId) ? importedId : idFactory(), created);
      if (w) records.push(w); else rejected++;
    }
    return {records, rejected};
  }
  // Preserve legacy all/none/single-category filters. A JSON array supports
  // multiple categories only when needed by automatic visibility.
  const FILTER_KEY = "gpsWaypointFilter", AUTO_SHOW_KEY = "gpsWaypointAutoShow";
  function readFilter(storage) {
    try {
      const raw = storage.getItem(FILTER_KEY);
      if (raw === "all" || raw === "none" || owns(categories, raw)) return raw;
      const list = JSON.parse(raw);
      if (Array.isArray(list) && list.every(k => owns(categories, k))) return normalizeFilter(list);
    } catch (_) {}
    return "all";
  }
  function normalizeFilter(list) {
    const keys = Object.keys(categories).filter(k => list.includes(k));
    return keys.length === 0 ? "none" : keys.length === Object.keys(categories).length ? "all" :
      keys.length === 1 ? keys[0] : JSON.stringify(keys);
  }
  function visibleCategories(filter) {
    if (filter === "all") return Object.keys(categories);
    if (filter === "none") return [];
    if (owns(categories, filter)) return [filter];
    try { const keys = JSON.parse(filter); return Array.isArray(keys) ? keys.filter(k => owns(categories,k)) : []; }
    catch (_) { return []; }
  }
  function autoShowEnabled(storage) {
    try { return storage.getItem(AUTO_SHOW_KEY) !== "false"; } catch (_) { return true; }
  }
  function saveAutoShow(storage, enabled) {
    try { storage.setItem(AUTO_SHOW_KEY, String(!!enabled)); return true; } catch (_) { return false; }
  }
  function revealNewCategory(storage, category) {
    const filter = readFilter(storage);
    if (!autoShowEnabled(storage) || !owns(categories, category) || visibleCategories(filter).includes(category)) return {ok:true, filter};
    const next = normalizeFilter([...visibleCategories(filter),category]);
    try { storage.setItem(FILTER_KEY,next); return {ok:true,filter:next}; }
    catch (_) { return {ok:false,filter}; }
  }
  function currentPosition(active, fix, received, now, maxAge) {
    const p = fix?.latlng;
    return active && received > 0 && now >= received && now - received <= maxAge &&
      coordinate(p?.lat, p?.lng) ? {lat: p.lat, lon: p.lng} : null;
  }
  return {KEY, LIMIT, MAX_BYTES, categories, valid, read, write, create, save, remove, merge,
    duplicateKey, toGpx, parseGpx, currentPosition, coordinate, FILTER_KEY, AUTO_SHOW_KEY, readFilter, visibleCategories, autoShowEnabled, saveAutoShow, revealNewCategory};
});
