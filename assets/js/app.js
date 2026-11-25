// One local dialog entry point for every application-owned SweetAlert.
function gpsDialog(options) {
  const custom=options.customClass || {};
  const destructive=/^(Delete(?: Online| Both)?|Discard|Replace)$/i.test(options.confirmButtonText || "");
  const denyDestructive=/^(Delete(?: Online| Both)?|Discard)$/i.test(options.denyButtonText || "");
  const classes=(...values)=>values.filter(Boolean).join(" ");
  return Swal.fire({...options,buttonsStyling:false,customClass:{
    ...custom,popup:classes("gps-suite-dialog",custom.popup),
    confirmButton:classes("gps-dialog-button",destructive?"gps-dialog-danger":"",custom.confirmButton),
    cancelButton:classes("gps-dialog-button",custom.cancelButton),
    denyButton:classes("gps-dialog-button",denyDestructive?"gps-dialog-danger":"",custom.denyButton)
  }});
}
const app = {
  version: "1.6.0"
}

const mapStore = localforage.createInstance({
  name: "maps",
  storeName: "saved_maps"
});

let layers = {};
const savedMapDetails = new Map();
const importedOverlays = [];
let wakeLock = null;

// Follow preference belongs to the local browser origin; imported maps are untouched.
const GPS_FOLLOW_KEY = "gpsFollowMode";
const GPS_FOLLOW_MODES = ["off", "edge", "continuous"];
const GPS_EDGE_MARGIN = 0.10;
function readGpsFollowMode() {
  try {
    const stored = localStorage.getItem(GPS_FOLLOW_KEY);
    return GPS_FOLLOW_MODES.includes(stored) ? stored : "edge";
  } catch (error) {
    return "edge";
  }
}
let gpsFollowMode = readGpsFollowMode();
let gpsFollowSuspended = false;
let gpsLocateActive = false;
let gpsRecenterOnNextFix = false;

// Status strip uses fixes from the existing Locate Control (no second GPS watch).
// GPS speed is meters/second; present speed-over-ground in nautical knots.
const GPS_MPH_PER_MPS = 2.2369362921;
const GPS_FIX_STALE_MS = 60000;
let gpsLastFix = null;
let gpsLastFixAt = 0;

function formatGpsPosition(latlng) {
  if (!latlng || !Number.isFinite(latlng.lat) || !Number.isFinite(latlng.lng) ||
      Math.abs(latlng.lat) > 90 || Math.abs(latlng.lng) > 180) return "—";
  return `${Math.abs(latlng.lat).toFixed(5)}° ${latlng.lat < 0 ? "S" : "N"}  ${Math.abs(latlng.lng).toFixed(5)}° ${latlng.lng < 0 ? "W" : "E"}`;
}

function formatGpsSpeed(speed) {
  if (!Number.isFinite(speed) || speed < 0) return "—";
  return (speed * GPS_MPH_PER_MPS).toFixed(1);
}

function gpsPanelData(now = Date.now()) {
  if (!gpsLocateActive) return {status: "GPS off", position: "—", speed: "—"};
  if (!gpsLastFix || !gpsLastFixAt) return {status: "Acquiring GPS", position: "—", speed: "—"};
  if (now - gpsLastFixAt > GPS_FIX_STALE_MS) {
    return {status: `GPS stale · ${Math.max(1, Math.floor((now - gpsLastFixAt) / 60000))}m old`, position: formatGpsPosition(gpsLastFix.latlng), speed: "—"};
  }
  return {status: "GPS live", position: formatGpsPosition(gpsLastFix.latlng),
    speed: formatGpsSpeed(gpsLastFix.speed)};
}

function updateGpsPanel() {
  if (typeof document === "undefined") return;
  const panel = document.querySelector(".gps-status-panel");
  if (!panel) return;
  const info = gpsPanelData();
  panel.querySelector(".gps-panel-status").textContent = info.status;
  panel.querySelector(".gps-panel-speed").textContent = info.speed;
  panel.querySelector(".gps-panel-position").textContent = info.position;
  const summary = panel.querySelector(".gps-panel-track-summary");
  if (summary) {
    const displayed = displayedTrackSummary();
    summary.hidden = !displayed;
    summary.textContent = displayed ? displayed : "";
  }
  panel.classList.toggle("gps-stale", info.status.startsWith("GPS stale"));
  panel.classList.toggle("gps-live", info.status === "GPS live");
  panel.classList.toggle("gps-acquiring", info.status === "Acquiring GPS");
  const rec = panel.querySelector(".gps-panel-rec");
  if (rec) { rec.hidden = trackState !== "recording"; rec.textContent = trackState === "recording" ? "● REC" : ""; }
}

function receiveGpsFix(event) {
  if (!gpsLocateActive || !event || !event.latlng ||
      !Number.isFinite(event.latlng.lat) || !Number.isFinite(event.latlng.lng)) return;
  gpsLastFix = {latlng: {lat: event.latlng.lat, lng: event.latlng.lng},
    speed: event.speed};
  gpsLastFixAt = Date.now();
  recordGpsTrackFix(event);
  updateTrackOrientation(event);
  updateGpsPanel();
}


// This is the *actual* GPS/auto-follow state, not just the saved follow mode.
// The plugin still owns its normal black-before-activation and blue-active UI.
function gpsBullseyeState() {
  if (!gpsLocateActive) return "inactive";
  if (gpsFollowMode !== "off" && gpsFollowSuspended) return "suspended";
  return "active";
}

function updateGpsBullseye() {
  if (typeof document === "undefined") return;
  const control = document.querySelector(".leaflet-control-locate");
  if (!control) return;
  const state = gpsBullseyeState();
  control.classList.toggle("gps-follow-suspended", state === "suspended");
  const link = control.querySelector("a");
  if (!link) return;
  const description = state === "suspended" ?
    "GPS following suspended — tap to resume and recenter" :
    state === "active" ? "GPS active — tap to recenter" :
      "GPS inactive — tap to activate";
  link.setAttribute("aria-label", description);
  link.title = description;
}

function setGpsFollowMode(mode) {
  if (!GPS_FOLLOW_MODES.includes(mode)) return;
  gpsFollowMode = mode;
  gpsFollowSuspended = false;
  updateGpsBullseye();
  try {
    localStorage.setItem(GPS_FOLLOW_KEY, mode);
  } catch (error) {
    // The preference is best-effort when storage is blocked.
  }
}

// A position is considered near the edge before it actually leaves the display.
function gpsPositionNearEdge(latlng) {
  const point = map.latLngToContainerPoint(latlng);
  const size = map.getSize();
  return point.x <= size.x * GPS_EDGE_MARGIN ||
    point.x >= size.x * (1 - GPS_EDGE_MARGIN) ||
    point.y <= size.y * GPS_EDGE_MARGIN ||
    point.y >= size.y * (1 - GPS_EDGE_MARGIN);
}

function handleGpsPosition(latlng) {
  if (!latlng) return;
  if (gpsRecenterOnNextFix) {
    gpsRecenterOnNextFix = false;
    map.panTo(latlng, {animate: false});
    return;
  }
  if (gpsFollowSuspended || gpsFollowMode === "off") return;
  if (gpsFollowMode === "continuous" ||
      (gpsFollowMode === "edge" && gpsPositionNearEdge(latlng))) {
    map.panTo(latlng, {animate: false});
  }
}

const map = L.map("map", {
  zoomSnap: L.Browser.mobile ? 0 : 1,
  maxZoom: 22,
  zoomControl: false,
  attributionControl: false,
  rotate: true,
  bearing: 0,
  dragRotate: false,
  touchRotate: false,
  shiftKeyRotate: false,
  rotateControl: false,
  preventPageGestures: false
});

const ORIENTATION_KEY = "mapOrientation";
function readMapOrientation() {
  try { return localStorage.getItem(ORIENTATION_KEY) === "track" ? "track" : "north"; }
  catch (error) { return "north"; }
}
let mapOrientation = readMapOrientation();
let lastReliableCourse = null;
function updateTrackOrientation(event) {
  if (!event || !Number.isFinite(event.heading) || event.heading < 0 || event.heading >= 360 ||
      !Number.isFinite(event.speed) || event.speed * GPS_MPH_PER_MPS < 1 ||
      (Number.isFinite(event.accuracy) && (event.accuracy < 0 || event.accuracy > 30))) return;
  const course = event.heading;
  if (lastReliableCourse === null) lastReliableCourse = course;
  else {
    const delta = (course - lastReliableCourse + 540) % 360 - 180;
    lastReliableCourse = (lastReliableCourse + 0.3 * delta + 360) % 360;
  }
  if (mapOrientation === "track") applyMapOrientation();
}
function applyMapOrientation() {
  const bearing = mapOrientation === "track" && lastReliableCourse !== null ? (360 - lastReliableCourse) % 360 : 0;
  if (typeof map.setBearing === "function") map.setBearing(bearing);
  if (typeof document !== "undefined") {
    const north = document.querySelector(".map-north-needle");
    if (north) north.style.transform = `rotate(${bearing}deg)`;
  }
}
function setMapOrientation(mode) {
  if (mode !== "north" && mode !== "track") return;
  if (mode === "track" && typeof map.setBearing !== "function") return;
  mapOrientation = mode;
  try { localStorage.setItem(ORIENTATION_KEY, mode); } catch (error) {}
  applyMapOrientation();
}


// Foreground-only track recording reuses the GPS fix stream. A persisted
// working draft survives a page reload, but is never auto-resumed after reload.
const TRACK_DRAFT_KEY = "gpsTrackDraft";
const SAVED_TRACKS_KEY = "gpsSavedTracks";
const TRACK_POINT_LIMIT = 5000;
const SAVED_TRACK_LIMIT = 12;
const TRACK_MIN_DISTANCE_M = 10;
const TRACK_MAX_GAP_MS = 30000;
const TRACK_MAX_ACCURACY_M = 30;
let trackState = "idle";
let trackPoints = [];
let trackPolyline = null;
let trackNotice = "";
// Rendering selection is never stored in an existing saved recording.
let displayedSavedTrackName = null;
let trackLineVisible = true;

function trackPointValid(point) {
  return Array.isArray(point) && point.length === 3 &&
    Number.isFinite(point[0]) && Math.abs(point[0]) <= 90 &&
    Number.isFinite(point[1]) && Math.abs(point[1]) <= 180 &&
    Number.isFinite(point[2]) && point[2] > 0;
}

function readTrackDraft() {
  try {
    const data = JSON.parse(localStorage.getItem(TRACK_DRAFT_KEY));
    if (!data || !Array.isArray(data.points) || data.points.length > TRACK_POINT_LIMIT ||
        !data.points.every(trackPointValid)) return [];
    return data.points;
  } catch (error) {
    return [];
  }
}

function writeTrackDraft(points) {
  try {
    localStorage.setItem(TRACK_DRAFT_KEY, JSON.stringify({points}));
    return true;
  } catch (error) {
    return false;
  }
}

function readSavedTracks() {
  try {
    const records = JSON.parse(localStorage.getItem(SAVED_TRACKS_KEY));
    if (!Array.isArray(records)) return [];
    return records.filter(t => t && typeof t.name === "string" &&
      t.name.length > 0 && t.name.length <= 60 &&
      Array.isArray(t.points) && t.points.length > 0 &&
      t.points.length <= TRACK_POINT_LIMIT && t.points.every(trackPointValid))
      .slice(0, SAVED_TRACK_LIMIT);
  } catch (error) {
    return [];
  }
}

function renderTrackLine() {
  if (!trackPolyline || !map) return;
  trackPolyline.setLatLngs(trackLineVisible ?
    trackPoints.map(p => [p[0], p[1]]) : []);
}

// Existing saved format: [latitude, longitude, milliseconds since epoch].
// Sum actual successive recorded fix distances, not endpoint displacement.
function savedTrackMetrics(points) {
  if (!Array.isArray(points) || !points.length || !points.every(trackPointValid)) return null;
  let distance = 0;
  for (let index = 1; index < points.length; index++) {
    distance += trackDistanceMeters(points[index - 1], points[index]);
  }
  const elapsedMs = points[points.length - 1][2] - points[0][2];
  if (!Number.isFinite(elapsedMs) || elapsedMs < 0) return null;
  return {miles: distance / 1609.344, elapsedMs};
}

function formatTrackElapsed(milliseconds) {
  const total = Math.floor(milliseconds / 1000);
  const hours = Math.floor(total / 3600);
  const minutes = Math.floor(total % 3600 / 60);
  const seconds = total % 60;
  return hours ? `${hours}h ${String(minutes).padStart(2, "0")}m` :
    minutes ? `${minutes}m ${String(seconds).padStart(2, "0")}s` :
      `${seconds}s`;
}

function displayedTrackSummary() {
  if (trackState !== "idle" || !trackLineVisible || !displayedSavedTrackName) return "";
  return selectedTrackSummary(displayedSavedTrackName);
}

function selectedTrackSummary(name) {
  const record = readSavedTracks().find(item => item.name === name);
  if (!record) return "";
  const metrics = savedTrackMetrics(record.points);
  return metrics ? `${metrics.miles.toFixed(2)} mi · ${formatTrackElapsed(metrics.elapsedMs)}` : "";
}

// Read-only XML parsing followed by a single atomic saved-track write.
// Do not use GPX text as HTML or allow file names to overwrite existing names.
function parseImportedGpx(xml, fallbackName = "Imported track") {
  if (typeof xml !== "string" || !xml.trim() || xml.length > 2000000 ||
      /<!DOCTYPE|<!ENTITY/i.test(xml) || typeof DOMParser === "undefined") {
    return {error: "Invalid or oversized GPX file"};
  }
  const document = new DOMParser().parseFromString(xml, "application/xml");
  if (document.getElementsByTagName("parsererror").length ||
      document.getElementsByTagNameNS("*", "parsererror").length ||
      document.documentElement?.localName !== "gpx") return {error: "Invalid GPX XML"};
  const tracks = Array.from(document.getElementsByTagNameNS("*", "trk"));
  const track = tracks.find(element => element.getElementsByTagNameNS("*", "trkpt").length);
  if (!track) return {error: "No GPX track points found"};
  const nameNode = Array.from(track.children).find(node => node.localName === "name");
  const name = (nameNode?.textContent || fallbackName).trim().slice(0, 60);
  if (!name) return {error: "Track name is missing"};
  const elements = Array.from(track.getElementsByTagNameNS("*", "trkpt"));
  if (!elements.length || elements.length > TRACK_POINT_LIMIT) {
    return {error: "GPX must contain 1–5000 track points"};
  }
  const points = [];
  for (const element of elements) {
    const latText = element.getAttribute("lat");
    const lonText = element.getAttribute("lon");
    const time = Array.from(element.children).find(node => node.localName === "time");
    const timestamp = time?.textContent?.trim();
    const lat = latText === null || !latText.trim() ? NaN : Number(latText);
    const lon = lonText === null || !lonText.trim() ? NaN : Number(lonText);
    const instant = timestamp ? Date.parse(timestamp) : NaN;
    const point = [lat, lon, instant];
    if (!trackPointValid(point) || !Number.isFinite(new Date(instant).getTime()) ||
        (points.length && instant < points[points.length - 1][2])) {
      return {error: "GPX contains invalid, missing or out-of-order GPS fixes"};
    }
    points.push(point);
  }
  return {record: {name, points}};
}

function importGpxText(xml, fallbackName) {
  const result = parseImportedGpx(xml, fallbackName);
  if (!result.record) return {ok: false, error: result.error};
  const saved = readSavedTracks();
  if (saved.length >= SAVED_TRACK_LIMIT) return {ok: false, error: "Saved track list is full"};
  if (saved.some(item => item.name === result.record.name)) {
    return {ok: false, error: "Track name already exists — rename the GPX track before importing"};
  }
  try {
    localStorage.setItem(SAVED_TRACKS_KEY, JSON.stringify([...saved, result.record]));
  } catch (error) {
    return {ok: false, error: "Browser storage full or blocked — nothing imported"};
  }
  // A stopped/recording draft must never be replaced with an imported route.
  if (trackState === "idle") showSavedGpsTrack(result.record.name);
  trackNotice = `Imported GPX: ${result.record.name}`;
  updateGpsPanel();
  return {ok: true, name: result.record.name};
}

function isSavedTrackDisplayed(name) {
  return trackState === "idle" && trackLineVisible &&
    displayedSavedTrackName === name;
}

// Switching saved tracks never mutates the stored array or an unsaved draft.
// If recording/stopped with unsaved points, keep its displayed line untouched.
function showSavedGpsTrack(name) {
  if (trackState !== "idle") return false;
  const selected = readSavedTracks().find(t => t.name === name);
  if (!selected) return false;
  displayedSavedTrackName = selected.name;
  trackPoints = selected.points.map(point => [...point]);
  trackLineVisible = true;
  trackNotice = `Showing track: ${selected.name}`;
  renderTrackLine();
  updateGpsPanel();
  return true;
}

function hideGpsTrack() {
  if (trackState !== "idle" || !displayedSavedTrackName || !trackLineVisible) return false;
  trackLineVisible = false;
  trackNotice = `Track hidden: ${displayedSavedTrackName}`;
  renderTrackLine();
  updateGpsPanel();
  return true;
}

function escapeGpxText(text) {
  return String(text).replace(/&/g, "&amp;").replace(/</g, "&lt;")
    .replace(/>/g, "&gt;").replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");
}

function savedTrackToGpx(record) {
  if (!record || typeof record.name !== "string" ||
      !Array.isArray(record.points) || !record.points.length ||
      record.points.length > TRACK_POINT_LIMIT ||
      !record.points.every(point => trackPointValid(point) &&
        Number.isFinite(new Date(point[2]).getTime()))) return null;
  const points = record.points.map(point =>
    `    <trkpt lat="${point[0]}" lon="${point[1]}"><time>${new Date(point[2]).toISOString()}</time></trkpt>`);
  return ['<?xml version="1.0" encoding="UTF-8"?>',
    '<gpx version="1.1" creator="Sailing GPS Map" xmlns="http://www.topografix.com/GPX/1/1">',
    '  <trk><name>' + escapeGpxText(record.name) + '</name><trkseg>',
    ...points, '  </trkseg></trk>', '</gpx>', ''].join("\n");
}

function filenameForSavedTrack(name) {
  const safe = String(name).replace(/[^a-z0-9_-]+/gi, "-")
    .replace(/^-+|-+$/g, "").slice(0, 64);
  return (safe || "saved-track") + ".gpx";
}

// A genuine file download (including iPhone Safari Files) rather than a
// data URL: does not remove, rewrite, or share browser-local track storage.
function exportSavedGpsTrack(name) {
  const record = readSavedTracks().find(t => t.name === name);
  const gpx = savedTrackToGpx(record);
  if (!gpx || typeof document === "undefined" ||
      typeof Blob === "undefined" || typeof URL === "undefined" ||
      typeof URL.createObjectURL !== "function") return false;
  let url;
  try {
    const file = new Blob([gpx], {type: "application/gpx+xml"});
    url = URL.createObjectURL(file);
    const link = document.createElement("a");
    link.href = url;
    link.download = filenameForSavedTrack(record.name);
    link.style.display = "none";
    document.body.appendChild(link);
    link.click();
    link.remove();
    // Safari needs time to hand off the Blob URL to Downloads/Files.
    setTimeout(() => URL.revokeObjectURL(url), 60000);
    return true;
  } catch (error) {
    if (url) URL.revokeObjectURL(url);
    return false;
  }
}

function trackStatusText() {
  if (trackNotice) return trackNotice;
  if (trackState === "recording") return `Recording · ${trackPoints.length} fixes`;
  if (trackState === "stopped") return `Stopped · ${trackPoints.length} fixes — Save before starting another`;
  return "Not recording";
}

function startGpsTrack() {
  if (trackState !== "idle") return false;
  if (!gpsLocateActive) { trackNotice = "Activate GPS bullseye before starting"; return false; }
  if (!writeTrackDraft([])) { trackNotice = "Browser storage unavailable — recording not started"; return false; }
  trackPoints = [];
  displayedSavedTrackName = null;
  trackLineVisible = true;
  trackState = "recording";
  trackNotice = "";
  renderTrackLine();
  updateGpsPanel();
  return true;
}

function stopGpsTrack() {
  if (trackState !== "recording") return false;
  if (trackPoints.length === 0) {
    // There is nothing to save or discard. Release the empty working draft
    // so Start is immediately available again. No saved tracks are touched.
    try { localStorage.removeItem(TRACK_DRAFT_KEY); } catch (error) {}
    trackState = "idle";
    trackNotice = "No GPS fixes recorded — ready to start";
  } else {
    trackState = "stopped";
    trackNotice = "";
  }
  updateGpsPanel();
  return true;
}

// A fix is recorded after >=10m movement OR >=30s, subject to accuracy.
// Missing accuracy is accepted for browsers that omit the optional field;
// an explicitly poor (>30m) fix is never accepted.
function trackDistanceMeters(a, b) {
  const rad = Math.PI / 180;
  const dLat = (b[0] - a[0]) * rad;
  const dLng = (b[1] - a[1]) * rad;
  const q = Math.sin(dLat / 2) ** 2 +
    Math.cos(a[0] * rad) * Math.cos(b[0] * rad) *
    Math.sin(dLng / 2) ** 2;
  return 6371000 * 2 * Math.asin(Math.min(1, Math.sqrt(q)));
}

function shouldRecordTrackFix(point, previous, accuracy) {
  if (!trackPointValid(point)) return false;
  if (Number.isFinite(accuracy) && (accuracy < 0 || accuracy > TRACK_MAX_ACCURACY_M)) return false;
  if (!previous) return true;
  if (point[2] < previous[2]) return false;
  return trackDistanceMeters(previous, point) >= TRACK_MIN_DISTANCE_M ||
    point[2] - previous[2] >= TRACK_MAX_GAP_MS;
}

function recordGpsTrackFix(event) {
  if (trackState !== "recording" || !event?.latlng) return;
  const point = [event.latlng.lat, event.latlng.lng, Date.now()];
  if (!shouldRecordTrackFix(point, trackPoints[trackPoints.length - 1],
      event.accuracy)) return;
  if (trackPoints.length >= TRACK_POINT_LIMIT) {
    stopGpsTrack();
    trackNotice = "Track limit reached — Save current track";
    return;
  }
  // Commit the draft before changing the displayed track, to prevent silent loss.
  const next = [...trackPoints, point];
  if (!writeTrackDraft(next)) {
    stopGpsTrack();
    trackNotice = "Storage full — track stopped; save existing fixes";
    return;
  }
  trackPoints = next;
  renderTrackLine();
}

// Discard works only for a stopped unsaved draft. Never affect saved tracks.
function discardGpsTrack() {
  if (trackState !== "stopped" || trackPoints.length === 0) return false;
  try {
    localStorage.removeItem(TRACK_DRAFT_KEY);
  } catch (error) {
    trackNotice = "Could not discard draft; browser storage blocked";
    return false;
  }
  trackState = "idle";
  trackPoints = [];
  displayedSavedTrackName = null;
  trackLineVisible = true;
  trackNotice = "Unsaved track discarded";
  renderTrackLine();
  updateGpsPanel();
  return true;
}

// Delete exactly one named saved track, never the working draft.
function deleteSavedGpsTrack(name) {
  if (typeof name !== "string") return false;
  const saved = readSavedTracks();
  if (!saved.some(t => t.name === name)) return false;
  const remaining = saved.filter(t => t.name !== name);
  try {
    localStorage.setItem(SAVED_TRACKS_KEY, JSON.stringify(remaining));
  } catch (error) {
    trackNotice = "Could not delete saved track; no changes made";
    return false;
  }
  if (displayedSavedTrackName === name && trackState === "idle") {
    // Deleting the currently displayed saved track hides/removes its line;
    // it never silently switches to another track or deletes working drafts.
    displayedSavedTrackName = null;
    trackLineVisible = false;
    trackPoints = [];
    renderTrackLine();
  }
  trackNotice = `Deleted track: ${name}`;
  updateGpsPanel();
  return true;
}

function saveGpsTrack(name) {
  if (trackState !== "stopped" || !trackPoints.length ||
      typeof name !== "string" || !name.trim() || name.trim().length > 60) return false;
  const cleanName = name.trim();
  const saved = readSavedTracks();
  if (saved.length >= SAVED_TRACK_LIMIT || saved.some(t => t.name === cleanName)) {
    trackNotice = "Track list full or name already exists"; return false;
  }
  try {
    localStorage.setItem(SAVED_TRACKS_KEY, JSON.stringify([...saved,
      {name: cleanName, points: trackPoints}]));
  } catch (error) {
    trackNotice = "Track could not be saved; draft retained";
    return false;
  }
  // Clear draft only after savedTracks write succeeds.
  try { localStorage.removeItem(TRACK_DRAFT_KEY); } catch (error) {}
  trackState = "idle";
  displayedSavedTrackName = cleanName;
  trackLineVisible = true;
  trackNotice = `Saved track: ${cleanName}`;
  // Keep the completed track visible until the next recording starts.
  // A new recording clears the overlay without disturbing stored tracks.
  updateGpsPanel();
  return true;
}

function restoreTrackDraft() {
  trackPoints = readTrackDraft();
  displayedSavedTrackName = null;
  trackLineVisible = true;
  if (trackPoints.length) {
    trackState = "stopped";
    trackNotice = "Recovered unsaved track — Save before starting another";
  } else {
    // Show newest saved track at startup, with explicit user hide/show afterward.
    const saved = readSavedTracks();
    const newest = saved[saved.length - 1];
    displayedSavedTrackName = newest ? newest.name : null;
    trackPoints = newest ? newest.points.map(point => [...point]) : [];
  }
  renderTrackLine();
  updateGpsPanel();
}

// User dragging is intentional inspection; do not pull the chart back until
// the next bullseye click. Programmatic panTo does not emit dragstart.
map.on("dragstart", () => {
  gpsFollowSuspended = true;
  updateGpsBullseye();
});
map.on("locateactivate", () => {
  gpsLocateActive = true;
  gpsLastFix = null;
  gpsLastFixAt = 0;
  updateGpsPanel();
  gpsFollowSuspended = false;
  gpsRecenterOnNextFix = true;
  updateGpsBullseye();
});
map.on("locatedeactivate", () => {
  // Never show REC when the existing GPS watch has been stopped.
  if (trackState === "recording") {
    stopGpsTrack();
    trackNotice = "GPS stopped — track preserved; Save before starting another";
  }
  gpsLocateActive = false;
  gpsLastFix = null;
  gpsLastFixAt = 0;
  lastReliableCourse = null;
  applyMapOrientation();
  updateGpsPanel();
  gpsFollowSuspended = false;
  gpsRecenterOnNextFix = false;
  updateGpsBullseye();
});
// Raw Leaflet fixes arrive even while the device is stationary; the Locate
// plugin's locatelocationfound event can omit unchanged position/accuracy.
map.on("locationfound", receiveGpsFix);
map.on("locatelocationfound", (event) => {
  handleGpsPosition(event.latlng);
});

// Map view is a separate preference from the selected PMTiles base layer.
// Do not save the initial fitWorld()/fitBounds() view during async map loading.
const MAP_VIEW_KEY = "savedMapView";
let mapViewReady = false;

function readSavedMapView() {
  try {
    const saved = JSON.parse(localStorage.getItem(MAP_VIEW_KEY));
    if (!saved ||
        !Number.isFinite(saved.lat) || saved.lat < -90 || saved.lat > 90 ||
        !Number.isFinite(saved.lng) || saved.lng < -180 || saved.lng > 180 ||
        !Number.isFinite(saved.zoom) || saved.zoom < 0 || saved.zoom > 22) {
      return null;
    }
    return saved;
  } catch (error) {
    return null;
  }
}

function restoreSavedMapView() {
  const saved = readSavedMapView();
  mapViewReady = true;
  if (saved) {
    map.setView([saved.lat, saved.lng], saved.zoom, {animate: false});
  }
}

map.on("moveend", () => {
  if (!mapViewReady) return;
  const center = map.getCenter();
  try {
    localStorage.setItem(MAP_VIEW_KEY, JSON.stringify({
      lat: center.lat,
      lng: center.lng,
      zoom: map.getZoom()
    }));
  } catch (error) {
    // Browsers may restrict storage; keep the map usable without persistence.
  }
});

// Named map views are stored separately from imported charts, GPS preferences,
// and the automatic last-view location. The saved views form a circular list.
const SAVED_VIEWS_KEY = "namedMapViews";
const SAVED_VIEWS_LIMIT = 100;
let savedViewsCursor = 0;

function validSavedView(view) {
  return view && typeof view.name === "string" &&
    view.name.trim().length > 0 && view.name.length <= 40 &&
    Number.isFinite(view.lat) && view.lat >= -90 && view.lat <= 90 &&
    Number.isFinite(view.lng) && view.lng >= -180 && view.lng <= 180 &&
    Number.isFinite(view.zoom) && view.zoom >= 0 && view.zoom <= 22;
}

function readNamedViews() {
  try {
    const data = JSON.parse(localStorage.getItem(SAVED_VIEWS_KEY));
    if (!Array.isArray(data)) return [];
    return data.filter(validSavedView).slice(0, SAVED_VIEWS_LIMIT).map(view => ({
      name: view.name.trim(),
      lat: view.lat,
      lng: view.lng,
      zoom: view.zoom
    }));
  } catch (error) {
    return [];
  }
}

function writeNamedViews(views) {
  if (!Array.isArray(views) || views.length > SAVED_VIEWS_LIMIT ||
      !views.every(validSavedView)) return false;
  try {
    localStorage.setItem(SAVED_VIEWS_KEY, JSON.stringify(views));
    return true;
  } catch (error) {
    return false;
  }
}

// Strict snapshot for transfers: never silently discard malformed stored views.
function readNamedViewsForTransfer() {
  try {
    const raw = localStorage.getItem(SAVED_VIEWS_KEY);
    const views = raw === null ? [] : JSON.parse(raw);
    if (!Array.isArray(views) || views.length > SAVED_VIEWS_LIMIT || !views.every(validSavedView)) return null;
    return {raw, views: views.map(v => ({name:v.name.trim(), lat:v.lat, lng:v.lng, zoom:v.zoom}))};
  } catch (_) { return null; }
}

// Compare actual view content, not serialized bytes or name alone.
function onlineViewLocalStatus(view,snapshot=readNamedViewsForTransfer()){
  if(!snapshot)return {label:"Local storage unreadable",canImport:false,deleteIndex:null};
  const sameName=v=>v.name.trim().toLowerCase()===view.name.trim().toLowerCase();
  const sameViewport=v=>v.lat===view.lat && v.lng===view.lng && v.zoom===view.zoom;
  const exact=[], names=[];
  snapshot.views.forEach((v,i)=>{if(sameName(v)){names.push(i);if(sameViewport(v))exact.push(i);}});
  if(exact.length)return {label:"Already saved locally",canImport:false,deleteIndex:exact.length===1 && names.length===1?exact[0]:null};
  if(names.length)return {label:"Local name conflict",canImport:false,deleteIndex:null};
  if(snapshot.views.some(sameViewport))return {label:"Matching viewport already saved locally",canImport:false,deleteIndex:null};
  if(snapshot.views.length>=SAVED_VIEWS_LIMIT)return {label:"Local storage full",canImport:false,deleteIndex:null};
  return {label:"Available to import",canImport:true,deleteIndex:null};
}
async function onlineViewExportStatus(view,online){
  const name=v=>v.name.trim().toLowerCase();
  const records=await online.listRecords("views");
  const matches=records.filter(r=>name(r)===name(view));
  if(matches.length===0)return {action:"export",label:"Available to export"};
  if(matches.length>1)return {action:null,label:"Multiple online records use this name. Remove unwanted duplicates first."};
  const record=matches[0];
  const remote=parseOnlineSavedView(await online.getRecord("views",record));
  if(name(remote)!==name(view))throw Error("Online record changed. Reload and try again.");
  if(remote.lat===view.lat && remote.lng===view.lng && remote.zoom===view.zoom)
    return {action:null,label:"Already saved online"};
  return {action:"replace",label:"An online view with this name has a different viewport.",record};
}
function parseOnlineSavedView(payload){
  const data=JSON.parse(payload);
  if(!data || data.format!=="sailing-gps-map-saved-views" || data.version!==1 ||
    !Array.isArray(data.views) || data.views.length!==1 || !validSavedView(data.views[0]))throw Error("Invalid online view");
  return data.views[0];
}
function deleteMatchedLocalView(view,snapshot){
  const latest=readNamedViewsForTransfer();
  if(!latest || !snapshot || latest.raw!==snapshot.raw)return false;
  const status=onlineViewLocalStatus(view,latest);
  if(status.deleteIndex===null)return false;
  const views=latest.views.slice();
  views.splice(status.deleteIndex,1);
  if(!writeNamedViews(views))return false;
  savedViewsCursor=views.length?Math.min(savedViewsCursor,views.length-1):0;
  return true;
}

function savedViewsJson() {
  const snapshot = readNamedViewsForTransfer();
  return snapshot ? JSON.stringify({format:"sailing-gps-map-saved-views", version:1, views:snapshot.views}, null, 2) : null;
}

function importNamedViewsJson(text) {
  const fail = error => ({ok:false,error,imported:0,skipped:0,rejected:0});
  if (typeof text !== "string" || text.length > 65536) return fail("Invalid or oversized Saved Views file");
  let data;
  try { data = JSON.parse(text); } catch (_) { return fail("Invalid Saved Views JSON"); }
  if (!data || data.format !== "sailing-gps-map-saved-views" || data.version !== 1 ||
      !Array.isArray(data.views) || data.views.length > 256) return fail("Unsupported Saved Views file");
  const snapshot = readNamedViewsForTransfer();
  if (!snapshot) return fail("Existing Saved Views unreadable — nothing imported");
  const merged = [...snapshot.views];
  let imported=0, skipped=0, rejected=0;
  for (const v of data.views) {
    if (!validSavedView(v)) { rejected++; continue; }
    const view = {name:v.name.trim(),lat:v.lat,lng:v.lng,zoom:v.zoom};
    if (merged.some(x => x.name.toLowerCase() === view.name.toLowerCase() ||
      (x.lat === view.lat && x.lng === view.lng && x.zoom === view.zoom))) { skipped++; continue; }
    if (merged.length >= SAVED_VIEWS_LIMIT) { rejected++; continue; }
    merged.push(view); imported++;
  }
  if (imported) {
    try {
      if (localStorage.getItem(SAVED_VIEWS_KEY) !== snapshot.raw || !writeNamedViews(merged))
        return fail("Saved Views storage changed or blocked — nothing imported");
    } catch (_) { return fail("Saved Views storage unavailable — nothing imported"); }
  }
  return {ok:true,imported,skipped,rejected};
}

function exportNamedViews() {
  const json = savedViewsJson();
  if (json === null) return false;
  let url;
  try {
    url = URL.createObjectURL(new Blob([json], {type:"application/json"}));
    const link = document.createElement("a");
    link.href=url; link.download="saved-views.json"; link.style.display="none";
    document.body.appendChild(link); link.click(); link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 60000);
    return true;
  } catch (_) { if (url) URL.revokeObjectURL(url); return false; }
}

function captureNamedView(name) {
  const label = typeof name === "string" ? name.trim().slice(0, 40) : "";
  const center = map.getCenter();
  const view = {name: label, lat: center.lat, lng: center.lng, zoom: map.getZoom()};
  return validSavedView(view) ? view : null;
}

function duplicateViewName(views,name,except=null) {
  return views.some((v,i)=>i!==except && v.name.trim().toLowerCase()===name.trim().toLowerCase());
}

function saveNamedView(name, replaceIndex = null) {
  const views = readNamedViews();
  const view = captureNamedView(name);
  if (!view || (replaceIndex===null && duplicateViewName(views,view.name))) return false;
  if (replaceIndex === null) {
    if (views.length === SAVED_VIEWS_LIMIT) return false;
    views.push(view);
    if (!writeNamedViews(views)) return false;
    savedViewsCursor = views.length - 1;
  } else {
    if (!Number.isInteger(replaceIndex) || replaceIndex < 0 ||
        replaceIndex >= views.length) return false;
    views[replaceIndex] = view;
    if (!writeNamedViews(views)) return false;
    savedViewsCursor = replaceIndex;
  }
  return true;
}

function renameNamedView(index, name) {
  const views = readNamedViews();
  const label = typeof name === "string" ? name.trim().slice(0, 40) : "";
  if (!views[index] || !label || duplicateViewName(views,label,index)) return false;
  views[index].name = label;
  return writeNamedViews(views);
}

function deleteNamedView(index) {
  const views = readNamedViews();
  if (!Number.isInteger(index) || index < 0 || index >= views.length) return false;
  views.splice(index, 1);
  if (!writeNamedViews(views)) return false;
  savedViewsCursor = views.length ? Math.min(index, views.length - 1) : 0;
  return true;
}

function cycleNamedView(direction) {
  const views = readNamedViews();
  if (!views.length || (direction !== 1 && direction !== -1)) return null;
  savedViewsCursor = (savedViewsCursor + direction + views.length) % views.length;
  return views[savedViewsCursor];
}

function goToNamedView(index) {
  const view = readNamedViews()[index];
  if (!view) return false;
  // Navigating to a bookmarked area intentionally suspends auto-GPS following.
  gpsFollowSuspended = true;
  map.setView([view.lat, view.lng], view.zoom, {animate: false});
  return true;
}

map.on("load", (e) => {
  loadSavedMaps();
});

map.on("baselayerchange", (e) => {
  localStorage.setItem("map", e.layer.options.key);
  map.eachLayer(layer => {
    if (layer instanceof L.GridLayer && layer != e.layer) {
      map.removeLayer(layer);
    }
  });
  if (e.layer.options.bounds) {
    let bounds = e.layer.options.bounds;
    // Metadata bounds describe chart coverage, not a GPS movement limit.
    // Retain the current geographic viewport.
    map.bounds = bounds;
    // Preserve the current viewport when switching basemaps.
  }
});

map.fitWorld();
// Local browser diagnostic only: no synthetic location event or stored preference.
if (["localhost", "127.0.0.1", "[::1]"].includes(window.location.hostname)) {
  window.testTrackUp = course => {
    if (gpsLocateActive) throw new Error("Stop GPS before testing rotation");
    if (typeof map.setBearing !== "function") throw new Error("Rotation unavailable");
    if (course === null) { applyMapOrientation(); return map.getBearing(); }
    if (!Number.isFinite(course) || course < 0 || course >= 360) throw new Error("Course must be 0–359 degrees, or null to reset");
    const bearing = (360 - course) % 360;
    map.setBearing(bearing);
    const needle = document.querySelector(".map-north-needle");
    if (needle) needle.style.transform = `rotate(${bearing}deg)`;
    return map.getBearing();
  };
}

// Add file control
L.Control.AddFile = L.Control.extend({
  onAdd: (map) => {
    const div = L.DomUtil.create("div", "leaflet-bar leaflet-control");
    div.innerHTML = `
      <a class="leaflet-bar-part leaflet-bar-part-single file-control-btn" href="#" role="button" aria-label="App Info" title="App Info">
        <i class="icon-info_outline"></i>
      </a>
    `;
    L.DomEvent.on(div, "click", (e) => {
      L.DomEvent.stop(e);
      showInfo();
    });
    div.querySelector("a").addEventListener("keydown", event => {
      if (event.key === " ") { event.preventDefault(); showInfo(); }
    });
    return div
  }
});

L.control.addfile = (opts) => {
  return new L.Control.AddFile(opts);
}

// A complete overview requires low-zoom tiles. Without them, fit as much
// coverage as possible while staying at the archive's native minimum zoom.
function fitChartCoverage(bounds, minNativeZoom) {
  if (!bounds) return;
  const chartBounds = L.latLngBounds(bounds);
  const candidateZoom = map.getBoundsZoom(chartBounds);
  const floor = Number.isFinite(minNativeZoom) ? minNativeZoom : 0;
  const zoom = Math.min(map.getMaxZoom(), Math.max(candidateZoom, floor));
  map.setView(chartBounds.getCenter(), zoom, {animate: false});
}

// A 100px Leaflet scale must never represent less than 300 feet when
// chart imagery is active. EPSG:3857 metres/pixel varies with latitude.
// Use an integer maximum for consistency with the +/- step buttons and
// desktop zoomSnap=1; pinch zoom is also constrained via map.setMaxZoom.
const CHART_MIN_SCALE_FEET = 300;
const CHART_SCALE_WIDTH_PX = 100;
const CHART_GLOBAL_MAX_ZOOM = 22;
function chartScaleCeiling(latitude) {
  const safeLat = Math.min(85.05112878, Math.abs(Number(latitude) || 0));
  const circumference = 40075016.68557849 * Math.cos(safeLat * Math.PI / 180);
  const metersPerPixel = CHART_MIN_SCALE_FEET * 0.3048 / CHART_SCALE_WIDTH_PX;
  return Math.max(0, Math.min(CHART_GLOBAL_MAX_ZOOM,
    Math.floor(Math.log2(circumference / (256 * metersPerPixel)))));
}

// Dedicated chart zoom buttons move to exact integer levels (one 2x step).
// With an active chart: native zoom floor and 300ft display-scale ceiling.
function activeChartLayer() {
  return Object.values(layers).find(layer =>
    layer.options && layer.options.bounds && map.hasLayer(layer));
}

function chartZoomFloor() {
  const layer = activeChartLayer();
  if (!layer) return map.getMinZoom();
  const nativeMin = Number(layer.options.chartMinZoom);
  return Number.isFinite(nativeMin) ? Math.max(map.getMinZoom(), nativeMin) : map.getMinZoom();
}

function chartZoomTarget(direction) {
  const current = map.getZoom();
  if (direction !== 1 && direction !== -1) return current;
  const floor = chartZoomFloor();
  const ceiling = map.getMaxZoom();
  if (direction < 0 && current <= floor + 1e-8) return current;
  if (direction > 0 && current >= ceiling - 1e-8) return current;
  const next = direction > 0 ?
    Math.max(floor, Math.floor(current + 1e-8) + 1) :
    Math.max(floor, Math.ceil(current - 1e-8) - 1);
  return Math.max(floor, Math.min(ceiling, next));
}

function chartZoomStep(direction) {
  const current = map.getZoom();
  const target = chartZoomTarget(direction);
  if (Math.abs(target - current) > 1e-8) {
    map.setZoom(target, {animate: false});
  }
}

function updateChartZoomButtons() {
  if (typeof document === "undefined") return;
  const container = document.querySelector(".chart-zoom-control");
  if (!container) return;
  for (const button of container.querySelectorAll(".chart-zoom-btn")) {
    const direction = Number(button.dataset.direction);
    button.disabled = Math.abs(chartZoomTarget(direction) - map.getZoom()) <= 1e-8;
    button.setAttribute("aria-disabled", String(button.disabled));
  }
}

let updatingChartZoomLimit = false;
function syncChartZoomLimits() {
  if (updatingChartZoomLimit) return;
  updatingChartZoomLimit = true;
  try {
    // Without a raster chart, retain normal global map zoom capability.
    const max = activeChartLayer() ?
      chartScaleCeiling(map.getCenter().lat) : CHART_GLOBAL_MAX_ZOOM;
    if (Math.abs(map.getMaxZoom() - max) > 1e-8) {
      map.setMaxZoom(max); // Leaflet also clamps wheel/pinch/programmatic zoom.
    }
    updateChartZoomButtons();
  } finally {
    updatingChartZoomLimit = false;
  }
}

// Two independent, touch-sized + / - controls beside the bottom-right GPS control.
L.Control.ChartZoom = L.Control.extend({
  options: {position: "bottomright"},
  onAdd: () => {
    const wrap = L.DomUtil.create("div", "chart-zoom-control leaflet-control");
    for (const [symbol, direction, title] of [
      ["+", 1, "Zoom In (one chart level)"],
      ["−", -1, "Zoom Out (one chart level)"]
    ]) {
      const btn = L.DomUtil.create("button", "chart-zoom-btn", wrap);
      btn.type = "button";
      btn.textContent = symbol;
      btn.title = title;
      btn.setAttribute("aria-label", title);
      btn.dataset.direction = String(direction);
      L.DomEvent.on(btn, "click", (event) => {
        L.DomEvent.stop(event);
        if (!btn.disabled) chartZoomStep(direction);
        updateChartZoomButtons();
      });
    }
    L.DomEvent.disableClickPropagation(wrap);
    L.DomEvent.disableScrollPropagation(wrap);
    return wrap;
  }
});

L.control.chartZoom = (options) => new L.Control.ChartZoom(options);

// Save map control
L.Control.Savemap = L.Control.extend({
  onAdd: (map) => {
    const div = L.DomUtil.create("div");
    div.innerHTML = "<button id='save-map-button'>Save Map</button>";
    L.DomEvent.on(div, "click", (e) => {
      L.DomEvent.stopPropagation(e);
    });
    return div
  }
});

L.control.savemap = (opts) => {
  return new L.Control.Savemap(opts);
}

// A single bottom-left instrument strip owns the existing live Leaflet scale.
L.Control.GpsPanel = L.Control.extend({
  onAdd: () => {
    const panel = L.DomUtil.create("section", "gps-status-panel leaflet-control");
    panel.id = "gps-navigation-instrument";
    panel.setAttribute("aria-label", "GPS navigation data");
    panel.innerHTML = `<button type="button" class="gps-panel-drag-handle" aria-label="Move navigation instrument with arrow keys or drag" title="Drag to move navigation instrument"><span aria-hidden="true"></span></button><div class="gps-panel-top">
      <span class="gps-panel-status">GPS off</span>
      <span class="gps-panel-rec" hidden aria-label="GPS track recording in progress"></span>
      <span class="gps-panel-reading">SOG <strong class="gps-panel-speed">—</strong> mph</span>
    </div>
    <div class="gps-panel-body"><div class="gps-panel-values">
      <div class="gps-panel-position">—</div>
      <div class="gps-panel-track-summary" hidden></div>
      <div class="gps-scale-slot"></div>
    </div><div class="map-north-indicator" role="img" aria-label="True north indicator"><span class="map-north-needle">↑<br>N</span></div></div>`;
    L.DomEvent.disableClickPropagation(panel);
    return panel;
  }
});
L.control.gpsPanel = opts => new L.Control.GpsPanel(opts);

const controls = {
  // Put the dedicated + / - controls under the GPS control on the right.
  chartZoomCtrl: L.control.chartZoom({
    position: "bottomright"
  }).addTo(map),

  locateCtrl: L.control.locate({
    icon: "icon-gps_fixed",
    iconLoading: "spinner icon-gps_fixed",
    // The plugin draws/tracks location; our application handles all panning.
    setView: false,
    clickBehavior: {
      inView: "setView",
      outOfView: "setView",
      inViewNotFollowing: "setView"
    },
    cacheLocation: true,
    position: "bottomright",
    flyTo: false,
    // GPS locate pans to position while preserving the user-selected scale.
    keepCurrentZoomLevel: true,
    circleStyle: {
      interactive: false
    },
    markerStyle: {
      interactive: true
    },
    compassStyle: {
      fillOpacity: 0.9
    },
    metric: (navigator.language && navigator.language.includes('-US')) ? false : true,
    strings: {
      title: "My location",
      outsideMapBoundsMsg: "Your location is outside the boundaries of the map",
      popup: (options) => {
        return `<div style="text-align: center;">You are within ${Number(options.distance).toLocaleString()} ${options.unit} of<br><strong>${options.lat}</strong>, <strong>${options.lng}</strong></div>`;
      }
    },
    locateOptions: {
      enableHighAccuracy: true
    },
    onLocationOutsideMapBounds(control) {
      control.stop();
      gpsDialog({
        icon: "warning",
        text: control.options.strings.outsideMapBoundsMsg,
        toast: true,
        timer: 2500,
        position: "center",
        showCloseButton: true,
        showConfirmButton: false
      });
    },
    onLocationError: (e) => {
      hideLoader();
      document.querySelector(".leaflet-control-locate").getElementsByTagName("span")[0].className = "icon-gps_off";
      gpsDialog({
        icon: "warning",
        text: e.message,
        toast: true,
        timer: 2500,
        position: "center",
        showCloseButton: true,
        showConfirmButton: false
      });
    }
  }).addTo(map),

  attributionCtrl: L.control.attribution({
    // prefix: `<span id="status-indicator" style="color:${navigator.onLine ? "green" : "red"}">&#9673;</span>&nbsp;<span id="status-msg">${navigator.onLine ? "online" : "offline"}</span>`,
    prefix: null,
    position: "bottomleft"
  }).addTo(map),

  gpsPanelCtrl: L.control.gpsPanel({
    position: "bottomleft"
  }).addTo(map),

  // Retain Leaflet's original interactive zoom-responsive distance scale.
  scaleCtrl: L.control.scale({
    position: "bottomleft",
    metric: false,
    imperial: true,
    maxWidth: 100 // matches the 300-foot chart zoom-limit calculation
  }).addTo(map),

  fileCtrl: L.control.addfile({
    position: "bottomright"
  }).addTo(map),

  savemapCtrl: L.control.savemap({
    position: "topleft"
  })
};

// Move the existing control nodes; do not remove/re-add the GPS watch or
// duplicate its handlers. Only the explicit edge tab captures touch input.
function bindMapControlDrawer(container, tab, panel, map) {
  let timer = null, hovered = false;
  const cancelTimer = () => { if (timer !== null) clearTimeout(timer); timer = null; };
  const close = () => {
    cancelTimer();
    if (panel.contains(document.activeElement)) tab.focus();
    panel.hidden = true;
    tab.setAttribute("aria-expanded", "false");
    tab.setAttribute("aria-label", "Show map controls");
    tab.textContent = "‹";
  };
  const schedule = () => {
    cancelTimer();
    if (!panel.hidden && !hovered && !panel.contains(document.activeElement)) timer = setTimeout(close, 5000);
  };
  const open = () => {
    panel.hidden = false;
    tab.setAttribute("aria-expanded", "true");
    tab.setAttribute("aria-label", "Hide map controls");
    tab.textContent = "›";
    schedule();
  };
  tab.addEventListener("click", () => {
    if (panel.hidden) open(); else close();
  });
  container.addEventListener("pointerenter", event => {
    if (event.pointerType === "mouse") { hovered = true; open(); }
  });
  container.addEventListener("pointerleave", event => {
    if (event.pointerType === "mouse") {
      hovered = false;
      if (!panel.contains(document.activeElement)) close(); else schedule();
    }
  });
  container.addEventListener("pointerdown", () => { cancelTimer(); });
  container.addEventListener("pointermove", event => { if (event.pointerType === "mouse" && panel.hidden) open(); });
  container.addEventListener("pointerup", schedule);
  container.addEventListener("pointercancel", schedule);
  container.addEventListener("focusin", cancelTimer);
  container.addEventListener("focusout", () => { setTimeout(schedule, 0); });
  container.addEventListener("keydown", event => {
    if (event.key === "Escape" && !panel.hidden) { event.preventDefault(); event.stopPropagation(); close(); }
  });
  // A touch activation can leave a button focused. Do not let that prevent
  // timeout indefinitely; preserve keyboard focus when navigating by Tab.
  container.addEventListener("click", event => {
    if (event.detail > 0 && document.activeElement && panel.contains(document.activeElement)) document.activeElement.blur();
    schedule();
  }, true);
  map.on("click dragstart", close);
  close();
}

// Visibility is presentation-only: keep the GPS watch, instrument DOM,
 // compass, scale and recording state alive even when the strip is hidden.
// Move the existing instrument with a CSS translation from its native
// Leaflet bottom-left position. Keep its control, scale and GPS listeners.
function bindGpsInstrumentPosition(instrument, chart, storage, viewport) {
  const key = "gpsInstrumentPosition";
  const clamp = (n, lo, hi) => Math.min(Math.max(n,lo),Math.max(lo,hi));
  let position = null, dx=0, dy=0, drag=null;
  try {
    const value=JSON.parse(storage().getItem(key));
    if(value && Number.isFinite(value.x) && Number.isFinite(value.y))
      position={x:clamp(value.x,0,1),y:clamp(value.y,0,1)};
  } catch (_) {}
  const handle=instrument.querySelector(".gps-panel-drag-handle");
  const bounds=()=>{
    const c=chart.getBoundingClientRect(), p=instrument.getBoundingClientRect();
    // The chart already accounts for its own viewport; use the safe-area
    // insets supplied by CSS on the instrument.
    const style=viewport.getComputedStyle(instrument);
    const inset=name=>Math.max(8,parseFloat(style.getPropertyValue(name))||0);
    const left=c.left+inset("--instrument-safe-left"), top=c.top+inset("--instrument-safe-top");
    return {left,top,width:Math.max(0,c.right-inset("--instrument-safe-right")-left-p.width),
      height:Math.max(0,c.bottom-inset("--instrument-safe-bottom")-top-p.height),
      baseX:p.left-dx,baseY:p.top-dy};
  };
  const translate=(x,y,b)=>{
    dx=clamp(x,b.left,b.left+b.width)-b.baseX;
    dy=clamp(y,b.top,b.top+b.height)-b.baseY;
    instrument.style.transform="translate("+dx+"px,"+dy+"px)";
  };
  const reflow=()=>{
    if(instrument.hidden || drag || !position)return;
    const b=bounds();translate(b.left+position.x*b.width,b.top+position.y*b.height,b);
  };
  const persist=()=>{try{storage().setItem(key,JSON.stringify(position));}catch(_){}};
  const remember=()=>{
    const b=bounds(),p=instrument.getBoundingClientRect();
    position={x:b.width?clamp((p.left-b.left)/b.width,0,1):0,y:b.height?clamp((p.top-b.top)/b.height,0,1):0};
    persist();
  };
  const stop=event=>{
    if(!drag || event.pointerId!==drag.id)return;
    event.stopPropagation();
    const moved=drag.moved;drag=null;
    instrument.classList.remove("gps-instrument-dragging");
    if(moved)remember();
    reflow();
  };
  handle.addEventListener("pointerdown",event=>{
    if(drag || event.button!==0 || !event.isPrimary)return;
    event.preventDefault();event.stopPropagation();
    const p=instrument.getBoundingClientRect();
    drag={id:event.pointerId,x:event.clientX,y:event.clientY,left:p.left,top:p.top,moved:false};
    try { handle.setPointerCapture(event.pointerId); } catch (_) { drag=null;return; }
    instrument.classList.add("gps-instrument-dragging");
  });
  handle.addEventListener("pointermove",event=>{
    if(!drag || event.pointerId!==drag.id)return;
    event.preventDefault();event.stopPropagation();
    const x=event.clientX-drag.x,y=event.clientY-drag.y;
    if(!drag.moved && Math.hypot(x,y)<3)return;
    drag.moved=true;
    translate(drag.left+x,drag.top+y,bounds());
  });
  for(const event of ["pointerup","pointercancel","lostpointercapture"])handle.addEventListener(event,stop);
  // Leaflet listens to compatibility mouse/touch events as well as pointers.
  for(const event of ["mousedown","touchstart","dblclick","contextmenu"])
    handle.addEventListener(event,e=>e.stopPropagation());
  handle.addEventListener("keydown",event=>{
    const moves={ArrowLeft:[-1,0],ArrowRight:[1,0],ArrowUp:[0,-1],ArrowDown:[0,1]};
    const move=moves[event.key];
    if(!move)return;
    event.preventDefault();event.stopPropagation();
    const p=instrument.getBoundingClientRect(),step=event.shiftKey?32:8;
    translate(p.left+move[0]*step,p.top+move[1]*step,bounds());remember();
  });
  viewport.addEventListener("resize",reflow);
  if(typeof viewport.ResizeObserver==="function"){
    const observer=new viewport.ResizeObserver(reflow);
    observer.observe(chart);observer.observe(instrument);
  }
  reflow();
  return {reflow,reset(){
    const id=drag?.id;drag=null;position=null;dx=dy=0;
    if(id!==undefined && handle.hasPointerCapture?.(id))handle.releasePointerCapture(id);
    instrument.classList.remove("gps-instrument-dragging");
    instrument.style.transform="";
    try{storage().removeItem(key);}catch(_){}
  }};
}

let gpsInstrumentPosition;
function bindGpsPanelVisibility(button, instrument, storage, onShow=()=>{}) {
  const key = "gpsInstrumentVisible";
  let visible = true;
  try { visible = storage().getItem(key) !== "false"; } catch (_) {}
  const render = () => {
    instrument.hidden = !visible;
    button.setAttribute("aria-pressed", String(visible));
    button.title = visible ? "Hide navigation instrument" : "Show navigation instrument";
    if(visible)onShow();
  };
  button.setAttribute("aria-label", "Navigation instrument visibility");
  button.setAttribute("aria-controls", instrument.id);
  button.addEventListener("click", () => {
    visible = !visible;
    render();
    try { storage().setItem(key, String(visible)); } catch (_) {}
  });
  render();
}

function installMapControlDrawer() {
  const container = L.DomUtil.create("div", "map-control-drawer", map.getContainer());
  const tab = L.DomUtil.create("button", "map-control-tab", container);
  tab.type = "button";
  tab.setAttribute("aria-controls", "map-control-panel");
  const panel = L.DomUtil.create("div", "map-control-panel", container);
  panel.id = "map-control-panel";
  panel.setAttribute("role", "group");
  panel.setAttribute("aria-label", "Map controls");
  for (const control of [controls.fileCtrl, controls.locateCtrl, controls.chartZoomCtrl]) {
    if (control === controls.chartZoomCtrl) {
      const toggle = L.DomUtil.create("button", "gps-instrument-toggle", panel);
      toggle.type = "button";
      toggle.innerHTML = '<svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 18a9 9 0 1 1 16 0H4Z"/><path d="m12 13 4-5"/><circle cx="12" cy="13" r="1"/><path d="M6 12h1m5-6v1m5 5h1"/></svg>';
      bindGpsPanelVisibility(toggle, controls.gpsPanelCtrl.getContainer(), () => localStorage, () => gpsInstrumentPosition?.reflow());
    }
    panel.appendChild(control.getContainer());
  }
  L.DomEvent.disableClickPropagation(container);
  L.DomEvent.disableScrollPropagation(container);
  bindMapControlDrawer(container, tab, panel, map);
}
installMapControlDrawer();

// Keep the buttons and the map-wide pinch/wheel ceiling synchronized when
// charts are added/switched and when map zoom or latitude changes.
map.on("layeradd layerremove zoomend moveend", syncChartZoomLimits);
syncChartZoomLimits();

// Move (do not duplicate) the real scale node into the instrument strip.
controls.gpsPanelCtrl.getContainer().querySelector(".gps-scale-slot")
  .appendChild(controls.scaleCtrl.getContainer());
gpsInstrumentPosition=bindGpsInstrumentPosition(controls.gpsPanelCtrl.getContainer(),map.getContainer(),()=>localStorage,window);
applyMapOrientation();
updateGpsPanel();
// Re-render stale status as time passes, even if GPS fixes stop arriving.
setInterval(updateGpsPanel, 5000);

// A bullseye click always requests a one-shot recenter, while the position
// marker continues to update. The plugin's clickBehavior handles cached fixes.
trackPolyline = L.polyline([], {color: "#d72a45", weight: 3, opacity: 0.9}).addTo(map);
restoreTrackDraft();
updateGpsPanel();

controls.locateCtrl._link.addEventListener("click", () => {
  gpsFollowSuspended = false;
  gpsRecenterOnNextFix = !controls.locateCtrl._event;
  updateGpsBullseye();
}, true);
updateGpsBullseye();

function switchBaseLayer(name) {
  if (!savedMapDetails.has(name) || !layers[name]) return false;
  const layer = layers[name];
  if (!map.hasLayer(layer)) map.addLayer(layer);
  map.fire("baselayerchange", {layer});
  return true;
}

function loadSavedMaps() {
  let keys = [];
  mapStore.iterate((value, key) => {
    keys.push(key);
    createRasterLayer(key, value);
  }).then(() => {
    handleURLparams(keys);
  }).catch((err) => {
    console.log(err);
    restoreSavedMapView();
  });
}

function handleURLparams(keys) {
  let urlParams = new URLSearchParams(window.location.search);
  if (urlParams.has("map")) {
    // An explicit shared-map URL takes precedence over the last saved view.
    mapViewReady = true;
    let key = urlParams.get("map");
    key = key.includes("www.dropbox.com") ? key.replace("www.dropbox.com", "dl.dropboxusercontent.com") : key;
    if (keys.includes(key)) {
      let layer = layers[key];
      switchBaseLayer(key);
      map.fitBounds(layer.options.bounds, {animate: false});
      // begin check for updated version
      if (navigator.onLine) {
        let p = new pmtiles.PMTiles(key);
        p.getMetadata().then(metadata => {
          if (layer.options.version !== metadata.version) {
            p.getHeader().then(header => {
              gpsDialog({
                icon: "question",
                text: "There is a new version of this map. Would you like to download the update?",
                confirmButtonText: "Update",
                            showCancelButton: true,
                showCloseButton: true,
                reverseButtons: true
              }).then((result) => {
                if (result.isConfirmed) {
                  fetchFileChunked(key, metadata, header);
                }
              });
            })
          }
        }).catch((err) => {
          console.log("Error checking for updates");
        });
      }
      // end check for updated version
    } else {
      if (navigator.onLine) {
        let p = new pmtiles.PMTiles(key);
        p.getMetadata().then(metadata => {
          if (metadata.format == "pbf" || metadata.vector_layers) {
            gpsDialog({
              icon: "error",
              text: "Only raster tilesets are supported!",
              showCloseButton: true,
              showConfirmButton: false
            });
          } else {
            p.getHeader().then(header => {
              if (metadata && header) {
                layers.tempLayer = pmtiles.leafletRasterLayer(p, {
                  updateWhenIdle: false,
                  maxZoom: map.getMaxZoom(),
                  maxNativeZoom: Number(header.maxZoom),
                  attribution: metadata.attribution
                });
                map.addLayer(layers.tempLayer);
                map.fitBounds([[header.minLat, header.minLon], [header.maxLat, header.maxLon]], {animate: false});
                map.addControl(controls.savemapCtrl);
                document.getElementById("save-map-button").onclick = () => fetchFileChunked(key, metadata, header);
              }
            });
          }
        }).catch((err) => {
          gpsDialog({
            icon: "error",
            text: "There was an error loading the map referenced in the URL. Please check that it is a valid file.",
            showCloseButton: true,
            showConfirmButton: false
          });
        });
      } else {
        gpsDialog({
          icon: "error",
          text: "Cannot load new maps when offline!",
          showCloseButton: true,
          showConfirmButton: false
        });
      }
    }
  } else {
    // controls.locateCtrl.start();
    if (localStorage.getItem("map")) {
      switchBaseLayer(localStorage.getItem("map"));
    } else {
      showInfo();
    }
    // Base-layer selection may call fitBounds(); restore only afterward.
    restoreSavedMapView();
  }
}

// function fetchFile(url, metadata, header) {
//   if (navigator.onLine) {
//     gpsDialog({
//       icon: "question",
//       html: `Download the <strong>${metadata.name} (${formatSize(header.tileDataLength)})</strong> map and save to your device for offline use?`,
//       showConfirmButton: true,
//       confirmButtonText: "Save",
//   //       showCancelButton: true,
//       showCloseButton: true,
//       reverseButtons: true,
//       showLoaderOnConfirm: true,
//       preConfirm: () => {
//         return fetch(url)
//           .then(response => {
//             if (!response.ok) {
//               throw new Error(response.statusText);
//             }
//             return response.arrayBuffer();
//           })
//           .then(buffer => new Blob([buffer]))
//           .catch(error => {
//             Swal.showValidationMessage(`Request failed: ${error}`);
//           });
//       },
//       allowOutsideClick: () => !Swal.isLoading()
//     }).then((result) => {
//       if (result.isConfirmed) {
//         let name = url.split("/").slice(-1)[0];
//         let file = new File([result.value], name, {type: result.value.type});
//         saveMap(file, name, url);
//       }
//     });
//   } else {
//     gpsDialog({
//       icon: "warning",
//       text: "Must be online to download maps!",
//       toast: true,
//       timer: 2500,
//       position: "center",
//       showCloseButton: true,
//       showConfirmButton: false
//     });
//   }
// }

// ==============================================
// Chunked PWA-safe map download function
// ==============================================
async function fetchFileChunked(url, metadata, header) {
  if (!navigator.onLine) {
    gpsDialog({
      icon: "warning",
      text: "Must be online to download maps!",
      toast: true,
      timer: 2500,
      position: "center",
      showCloseButton: true,
      showConfirmButton: false
    });
    return;
  }

  // Confirm download
  const confirmed = await gpsDialog({
    icon: "question",
    html: `Download the <strong>${metadata.name} (${formatSize(header.tileDataLength)})</strong> map and save to your device for offline use?`,
    showConfirmButton: true,
    confirmButtonText: "Save",
    showCancelButton: true,
    showCloseButton: true,
    reverseButtons: true,
    showLoaderOnConfirm: true,
    preConfirm: async () => {
      try {
        const response = await fetch(url, {
          cache: "no-store"
        });
        if (!response.ok) throw new Error(response.statusText);

        // Stream the response in chunks
        const reader = response.body.getReader();
        const chunks = [];
        let receivedLength = 0;

        while(true) {
          const { done, value } = await reader.read();
          if (done) break;
          chunks.push(value);
          receivedLength += value.length;
        }

        // Concatenate chunks into one Uint8Array
        const all = new Uint8Array(receivedLength);
        let position = 0;
        for (const chunk of chunks) {
          all.set(chunk, position);
          position += chunk.length;
        }

        // Wrap in a Blob for localForage/File API
        return new Blob([all]);
      } catch (error) {
        Swal.showValidationMessage(`Request failed: ${error}`);
      }
    },
    allowOutsideClick: () => !Swal.isLoading()
  });

  if (!confirmed.isConfirmed || !confirmed.value) return;

  // Construct File and save
  const name = url.split("/").pop();
  const file = new File([confirmed.value], name, { type: confirmed.value.type });
  saveMap(file, name, url);
}

// Report only the error class, never raw exception messages or file paths.
function mapImportError(stage, error, file) {
  const name = typeof error?.name === "string" && /^[A-Za-z][A-Za-z0-9_]{0,63}$/.test(error.name) ?
    error.name : "UnknownError";
  const size = Number.isFinite(file?.size) ? " (" + formatSize(file.size) + ")" : "";
  let text;
  if (stage === "metadata" || stage === "header") {
    text = "Could not read PMTiles " + stage + size + ". Check that the file is a complete, readable raster PMTiles archive.";
  } else if (stage === "storage") {
    text = "Could not save the map to browser storage" + size + ". Existing saved maps were not deleted. Try a normal Safari tab instead of Private Browsing and check available device storage. Do not clear website data.";
    if (name === "QuotaExceededError") text = "Browser storage quota exceeded" + size + ". " + text;
    else if (["SecurityError", "InvalidStateError", "NotAllowedError", "NotSupportedError"].includes(name)) text = "Browser storage unavailable or restricted. " + text;
  } else {
    text = "The archive was saved, but the map could not be displayed. Reopen the app and select the saved map. Do not delete existing data.";
  }
  return {icon: "error", title: "Map import failed", text: text + " Error: " + name,
    showCloseButton: true, showConfirmButton: true, confirmButtonText: "OK"};
}

async function saveMap(file, name, url, inlineResult) {
  let stage = "metadata";
  try {
    const p = new pmtiles.PMTiles(new pmtiles.FileSource(file));
    const metadata = await p.getMetadata();
    if (metadata.format == "pbf" || metadata.vector_layers) {
      if (inlineResult) inlineResult({ok:false,text:"Only raster tilesets are supported!"});
      else gpsDialog({icon: "error", text: "Only raster tilesets are supported!",
        showCloseButton: true, showConfirmButton: true});
      return false;
    }
    stage = "header";
    const header = await p.getHeader();
    stage = "storage";
    // Preserve the existing URL-update key; local imports get independent IDs.
    const key = url ? url : Date.now().toString() + "-" +
      Array.from(crypto.getRandomValues(new Uint8Array(8)), b => b.toString(16).padStart(2, "0")).join("");
    const value = {
      name: metadata.name ? metadata.name : name,
      description: metadata.description ? metadata.description : "",
      attribution: metadata.attribution ? metadata.attribution : "",
      version: metadata.version ? metadata.version : "1",
      bounds: [[header.minLat, header.minLon], [header.maxLat, header.maxLon]],
      maxZoom: header.maxZoom,
      minZoom: header.minZoom,
      timestamp: Date.now(),
      pmtiles: file
    };
    const saved = await mapStore.setItem(key, value);
    stage = "display";
    createRasterLayer(key, saved, true);
    if (url) {
      map.removeControl(controls.savemapCtrl);
      if (layers.tempLayer) map.removeLayer(layers.tempLayer);
    }
    if (inlineResult) inlineResult({ok:true,text:"Map installed and ready for offline use."});
    else gpsDialog({
      icon: "success",
      text: "The map has been successfully saved to your device and can now be used offline!",
      toast: true, timer: 3000, position: "center",
      showCloseButton: false, showConfirmButton: false
    });
    return true;
  } catch (error) {
    if (inlineResult) inlineResult({ok:false,saved:stage==="display",text:mapImportError(stage,error,file).text});
    else gpsDialog(mapImportError(stage, error, file));
    return false;
  } finally {
    hideLoader();
  }
}

function createRasterLayer(key, value, addToMap) {
  let p = new pmtiles.PMTiles(new pmtiles.FileSource(value.pmtiles));
  let layer = pmtiles.leafletRasterLayer(p, {
    key: key,
    bounds: value.bounds,
    updateWhenIdle: false,
    maxZoom: map.getMaxZoom(),
    maxNativeZoom: Number(value.maxZoom),
    chartMinZoom: Number(value.minZoom),
    detectRetina: true,
    attribution: value.attribution,
    version: value.version
  });
  layers[key] = layer;
  addRasterLayer(layer, value);
  if (addToMap) {
    switchBaseLayer(key);
    fitChartCoverage(value.bounds, layer.options.chartMinZoom);
  }
}

function handleFile(file) {
  if (!file) { hideLoader(); return; }
  showLoader();
  const name = file.name.split(".").slice(0, -1).join(".");

  if (file.name.includes(".pmtiles")) {
    saveMap(file, name);
  } else if (file.name.includes(".geojson")) {
    addVectorLayer(file, name);
  } else {
    gpsDialog({
      icon: "warning",
      html: "Only <i>.pmtiles</i> and <i>.geojson</i> files are currently supported!",
      toast: true,
      timer: 2500,
      position: "center",
      showCloseButton: true,
      showConfirmButton: false
    });
    hideLoader();
  }
}

function addRasterLayer(layer, value) {
  savedMapDetails.set(layer.options.key, {name: value.name.replace(/_/g, " "), size: value.pmtiles.size});
}

function removeLayer(key, name, size) {
  gpsDialog({
    icon: "question",
    title: "Delete map?",
    text: `Permanently delete "${name}" from this device? This will free up ${formatSize(size)} of storage.`,
    showConfirmButton: true,
    confirmButtonText: "Delete",
    showCancelButton: true,
    showCloseButton: true,
    reverseButtons: true
  }).then(async (result) => {
    if (!result.isConfirmed) return;
    const layer = layers[key];
    if (!savedMapDetails.has(key) || !layer) return;
    try {
      await mapStore.removeItem(key);
    } catch (error) {
      await gpsDialog({icon: "error", text: "Map deletion failed; saved maps unchanged."});
      return;
    }
    savedMapDetails.delete(key);
    delete layers[key];
    if (localStorage.getItem("map") === key) localStorage.removeItem("map");
    if (map.hasLayer(layer)) map.removeLayer(layer);
  });
}

function addVectorLayer(file, name) {
  const reader = new FileReader();
  reader.onload = (e) => {
    let geojson = JSON.parse(reader.result);
    name = geojson.name ? geojson.name : name;
    let radius = 4;

    const layer = L.geoJSON(geojson, {
      bubblingMouseEvents: false,
      renderer: L.canvas({
        padding: 0.5,
        tolerance: 10
      }),
      style: (feature) => {
        return {
          color: feature.properties.hasOwnProperty("stroke") ? feature.properties["stroke"] : feature.properties["marker-color"] ? feature.properties["marker-color"] : feature.geometry.type == "Point" ? "#ffffff" : "#ff0000",
          opacity: feature.properties.hasOwnProperty("stroke-opacity") ? feature.properties["stroke-opacity"] : 1.0,
          weight: feature.properties.hasOwnProperty("stroke-width") ? feature.properties["stroke-width"] : feature.geometry.type == "Point" ? 1.5 : 3,
          fillColor: feature.properties.hasOwnProperty("fill") ? feature.properties["fill"] : feature.properties["marker-color"] ? feature.properties["marker-color"] : "#ff0000",
          fillOpacity: feature.properties.hasOwnProperty("fill-opacity") ? feature.properties["fill-opacity"] : feature.geometry.type != "Point" ? 0.2 : feature.geometry.type == "Point" ? 1 : "",
        };
      },
      pointToLayer: (feature, latlng) => {
        const size = feature.properties.hasOwnProperty("marker-size") ? feature.properties["marker-size"] : "medium";
        const sizes = {
          small: 4,
          medium: 6,
          large: 8
        };
        radius = sizes[size];
        return L.circleMarker(latlng, {
          radius: radius
        });
      },
      onEachFeature: (feature, layer) => {
        let table = "<div style='overflow:auto;'><table>";
        const hiddenProps = ["styleUrl", "styleHash", "styleMapHash", "stroke", "stroke-opacity", "stroke-width", "opacity", "fill", "fill-opacity", "icon", "scale", "coordTimes", "marker-size", "marker-color", "marker-symbol"];
        for (const key in feature.properties) {
          if (feature.properties.hasOwnProperty(key) && hiddenProps.indexOf(key) == -1) {
            table += `<tr><th>${key.toUpperCase()}</th><td>${formatProperty(feature.properties[key])}</td></tr>`;
          }
        }
        table += "</table></div>";
        layer.bindPopup(table, {
          autoPanPadding: [15, 15],
          maxHeight: 300,
          maxWidth: 250
        });
      }
    });

    importedOverlays.push({layer, name});
    map.addLayer(layer);
    map.fitBounds(layer.getBounds());
    hideLoader();
  }

  function formatProperty(value) {
    if (typeof value == "string" && value.startsWith("http")) {
      return `<a href="${value}" target="_blank">${value}</a>`;
    } else {
      return value;
    }
  }

  reader.readAsText(file);
}

function showLoader() {
  document.getElementById("progress-bar").style.display = "block";
}

function hideLoader() {
  document.getElementById("progress-bar").style.display = "none";
}

// Online Library credentials are independent of all local navigation data.
function bindOnlineLibrarySettings() {
  const api=globalThis.NavigationLibrary;
  const set=document.getElementById("online-token-set");
  const clear=document.getElementById("online-token-clear");
  const status=document.getElementById("online-token-status");
  const redraw=()=>{
    status.textContent=api.hasToken()?"Access token set for this session":"No access token set";
    set.disabled=api.isPending(); clear.disabled=!api.hasToken() || api.isPending();
  };
  set.addEventListener("click",async()=>{
    if(api.isPending())return;
    const response=await gpsDialog({title:"Online Library access token",input:"password",
      inputAttributes:{autocomplete:"off",autocapitalize:"none",spellcheck:"false",maxlength:"64"},
      showCancelButton:true,confirmButtonText:"Set token",
      inputValidator:value=>!/^[a-f0-9]{64}$/.test(value.trim())?"Enter the 64-character hexadecimal token":undefined});
    if(response.isConfirmed)api.setToken(response.value);
    showInfo();
    const section=document.getElementById("info-section-settings");
    if(section)section.open=true;
  });
  clear.addEventListener("click",()=>{api.signOut();redraw();});
  redraw();
}

// Info is the sole Saved Views interface; existing storage and navigation functions remain.
async function onlineProgress(title,operation){
  gpsDialog({title,showConfirmButton:false,allowOutsideClick:false,allowEscapeKey:false,didOpen:()=>Swal.showLoading()});
  return operation();
}
function onlineNotice(title,text,icon){
  return gpsDialog({title,text,icon,allowOutsideClick:false,allowEscapeKey:false,confirmButtonText:"OK"});
}

// Shared explicit GPX online UI. Adapters own local storage and parsing.
function gpxOnlineLocalStatus(adapter,record,snapshot=adapter.read()){
  if(!snapshot?.ok)return {label:"Local storage unavailable",canImport:false,match:null};
  const exact=snapshot.records.filter(r=>adapter.equal(r,record));
  if(exact.length)return {label:"Already saved locally",canImport:false,match:exact.length===1?exact[0]:null};
  if(snapshot.records.some(r=>adapter.conflict(r,record)))return {label:"Local record conflict",canImport:false,match:null};
  if(snapshot.records.length>=adapter.limit)return {label:"Local storage full",canImport:false,match:null};
  return {label:"Available to import",canImport:true,match:null};
}
function readOnlineTracks(){
  try{
    const raw=localStorage.getItem(SAVED_TRACKS_KEY),records=raw===null?[]:JSON.parse(raw);
    if(!Array.isArray(records)||records.length>SAVED_TRACK_LIMIT||records.some(r=>!r||typeof r.name!=="string"||!r.name.trim()||r.name.length>60||!Array.isArray(r.points)||!r.points.length||r.points.length>TRACK_POINT_LIMIT||!r.points.every(trackPointValid))||new Set(records.map(r=>r.name)).size!==records.length)return {ok:false,records:[]};
    return {ok:true,raw,records};
  }catch(_){return {ok:false,records:[]};}
}
const gpxNameKey=name=>name.trim().toLowerCase();
function trackOnlineAdapter(){
  return {type:"tracks",label:"Saved Track",plural:"Saved Tracks",section:"tracks",limit:SAVED_TRACK_LIMIT,read:readOnlineTracks,
    serialize:savedTrackToGpx,parse:xml=>{const parsed=parseImportedGpx(xml);if(!parsed.record)throw Error(parsed.error);return parsed.record;},
    equal:(a,b)=>gpxNameKey(a.name)===gpxNameKey(b.name)&&JSON.stringify(a.points)===JSON.stringify(b.points),
    conflict:(a,b)=>gpxNameKey(a.name)===gpxNameKey(b.name),
    import(record,before){
      const latest=readOnlineTracks();if(!latest.ok||latest.raw!==before.raw||!gpxOnlineLocalStatus(this,record,latest).canImport)return false;
      try{localStorage.setItem(SAVED_TRACKS_KEY,JSON.stringify([...latest.records,record]));return true;}catch(_){return false;}
    },
    remove(record,before){
      const latest=readOnlineTracks();if(!latest.ok||latest.raw!==before.raw)return false;
      const match=gpxOnlineLocalStatus(this,record,latest).match;
      return !!match&&deleteSavedGpsTrack(match.name);
    }};
}

// Local deletion is independent; offer remote deletion only for a verified unique match.
async function findOnlineDeletionMatch(online,adapter,record){
  if(!online?.hasToken()||online.isPending())return null;
  const candidates=(await online.listRecords(adapter.type)).filter(r=>gpxNameKey(r.name)===gpxNameKey(record.name));
  if(candidates.length!==1)return null;
  const remote=adapter.parse(await online.getRecord(adapter.type,candidates[0]));
  return adapter.equal(record,remote)?candidates[0]:null;
}
async function deleteLocalWithOnline(adapter,record,before,options={}){
  const online=globalThis.NavigationLibrary;
  let match=null,unavailable=false;
  if(online?.hasToken()&&!online.isPending()){
    try{match=await onlineProgress("Checking online copy…",()=>findOnlineDeletionMatch(online,adapter,record));}
    catch(_){unavailable=true;}
  }
  const confirm=await gpsDialog({title:options.title||"Delete "+adapter.label.toLowerCase()+"?",text:options.text||record.name,
    icon:"warning",showCancelButton:true,confirmButtonText:"Delete",focusCancel:true,
    ...(match?{input:"checkbox",inputValue:0,inputPlaceholder:"Also delete online"}:{}),
    ...(unavailable?{footer:"Online copy could not be verified. Only the local copy can be deleted."}:{})});
  if(!confirm.isConfirmed)return false;
  const unchanged=()=>{const latest=adapter.read();return !!latest?.ok&&!!before?.ok&&JSON.stringify(latest.records)===JSON.stringify(before.records)&&(before.raw===undefined||latest.raw===before.raw);};
  if(!unchanged()){await onlineNotice("Deletion not completed","Local collection changed. Select the record again.","warning");return false;}
  const both=!!match&&confirm.value===1;
  if(both){
    try{
      // Recheck the unique match and its checksum after explicit confirmation.
      const current=await onlineProgress("Verifying online copy…",()=>findOnlineDeletionMatch(online,adapter,record));
      if(!current||current.id!==match.id||current.checksum!==match.checksum||!unchanged())throw Error("The local or online copy changed. Select the record again.");
      await onlineProgress("Deleting online copy…",()=>online.deleteRecord(adapter.type,match.id));
    }catch(error){await onlineNotice("Deletion not completed",error.message+" Local copy retained.","warning");return false;}
  }
  const removed=unchanged()&&adapter.remove(record,before);
  if(both)await onlineNotice(removed?"Both copies deleted":"Online deletion acknowledged",removed?"Local copy removed. Online listings may take time to update.":"Online deletion succeeded, but the local copy could not safely be deleted.",""+(removed?"success":"warning"));
  else if(!removed)await onlineNotice("Deletion not completed","Local copy could not safely be deleted.","warning");
  return removed;
}
function viewDeletionAdapter(index){
  return {type:"views",label:"Saved View",read:()=>{const s=readNamedViewsForTransfer();return s?{ok:true,raw:s.raw,records:s.views}:{ok:false,records:[]};},
    parse:parseOnlineSavedView,
    equal:(a,b)=>gpxNameKey(a.name)===gpxNameKey(b.name)&&a.lat===b.lat&&a.lng===b.lng&&a.zoom===b.zoom,
    remove(record,before){const latest=readNamedViewsForTransfer();return !!latest&&latest.raw===before.raw&&JSON.stringify(latest.views[index])===JSON.stringify(record)&&deleteNamedView(index);}};
}

function reopenGpxInfo(adapter){
  showInfo();const section=document.getElementById("info-section-"+adapter.section);if(section)section.open=true;
}
async function exportGpxOnline(adapter,record,savedLocally=false){
  const online=globalThis.NavigationLibrary;
  try{
    if(!online.hasToken())throw Error("Set your Online Library access token in Settings first.");
    const before=adapter.read();
    if(!before.ok||!before.records.some(r=>JSON.stringify(r)===JSON.stringify(record)))throw Error("Local record changed or storage is unreadable.");
    const payload=adapter.serialize(record);if(!payload)throw Error("GPX export unavailable.");
    const matches=await onlineProgress("Checking online "+adapter.plural.toLowerCase()+"…",()=>online.listRecords(adapter.type));
    const named=matches.filter(r=>gpxNameKey(r.name)===gpxNameKey(record.name));
    let action="export",label="Available to export",target=null;
    if(named.length>1){action=null;label="Multiple online records use this name";}
    else if(named.length===1){
      target=named[0];const existing=adapter.parse(await onlineProgress("Checking online record…",()=>online.getRecord(adapter.type,target)));
      if(adapter.equal(record,existing)){action=null;label="Already saved online";}
      else{action="replace";label="Online name exists — replace?";}
    }
    const confirm=savedLocally&&action==="export"?{isConfirmed:true}:await gpsDialog({title:action==="replace"?"Replace Online "+adapter.label:"Export "+adapter.label+" Online",text:record.name+" — "+label,showCancelButton:true,confirmButtonText:action==="replace"?"Replace":"Export",didOpen:()=>{if(!action)Swal.getConfirmButton().disabled=true;}});
    if(confirm.isConfirmed&&action){
      const latest=adapter.read();
      if(!latest.ok||JSON.stringify(latest.records)!==JSON.stringify(before.records))throw Error("Local collection changed. Select the record again.");
      await onlineProgress("Saving online…",()=>action==="replace"?online.replaceRecord(adapter.type,target,payload):online.exportRecord(adapter.type,payload));
      await onlineNotice(savedLocally?"Saved locally and online":"Online save acknowledged",record.name+" is saved online.","success");
    }else if(savedLocally)await onlineNotice("Saved locally","Online copy unchanged.","info");
  }catch(error){await onlineNotice(savedLocally?"Saved locally — online save not confirmed":"Export not completed",error.message,"warning");}
  reopenGpxInfo(adapter);
}
async function manageGpxOnline(adapter){
  const online=globalThis.NavigationLibrary,footer="Recent additions or deletions may take a minute or longer to appear.";
  try{
    if(!online.hasToken())throw Error("Set your Online Library access token in Settings first.");
    const records=await onlineProgress("Loading online "+adapter.plural.toLowerCase()+"…",()=>online.listRecords(adapter.type));
    if(!records.length){await gpsDialog({title:"Online "+adapter.plural,text:"No records online.",icon:"info",footer});return;}
    const before=adapter.read();
    const choices=Object.fromEntries(records.map(r=>[r.id,r.name+(before?.records.some(x=>gpxNameKey(x.name)===gpxNameKey(r.name))?" (local name exists)":"")+" — "+r.createdAt.slice(0,10)+" — "+r.id.slice(0,8)]));
    const picked=await gpsDialog({title:"Online "+adapter.plural,input:"select",inputOptions:choices,showCancelButton:true,confirmButtonText:"Select",footer});
    if(!picked.isConfirmed)return;
    const selected=records.find(r=>r.id===picked.value);if(!selected)throw Error("Invalid selection");
    const record=adapter.parse(await onlineProgress("Checking online record…",()=>online.getRecord(adapter.type,selected)));
    const snapshot=adapter.read(),status=gpxOnlineLocalStatus(adapter,record,snapshot);
    const operation=await gpsDialog({title:"Manage Online "+adapter.label,text:selected.name+" — "+status.label,showCancelButton:true,showDenyButton:true,confirmButtonText:"Import",denyButtonText:"Delete",didOpen:()=>{if(!status.canImport)Swal.getConfirmButton().disabled=true;}});
    if(operation.isConfirmed&&status.canImport){
      if(!adapter.import(record,snapshot))throw Error("Local import failed; existing records preserved.");
      await onlineNotice("Imported locally",selected.name+" saved locally. Online record unchanged.","success");
    }else if(operation.isDenied){
      const deletionSnapshot=adapter.read(),eligible=!!gpxOnlineLocalStatus(adapter,record,deletionSnapshot).match;
      const confirm=await gpsDialog({title:"Delete Online "+adapter.label,text:selected.name,showCancelButton:true,confirmButtonText:"Delete",focusCancel:true,...(eligible?{input:"checkbox",inputValue:0,inputPlaceholder:"Also delete locally"}:{})});
      if(confirm.isConfirmed){
        await onlineProgress("Deleting online record…",()=>online.deleteRecord(adapter.type,selected.id));
        const both=eligible&&confirm.value===1;
        const removed=both&&adapter.remove(record,deletionSnapshot);
        await onlineNotice(removed?"Both copies deleted":"Online deletion acknowledged",removed?"Local copy removed. Online listings may take time to update.":both?"Online deletion succeeded, but local copy could not safely be deleted.":"Local records unchanged. Online listings may take time to update.",both&&!removed?"warning":"success");
      }
    }
  }catch(error){await onlineNotice("Online operation not completed",error.message,"warning");}
  finally{reopenGpxInfo(adapter);}
}

function bindInfoSavedViews() {
  const el = id => document.getElementById(id);
  const select=el("info-view-select"), action=el("info-view-action"), result=el("info-views-result");
  const fileInput=el("info-views-import"), exportButton=el("info-views-export");
  const online=globalThis.NavigationLibrary;
  const redraw = () => {
    const snapshot=readNamedViewsForTransfer();
    const entries=snapshot?.views || [];
    select.replaceChildren();
    entries.forEach((v,i) => {
      const option=document.createElement("option");
      option.value=String(i); option.textContent=v.name; select.appendChild(option);
    });
    savedViewsCursor=entries.length ? Math.min(savedViewsCursor,entries.length-1) : 0;
    if (entries.length) select.value=String(savedViewsCursor);
    select.disabled=!entries.length;
    for (const option of action.options) {
      option.disabled=!snapshot || (option.value==="save" ? entries.length>=SAVED_VIEWS_LIMIT :
        option.value!=="" && (!entries.length || (option.value==="export-online" && online.isPending())));
    }
    fileInput.disabled=!snapshot; exportButton.disabled=!snapshot || !entries.length;
    const capacity=el("info-views-capacity");
    capacity.hidden=!!snapshot && entries.length<SAVED_VIEWS_LIMIT;
    capacity.textContent=!snapshot ? "Saved Views storage unreadable" : entries.length>=SAVED_VIEWS_LIMIT ? "Saved Views limit reached" : "";
  };
  select.addEventListener("change",()=>{savedViewsCursor=Number(select.value);});
  exportButton.addEventListener("click",()=>{result.textContent=exportNamedViews() ? "Saved Views export prepared" : "Could not export Saved Views";});
  const exportSelectedOnline=async(savedView=null)=>{
    const savedLocally=!!savedView;
    if(online.isPending()){
      if(savedLocally){await onlineNotice("Saved locally","Online Library is busy. Use Export Online to save this view online later.","info");showInfo();}
      return;
    }
    const snapshot=readNamedViewsForTransfer();
    const selected=savedView || snapshot?.views[Number(select.value)];
    if(!selected)return;
    if(!online.hasToken()){
      if(savedLocally){await onlineNotice("Saved locally","Set your Online Library access token in Settings, then use Export Online.","info");showInfo();return;}
      result.textContent="Set your Online Library access token in Settings first.";
      const settings=el("info-section-settings"); if(settings)settings.open=true;
      return;
    }
    const payload=JSON.stringify({format:"sailing-gps-map-saved-views",version:1,views:[selected]});
    try{
      const status=await onlineProgress("Checking online views…",()=>onlineViewExportStatus(selected,online));
      const replacing=status.action==="replace";
      const response=savedLocally && status.action==="export" ? {isConfirmed:true} : await gpsDialog({title:replacing?"Replace Online Saved View":"Export Saved View Online",
        text:selected.name+" — "+status.label,
        showCancelButton:true,confirmButtonText:replacing?"Replace":"Export",
        didOpen:()=>{if(!status.action)Swal.getConfirmButton().disabled=true;}});
      if(response.isConfirmed && status.action){
        const latest=readNamedViewsForTransfer();
        if(!latest || latest.raw!==snapshot.raw)throw Error("Local Saved Views changed. Select the view again.");
        const record=await onlineProgress(replacing?"Replacing view…":"Exporting view…",()=>replacing?
          online.replaceRecord("views",status.record,payload):online.exportRecord("views",payload));
        await onlineNotice(savedLocally?"Saved locally and online":replacing?"Online view replaced":"View exported",record.name+" is saved online.","success");
      }else if(savedLocally && status.action){await onlineNotice("Saved locally","The online copy was not changed.","info");}
    }catch(error){
      await onlineNotice(savedLocally?"Saved locally — online save not confirmed":"View not exported",error.message,error.code==="identical"?"info":"error");
    }
    showInfo();
  };
  el("info-views-online-manage").addEventListener("click",async()=>{
    if(online.isPending())return;
    if(!online.hasToken()){await onlineNotice("Access token required","Set your Online Library access token in Settings first.","info");showInfo();return;}
    try{
      const records=await onlineProgress("Loading online views…",()=>online.listRecords("views"));
      if(!records.length){await gpsDialog({title:"Online Saved Views",text:"No saved views online.",icon:"info",footer:"Recent additions or deletions may take a minute or longer to appear."});showInfo();return;}
      const snapshot=readNamedViewsForTransfer();
      const choices=Object.fromEntries(records.map(r=>{
        // Name matches are only hints until the actual selected payload is verified.
        const local=snapshot?.views.some(v=>v.name.trim().toLowerCase()===r.name.trim().toLowerCase());
        return [r.id,r.name+(local?" (local name exists)":"")+" — "+r.createdAt.slice(0,10)+" — "+r.id.slice(0,8)];
      }));
      const picked=await gpsDialog({title:"Online Saved Views",input:"select",inputOptions:choices,showCancelButton:true,confirmButtonText:"Select",footer:"Recent additions or deletions may take a minute or longer to appear."});
      if(!picked.isConfirmed){showInfo();return;}
      const selectedRecord=records.find(r=>r.id===picked.value);
      if(!selectedRecord)throw Error("Invalid selection");
      const payload=await onlineProgress("Checking online view…",()=>online.getRecord("views",selectedRecord));
      const view=parseOnlineSavedView(payload);
      const localSnapshot=readNamedViewsForTransfer();
      const status=onlineViewLocalStatus(view,localSnapshot);
      const operation=await gpsDialog({title:"Manage online view",text:selectedRecord.name+" — "+status.label,
        showCancelButton:true,showDenyButton:true,confirmButtonText:"Import",denyButtonText:"Delete",
        didOpen:()=>{if(!status.canImport)Swal.getConfirmButton().disabled=true;},
        preConfirm:()=>{if(!onlineViewLocalStatus(view).canImport){Swal.showValidationMessage("This view cannot be imported into the current local collection.");return false;}return true;}});
      if(operation.isConfirmed && status.canImport){
        const imported=importNamedViewsJson(payload);
        if(!imported.ok)throw Error(imported.error);
        await onlineNotice(imported.imported?"View imported":"View not imported",imported.imported?selectedRecord.name+" saved locally. Online record unchanged.":imported.skipped?"A matching local view already exists.":"Local collection is full or the view is invalid.",imported.imported?"success":"info");
      }else if(operation.isDenied){
        const deletionSnapshot=readNamedViewsForTransfer();
        const eligible=onlineViewLocalStatus(view,deletionSnapshot).deleteIndex!==null;
        const options={title:"Delete Online Saved View",text:selectedRecord.name,showCancelButton:true,confirmButtonText:"Delete",focusCancel:true};
        if(eligible){
          options.input="checkbox"; options.inputValue=0; options.inputPlaceholder="Also delete locally";
        }
        const confirm=await gpsDialog(options);
        if(confirm.isConfirmed){
          const both=eligible && confirm.value===1;
          await onlineProgress("Deleting online view…",()=>online.deleteRecord("views",selectedRecord.id));
          if(both){
            const removed=deleteMatchedLocalView(view,deletionSnapshot);
            await onlineNotice(removed?"Both copies deleted":"Online deletion acknowledged",removed?"The local copy was removed. Online listings may take time to update.":"Online deletion succeeded, but the local copy could not be safely deleted. Check local Saved Views.",""+(removed?"success":"warning"));
          }else await onlineNotice("Online deletion acknowledged","Local views are unchanged. Online listings may take time to update.","success");
        }
      }
    }catch(error){await onlineNotice("Online operation not completed",error.message,"error");}
    showInfo();
  });
  fileInput.addEventListener("change",async()=>{
    const file=fileInput.files?.[0]; fileInput.value="";
    if (!file) return;
    if (!/\.json$/i.test(file.name) || file.size>65536) {result.textContent="Choose a JSON file no larger than 64 KB";return;}
    try {
      const imported=importNamedViewsJson(await file.text());
      redraw();
      result.textContent=imported.ok ? "Imported "+imported.imported+", skipped "+imported.skipped+", rejected "+imported.rejected : imported.error;
    } catch (_) {result.textContent="Could not read Saved Views file";}
  });
  action.addEventListener("change",async()=>{
    const value=action.value; action.value="";
    const snapshot=readNamedViewsForTransfer();
    if (!snapshot) return;
    const index=Number(select.value), selected=snapshot.views[index];
    if (value==="export-online") {if(selected)await exportSelectedOnline();return;}
    if (value==="go") {if(selected && goToNamedView(index)) Swal.close();return;}
    if (value==="save" && snapshot.views.length>=SAVED_VIEWS_LIMIT) return;
    if (value!=="save" && !selected) return;
    let response;
    if(value==="save") {
      response=await gpsDialog({title:"Save current map view",
        html:`<label class="save-view-name-label" for="save-view-name">Name</label><input id="save-view-name" class="swal2-input save-view-name" maxlength="40" autocomplete="off"><label class="save-view-online"><input type="checkbox" id="save-view-online"> Save online also</label>`,
        showCancelButton:true,confirmButtonText:"Save",
        didOpen:()=>{const field=document.getElementById("save-view-name");field.value="View "+(snapshot.views.length+1);field.focus();field.select();},
        preConfirm:()=>{const name=document.getElementById("save-view-name").value.trim();if(!name || duplicateViewName(snapshot.views,name)){Swal.showValidationMessage(!name?"Enter a view name":"A saved view with this name already exists.");return false;}return {name,online:document.getElementById("save-view-online").checked};}});
    } else if (value==="rename") {
      response=await gpsDialog({title:"Rename saved view",input:"text",
        inputValue:value==="save"?"View "+(snapshot.views.length+1):selected.name,
        inputAttributes:{maxlength:"40"},showCancelButton:true,
        inputValidator:v=>!v.trim()?"Enter a view name":duplicateViewName(snapshot.views,v,value==="rename"?index:null)?"A saved view with this name already exists. Choose another name or use Replace.":undefined});
    } else if(value==="delete") {
      await deleteLocalWithOnline(viewDeletionAdapter(index),selected,{ok:true,raw:snapshot.raw,records:snapshot.views},{title:"Delete saved view?",text:"Delete "+selected.name+"? The map is unchanged."});
      showInfo();const section=document.getElementById("info-section-views");if(section)section.open=true;return;
    } else if (value==="replace") {
      response=await gpsDialog({title:"Replace saved view?",text:"Overwrite "+selected.name+" with the current map center and zoom?",showCancelButton:true,confirmButtonText:"Replace"});
    } else return;
    let ok=true;
    if (response.isConfirmed) {
      const latest=readNamedViewsForTransfer();
      ok=!!latest && latest.raw===snapshot.raw;
      if (ok) {
        if(value==="save") {
          ok=saveNamedView(response.value.name);
          if(ok && response.value.online){const saved=readNamedViewsForTransfer()?.views[savedViewsCursor];if(saved){await exportSelectedOnline(saved);return;}await onlineNotice("Saved locally","Unable to read the saved view for online export.","warning");}
        }
        else if(value==="rename") ok=renameNamedView(index,response.value);
        else if(value==="replace") ok=saveNamedView(selected.name,index);
        else ok=deleteNamedView(index);
      }
    }
    showInfo();
    const section=document.getElementById("info-section-views");
    if(section) section.open=true;
    const notice=document.getElementById("info-views-result");
    if(notice && !ok) notice.textContent="Saved Views change failed — existing views preserved";
  });
  redraw();
}

let mapLibraryOperation=null;
let mapLibraryInstalling=false;
function cancelMapLibrary() {
  mapLibraryOperation?.abort();
  mapLibraryOperation=null;
}
function bindInfoMapLibrary(refreshMaps=()=>{}) {
  const library=globalThis.GpsMapLibrary;
  const el=id=>document.getElementById(id);
  const load=el("map-library-load"), select=el("map-library-select"), download=el("map-library-download");
  const cancel=el("map-library-cancel"), status=el("map-library-status"), progress=el("map-library-progress");
  let entries=[], installed=new Set(), checked=false;
  const selected=()=>entries.find(item=>item.id===select.value);
  const ready=()=>{
    load.disabled=false;select.disabled=!entries.length;
    download.disabled=!checked || !selected() || installed.has(select.value);
    cancel.hidden=true;
  };
  const redraw=()=>{
    const previous=select.value;
    select.replaceChildren();
    for(const entry of entries) select.add(new Option(entry.name+" · "+formatSize(entry.size)+(installed.has(entry.id)?" — Installed":""),entry.id));
    if(entries.some(item=>item.id===previous)) select.value=previous;
  };
  const selectionStatus=()=>{
    status.textContent=installed.has(select.value)?"Already installed on this device.":"Select a map to download for offline use.";
    ready();
  };
  select.onchange=selectionStatus;
  const start=()=>{
    cancelMapLibrary();
    const controller=new AbortController();
    mapLibraryOperation=controller;
    load.disabled=select.disabled=download.disabled=true;cancel.hidden=false;
    return controller;
  };
  const active=controller=>mapLibraryOperation===controller && !controller.signal.aborted;
  const finish=controller=>{if(mapLibraryOperation===controller){mapLibraryOperation=null;ready();}};
  cancel.onclick=()=>{cancelMapLibrary();progress.hidden=true;status.textContent="Cancelled — no map installed";ready();};
  load.onclick=async()=>{
    const controller=start();entries=[];installed=new Set();checked=false;select.replaceChildren();progress.hidden=true;
    status.textContent="Loading online maps…";
    try{
      const loaded=await library.loadCatalog(controller.signal);
      if(!active(controller)) return;
      status.textContent="Checking existing maps…";
      const matches=await library.findInstalled(loaded,mapStore,controller.signal);
      if(!active(controller)) return;
      entries=loaded;installed=matches;checked=true;redraw();
      status.textContent=installed.has(select.value)?"Already installed on this device.":"Select a map to download for offline use.";
    }catch(error){if(active(controller))status.textContent="Could not load library or check saved maps. Retry; existing maps unchanged.";}
    finally{finish(controller);}
  };
  download.onclick=async()=>{
    const entry=entries.find(item=>item.id===select.value);
    if(!entry || mapLibraryOperation || !checked || installed.has(entry.id)) return;
    const controller=start();
    progress.max=entry.size;progress.value=0;progress.hidden=false;
    status.textContent="Downloading "+entry.name+"…";
    try{
      status.textContent="Checking existing maps…";
      const before=await library.findInstalled([entry],mapStore,controller.signal);
      if(!active(controller)) return;
      if(before.has(entry.id)){installed.add(entry.id);redraw();progress.hidden=true;status.textContent="Already installed on this device.";return;}
      status.textContent="Downloading "+entry.name+"…";
      const file=await library.download(entry,{
        signal:controller.signal,
        onProgress:bytes=>{if(active(controller)){progress.value=bytes;status.textContent="Downloading "+Math.floor(bytes/entry.size*100)+"% ("+formatSize(bytes)+" of "+formatSize(entry.size)+")";}},
        onVerify:()=>{if(active(controller))status.textContent="Verifying SHA-256 checksum…";}
      });
      if(!active(controller)) return;
      status.textContent="Checking for duplicate installation…";
      const after=await library.findInstalled([entry],mapStore,controller.signal);
      if(!active(controller)) return;
      if(after.has(entry.id)){installed.add(entry.id);redraw();progress.hidden=true;status.textContent="Already installed on this device.";return;}
      // Installation is a separate non-cancellable local storage operation.
      cancel.hidden=true;
      mapLibraryInstalling=true;
      const form=el("map-library-load").closest("form");
      if(form) form.inert=true;
      const close=Swal.getCloseButton?.();
      if(close) close.disabled=true;
      status.textContent="Installing "+entry.name+"…";
      let result;
      try { await saveMap(file,entry.name,undefined,value=>{result=value;}); }
      finally { mapLibraryInstalling=false;if(form) form.inert=false;if(close) close.disabled=false; }
      if(!active(controller)) return;
      progress.hidden=true;
      if(result?.ok || result?.saved){
        installed.add(entry.id);redraw();refreshMaps();
        if(result.ok){
          const next=entries.find(item=>!installed.has(item.id));
          if(next) select.value=next.id;
          status.textContent=entry.name+" installed. "+(next?"Select Download & Install for the next map.":"All library maps installed.");
        }else status.textContent=result.text;
      }else status.textContent=result?.text || "Installation failed. Existing maps unchanged.";
    }catch(error){
      if(active(controller)){
        progress.hidden=true;
        status.textContent=(error?.message || "Map download failed")+" — no map installed; retry when connected.";
      }
    }finally{finish(controller);}
  };
  ready();
}
function showInfo() {
  gpsDialog({
    customClass: {
      popup: "compact-info-popup suite-ui",
      title: "info-title"
    },
    title: "Sailing GPS Map",
    html: `
      <div class="compact-info-header"><img class="info-boat-photo" src="data:image/jpeg;base64,/9j/4AAQSkZJRgABAQAASABIAAD/2wBDAAsICAoIBwsKCQoNDAsNERwSEQ8PESIZGhQcKSQrKigkJyctMkA3LTA9MCcnOEw5PUNFSElIKzZPVU5GVEBHSEX/2wBDAQwNDREPESESEiFFLicuRUVFRUVFRUVFRUVFRUVFRUVFRUVFRUVFRUVFRUVFRUVFRUVFRUVFRUVFRUVFRUVFRUX/wAARCACQAHMDASIAAhEBAxEB/8QAGwAAAgMBAQEAAAAAAAAAAAAAAwQAAQIFBgf/xAA5EAACAQMCBAQDBgUDBQAAAAABAgMABBESIQUTMUEiUWFxBjKRFFKBobHBI0Ji0eEzkvAVU3Ki8f/EABkBAAMBAQEAAAAAAAAAAAAAAAABAgMEBf/EAB8RAQEAAwEAAgMBAAAAAAAAAAABAhESIQNBEyIxBP/aAAwDAQACEQMRAD8AlVV1MV7bgVUq6lAZIqtq1VYpBml5pik8MQXPMJyc/LgZzTOKSkIe7tiOh5hH4DFTldHDPaqreNqyRVkxWaJprOmgM4qsVvSarFAYxUrVSgj1VV4q8Z6UBnFTFaxtUCknAGT5UgyBk7VRGDW8bVaKzuFQEsegFIwXIRGdzhVGSaHNbIl7ZqkqN/BclRnw40jFVxwrDFBCsin7TMqAjrpDDO3vinOJ2L2fHVicEaYXbfsNQ3wKxyz3lpcmpsvpq9G5AYbDPvXSfhVx9nilcosTYCkAk4Pc7etL8mKO4UPKroH8Rweg9PWtZlL/ABOiRFUVxTtyiuxe3iKwrtkLjPrjNSe1024njdDFnGOjD3FPotEtJxnG1ZxRWjZDgjtnY1AfAVI9aZBYqUYRMRkISKlPYOCBdGoyAb/KQckedZZYwDpZie2RijxytGeiuPuuMimYoo7jXIo0OB/pBdiPQ+tRbr+nC8EVty5RdGSOQISm2xPbbFF4bDI7xiLDOW3RiMH96ZjMdwSsqxQcs+LUxJb09auMo3EWPMjjdPDG8YCoB3OPOs7b6qQpxHhzWcqAqNJAOFzv9e9duJbRraQM7xTooDxsQpTfpn8qQNzFHcP9oxcMMrv4dXkc/wDDWTfC0thLNHHKzKevVU3OM+faoy3Z6qaleJ+IpSnFoFiGkwuABnPiDA/rXa4/PcR/Elt9pl1ywxePl74yxyPU4rzHFCxaGY/9zJPrsa9VePHefE1w7OiLyVIC7DcnpmsLbrbST6ehvApU2XD2LIqq5llkA9iD360BeEQ3lo0loZH0+DdMZfPU+mK50c0BMYWR25X86PkgdgM7DFFhvJVjEBnZbffA+737VvhLcZcaztkuqbtVltGYzSsjsAmkpqLp/SfU1zpIi91KiRphm0koSwTzI86JPeyXBYT6XBAXIUA4HTHlQVuJYw4ikdQxznO/l1rSY2eotgQSFZWDNqRT4Tj5vT0ocgVnJRNC9AK2RnrUwSMb4HatEsKqY3Jz7f5qVrTUoBvTVkEjBJOPOj6Kmj0pbBcgkYztVaSO9MaarRRsAhQDkDFK8VkVbbCKQ0hwQOgHvXQCVyr8G4vkgXzCfiay+XLWK8JuuXx+3MHw/YuUw0kzsTkfd2/IV1DEtxxWcMWObeMajgYznNT44jC8JtFT5VkwP9hH7UXh8kQ4hM8jAZgh8J3zlfKuTf6uj7MxNHNw+FoDrRRgNqB26Gq0V0IzCkGhEbQB0WM/2pZF1DowxthlwfpW/wDnz85ZfNPdwvoqtFNcupy999q6tsCuiq0U4sIPUn8BRYrTWR4GPQE42FK5SHI52ipXXPCpNRwjEZ6jpUqfyYq5qtHpU5dN8uq5VZ9jkpy6rl+lOcqq5dHY5JsojRnbooya5XB4TdcUMrdEBc+52H610eMycixK95CF/DvV/D9vptXmIOZDsQOw2/vWHy5bbfHjpzfjWEf9HQqOkynPuCKrgRMnMcZ/0YOnogqvi2/tJLVbYXEbzBgSinOPfHShfCU0U1rMzyMrDSmnJHQY7e1Y78afbsc4faAizTHEpUjGR0Bx16b+377hjflpzNZbdSXxkkEjNMBoQMa5G/30G6uIIVD6Zc5yPAx9+tPDLnLZ5zrHTXL9KrR6UxoyKrl12dOPQOpwAAxGOmKhkkOf4jbnJ360Xl1nl0bh+hiSQDAdvrUomipRuD0KPjtpIMgkb47GtHjdgDhpwv8A5CvNjgdhoQrZxkZ38Z39smijgHDt82cWon5VkPT61x910cx35OOcMjUs97CoBwSW7+VBj+JOEyzCKO+iaRugGd/yrkn4f4YdIFpC2fulzj86xJwDhsSSSNa2oRB8zq50n136fpR3T4hX4u45ouIIrYq4CZyemSf8Vxo5+OcWiSDnOluBpAZxEmP3/OvSwcH4RcRxu9rbEMBjUjZQHfG59aZX4e4Q2V+wwZH9B6/Wl0cxcvhnwfZr4r++WU43jhbQv4nqfypiwv7Xg/FbtBG0dosxCiLt4R0puTgXBYygks7ddZwPB1NK2/AbCaO+YcOSXkzMo1YUKBjCgk4pW7OTTup8TcGlxi4kGBvmJtqR41xLhs9swjuWBUZyYmCke+K5UnD+CwzEScOhVMquFljJydsnxdPassvAglwZbGLlxsANBL8xcdcfUfhSN07D4t4T9hjae8COgCyBlbqNsg474rp23HuF3cQkhvodJ+++k/Q4r538NrYXUnEZOI2o5WoGKIodKqM/ptXoBwLg7Q8z7DbjuMrjI9qvuouEeqTiFlNIscd1A7sMhVkBJ9t6McDrtXjE4Lwx5EMdlChHRhvp+lXJY2OoYWOTf7xP4/4p/kpcR7Hw+Y+tSvHNwu1Bx9jU+uT/AHqUfko4hhLqI5VGclsHSoPh/KjG7gnURiVCVXBR1yfw9aUjdpW5wBGdvAO3T2rTc/Vy9LJDvucY+nas1HlngjhDc3QT9zYD8sUG7ZJrWVWlmaOdCuR4tIIIzml+XGoUkN56dXbz9fKjCeMIqYRe51f5NAebPH+K2EzQyNE5TwlZIyPboR/w1u1+Lb23n5jWlpKcDAbVgYz039anxXJbclZ4irXWrB0uGDL646EfpXmLeS6upBHDBlifXb1Pp61W4PXt7v4+vbxFRrVYAARm2lKk/UGvP3fEri5diZbgKwAZC4Ktjpn61IeEkFje39tCoyAEbUx/Talp7YRyMIL62lUAkEhlz6dOtOcj1lXlA2uLnON9lxnzpzh1+9nI7Sc64DDGmQjA+mK50sPE4VDfZNaEZDRnWMee1ZV5iN5oEPlpY0fqPXZTiHLXTFA6ofmBkxqrsw3yfYVLpqmwNIJ2A7jNeRWF5WAa+QD+hCP1r1PD5kFlyZTFqAP8RgSxz3Bqbr6CLcBgMEhjnJUYwffvUWfvIquM52BGfxrQtpBky5mAjO0XhIPYnzoD6CvzSISARvkE0eEjPKzEkk57hDUoWJOzFh5hwKlPwemZ7iSVlLNqCjA8GkAeXWp9pkUrkK6gdGXI/WucGjyf4bn0AxRkkVMlIXAHfUKfhDrORKGlYoOnhXBA9Kksts8xkVpiQPnbAOfwoDTO6hgkoGfmOcflUYvpAHiz2brml4ZW5LSNgy6c7kq/X3oPImztcM2Rj5vwpvEJcnl4GMbHvRIYY26krnOMHqak3LXh0jBir5wOwobWU2sANGD3yDtXYCKzEE6QBnJzURdAJDgZ2OR2o6GiltDeW50pMAmdwpwDXTnitpYf4/D8vpwJdZHSgJBIxIQasdcHH61u4imgIEqOnYb0jKpwledmLl6dOQJG0nOfenIIGjiyUcBSTkD/AO1ScQdhodFdDjKt0+o3oxkstWeQQCvy80gZx1+tPdLxneQF+ayDPn0xWH1SbsXJPr+wo9sLVVkZ4tQZvDlz4R7Y33qrtrVdSKNTY8JU6VBx5ft+dALc4rssRwP6P8VKNHYXLxq0cchVhkESJg/+1SgektYOc6vdlrOdLA6cjrkgftRTlgCIsgjqwBPvmhvMoLaVbT7VWy0tpWaMKsQCDzY/3xRbeaHU/wBoiDA/KqNjf1oRKlC2X3OQoGw+tbDpGoALE9fP60jHRrfkamVmfIJUAYA+uabjeAQ6hazsQP5Bpx6kkmloJ25bHSug7fyjBPvSzTu5OpuncdNvapN0IjY5fXbSPoGQHkP6Ck5RBIQYQ6dcjr7YqoTLJIHjfUwIwuvLfnS7o8UjI5aN+hA2xSAqgMATzc7ggDatvIgJijlkdSMfLpH45oKOQgRmZlG4BoiThUIOrc/ewM0BbJIV/wBRABsGBzqFYRBJlXcAjqW2JrBGrGXJz61QDgbeInqM1UJYSHSWGQCcai3ehkwjJCknt0qHWN2iXOfesBmH8hGPKgjYunAwiNp7YbAqUIXboApWI42yVBNSg3//2Q==" alt="Sailboat under sail">Version: <b>${app.version}</b> · <a href='javascript: showCredits();'>Open Source Credits</a></div>
        <form class="compact-info-form" onsubmit="return false;">
          <details class="info-section" id="info-section-maps"><summary>Maps</summary><div class="info-section-body">
          <div class="info-setting-row"><label for="info-map-select">Map</label><select id="info-map-select" aria-label="Choose imported map"></select></div>
          <div class="info-setting-row"><label for="info-map-action">Map actions</label><select id="info-map-action"><option value="">Map actions</option><option value="delete">Delete selected map</option></select></div>
          <div id="info-overlays" hidden></div>
          <div class="gpx-picker"><label class="gpx-picker-button" for="info-map-import-file"><span>Import Map</span><input type="file" id="info-map-import-file" aria-label="Import Map"></label></div>
          <div class="track-saved-manager">
            <label class="library-heading" for="map-library-select">Online Map Library</label>
            <button type="button" id="map-library-load">↓ Load Online Maps</button>
            <select id="map-library-select" disabled aria-label="Select online map"></select>
            <button type="button" id="map-library-download" disabled>↓ Download &amp; Install</button>
            <progress id="map-library-progress" hidden aria-label="Map download progress"></progress>
            <button type="button" id="map-library-cancel" hidden>Cancel download</button>
            <div id="map-library-status" role="status" aria-live="polite">Internet required for download only.</div>
          </div>
          </div></details>
          <details class="info-section" id="info-section-gps"><summary>GPS &amp; Orientation</summary><div class="info-section-body">
          <div class="info-setting-row"><label for="gpsFollowMode">GPS Follow</label>
          <select id="gpsFollowMode">
            <option value="off" ${gpsFollowMode === "off" ? "selected" : ""}>Off (stationary map)</option>
            <option value="edge" ${gpsFollowMode === "edge" ? "selected" : ""}>Follow at Edge (10% margin)</option>
            <option value="continuous" ${gpsFollowMode === "continuous" ? "selected" : ""}>Continuous Follow</option>
          </select></div>
          <div class="info-setting-row"><label for="map-orientation">Orientation</label><select id="map-orientation" ${typeof map.setBearing !== "function" ? "disabled" : ""}>
            <option value="north" ${mapOrientation === "north" ? "selected" : ""}>North-up</option>
            <option value="track" ${mapOrientation === "track" ? "selected" : ""}>Track-up</option>
          </select></div>
          <small>Dragging pauses GPS follow until the bullseye is tapped.</small>
          </div></details>
          <details class="info-section" id="info-section-recording"><summary>Track Recording</summary><div class="info-section-body">
            <div id="track-status" role="status"></div>
            <select id="recording-action" aria-label="Recording actions">
              <option value="">Recording actions</option>
              <option id="track-start" value="start">Start</option>
              <option id="track-stop" value="stop">Stop</option>
              <option id="track-save" value="save">Save</option>
              <option id="track-discard" value="discard">Discard</option>
            </select>
            <small>Records are collected every 30 seconds or after 10 meters of movement while the app is running in the foreground.</small>
          </div></details>
          <details class="info-section" id="info-section-tracks"><summary>Saved Tracks</summary><div class="info-section-body">
            <div class="track-saved-manager">
              <label for="track-saved-select">Saved tracks</label>
              <select id="track-saved-select" aria-label="Select a saved track"></select>
              <div id="track-selected-summary" role="status"></div>
              <select id="saved-track-action" aria-label="Saved track actions">
                <option value="">Saved track actions</option>
                <option id="track-show" value="show">Show track</option>
                <option id="track-export" value="export">Export GPX</option>
                <option id="track-export-online" value="export-online">Export Online</option>
                <option id="track-delete" value="delete">Delete saved track</option>
              </select>
              <div class="gpx-picker">
              <label class="gpx-picker-button" id="track-import" for="track-import-file"><span>Import track GPX</span><input type="file" id="track-import-file" aria-label="Import track GPX" aria-describedby="track-import-result"></label>
              <div class="gpx-import-result" id="track-import-result" role="status" aria-live="polite"></div>
              <button type="button" id="track-online-manage">Manage Online Tracks</button>
            </div>
            </div>
          </div></details>
          <details class="info-section" id="info-section-waypoints"><summary>Waypoints</summary><div class="info-section-body">
            <div id="waypoint-status" role="status"></div>
            <label for="waypoint-filter">Visibility</label>
            <select id="waypoint-filter"><option value="all">Show all</option><option value="none">Hide all</option></select>
            <label for="waypoint-select">Saved waypoints</label>
            <select id="waypoint-select"></select>
            <select id="waypoint-action" aria-label="Waypoint actions">
              <option value="">Waypoint actions</option>
              <option value="mark">Mark current GPS position</option>
              <option value="inspect">Inspect / edit / delete</option>
              <option value="export-one">Export selected GPX</option>
              <option value="export-all">Export all GPX</option>
              <option value="export-online">Export Online</option>
            </select>
            <div class="gpx-picker">
              <label class="gpx-picker-button" id="waypoint-import" for="waypoint-import-file"><span>Import waypoint GPX</span><input type="file" id="waypoint-import-file" aria-label="Import waypoint GPX" aria-describedby="waypoint-import-result"></label>
              <div class="gpx-import-result" id="waypoint-import-result" role="status" aria-live="polite"></div>
              <button type="button" id="waypoint-online-manage">Manage Online Waypoints</button>
            </div>
            <small>Right-click or hold the chart to add a pin. GPX transfers waypoints between browsers; tracks are separate.</small>
          </div></details>
          <details class="info-section" id="info-section-views"><summary>Saved Views</summary><div class="info-section-body">
            <div id="info-views-capacity" role="status"></div>
            <label for="info-view-select">Saved views</label>
            <select id="info-view-select"></select>
            <select id="info-view-action" aria-label="Saved view actions">
              <option value="">Saved view actions</option><option value="go">Go to view</option>
              <option value="save">Save current view</option><option value="replace">Replace</option>
              <option value="rename">Rename</option><option value="delete">Delete</option>
              <option value="export-online">Export Online</option>
            </select>
            <button type="button" class="info-view-export" id="info-views-export">Export All Views to File</button>
            <button type="button" class="info-view-export" id="info-views-online-manage">Manage Online Views</button>
            <div class="gpx-picker"><label class="gpx-picker-button" for="info-views-import"><span>Import Views from File</span><input type="file" id="info-views-import" aria-label="Import Views from File" aria-describedby="info-views-result"></label></div>
            <div class="gpx-import-result" id="info-views-result" role="status" aria-live="polite"></div>
          </div></details>
          <details class="info-section" id="info-section-settings"><summary>Settings</summary><div class="info-section-body">
          <label class="wake-row" for="wakelockCheckbox"><input type="checkbox" id="wakelockCheckbox" ${wakeLock ? "checked" : ""}> Keep Screen Awake</label>
          <label class="wake-row" for="waypoint-auto-show"><input type="checkbox" id="waypoint-auto-show" checked> Automatically show new waypoint types</label>
          <button type="button" id="reset-instrument-position" class="info-view-export">Reset Instrument Position</button>
          <div id="online-token-status" role="status" aria-live="polite"></div>
          <button type="button" id="online-token-set" class="info-view-export">Set Online Library Access Token</button>
          <button type="button" id="online-token-clear" class="info-view-export">Sign Out of Online Library</button>
          </div></details>
        </form>
    `,
    allowOutsideClick:()=>!mapLibraryInstalling,
    allowEscapeKey:()=>!mapLibraryInstalling,
    willClose: cancelMapLibrary,
    didOpen: () => {
      const mapImport = document.getElementById("info-map-import-file");
      mapImport.addEventListener("change", () => {
        const file = mapImport.files?.[0];
        mapImport.value = "";
        if (!file) return;
        Swal.close();
        handleFile(file);
      });
      const mapSelect = document.getElementById("info-map-select");
      const mapAction = document.getElementById("info-map-action");
      const refreshMaps=()=>{
      mapSelect.replaceChildren();
      const placeholder = document.createElement("option");
      placeholder.value = ""; placeholder.textContent = savedMapDetails.size ? "Choose map" : "No imported maps";
      mapSelect.appendChild(placeholder);
      for (const [key, details] of [...savedMapDetails].sort((a,b) => a[1].name.localeCompare(b[1].name))) {
        const option = document.createElement("option");
        option.value = key; option.textContent = details.name;
        mapSelect.appendChild(option);
        if (map.hasLayer(layers[key])) mapSelect.value = key;
      }
      placeholder.disabled = true;
      mapSelect.disabled = !savedMapDetails.size;
      mapAction.disabled = !savedMapDetails.has(mapSelect.value);
      };
      refreshMaps();
      bindInfoMapLibrary(refreshMaps);
      mapSelect.addEventListener("change", () => {
        switchBaseLayer(mapSelect.value);
        mapAction.disabled = !savedMapDetails.has(mapSelect.value);
      });
      mapAction.addEventListener("change", () => {
        const action = mapAction.value; mapAction.value = "";
        const key = mapSelect.value; const details = savedMapDetails.get(key);
        if (action === "delete" && details) removeLayer(key, details.name, details.size);
      });
      const overlayBox = document.getElementById("info-overlays");
      if (importedOverlays.length) {
        overlayBox.hidden = false;
        for (const {layer, name} of importedOverlays) {
          const label = document.createElement("label"); label.className = "wake-row";
          const checkbox = document.createElement("input"); checkbox.type = "checkbox"; checkbox.checked = map.hasLayer(layer);
          checkbox.addEventListener("change", () => checkbox.checked ? map.addLayer(layer) : map.removeLayer(layer));
          label.append(checkbox, document.createTextNode(name)); overlayBox.appendChild(label);
        }
      }
      const trackStatus = document.getElementById("track-status");
      const start = document.getElementById("track-start");
      const stop = document.getElementById("track-stop");
      const save = document.getElementById("track-save");
      const discard = document.getElementById("track-discard");
      const deleteSaved = document.getElementById("track-delete");
      const showSaved = document.getElementById("track-show");
      const exportSaved = document.getElementById("track-export");
      const savedSelect = document.getElementById("track-saved-select");
      const importFile = document.getElementById("track-import-file");
      const importResult = document.getElementById("track-import-result");
      const selectedSummary = document.getElementById("track-selected-summary");
      const redrawTrack = () => {
        trackStatus.textContent = trackStatusText();
        start.disabled = trackState !== "idle";
        stop.disabled = trackState !== "recording";
        save.disabled = trackState !== "stopped" || trackPoints.length === 0;
        discard.disabled = trackState !== "stopped" || trackPoints.length === 0;
        const selected = savedSelect.value || displayedSavedTrackName;
        savedSelect.replaceChildren();
        for (const entry of readSavedTracks()) {
          const option = document.createElement("option");
          option.value = entry.name;
          option.textContent = entry.name;
          savedSelect.appendChild(option);
        }
        if (Array.from(savedSelect.options).some(option => option.value === selected)) {
          savedSelect.value = selected;
        }
        const hasSaved = savedSelect.options.length > 0;
        savedSelect.disabled = !hasSaved;
        deleteSaved.disabled = !hasSaved;
        exportSaved.disabled = !hasSaved;
        document.getElementById("track-export-online").disabled = !hasSaved || globalThis.NavigationLibrary.isPending();
        showSaved.disabled = !hasSaved || trackState !== "idle";
        showSaved.textContent = hasSaved && isSavedTrackDisplayed(savedSelect.value) ?
          "Hide track" : "Show track";
        selectedSummary.textContent = selectedTrackSummary(savedSelect.value);
      };
      const actionHandlers = new Map();
      const bindAction = (option, handler) => actionHandlers.set(option, handler);
      for (const id of ["recording-action", "saved-track-action"]) {
        const select = document.getElementById(id);
        select.addEventListener("change", () => {
          const option = select.selectedOptions[0];
          select.value = "";
          if (option && !option.disabled) actionHandlers.get(option)?.();
        });
      }
      importFile.addEventListener("change", async () => {
        const file = importFile.files?.[0];
        importFile.value = "";
        if (!file) return;
        importResult.textContent = "Importing GPX…";
        if (!/\.gpx$/i.test(file.name) || file.size > 2000000) {
          importResult.textContent = "Choose a GPX file smaller than 2 MB";
          return;
        }
        try {
          const xml = await file.text();
          const fallback = file.name.replace(/\.gpx$/i, "") || "Imported track";
          const result = importGpxText(xml, fallback);
          if (!result.ok) importResult.textContent = result.error;
          else { redrawTrack(); savedSelect.value = result.name; redrawTrack(); importResult.textContent = "Imported track: " + result.name; }
        } catch (error) {
          importResult.textContent = "Could not read GPX file; saved tracks unchanged";
        }
      });
      savedSelect.addEventListener("change", redrawTrack);
      bindAction(showSaved, () => {
        const name = savedSelect.value;
        if (isSavedTrackDisplayed(name)) hideGpsTrack();
        else showSavedGpsTrack(name);
        redrawTrack();
      });
      bindAction(exportSaved, () => {
        const name = savedSelect.value;
        if (!exportSavedGpsTrack(name)) {
          trackStatus.textContent = "GPX export unavailable — recording preserved";
        }
      });
      bindAction(document.getElementById("track-export-online"),()=>{const r=readOnlineTracks().records.find(t=>t.name===savedSelect.value);if(r)exportGpxOnline(trackOnlineAdapter(),r);});
      document.getElementById("track-online-manage").onclick=()=>manageGpxOnline(trackOnlineAdapter());
      bindAction(start, () => { startGpsTrack(); redrawTrack(); });
      bindAction(stop, () => { stopGpsTrack(); redrawTrack(); });
      bindAction(discard, async () => {
        const result = await gpsDialog({
          icon: "warning", title: "Discard unsaved track?",
          text: "This removes only the unsaved recording. Saved tracks are retained.",
          showCancelButton: true, confirmButtonText: "Discard"
        });
        if (result.isConfirmed) {
          discardGpsTrack();
          // SweetAlert replaces Info; user can reopen it to continue.
        }
      });
      bindAction(deleteSaved, async () => {
        const name=savedSelect.value,adapter=trackOnlineAdapter(),before=adapter.read();
        const record=before.records.find(t=>t.name===name);if(!record)return;
        await deleteLocalWithOnline(adapter,record,before,{title:"Delete saved track?",text:`Delete "${name}" permanently from this browser?`});
        reopenGpxInfo(adapter);
      });
      bindAction(save, async () => {
        const suggested = `Track ${new Date().toLocaleString()}`;
        const result = await gpsDialog({
          title: "Save Track",
          html: '<label class="save-view-name-label" for="save-track-name">Track name</label><input id="save-track-name" class="swal2-input save-view-name" maxlength="60"><label class="save-view-online"><input type="checkbox" id="save-track-online"> Save online also</label>',
          showCancelButton: true, showCloseButton: true, confirmButtonText:"Save",
          didOpen:()=>{const field=document.getElementById("save-track-name");field.value=suggested;field.focus();field.select();},
          preConfirm:()=>{const name=document.getElementById("save-track-name").value.trim();if(!name){Swal.showValidationMessage("Enter a track name");return false;}return {name,online:document.getElementById("save-track-online").checked};}
        });
        if(result.isConfirmed){
          if(!saveGpsTrack(result.value.name))await gpsDialog({icon:"warning",text:trackStatusText()});
          else if(result.value.online){const r=readOnlineTracks().records.find(t=>t.name===result.value.name);if(r)await exportGpxOnline(trackOnlineAdapter(),r,true);else await onlineNotice("Saved locally","Unable to read saved track for online export.","warning");}
        }
      });
      redrawTrack();
      globalThis.bindWaypointInfo?.();
      bindInfoSavedViews();
      bindOnlineLibrarySettings();
      document.getElementById("gpsFollowMode").addEventListener("change", (event) => {
        setGpsFollowMode(event.target.value);
      });
      document.getElementById("map-orientation").addEventListener("change", event => setMapOrientation(event.target.value));
      document.getElementById("reset-instrument-position").addEventListener("click",()=>gpsInstrumentPosition?.reset());
      const checkbox = document.getElementById("wakelockCheckbox");
      checkbox.addEventListener("change", (e) => {
        if (e.target.checked) {
          acquireLock();
        } else {
          releaseLock();
        }
      });
    },
    // preConfirm: () => {
    //   const checkbox = document.getElementById("wakelockCheckbox");
    //   checkboxState = checkbox.checked;
    // },
    showCloseButton: true,
    showConfirmButton: false,
    showCancelButton: false,
    footer: `<div class="info-learn-footer"><a class="gps-dialog-button info-learn-more" href="https://github.com/richard-mauri/sailing-gps-map" target="_blank" rel="noopener noreferrer">Learn More</a><span style='font-size:smaller;'><i>Maps made available through this app are provided for informational and planning purposes only. Not responsible for the misuse or misrepresentation of any maps or this app.</i></span></div>`
  });
}

function showCredits() {
  gpsDialog({
    showCloseButton: true,
    showConfirmButton: false,
    title: "Open Source Credits",
    html: `<a href='https://github.com/bmcbride/gps-map' target='_blank' rel='noopener noreferrer'>Original GPS Map by bmcbride</a><br>
          <a href='https://leafletjs.com/' target='_blank'>Leaflet JS</a><br>
          <a href='https://github.com/tomickigrzegorz/leaflet-rotate' target='_blank'>Leaflet Rotate (MIT)</a><br>
          <a href='https://github.com/domoritz/leaflet-locatecontrol' target='_blank'>Leaflet Locate</a><br>
          <a href='https://docs.protomaps.com/pmtiles/' target='_blank'>Protomaps PMTiles</a><br>
          <a href='https://localforage.github.io/localForage/' target='_blank'>localForage</a><br>
          <a href='https://github.com/GoogleChrome/workbox/' target='_blank'>Workbox</a><br>
          <a href='https://sweetalert2.github.io/' target='_blank'>sweetalert2</a><br>
          <a href='https://icomoon.io/' target='_blank'>IcoMoon Icons</a><br>
          <a href='https://www.flaticon.com/free-icons/route' title="route icons">Route icons created by redempticon - Flaticon</a>`
  });
}

function formatSize(bytes) {
  let size = bytes / 1000;
  if (size > 1000) {
    size = `${(size/1000).toFixed(1)} MB`;
  } else {
    size = `${size.toFixed(1)} KB`;
  }
  return size;
}

const dropArea = document.getElementById("map");

["dragenter", "dragover", "dragleave", "drop"].forEach((eventName) => {
  dropArea.addEventListener(eventName, (e) => {
    e.preventDefault();
    e.stopPropagation();
  }, false);
});

["dragenter", "dragover"].forEach((eventName) => {
  dropArea.addEventListener(eventName, showLoader, false);
});

["dragleave", "drop"].forEach(eventName => {
  dropArea.addEventListener(eventName, hideLoader, false);
});

dropArea.addEventListener("drop", (e) => {
  const file = e.dataTransfer.files[0];
  handleFile(file);
}, false);

function acquireLock() {
  navigator.wakeLock.request("screen").then((wakeLockSentinel) => {
    // Store the resolved WakeLockSentinel object
    wakeLock = wakeLockSentinel;
    // alert("Screen Wake Lock acquired");
  }).catch((err) => {
    console.error(`${err.name}: ${err.message}`);
    // alert("error");
  });
}

// To release the lock later
function releaseLock() {
  if (wakeLock !== null) {
    wakeLock.release().then(() => {
      wakeLock = null;
      // alert("Screen Wake Lock released");
    });
  }
}