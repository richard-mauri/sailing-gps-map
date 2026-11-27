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
  const categories = Object.freeze({
    anchorage: {label: "Anchorage", icon: "⚓", color: "#075985"},
    fishing: {label: "Fishing spot", icon: "🐟", color: "#166534"},
    hazard: {label: "Hazard", icon: "!", color: "#b91c1c"},
    marina: {label: "Marina", icon: "M", color: "#6d28d9"},
    general: {label: "General waypoint", icon: "◆", color: "#374151"},
    boat_ramp: {label: "Boat ramp", icon: "🚤", color: "#0891b2"},
    marine_fuel: {label: "Marine fuel", icon: "⛽", color: "#0369a1"},
    pumpout: {label: "Pumpout", icon: "🚰", color: "#0d9488"},
    restaurant: {label: "Restaurant", icon: "🍴", color: "#9333ea"},
    coffee: {label: "Coffee shop", icon: "☕", color: "#92400e"},
    grocery: {label: "Grocery store", icon: "🛒", color: "#15803d"},
    fuel: {label: "Gas station", icon: "⛽", color: "#c2410c"},
    ev_charging: {label: "EV charging", icon: "🔌", color: "#166534"},
    parking: {label: "Parking", icon: "🅿️", color: "#475569"},
    lodging: {label: "Lodging", icon: "🏨", color: "#4f46e5"}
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
      validText(w.name, 80, true) && typeof w.category === "string" && owns(categories, w.category) &&
      validText(w.notes, 1000) && validTime(w.created);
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
      category: fields.category,
      notes: fields.notes || "", created};
    return valid(w) ? w : null;
  }
  function save(storage, before, record, editing = false) {
    if (!valid(record)) return {ok: false, error: "Invalid waypoint"};
    const existing = before.records.find(w => w.id === record.id);
    if (!!existing !== editing) return {ok: false, error: "Waypoint identity conflict; nothing changed"};
    if (existing && existing.name !== record.name) return {ok:false,error:"Waypoint names cannot be changed"};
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
    if (!before.ok || !Array.isArray(incoming) || incoming.length > LIMIT) return {ok: false, error: "Invalid record or unavailable storage", imported: 0, skipped: 0, rejected};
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
  const fields = ["id","lat","lon","name","category","notes","created"];
  const exactKeys = (value, keys) => !!value && typeof value === "object" && !Array.isArray(value) &&
    Object.keys(value).length === keys.length && keys.every(k => owns(value,k));
  function toJson(record) {
    if (!valid(record)) return null;
    const waypoint = Object.fromEntries(fields.map(k => [k,record[k]]));
    return JSON.stringify({format:"waypoint",version:1,waypoint});
  }
  // Future SailingGo importer boundary only; personal saved JSON remains strict.
  // The provider's category key is authoritative, not its display metadata.
  function fromProviderWaypoint(waypoint, providerCategory) {
    if (!exactKeys(waypoint, fields) || typeof providerCategory !== "string" ||
        !/^[a-z][a-z0-9_]{0,63}$/.test(providerCategory) ||
        !validText(waypoint.notes, 1000) ||
        typeof waypoint.category !== "string" ||
        !/^[a-z][a-z0-9_]{0,63}$/.test(waypoint.category)) return null;
    const known = owns(categories, providerCategory);
    const category = known ? providerCategory : "general";
    const suffix = "Provider category: " + providerCategory;
    const appended = waypoint.notes ? waypoint.notes + "\n" + suffix : suffix;
    const notes = !known && validText(appended, 1000) ? appended : waypoint.notes;
    const result = {...waypoint, category, notes};
    return valid(result) ? result : null;
  }
  function parseJson(text) {
    if (typeof text !== "string" || new TextEncoder().encode(text).byteLength > 65536)
      throw Error("Invalid or oversized waypoint");
    const data = JSON.parse(text);
    if (!exactKeys(data,["format","version","waypoint"]) || data.format !== "waypoint" ||
        data.version !== 1 || !exactKeys(data.waypoint,fields) || !valid(data.waypoint))
      throw Error("Invalid saved waypoint");
    return data.waypoint;
  }
  function equal(a,b) {
    return fields.every(k => k === "name" ? a.name.trim().toLowerCase() === b.name.trim().toLowerCase() : a[k] === b[k]);
  }
  // Independent category preferences; read older values without rewriting.
  const FILTER_KEY = "gpsWaypointFilter", AUTO_SHOW_KEY = "gpsWaypointAutoShow";
  const categoryKeys = Object.keys(categories);
  function normalizeFilter(value) {
    if (!Array.isArray(value) || value.some(k => typeof k !== "string" || !owns(categories,k))) return null;
    return categoryKeys.filter(k => value.includes(k));
  }
  function readFilter(storage) {
    try {
      const raw = storage.getItem(FILTER_KEY);
      if (raw === "all" || raw === null) return [...categoryKeys];
      if (raw === "none") return [];
      if (owns(categories, raw)) return [raw];
      const parsed = normalizeFilter(JSON.parse(raw));
      if (parsed !== null) return parsed;
    } catch (_) {}
    return [...categoryKeys];
  }
  function saveFilter(storage, value) {
    const next = normalizeFilter(value);
    if (next === null) return {ok:false,filter:readFilter(storage)};
    try { storage.setItem(FILTER_KEY, JSON.stringify(next)); return {ok:true,filter:next}; }
    catch (_) { return {ok:false,filter:readFilter(storage)}; }
  }
  function autoShowEnabled(storage) {
    try { return storage.getItem(AUTO_SHOW_KEY) !== "false"; } catch (_) { return true; }
  }
  function saveAutoShow(storage, enabled) {
    try { storage.setItem(AUTO_SHOW_KEY, String(!!enabled)); return true; } catch (_) { return false; }
  }
  function revealNewCategory(storage, category) {
    const filter = readFilter(storage);
    if (!autoShowEnabled(storage) || !owns(categories, category) || filter.includes(category)) return {ok:true,filter};
    return saveFilter(storage,[...filter,category]);
  }
  function currentPosition(active, fix, received, now, maxAge) {
    const p = fix?.latlng;
    return active && received > 0 && now >= received && now - received <= maxAge &&
      coordinate(p?.lat, p?.lng) ? {lat: p.lat, lon: p.lng} : null;
  }
  return {KEY, LIMIT, MAX_BYTES, categories, valid, read, write, create, save, remove, merge,
    duplicateKey, toJson, parseJson, fromProviderWaypoint, equal, currentPosition, coordinate, FILTER_KEY, AUTO_SHOW_KEY, readFilter, saveFilter, autoShowEnabled, saveAutoShow, revealNewCategory};
});
