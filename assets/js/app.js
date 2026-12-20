// One local dialog entry point for every application-owned SweetAlert.
function gpsDialog(options) {
  const custom=options.customClass || {};
  const destructive=/^(Delete(?: Online| Both)?|Discard|Replace|Remove)$/i.test(options.confirmButtonText || "");
  const denyDestructive=/^(Delete(?: Online| Both)?|Discard|Remove)$/i.test(options.denyButtonText || "");
  const classes=(...values)=>values.filter(Boolean).join(" ");
  return Swal.fire({...options,buttonsStyling:false,customClass:{
    ...custom,popup:classes("gps-suite-dialog",custom.popup),
    confirmButton:classes("gps-dialog-button",destructive?"gps-dialog-danger":"",custom.confirmButton),
    cancelButton:classes("gps-dialog-button",custom.cancelButton),
    denyButton:classes("gps-dialog-button",denyDestructive?"gps-dialog-danger":"",custom.denyButton)
  }});
}
// Both loaded waypoint sources use the same inspection layout. Source POIs
// are read-only, even if a dialog result is programmatically confirmed.
function waypointInspectionOptions(w,categoryLabel,{readOnly=false,website=null,onMove,configureSave}={}){
  return {
    titleText:w.name,
    html:'<div class="waypoint-editor"><p id="wp-detail"></p><p id="wp-created" hidden></p><p id="wp-description" hidden></p><p id="wp-website" hidden></p>' +
      '<button type="button" class="gps-dialog-button" id="wp-move"'+(readOnly?' disabled':'')+'>Move</button>' +
      '<button type="button" class="gps-dialog-button" id="wp-save" disabled>Save</button><p id="wp-save-status" role="status" aria-live="polite"></p></div>',
    showCancelButton:true,showDenyButton:true,showCloseButton:true,
    confirmButtonText:"Edit",denyButtonText:"Remove",cancelButtonText:"Close",
    customClass:{popup:"waypoint-inspection-popup"},
    focusConfirm:!readOnly,focusCancel:readOnly,
    ...(readOnly?{preConfirm:()=>false,preDeny:()=>false}:{}),
    didOpen:()=>{
      const popup=Swal.getPopup();
      // Move the existing buttons into the real SweetAlert action footer.
      // DOM order also establishes keyboard traversal order.
      Swal.getActions().append(Swal.getConfirmButton(),popup.querySelector("#wp-move"),
        popup.querySelector("#wp-save"),Swal.getDenyButton(),Swal.getCancelButton());
      popup.querySelector("#wp-detail").textContent=categoryLabel+" · "+w.lat.toFixed(6)+", "+w.lon.toFixed(6);
      if(readOnly){
        Swal.getConfirmButton().disabled=true;
        Swal.getDenyButton().disabled=true;
        popup.querySelector("#wp-move").disabled=true;
        popup.querySelector("#wp-save").disabled=true;
        popup.querySelector("#wp-save-status").textContent="Online waypoint — read-only.";
        if(website){
          const row=popup.querySelector("#wp-website"),link=document.createElement("a");
          link.textContent=website;link.href=website;link.target="_blank";
          link.rel="noopener noreferrer";link.referrerPolicy="no-referrer";link.className="online-waypoint-website";
          row.append(link);row.hidden=false;
        }
        return;
      }
      const created=popup.querySelector("#wp-created"),description=popup.querySelector("#wp-description");
      created.textContent="Created: "+w.created;created.hidden=false;
      description.textContent=w.notes;description.hidden=false;
      popup.querySelector("#wp-move").onclick=onMove;
      configureSave(popup,w);
    }
  };
}

// Shared display-only geographic range for the instrument and POI picker.
// Leaflet's geographic bounding rectangle is also the POI query envelope.
// Approximate east-west length along its midpoint parallel, north-south
// meridian length, in statute miles. No dependency on GPS or network.
function chartViewportBounds(chart){
  if(!chart?._loaded)return null;
  const b=chart.getBounds();
  return {west:b.getWest(),south:b.getSouth(),east:b.getEast(),north:b.getNorth()};
}
function chartViewportRange(b){
  if(!b||![b.west,b.south,b.east,b.north].every(Number.isFinite))return null;
  const dx=b.east-b.west,dy=b.north-b.south;
  if(dx<0||dx>360||dy<0||b.south< -90||b.north>90)return null;
  const milesPerDegree=6371000*Math.PI/180/1609.344;
  return {width:dx*milesPerDegree*Math.cos((b.south+b.north)*Math.PI/360),height:dy*milesPerDegree};
}
function formatChartViewportRange(b,roundDown=false){
  const r=chartViewportRange(b);
  if(!r)return "";
  const format=n=>{
    if(n<.1)return (roundDown?Math.floor(n*5280):Math.round(n*5280))+" ft";
    const precision=n<10?10:1;
    const v=(roundDown?Math.floor(n*precision):Math.round(n*precision))/precision;
    return String(v)+" mi";
  };
  // Use one unit suffix when both axes use the same unit.
  const w=format(r.width),h=format(r.height);
  return w.endsWith(" mi")&&h.endsWith(" mi")?w.slice(0,-3)+" × "+h:
    w.endsWith(" ft")&&h.endsWith(" ft")?w.slice(0,-3)+" × "+h:w+" × "+h;
}

const app = {
  version: "2.8.0",
  // NEXT: match the app.js precache revision; FINISH: set build to "".
  build: "12.20.26.1"
}

function appBuildSuffix(build=app.build) {
  return build ? " · Build " + build : "";
}

const mapStore = localforage.createInstance({
  name: "maps",
  storeName: "saved_maps"
});

let layers = {};
const savedMapDetails = new Map();
const importedOverlays = [];
let streetMap = null;
let mapSourceBadge = null;
const SCREEN_AWAKE_KEY = "gpsKeepScreenAwake";
let keepScreenAwake = false;
try { keepScreenAwake = localStorage.getItem(SCREEN_AWAKE_KEY) === "true"; } catch (_) {}
let pocketActive = false;
let pocketOverlay, pocketCancelHold;
let screenWake = null;

// A single sentinel, independent of the persisted preference. Async requests
// may finish after a stop/visibility change; discard those stale acquisitions.
function createScreenWakeController({request, visible, changed}) {
  let desired = false, sentinel = null, pending = null, state = "off", generation = 0;
  const report = value => { state = value; changed(value); };
  const actual = () => sentinel && !sentinel.released;
  function sync(wanted) {
    desired = !!wanted;
    const ticket = ++generation;
    if (!desired || !visible()) {
      const old = sentinel; sentinel = null;
      if (old && !old.released) Promise.resolve().then(()=>old.release()).catch(()=>{});
      report(desired ? "suspended" : "off");
      return pending || Promise.resolve();
    }
    if (actual()) { report("active"); return Promise.resolve(); }
    if (!request) { report("unsupported"); return Promise.resolve(); }
    if (pending) return pending;
    report("requesting");
    pending = Promise.resolve().then(()=>request()).then(lock=>{
      if (!desired || !visible() || ticket !== generation) {
        return Promise.resolve().then(()=>lock.release()).catch(()=>{}).then(()=>{
          if (desired && visible()) report("requesting");
        });
      }
      if (lock.released) { report("released"); return; }
      sentinel = lock;
      lock.addEventListener("release",()=>{
        if (sentinel !== lock) return;
        sentinel = null;
        report(!desired ? "off" : visible() ? "released" : "suspended");
      });
      report("active");
    }).catch(()=>{
      if (ticket === generation) report(desired && visible() ? "unavailable" : desired ? "suspended" : "off");
    }).finally(()=>{
      pending = null;
      if (ticket !== generation && desired && visible() && !actual()) sync(true);
    });
    return pending;
  }
  return {sync, state:()=>actual() ? "active" : state === "active" ? "released" : state};
}

function wakeStatusText() {
  const state = screenWake?.state() || "off";
  return ({active:"Screen awake",off:"Screen wake lock off",requesting:"Requesting screen wake lock…",
    released:"Screen wake lock released",suspended:"Screen wake lock suspended",
    unsupported:"Screen wake lock unsupported",unavailable:"Screen wake lock unavailable"})[state];
}

function updateWakeStatus() {
  if (typeof document === "undefined") return;
  globalThis.TrackingDiagnostics?.notify("transition","wake-lock",screenWake?.state()||"off");
  for (const id of ["wake-lock-status","recording-wake-status","pocket-wake-status"]) {
    const el = document.getElementById(id);
    if (el) el.textContent = wakeStatusText();
  }
}

function syncScreenWake() {
  if (typeof document === "undefined" || typeof navigator === "undefined") return;
  if (!screenWake) screenWake = createScreenWakeController({
    request: navigator.wakeLock?.request ? ()=>navigator.wakeLock.request("screen") : null,
    visible: ()=>document.visibilityState === "visible", changed:updateWakeStatus
  });
  // Explicit temporary demand never writes the user's permanent preference.
  screenWake.sync(keepScreenAwake || trackState === "recording" || pocketActive);
}

function setKeepScreenAwake(value) {
  keepScreenAwake = !!value;
  try { localStorage.setItem(SCREEN_AWAKE_KEY, String(keepScreenAwake)); } catch (_) {}
  syncScreenWake();
}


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
const GPS_ACQUISITION_KEY = "gpsAcquisitionEnabled";
function readGpsAcquisitionPreference() {
  try { return localStorage.getItem(GPS_ACQUISITION_KEY) !== "false"; }
  catch (_) { return true; }
}
let gpsAcquisitionEnabled = readGpsAcquisitionPreference();
let gpsStartupAttempted = false;

function setGpsAcquisition(enabled, control) {
  // Finish recording explicitly before switching off the GPS watch.
  if (!enabled && trackState === "recording") return false;
  gpsStartupAttempted = true;
  gpsAcquisitionEnabled = !!enabled;
  try { localStorage.setItem(GPS_ACQUISITION_KEY, String(gpsAcquisitionEnabled)); } catch (_) {}
  if (gpsAcquisitionEnabled && !gpsLocateActive) control.start();
  else if (!gpsAcquisitionEnabled && gpsLocateActive) control.stop();
  return true;
}

function startGpsOnStartup(control) {
  if (gpsStartupAttempted) return false;
  gpsStartupAttempted = true;
  if (!gpsAcquisitionEnabled || gpsLocateActive) return false;
  control.start();
  // Startup respects the saved follow mode; no forced one-shot recenter.
  gpsRecenterOnNextFix = false;
  return true;
}

function prepareBullseyeTap(control) {
  gpsStartupAttempted = true;
  gpsFollowSuspended = false;
  gpsRecenterOnNextFix = !control._event;
  if (!gpsLocateActive) {
    setGpsAcquisition(true, control);
    return true; // handled with the same Locate start API
  }
  updateGpsBullseye();
  // LocateControl toggles OFF if clicked while active without its first fix.
  // Consume this click while waiting; the next fix will recenter.
  return !control._event;
}

function gpsAcquisitionSettingState() {
  return {enabled:gpsAcquisitionEnabled, disabled:trackState === "recording",
    status:!gpsAcquisitionEnabled ? "GPS off — tap bullseye or Start to enable" :
      gpsLocateActive ? gpsPanelData().status : "GPS unavailable — tap bullseye to retry"};
}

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
  // Only Large Speed uses these sizing classes; normal readings retain their font.
  panel.classList.toggle("gps-speed-wide", info.speed.length >= 5);
  panel.classList.toggle("gps-speed-extra-wide", info.speed.length >= 6);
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
  globalThis.TrackingDiagnostics?.notify("raw",event);
  if (!gpsLocateActive || !event || !event.latlng ||
      !Number.isFinite(event.latlng.lat) || !Number.isFinite(event.latlng.lng)) {
    globalThis.TrackingDiagnostics?.notify("filter","invalid location callback");return;
  }
  gpsLastFix = {latlng: {lat: event.latlng.lat, lng: event.latlng.lng},
    speed: event.speed, timestamp: event.timestamp};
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
  link.setAttribute("aria-label", description + "; double-tap for track recording");
  link.title = description + "; double-click for track recording";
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
    const north = document.querySelector(".map-north-indicator");
    if (north) {
      north.setAttribute("aria-pressed", String(mapOrientation === "track"));
      north.querySelector(".map-north-needle").style.transform = `rotate(${bearing}deg)`;
    }
  }
}
function setMapOrientation(mode) {
  if (mode !== "north" && mode !== "track") return;
  if (mode === "track" && typeof map.setBearing !== "function") return;
  mapOrientation = mode;
  try { localStorage.setItem(ORIENTATION_KEY, mode); } catch (error) {}
  applyMapOrientation();
  if (typeof document !== "undefined") {
    const selector = document.getElementById("map-orientation");
    if (selector) selector.value = mode;
    const label = document.querySelector(".gps-panel-orientation");
    if (label) label.textContent = mode === "track" ? "Track-up" : "North-up";
  }
}

function bindNorthOrientationShortcut(button, toggle, now = () => performance.now()) {
  let firstTap = null, touchStart = null;
  const tap = source => {
    const time = now();
    if (firstTap?.source === source && time - firstTap.time <= 400) {
      firstTap = null;
      toggle();
    } else {
      firstTap = {source, time};
    }
  };
  button.addEventListener("touchstart", event => {
    touchStart = event.touches.length === 1 ? event.changedTouches[0] : null;
  });
  button.addEventListener("touchcancel", () => { touchStart = firstTap = null; });
  button.addEventListener("touchend", event => {
    const end = event.changedTouches[0];
    const start = touchStart;
    touchStart = null;
    if (!start || event.touches.length || start.identifier !== end.identifier ||
        Math.hypot(end.clientX - start.clientX, end.clientY - start.clientY) > 12) {
      firstTap = null;
      return;
    }
    event.preventDefault(); // Suppress the compatibility click for this touch tap.
    tap("touch");
  }, {passive: false});
  button.addEventListener("click", event => {
    if (event.detail > 0) tap("click");
    else {
      firstTap = null;
      toggle();
    }
  });
  button.addEventListener("dblclick", event => event.stopPropagation());
}


// Foreground-only track recording reuses the GPS fix stream. A persisted
// working draft survives a page reload, but is never auto-resumed after reload.
const TRACK_DRAFT_KEY = "gpsTrackDraft";
const SAVED_TRACKS_KEY = "gpsSavedTracks";
const TRACK_POINT_LIMIT = 5000;
const SAVED_TRACK_LIMIT = 12;
const TRACK_MIN_DISTANCE_M = 10;
const TRACK_MAX_GAP_MS = 30000;
const TRACK_INTERRUPTION_MS = 60000;
const TRACK_MAX_ACCURACY_M = 30;
let trackState = "idle";
let trackPoints = [];
let trackPolyline = null;
let trackGapPolyline = null;
let trackNotice = "";
let draftTrackingHistory = null;
let diagnosticStorageWarning = false;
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

function writeTrackDraft(points,history=draftTrackingHistory) {
  // Optional diagnostics must never make an otherwise writable fix fail.
  if(history){
    try{
      localStorage.setItem(TRACK_DRAFT_KEY,JSON.stringify({points,diagnostics:history}));
      diagnosticStorageWarning=false;return true;
    }catch(_){diagnosticStorageWarning=true;}
  }
  try {
    localStorage.setItem(TRACK_DRAFT_KEY, JSON.stringify({points}));
    return true;
  } catch (error) {
    return false;
  }
}

// Significant events only. Preserve the last successful draft on diagnostic-only failure.
function persistTrackDiagnosticEvent(snapshot){
  if(trackState!=="recording")return;
  const history=globalThis.TrackingDiagnostics?.toLocal?.(snapshot);
  if(!history)return;
  draftTrackingHistory=history;
  if(!trackPoints.length)return;
  try{
    localStorage.setItem(TRACK_DRAFT_KEY,JSON.stringify({points:trackPoints,diagnostics:history}));
    diagnosticStorageWarning=false;
  }catch(_){diagnosticStorageWarning=true;}
}
function readTrackDiagnostics(record){
  return globalThis.TrackingDiagnostics?.validateLocal?.(record?.diagnostics)||null;
}

const navigationNameKey=name=>name.trim().toLowerCase();
const trackIdValid = id => typeof id === "string" && /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/.test(id);
const trackKey = track => track.id || (trackIdValid(track.name)?"legacy:"+track.name:track.name);
const sameTrack = (a,b) => a.id && b.id ? a.id === b.id : !a.id && !b.id && navigationNameKey(a.name) === navigationNameKey(b.name);

function trackPickerLabel(track,tracks) {
  const others=tracks.filter(item=>item!==track&&navigationNameKey(item.name)===navigationNameKey(track.name));
  if(!others.length)return track.name;
  if(!track.id)return track.name+" — Legacy";
  let length=8;
  while(others.some(item=>item.id?.slice(0,length)===track.id.slice(0,length)))length++;
  return track.name+" — "+track.id.slice(0,length);
}

function renameLoadedTrack(record,name,notes=record.notes||'') {
  const records=readSavedTracksForLoad();
  const index=records?.findIndex(item=>trackKey(item)===trackKey(record)&&JSON.stringify(item)===JSON.stringify(record));
  if(index===undefined||index<0)throw Error("Loaded track changed. Select it again.");
  if(!validOnlineTrack({...record,name}))throw Error("Enter a valid track name.");
  if(notes&&!globalThis.NavigationLibrary.trackCodec.notesOK(notes))throw Error('Enter valid track notes within the size limit.');
  const updated={...record,id:record.id||globalThis.crypto.randomUUID(),name};
  if(notes)updated.notes=notes;
  else delete updated.notes;
  records[index]=updated;
  localStorage.setItem(SAVED_TRACKS_KEY,JSON.stringify(records));
  if(displayedSavedTrackName===trackKey(record))displayedSavedTrackName=updated.id;
  return updated;
}

async function inspectTrack(record,saveChanges,{notesEditable=true}={}) {
  const metrics=savedTrackMetrics(record.points);
  let draft={name:record.name,notes:record.notes||''};
  const readDraft=()=>({name:document.getElementById('inspect-track-name').value,notes:document.getElementById('inspect-track-notes').value});
  while(true){
    const result=await gpsDialog({
      title:"Inspect / Edit track",
      html:'<label class="save-view-name-label" for="inspect-track-name">Name</label><input id="inspect-track-name" class="swal2-input save-view-name" maxlength="60"><label class="save-view-name-label" for="inspect-track-notes">Notes</label><textarea id="inspect-track-notes" class="swal2-textarea save-view-name" rows="3" maxlength="300"></textarea><dl id="inspect-track-details"></dl>',
      showCancelButton:true,showDenyButton:true,denyButtonText:"Tracking Diagnostics",confirmButtonText:"Save changes",focusConfirm:false,showLoaderOnConfirm:true,
      allowOutsideClick:()=>!Swal.isLoading(),allowEscapeKey:()=>!Swal.isLoading(),
      preDeny:readDraft,
      didOpen:()=>{
        document.getElementById("inspect-track-name").value=draft.name;
        const notesField=document.getElementById("inspect-track-notes");
        notesField.value=draft.notes;
        notesField.readOnly=!notesEditable;
        if(!notesEditable)notesField.placeholder="Online notes require an updated Worker";
        const details=document.getElementById("inspect-track-details");
        for(const [label,value] of [
          ["Track ID",record.id||"Assigned on first edit or save"],
          ["Recorded at",new Date(record.points[0][2]).toLocaleString()],
          ["Points",record.points.length],
          ["Elapsed time",metrics?formatTrackElapsed(metrics.elapsedMs):"Unavailable"],
          ["Distance",metrics?metrics.miles.toFixed(2)+" mi"+(metrics.gaps?" (GPS gaps excluded)":""):"Unavailable"],
          ["Average speed",formatTrackAverageSpeed(metrics)]
        ]){
          const term=document.createElement("dt"),description=document.createElement("dd");
          term.textContent=label;description.textContent=value;details.append(term,description);
        }
      },
      preConfirm:async()=>{
        const changes=readDraft();
        changes.name=changes.name.trim();
        if(changes.notes&&!globalThis.NavigationLibrary.trackCodec.notesOK(changes.notes)){
          Swal.showValidationMessage("Shorten the notes or remove unsupported characters.");
          return false;
        }
        try{
          return changes.name===record.name&&changes.notes===(record.notes||'')&&record.id?record:await saveChanges(changes);
        }catch(error){Swal.showValidationMessage(error.message);return false;}
      }
    });
    if(!result.isDenied)return trackKey(result.isConfirmed?result.value:record);
    draft=result.value;
    await showTrackDiagnostics(record,{backToInspect:true});
  }
}

function validLoadedTrack(t) {
  return t && (t.id === undefined || trackIdValid(t.id)) && typeof t.name === "string" &&
    t.name.length > 0 && t.name.length <= 60 &&
    Array.isArray(t.points) && t.points.length > 0 &&
    t.points.length <= TRACK_POINT_LIMIT && t.points.every(trackPointValid);
}

function readSavedTracks() {
  try {
    const records = JSON.parse(localStorage.getItem(SAVED_TRACKS_KEY));
    if (!Array.isArray(records)) return [];
    return records.filter(validLoadedTrack).slice(0, SAVED_TRACK_LIMIT);
  } catch (error) {
    return [];
  }
}

// Loading must not replace an unreadable or invalid existing collection.
function readSavedTracksForLoad() {
  try {
    const raw = localStorage.getItem(SAVED_TRACKS_KEY);
    const records = raw === null ? [] : JSON.parse(raw);
    if (!Array.isArray(records) || records.length > SAVED_TRACK_LIMIT ||
        !records.every(validLoadedTrack) ||
        new Set(records.map(trackKey)).size !== records.length) return null;
    return records;
  } catch (error) {
    return null;
  }
}

// Derive gaps from existing timestamps; do not alter stored samples.
function splitTrackSegments(points) {
  const solid = [], gaps = [];
  let segment = [];
  for (let i=0; i<points.length; i++) {
    const p = points[i], xy = [p[0],p[1]];
    if (i && p[2] - points[i-1][2] > TRACK_INTERRUPTION_MS) {
      if (segment.length) solid.push(segment);
      gaps.push([[points[i-1][0],points[i-1][1]],xy]);
      segment = [];
    }
    segment.push(xy);
  }
  if (segment.length) solid.push(segment);
  return {solid,gaps};
}

function renderTrackLine() {
  if (!trackPolyline || !map) return;
  const {solid,gaps} = splitTrackSegments(trackLineVisible ? trackPoints : []);
  trackPolyline.setLatLngs(solid);
  trackGapPolyline?.setLatLngs(gaps);
}

// Existing saved format: [latitude, longitude, milliseconds since epoch].
// Distance is the sum of consecutive observed fixes outside recording gaps.
const trackMetricsCache = new WeakMap();
function savedTrackMetrics(points) {
  if (!Array.isArray(points) || !points.length) return null;
  if (trackMetricsCache.has(points)) return trackMetricsCache.get(points);
  if (!points.every(trackPointValid)) return null;
  let distance = 0, gaps = 0;
  for (let index = 1; index < points.length; index++) {
    const dt = points[index][2] - points[index - 1][2];
    if (dt < 0) return null;
    if (dt > TRACK_INTERRUPTION_MS) gaps++;
    else distance += trackDistanceMeters(points[index - 1], points[index]);
  }
  const elapsedMs = points[points.length - 1][2] - points[0][2];
  if (!Number.isFinite(elapsedMs) || elapsedMs < 0) return null;
  const result = {miles: distance / 1609.344, elapsedMs, gaps};
  trackMetricsCache.set(points,result);
  return result;
}

function formatTrackAverageSpeed(metrics) {
  if (!metrics || metrics.elapsedMs <= 0) return "Unavailable";
  return (metrics.miles / (metrics.elapsedMs / 3600000)).toFixed(1) + " mph";
}

function formatTrackElapsed(milliseconds) {
  const total = Math.floor(milliseconds / 1000);
  const hours = Math.floor(total / 3600);
  const minutes = Math.floor(total % 3600 / 60);
  const seconds = total % 60;
  return hours ? `${hours}h ${String(minutes).padStart(2, "0")}m ${String(seconds).padStart(2, "0")}s` :
    minutes ? `${minutes}m ${String(seconds).padStart(2, "0")}s` :
      `${seconds}s`;
}

function displayedTrackSummary() {
  if (trackState === "recording" || trackState === "stopped") {
    const metrics = savedTrackMetrics(trackPoints);
    if (!metrics) return trackState === "recording" ? "Waiting for first fix" : "";
    const now = Date.now();
    const live = trackState === "recording";
    const elapsed = live ? Math.max(metrics.elapsedMs, now - trackPoints[0][2]) : metrics.elapsedMs;
    const interrupted = metrics.gaps || (live && now - trackPoints[trackPoints.length-1][2] > TRACK_INTERRUPTION_MS);
    return formatTrackSummary(metrics, elapsed, interrupted);
  }
  if (!trackLineVisible || !displayedSavedTrackName) return "";
  return selectedTrackSummary(displayedSavedTrackName);
}

function formatTrackSummary(metrics, elapsed=metrics.elapsedMs, interrupted=metrics.gaps) {
  return metrics ? metrics.miles.toFixed(2) + " mi · " + formatTrackElapsed(elapsed) + (interrupted ? " · gaps" : "") : "";
}

function selectedTrackSummary(name) {
  const record = readSavedTracks().find(item => trackKey(item) === name);
  if (!record) return "";
  const metrics = savedTrackMetrics(record.points);
  return metrics ? formatTrackSummary(metrics) : "";
}

// Native, versioned single-track transport; no conversion of GPS fixes.
function validOnlineTrack(record) {
  return !!record && typeof record === "object" && !Array.isArray(record) &&
    Object.keys(record).every(k=>["id","name","points","diagnostics","notes"].includes(k)) && (record.id === undefined || trackIdValid(record.id)) && typeof record.name === "string" &&
    !!record.name.trim() && record.name.length <= 60 &&
    (record.notes===undefined||globalThis.NavigationLibrary.trackCodec.notesOK(record.notes)) &&
    !/[\u0000-\u0008\u000b\u000c\u000e-\u001f\ufffe\uffff]|[\ud800-\udbff](?![\udc00-\udfff])|(?<![\ud800-\udbff])[\udc00-\udfff]/u.test(record.name) &&
    Array.isArray(record.points) && record.points.length > 0 && record.points.length <= TRACK_POINT_LIMIT &&
    record.points.every((p,i) => trackPointValid(p) && Number.isSafeInteger(p[2]) &&
      p[2] <= 8640000000000000 && (!i || p[2] >= record.points[i-1][2]));
}
async function savedTrackToJson(record,includeDiagnostics=false) {
  if(!validOnlineTrack(record))return null;
  const codec=globalThis.NavigationLibrary.trackCodec,points={name:record.name,points:record.points};
  return includeDiagnostics?codec.encodeWithDiagnostics(points,readTrackDiagnostics(record)):codec.encode(points);
}
async function parseSavedTrackJson(text,metadata) {
  const decoded=await globalThis.NavigationLibrary.trackCodec.decodeWithDiagnostics(text);
  if(!metadata?.notes&&!decoded.diagnosticsUnavailable)return decoded.record;
  return {...decoded.record,...(metadata?.notes?{notes:metadata.notes}:{}),
    ...(decoded.diagnosticsUnavailable?{diagnosticsUnavailable:true}:{})};
}

function isSavedTrackDisplayed(name) {
  return trackState === "idle" && trackLineVisible &&
    displayedSavedTrackName === name;
}

// Switching saved tracks never mutates the stored array or an unsaved draft.
// If recording/stopped with unsaved points, keep its displayed line untouched.
function showSavedGpsTrack(name) {
  if (trackState !== "idle") return false;
  const selected = readSavedTracks().find(t => trackKey(t) === name);
  if (!selected) return false;
  displayedSavedTrackName = trackKey(selected);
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
  trackNotice = `Track hidden: ${readSavedTracks().find(t=>trackKey(t)===displayedSavedTrackName)?.name||"Track"}`;
  renderTrackLine();
  updateGpsPanel();
  return true;
}

function trackStatusText() {
  if (trackNotice) return trackNotice;
  if (trackState === "recording") return `Recording · ${trackPoints.length} fixes`+(diagnosticStorageWarning?" · diagnostic history storage unavailable":"");
  if (trackState === "stopped") return `Stopped · ${trackPoints.length} fixes — Load before starting another`+(diagnosticStorageWarning?" · diagnostic history storage unavailable":"");
  return "Not recording";
}

function startGpsTrack() {
  if (trackState !== "idle") return false;
  if (!gpsLocateActive) { trackNotice = "Activate GPS bullseye before starting"; return false; }
  if (!writeTrackDraft([],null)) { trackNotice = "Device storage unavailable — recording not started"; return false; }
  draftTrackingHistory=null;diagnosticStorageWarning=false;
  trackPoints = [];
  displayedSavedTrackName = null;
  trackLineVisible = true;
  trackState = "recording";
  globalThis.TrackingDiagnostics?.setObserver?.(persistTrackDiagnosticEvent);
  globalThis.TrackingDiagnostics?.notify("start");
  globalThis.TrackingDiagnostics?.notify("transition","visibility",globalThis.document?.visibilityState||"unknown");
  trackNotice = "";
  syncScreenWake();
  renderTrackLine();
  updateGpsPanel();
  return true;
}

function stopGpsTrack() {
  if (trackState !== "recording") return false;
  globalThis.TrackingDiagnostics?.notify("stop");
  globalThis.TrackingDiagnostics?.setObserver?.(null);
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
  syncScreenWake();
  updateGpsPanel();
  return true;
}

// Activate the existing Locate control; never create a second GPS watch.
function startTrackFromControl(activateGps) {
  if (trackState !== "idle") return false;
  if (!gpsLocateActive) activateGps();
  return startGpsTrack();
}

function recordingControlState() {
  return {label:trackState === "recording" ? "Stop" : "Start",
    recovery:trackState === "stopped" && trackPoints.length > 0,
    disabled:trackState !== "idle" && trackState !== "recording"};
}

// First click runs the Locate handler immediately; consume only the second.
function bindBullseyeRecordingShortcut(link, recenter, shortcut, now=()=>Date.now()) {
  let lastTap = null;
  link.addEventListener("click", event => {
    const time = now();
    if (event.detail > 0 && lastTap !== null && time >= lastTap && time-lastTap <= 400) {
      lastTap = null;
      event.preventDefault();
      event.stopImmediatePropagation();
      shortcut();
      return;
    }
    lastTap = event.detail > 0 ? time : null;
    if (recenter() === true) {
      event.preventDefault();
      event.stopImmediatePropagation();
    }
  }, true);
  link.addEventListener("dblclick", event => {
    event.preventDefault();
    event.stopImmediatePropagation();
  }, true);
}

let trackShortcutPending = false;
async function confirmTrackShortcut(activateGps) {
  if (trackShortcutPending) return;
  trackShortcutPending = true;
  try {
    const before = trackState;
    if (before === "stopped") {
      await gpsDialog({icon:"info",title:"Recording needs attention",
        text:"Open Info → Tracks → Track Recording to Load or Discard the stopped draft."});
      return;
    }
    const stopping = before === "recording";
    const result = await gpsDialog({
      title:stopping ? "Stop track recording?" : "Start track recording?",
      text:stopping ? "Stop and load the completed recording locally." : "Record your movement while GPS is active.",
      showCancelButton:true, confirmButtonText:stopping ? "Stop" : "Start",
      cancelButtonText:"Cancel", focusCancel:true
    });
    if (!result.isConfirmed || trackState !== before) return;
    if (stopping) {
      const name=stopTrackFromInfo();
      if(globalThis.TrackingDiagnostics)await showStoppedTrackReview(name);
      else if (trackState === "stopped") await gpsDialog({icon:"warning",text:trackStatusText()});
    } else if (!startTrackFromControl(activateGps)) {
      await gpsDialog({icon:"warning",text:trackStatusText()});
    }
  } finally {
    trackShortcutPending = false;
  }
}

// Explicit Stop loads locally, never uploads. Automatic safety stops retain
// the draft and their existing notices for manual recovery.
function stopTrackFromInfo() {
  if (!stopGpsTrack() || trackState !== "stopped") return null;
  const saved = readSavedTracksForLoad();
  if (!saved) {
    trackNotice = "Track collection unreadable — draft retained; Load or Discard";
    return null;
  }
  if (saved.length >= SAVED_TRACK_LIMIT) {
    trackNotice = "Loaded track list full — draft retained; remove a track then Load, or Discard";
    return null;
  }
  const base = `Track ${new Date(trackPoints[0][2]).toISOString().slice(0,19).replace("T"," ")} UTC`;
  const names = new Set(saved.map(t => t.name.trim().toLowerCase()));
  let name = base;
  for (let n = 2; names.has(name.toLowerCase()); n++) name = `${base} (${n})`;
  return saveGpsTrack(name) ? displayedSavedTrackName : null;
}

// Same renderer as Pocket Mode; historical view never reads current GPS state.
async function showTrackDiagnostics(record,{stopped=false,loaded=false,warning=false,recovery=false,backToInspect=false}={}){
  const history=readTrackDiagnostics(record),metrics=savedTrackMetrics(record.points||[]);
  const trackName=record.name||"Stopped recording";
  const editable=stopped&&loaded;
  const onlineSave=editable&&canUseSavedRecords()&&navigator.onLine!==false;
  const includeDefault=!!history?.events.some(e=>e.severity==="warning"||e.severity==="error");
  function applyName(){
    if(!editable)return {};
    const name=document.getElementById("track-review-name-input").value.trim()||trackName;
    const saved=readOnlineTracks().records.find(t=>trackKey(t)===trackKey(record));
    if(!saved||JSON.stringify(saved.points)!==JSON.stringify(record.points))throw Error("Loaded track changed; select it again.");
    return {saved:name===saved.name?saved:renameLoadedTrack(saved,name),includeDiagnostics:!!document.getElementById("track-review-include")?.checked};
  }
  const submit=()=>{
    try{return applyName();}
    catch(error){Swal.showValidationMessage(error.message);return false;}
  };
  const result=await gpsDialog({
    titleText:stopped?"Recording complete":"Tracking Diagnostics",
    html:'<div class="track-review">'+(editable?'<label class="save-view-name-label" for="track-review-name-input">Track name</label><input class="swal2-input save-view-name" id="track-review-name-input" maxlength="60">':'<p id="track-review-name"></p>')+'<p id="track-review-summary"></p><p id="track-review-count"></p><p id="track-review-note"></p><div class="tracking-diagnostic-history track-history-review" tabindex="0" role="region" aria-label="Tracking diagnostic history"></div>'+ (onlineSave&&history?'<label class="waypoint-move-online"><input type="checkbox" id="track-review-include"> Include tracking diagnostics</label>':'')+'</div>',
    confirmButtonText:backToInspect?"Back":onlineSave?"Save Online":stopped&&loaded?"Keep Loaded":"Close",
    showDenyButton:onlineSave,denyButtonText:"Keep Loaded",focusDeny:onlineSave,
    showCloseButton:true,customClass:{popup:"track-review-popup"},
    preConfirm:submit,preDeny:submit,
    didOpen:()=>{
      const include=document.getElementById("track-review-include");if(include)include.checked=includeDefault;
      if(editable)document.getElementById("track-review-name-input").value=trackName;
      else document.getElementById("track-review-name").textContent=trackName;
      document.getElementById("track-review-summary").textContent=metrics?formatTrackSummary(metrics)+" · "+record.points.length+" fixes":"No GPS fixes recorded";
      document.getElementById("track-review-count").textContent=globalThis.TrackingDiagnostics?.summary?.(history)||"Tracking diagnostics unavailable";
      document.getElementById("track-review-note").textContent=
        (warning?"Diagnostic history could not be retained locally. ":"")+
        (stopped?(loaded?(onlineSave&&history?"Track loaded. Choose whether to include diagnostic history when saving online.":"Track loaded."):metrics?"Draft retained; use Load or Discard in Track Recording.":"No track created."):
          history?"Recorded history, not current GPS status.":record.diagnosticsUnavailable?"Saved tracking diagnostics could not be read.":backToInspect?"":"This track has no readable diagnostic history.");
      const container=Swal.getHtmlContainer().querySelector(".tracking-diagnostic-history");
      if(history)globalThis.TrackingDiagnostics.createHistory(container)({...history,revision:0});
      else container.textContent=backToInspect&&!record.diagnosticsUnavailable?"No tracking diagnostics saved.":"History unavailable.";
    }
  });
  if(backToInspect)return;
  if(onlineSave&&result.isConfirmed&&result.value?.saved){
    await saveNavigationOnline(trackOnlineAdapter(),result.value.saved,false,true,result.value.includeDiagnostics);
    return;
  }
  const key=trackKey(result.value?.saved||record);
  reopenNavigationInfo(trackOnlineAdapter(),key);
  if(recovery||(!loaded&&stopped)){
    const pane=document.getElementById("info-section-recording");if(pane)pane.open=true;
  }else{
    const select=document.getElementById("track-saved-select");
    if(select&&Array.from(select.options).some(o=>o.value===key)){
      select.value=key;select.dispatchEvent(new Event("change"));
    }
  }
}
async function showStoppedTrackReview(name){
  const saved=name?readSavedTracks().find(t=>trackKey(t)===name):null;
  const record=saved?{...saved,diagnostics:readTrackDiagnostics(saved)||draftTrackingHistory}:
    {name:"Stopped recording",points:trackState==="stopped"?trackPoints:[],diagnostics:draftTrackingHistory};
  await showTrackDiagnostics(record,{stopped:true,loaded:!!saved,warning:diagnosticStorageWarning});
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
      event.accuracy)) {
    const previous=trackPoints[trackPoints.length-1];
    const abnormal=!trackPointValid(point)?"invalid fix":Number.isFinite(event.accuracy)&&
      (event.accuracy<0||event.accuracy>TRACK_MAX_ACCURACY_M)?"reported accuracy outside accepted range":
      previous&&point[2]<previous[2]?"nonmonotonic point timestamp":null;
    globalThis.TrackingDiagnostics?.notify("filter",abnormal);return;
  }
  globalThis.TrackingDiagnostics?.notify("filter",null);
  if (trackPoints.length >= TRACK_POINT_LIMIT) {
    stopGpsTrack();
    trackNotice = "Track limit reached — Load current track";
    return;
  }
  // Commit the draft before changing the displayed track, to prevent silent loss.
  const next = [...trackPoints, point];
  if (!writeTrackDraft(next)) {
    stopGpsTrack();
    trackNotice = "Storage full — track stopped; load existing fixes";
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
    trackNotice = "Could not discard draft; device storage blocked";
    return false;
  }
  trackState = "idle";
  trackPoints = [];
  draftTrackingHistory=null;diagnosticStorageWarning=false;
  displayedSavedTrackName = null;
  trackLineVisible = true;
  trackNotice = "Recording discarded";
  renderTrackLine();
  updateGpsPanel();
  return true;
}

// Delete exactly one named saved track, never the working draft.
function deleteSavedGpsTrack(name) {
  if (typeof name !== "string") return false;
  const saved = readSavedTracksForLoad();
  const removed=saved?.find(t=>trackKey(t)===name);
  if(!removed)return false;
  const remaining = saved.filter(t => trackKey(t) !== name);
  try {
    localStorage.setItem(SAVED_TRACKS_KEY, JSON.stringify(remaining));
  } catch (error) {
    trackNotice = "Could not remove loaded track; no changes made";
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
  trackNotice = `Removed track: ${removed.name}`;
  updateGpsPanel();
  return true;
}

function saveGpsTrack(name) {
  if (trackState !== "stopped" || !trackPoints.length ||
      typeof name !== "string" || !name.trim() || name.trim().length > 60) return false;
  const cleanName = name.trim();
  const saved = readSavedTracksForLoad();
  if (!saved) {
    trackNotice = "Track collection unreadable — draft retained; Load or Discard";
    return false;
  }
  if (saved.length >= SAVED_TRACK_LIMIT) {
    trackNotice = "Track list full"; return false;
  }
  const record={id:globalThis.crypto.randomUUID(),name:cleanName,points:trackPoints};
  if(draftTrackingHistory)record.diagnostics=draftTrackingHistory;
  try {
    localStorage.setItem(SAVED_TRACKS_KEY, JSON.stringify([...saved,record]));
    if(record.diagnostics)diagnosticStorageWarning=false;
  } catch (error) {
    // Preserve the track if its points fit but the optional history does not.
    if(!record.diagnostics){trackNotice="Track could not be loaded; draft retained";return false;}
    delete record.diagnostics;
    try{
      localStorage.setItem(SAVED_TRACKS_KEY,JSON.stringify([...saved,record]));
      diagnosticStorageWarning=true;
    }catch(_){trackNotice="Track could not be loaded; draft retained";return false;}
  }
  // Clear draft only after savedTracks write succeeds.
  try { localStorage.removeItem(TRACK_DRAFT_KEY); } catch (error) {}
  trackState = "idle";
  displayedSavedTrackName = record.id;
  trackLineVisible = true;
  trackNotice = `Loaded track: ${cleanName}`+(diagnosticStorageWarning?" — diagnostics could not be retained locally":"");
  // Keep the completed track visible until the next recording starts.
  // A new recording clears the overlay without disturbing stored tracks.
  updateGpsPanel();
  return true;
}

function restoreTrackDraft() {
  trackPoints = readTrackDraft();
  draftTrackingHistory=null;diagnosticStorageWarning=false;
  if(trackPoints.length)try{draftTrackingHistory=readTrackDiagnostics(JSON.parse(localStorage.getItem(TRACK_DRAFT_KEY)));}catch(_){}
  displayedSavedTrackName = null;
  trackLineVisible = true;
  if (trackPoints.length) {
    trackState = "stopped";
    trackNotice = "Recovered recording — Load before starting another";
  } else {
    // Show newest saved track at startup, with explicit user hide/show afterward.
    const saved = readSavedTracks();
    const newest = saved[saved.length - 1];
    displayedSavedTrackName = newest ? trackKey(newest) : null;
    trackPoints = newest ? newest.points.map(point => [...point]) : [];
  }
  renderTrackLine();
  updateGpsPanel();
}

// User dragging is intentional inspection; do not pull the chart back until
// the next bullseye click. Programmatic panTo does not emit dragstart.
function suspendGpsFollow() {
  gpsFollowSuspended = true;
  gpsRecenterOnNextFix = false;
  updateGpsBullseye();
}
map.on("dragstart", suspendGpsFollow);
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
    trackNotice = "GPS stopped — track preserved; Load before starting another";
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
// Observe raw errors before LocateControl can swallow watch timeouts or stop recording.
map.on("locationerror", event=>globalThis.TrackingDiagnostics?.notify("error",event));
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
  if (!mapViewReady || map.streetInspection) return;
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
  if(!snapshot)return {label:"Device storage unreadable",canImport:false,deleteIndex:null};
  const sameName=v=>v.name.trim().toLowerCase()===view.name.trim().toLowerCase();
  const sameViewport=v=>v.lat===view.lat && v.lng===view.lng && v.zoom===view.zoom;
  const exact=[], names=[];
  snapshot.views.forEach((v,i)=>{if(sameName(v)){names.push(i);if(sameViewport(v))exact.push(i);}});
  if(exact.length)return {label:"Already loaded",canImport:false,deleteIndex:exact.length===1 && names.length===1?exact[0]:null};
  if(names.length)return {label:"Loaded name conflict",canImport:false,deleteIndex:null};
  if(snapshot.views.some(sameViewport))return {label:"Matching viewport already loaded",canImport:false,deleteIndex:null};
  if(snapshot.views.length>=SAVED_VIEWS_LIMIT)return {label:"Device storage full",canImport:false,deleteIndex:null};
  return {label:"Available to load",canImport:true,deleteIndex:null};
}
async function onlineViewExportStatus(view,online){
  const name=v=>v.name.trim().toLowerCase();
  const records=await online.listRecords("views");
  const matches=records.filter(r=>name(r)===name(view));
  if(matches.length===0)return {action:"export",label:"Available to save"};
  if(matches.length>1)return {action:null,label:"Multiple saved records use this name. Delete unwanted duplicates first."};
  const record=matches[0];
  const remote=parseOnlineSavedView(await online.getRecord("views",record));
  if(name(remote)!==name(view))throw Error("Saved record changed. Reload and try again.");
  if(remote.lat===view.lat && remote.lng===view.lng && remote.zoom===view.zoom)
    return {action:null,label:"Already saved"};
  return {action:"replace",label:"A saved view with this name has a different viewport.",record};
}
function parseOnlineSavedView(payload){
  const data=JSON.parse(payload);
  if(!data || data.format!=="sailing-gps-map-saved-views" || data.version!==1 ||
    !Array.isArray(data.views) || data.views.length!==1 || !validSavedView(data.views[0]))throw Error("Invalid saved view");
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
  if (!snapshot) return fail("Existing loaded views unreadable — nothing loaded");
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
        return fail("Loaded views storage changed or blocked — nothing loaded");
    } catch (_) { return fail("Loaded views storage unavailable — nothing loaded"); }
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
        replaceIndex >= views.length || view.name!==views[replaceIndex].name) return false;
    views[replaceIndex] = view;
    if (!writeNamedViews(views)) return false;
    savedViewsCursor = replaceIndex;
  }
  return true;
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
  try { localStorage.setItem("map", e.layer.options.key); } catch (_) {}
  map.bounds = e.layer.options.bounds || null;
  renderMapSourceStatus();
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
    const street = Object.values(layers).find(layer =>
      layer.options?.onlineStreetMap && map.hasLayer(layer));
    const max = activeChartLayer() ? chartScaleCeiling(map.getCenter().lat) :
      street ? street.options.maxZoom : CHART_GLOBAL_MAX_ZOOM;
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
    div.innerHTML = "<button id='save-map-button'>Load Map</button>";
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
      <span class="gps-panel-reading"><span class="gps-speed-label">SOG</span> <strong class="gps-panel-speed">—</strong> <span class="gps-speed-unit">mph</span></span>
    </div>
    <div class="gps-panel-body"><div class="gps-panel-values">
      <div class="gps-panel-position">—</div>
      <div class="gps-panel-orientation" aria-live="polite">${mapOrientation === "track" ? "Track-up" : "North-up"}</div>
      <div class="gps-panel-viewport" title="Approximate east–west × north–south chart bounds">View: —</div>
      <div class="gps-panel-track-summary" hidden></div>
      <div class="gps-scale-slot"></div>
    </div><button type="button" class="map-north-indicator" aria-label="Track-up orientation" aria-pressed="${mapOrientation === "track"}" title="Double-tap to toggle North-up and Track-up"><span class="map-north-needle" aria-hidden="true">↑<br>N</span></button></div>`;
    bindNorthOrientationShortcut(panel.querySelector(".map-north-indicator"), () => {
      setMapOrientation(mapOrientation === "north" ? "track" : "north");
    });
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
    position: "bottomright"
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
function bindGpsInstrumentPosition(instrument, chart, storage, viewport, attribution=null) {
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
    const credit=attribution?.textContent?.trim()?attribution.getBoundingClientRect():null;
    return {left,top,width:Math.max(0,c.right-inset("--instrument-safe-right")-left-p.width),
      height:Math.max(0,c.bottom-inset("--instrument-safe-bottom")-top-p.height),
      panelWidth:p.width,panelHeight:p.height,credit,
      baseX:p.left-dx,baseY:p.top-dy};
  };
  const translate=(x,y,b)=>{
    x=clamp(x,b.left,b.left+b.width);
    y=clamp(y,b.top,b.top+b.height);
    const credit=b.credit, gap=4;
    // Only reserve space when the two controls actually intersect. Prefer
    // moving above the bottom-right credit; left is the fallback if needed.
    if(credit && credit.width>0 && credit.height>0 &&
      x+b.panelWidth+gap>credit.left && x-gap<credit.right &&
      y+b.panelHeight+gap>credit.top && y-gap<credit.bottom){
      const above=credit.top-gap-b.panelHeight, leftOf=credit.left-gap-b.panelWidth;
      if(above>=b.top)y=above;
      else if(leftOf>=b.left)x=leftOf;
      else y=b.top; // physically undersized viewport: minimize overlap
    }
    dx=x-b.baseX;dy=y-b.baseY;
    instrument.style.transform=dx||dy?"translate("+dx+"px,"+dy+"px)":"";
  };
  const reflow=()=>{
    if(instrument.hidden || drag)return;
    const b=bounds();
    // Keep the requested normalized position; temporary credit avoidance does
    // not overwrite the preference. With no preference use the native anchor.
    translate(position?b.left+position.x*b.width:b.baseX,
      position?b.top+position.y*b.height:b.baseY,b);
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
    if(attribution)observer.observe(attribution);
  }
  reflow();
  return {reflow,reset(){
    const id=drag?.id;drag=null;position=null;dx=dy=0;
    if(id!==undefined && handle.hasPointerCapture?.(id))handle.releasePointerCapture(id);
    instrument.classList.remove("gps-instrument-dragging");
    instrument.style.transform="";
    try{storage().removeItem(key);}catch(_){}
    reflow();
  }};
}

let gpsInstrumentPosition;
function bindGpsPanelVisibility(button, instrument, storage, onShow=()=>{}) {
  const key = "gpsInstrumentMode", legacy = "gpsInstrumentVisible";
  const modes = ["hidden","detail","speed"];
  let mode = "detail";
  try {
    const saved = storage().getItem(key);
    mode = modes.includes(saved) ? saved : storage().getItem(legacy) === "false" ? "hidden" : "detail";
  } catch (_) {}
  const render = () => {
    instrument.hidden = mode === "hidden";
    instrument.setAttribute("data-instrument-mode",mode);
    button.setAttribute("data-instrument-mode",mode);
    button.setAttribute("aria-pressed", String(mode !== "hidden"));
    const labels = {hidden:"Hidden",detail:"Detail",speed:"Large Speed"};
    const next = modes[(modes.indexOf(mode)+1)%modes.length];
    button.title = "Instrument: " + labels[mode] + " — next: " + labels[next];
    button.setAttribute("aria-label",button.title);
    if (!instrument.hidden) onShow();
  };
  button.setAttribute("aria-controls", instrument.id);
  button.addEventListener("click", () => {
    mode = modes[(modes.indexOf(mode)+1)%modes.length];
    render();
    try { storage().setItem(key,mode); } catch (_) {}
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
// Leaflet rebuilds attribution markup when layers change; delegate on its
// stable container so keyboard and touch activation both open offline credits.
controls.attributionCtrl.getContainer().addEventListener("click",event=>{
  if (!event.target.closest?.(".map-archive-credit")) return;
  event.preventDefault(); event.stopPropagation(); showCredits();
});
mapSourceBadge = L.DomUtil.create("div", "map-source-badge", map.getContainer());
mapSourceBadge.setAttribute("role", "status");
mapSourceBadge.setAttribute("aria-live", "polite");
map.on("layeradd layerremove", renderMapSourceStatus);
renderMapSourceStatus();

// Keep the buttons and the map-wide pinch/wheel ceiling synchronized when
// charts are added/switched and when map zoom or latitude changes.
map.on("layeradd layerremove zoomend moveend", syncChartZoomLimits);
syncChartZoomLimits();

// Move (do not duplicate) the real scale node into the instrument strip.
controls.gpsPanelCtrl.getContainer().querySelector(".gps-scale-slot")
  .appendChild(controls.scaleCtrl.getContainer());
gpsInstrumentPosition=bindGpsInstrumentPosition(controls.gpsPanelCtrl.getContainer(),map.getContainer(),()=>localStorage,window,controls.attributionCtrl.getContainer());
map.on("layeradd layerremove",()=>gpsInstrumentPosition.reflow());
function updateChartViewportRange(){
  const row=controls.gpsPanelCtrl.getContainer().querySelector(".gps-panel-viewport");
  const range=formatChartViewportRange(chartViewportBounds(map));
  const value="View: "+(range||"—");
  if(row&&row.textContent!==value){row.textContent=value;gpsInstrumentPosition?.reflow();}
}
map.on("load moveend zoomend resize rotate",updateChartViewportRange);
updateChartViewportRange();
applyMapOrientation();
updateGpsPanel();
// Re-render stale status as time passes, even if GPS fixes stop arriving.
setInterval(updateGpsPanel, 5000);
// Derive live elapsed time from timestamps, never from accumulated timer ticks.
let refreshOpenTrackInfo = null;
setInterval(()=>{ if(trackState==="recording") updateGpsPanel(); updatePocketStatus(); refreshOpenTrackInfo?.(); },1000);

// A bullseye click always requests a one-shot recenter, while the position
// marker continues to update. The plugin's clickBehavior handles cached fixes.
trackPolyline = L.polyline([], {color: "#d72a45", weight: 3, opacity: 0.9}).addTo(map);
trackGapPolyline = L.polyline([], {color:"#b97818",weight:3,opacity:0.95,dashArray:"7 6",interactive:false}).addTo(map);
restoreTrackDraft();
updateGpsPanel();
installPocketMode();
document.addEventListener("visibilitychange",()=>{ globalThis.TrackingDiagnostics?.notify("transition","visibility",document.visibilityState); syncScreenWake(); updateGpsPanel(); updatePocketStatus(); });
syncScreenWake();
// Dynamic Safari toolbar resizing can change the map without a normal resize event.
if (typeof ResizeObserver === "function") {
  const chart = map.getContainer();
  const observer = new ResizeObserver(()=>map.invalidateSize({animate:false,debounceMoveend:true}));
  observer.observe(chart);
}

const activateRecordingGps = () => setGpsAcquisition(true, controls.locateCtrl);
bindBullseyeRecordingShortcut(controls.locateCtrl._link,
  () => prepareBullseyeTap(controls.locateCtrl),
  () => confirmTrackShortcut(activateRecordingGps));
updateGpsBullseye();

function renderMapSourceStatus() {
  const activeStreet = streetMap?.active();
  const offline = [...savedMapDetails].find(([key]) => layers[key] && map.hasLayer(layers[key]));
  const preview = layers.tempLayer && map.hasLayer(layers.tempLayer);
  const text = activeStreet ? "Street Map · " + streetMap.status() :
    offline ? "Offline map · " + offline[1].name :
    preview ? "Map preview · not loaded" : "No map selected";
  const info = document.getElementById("info-map-source-status");
  if (info && info.textContent !== text) info.textContent = text;
  if (mapSourceBadge && mapSourceBadge.textContent !== text) mapSourceBadge.textContent = text;
  const retry = document.getElementById("info-street-retry");
  if (retry) {
    retry.hidden = !activeStreet || !streetMap.hasFailures();
    retry.disabled = retry.hidden || navigator.onLine === false;
  }
}

function switchBaseLayer(name) {
  if (name === GpsStreetMap.KEY) {
    if (!streetMap) {
      streetMap = GpsStreetMap.create({L, map, network: navigator, events: window, changed: renderMapSourceStatus});
      layers[name] = streetMap.layer;
    }
  } else if (!savedMapDetails.has(name) || !layers[name]) return false;
  const layer = layers[name];
  const fromStreet = streetMap?.active() && name !== GpsStreetMap.KEY;
  // Remove only grid basemaps, not GPS, polylines or other overlays.
  map.eachLayer(other => {
    if (other instanceof L.GridLayer && other !== layer) map.removeLayer(other);
  });
  if (!map.hasLayer(layer)) map.addLayer(layer);
  if (fromStreet && map.getZoom() < chartZoomFloor())
    map.setZoom(chartZoomFloor(), {animate:false});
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
  }).finally(() => {
    startGpsOnStartup(controls.locateCtrl);
    void offerOnlineSignInOnStartup();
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
    let selected = null;
    try { selected = localStorage.getItem("map"); } catch (_) {}
    if (selected === GpsStreetMap.KEY) {
      // Restore viewport before requesting street tiles.
      restoreSavedMapView();
      switchBaseLayer(selected);
    } else {
      if (selected) switchBaseLayer(selected);
      else showInfo();
      restoreSavedMapView();
    }
  }
}

// function fetchFile(url, metadata, header) {
//   if (navigator.onLine) {
//     gpsDialog({
//       icon: "question",
//       html: `Load the <strong>${metadata.name} (${formatSize(header.tileDataLength)})</strong> map for offline use?`,
//       showConfirmButton: true,
//       confirmButtonText: "Load",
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
//       text: "Internet access is required to load maps.",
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
      text: "Internet access is required to load maps.",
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
    html: `Load the <strong>${metadata.name} (${formatSize(header.tileDataLength)})</strong> map for offline use?`,
    showConfirmButton: true,
    confirmButtonText: "Load",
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
    text = "Could not load the map" + size + ". Existing loaded maps were not removed. Try a normal Safari tab instead of Private Browsing and check available device storage. Do not clear website data.";
    if (name === "QuotaExceededError") text = "Device storage quota exceeded" + size + ". " + text;
    else if (["SecurityError", "InvalidStateError", "NotAllowedError", "NotSupportedError"].includes(name)) text = "Device storage unavailable or restricted. " + text;
  } else {
    text = "The archive was loaded, but the map could not be displayed. Reopen the app and select the loaded map. Do not delete existing data.";
  }
  return {icon: "error", title: "Map load failed", text: text + " Error: " + name,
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
    if (inlineResult) inlineResult({ok:true,text:"Map loaded and ready for offline use."});
    else gpsDialog({
      icon: "success",
      text: "The map is loaded and can now be used offline.",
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

// Only compact reviewed government-source credit forms. Other archives retain
// every byte of their original attribution, including any third-party links.
function compactArchiveAttribution(value) {
  const original = value.attribution;
  if (typeof original !== "string") return original;
  const credit = original.trim();
  const name = String(value.name || "");
  const noaa = /^(?:SailingGo )?NOAA\b/i.test(name) && /^NOAA(?: Nautical Charts?)?$/i.test(credit);
  const usgs = /^(?:SailingGo )?USGS\b/i.test(name) &&
    (/^(?:USGS The National Map(?: \(USGSTopo\))?|USGS Topo|USGS The National Map \/ USGS Topo)(?:; U\.S\. Census TIGER\/Line; USFS; Natural Earth; NOAA)?$/i.test(credit) ||
      credit === "USGS The National Map; U.S. Census Bureau TIGER/Line; USFS; Natural Earth; NOAA NCEI");
  if (!noaa && !usgs) return original;
  const label = noaa ? "NOAA Nautical" : "USGS Topo";
  return '<button type="button" class="map-archive-credit" aria-label="'+label+' — full map credits" title="Full map credits">'+label+'</button>';
}

function createRasterLayer(key, value, addToMap) {
  let p = new pmtiles.PMTiles(new pmtiles.FileSource(value.pmtiles));
  let layer = pmtiles.leafletRasterLayer(p, {
    key: key,
    bounds: value.bounds,
    updateWhenIdle: false,
    maxZoom: CHART_GLOBAL_MAX_ZOOM,
    maxNativeZoom: Number(value.maxZoom),
    chartMinZoom: Number(value.minZoom),
    detectRetina: true,
    attribution: compactArchiveAttribution(value),
    archiveAttribution: value.attribution,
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
    title: "Remove loaded map?",
    text: `Remove loaded map "${name}"? This will free up ${formatSize(size)} of storage.`,
    showConfirmButton: true,
    confirmButtonText: "Remove",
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
      await gpsDialog({icon: "error", text: "Map removal failed; loaded maps unchanged."});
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

// Online save preference is local and never stores credentials.
function readDefaultOnlineSave(){try{return localStorage.getItem('gpsDefaultOnlineSave')==='true';}catch(_){return false;}}
function writeDefaultOnlineSave(enabled){try{localStorage.setItem('gpsDefaultOnlineSave',enabled?'true':'false');return true;}catch(_){return false;}}
function defaultOnlineSave(){return !!globalThis.NavigationLibrary?.hasToken() && readDefaultOnlineSave();}
function canUseSavedRecords(){const api=globalThis.NavigationLibrary;return !!api?.hasToken() && !api.isPending();}
function configureSaveAlso(input){input.disabled=!canUseSavedRecords();input.checked=!input.disabled && defaultOnlineSave();input.title=input.disabled?"Sign in under Settings to save.":"";}
// Refresh control availability independently of requesting another saved-copy check.
function refreshSavedRecordControls(){
  const api=globalThis.NavigationLibrary,hasToken=!!api?.hasToken(),pending=!!api?.isPending(),enabled=hasToken&&!pending;
  const unavailable=hasToken?"Another saved-record operation is in progress.":"Set an access token in Settings first.";
  for(const id of ["waypoint-online-manage","info-views-online-manage"]){
    const button=document.getElementById(id);if(button){button.disabled=!enabled;button.title=enabled?"":unavailable;}
  }
  for(const [id,selectId] of [["saved-track-action","track-saved-select"],["info-view-action","info-view-select"]]){
    const action=document.getElementById(id);if(!action)continue;
    const option=Array.from(action.options).find(o=>o.value==="export-online"),select=document.getElementById(selectId);
    if(option){option.disabled=!enabled||!select||select.disabled||!select.options.length||(id==="saved-track-action"&&(navigator.onLine===false||select.savedStatus?.()==="Saved"));option.title=enabled?"":unavailable;}
  }
  const set=document.getElementById("online-token-set"),clear=document.getElementById("online-token-clear"),status=document.getElementById("online-token-status");
  const passkey=!!api?.passkeySession?.();
  if(set)set.disabled=pending||passkey;if(clear)clear.disabled=!hasToken||pending;
  if(status)status.textContent=passkey?"Signed in with a passkey":hasToken?"Access token set for this session":"Signed out";
  const signIn=document.getElementById("online-passkey-sign-in"),manage=document.getElementById("online-passkey-manage");
  if(signIn)signIn.disabled=hasToken||pending;
  if(manage)manage.disabled=!hasToken||passkey||pending;
  const preference=document.getElementById("default-online-save");if(preference){preference.disabled=!enabled;preference.checked=readDefaultOnlineSave();}
  document.getElementById("info-pane-saved-tracks")?.refreshOnlineControls?.();
  const moving=document.querySelector(".waypoint-move-online input");if(moving){moving.disabled=!enabled;if(!enabled)moving.checked=false;}
}

async function enterOnlineAccessToken(api) {
  const response=await gpsDialog({title:"Access token",input:"password",
    inputAttributes:{autocomplete:"off",autocapitalize:"none",spellcheck:"false",maxlength:"64"},
    showCancelButton:true,confirmButtonText:"Set token",
    inputValidator:value=>!/^[a-f0-9]{64}$/.test(value.trim())?"Enter the 64-character hexadecimal token":undefined});
  return response.isConfirmed&&api.setToken(response.value);
}

let startupSignInOffered=false;
async function offerOnlineSignInOnStartup() {
  const api=globalThis.NavigationLibrary;
  if(startupSignInOffered||location.origin!=="https://gps.themauris.org"||navigator.onLine===false||
     !api||api.hasToken())return;
  startupSignInOffered=true;
  await chooseOnlineSignIn(api);
}

async function chooseOnlineSignIn(api) {
  const passkeyAvailable=await api.passkeyAvailable?.();
  const answer=await gpsDialog({title:"Sign in to GPS Map",
    text:"Sign in to use your saved tracks, waypoints and views.",
    confirmButtonText:passkeyAvailable?"Sign in with a passkey":"Use access token",
    showDenyButton:!!passkeyAvailable,denyButtonText:"Use access token",
    showCancelButton:true,cancelButtonText:"Continue as guest",
    ...(passkeyAvailable?{showLoaderOnConfirm:true,preConfirm:async()=>{
      try{await api.signInWithPasskey();return true;}
      catch(error){Swal.showValidationMessage(error.message);return false;}
    }}:{})});
  if(answer.isDenied||(!passkeyAvailable&&answer.isConfirmed))await enterOnlineAccessToken(api);
}

// Library credentials are independent of all local navigation data.
function bindOnlineLibrarySettings() {
  const api=globalThis.NavigationLibrary;
  const set=document.getElementById("online-token-set");
  const clear=document.getElementById("online-token-clear");
  const status=document.getElementById("online-token-status");
  const preference=document.getElementById("default-online-save");
  const passkeySignIn=document.getElementById("online-passkey-sign-in");
  const passkeyManage=document.getElementById("online-passkey-manage");
  void api.passkeyAvailable().then(available=>{
    if(passkeySignIn)passkeySignIn.hidden=!available;
    if(passkeyManage)passkeyManage.hidden=!available;
  });
  preference.checked=readDefaultOnlineSave();
  preference.addEventListener("change",()=>{if(!canUseSavedRecords()){preference.checked=readDefaultOnlineSave();return;}if(!writeDefaultOnlineSave(preference.checked)){preference.checked=readDefaultOnlineSave();status.textContent="Could not retain Save by default preference";}});
  const redraw=()=>refreshSavedRecordControls();
  function reopenSettings(){
    showInfo();
    const section=document.getElementById("info-section-settings");
    if(section)section.open=true;
    const pane=document.getElementById("info-pane-general-settings");if(pane)pane.open=true;
  }
  set.addEventListener("click",async()=>{
    if(api.isPending())return;
    await enterOnlineAccessToken(api);
    reopenSettings();
  });
  passkeySignIn?.addEventListener("click",async()=>{
    await chooseOnlineSignIn(api);
    reopenSettings();
  });
  passkeyManage?.addEventListener("click",async()=>{
    try{await manageOnlinePasskeys(api);}
    catch(error){await onlineNotice("Passkey change not completed",error.message,"warning");}
    reopenSettings();
  });
  clear.addEventListener("click",async()=>{
    try{await api.signOutOnline();redraw();}
    catch(error){status.textContent="Sign out could not be confirmed. Try again when connected.";}
  });
  // Waypoint binding already requested its initial status; do not restart it.
  refreshSavedRecordControls();
}

async function manageOnlinePasskeys(api){
  const {credentials}=await api.listPasskeys();
  const options={add:"Add a passkey"};
  for(const [index,credential] of credentials.entries()){
    options[credential.id]=`Remove passkey ${index+1} · ${new Date(credential.created_at).toLocaleString()}`;
  }
  const choice=await gpsDialog({title:"Manage passkeys",input:"select",inputOptions:options,inputValue:"add",
    showCancelButton:true,confirmButtonText:"Continue",showLoaderOnConfirm:true,
    preConfirm:async value=>{
      if(value!=="add")return value;
      try{await api.enrollPasskey();return "add";}
      catch(error){Swal.showValidationMessage(error.message);return false;}
    }});
  if(!choice.isConfirmed||choice.value==="add")return;
  const confirm=await gpsDialog({title:"Remove this passkey?",text:"This also ends its active sessions.",
    showCancelButton:true,confirmButtonText:"Remove"});
  if(confirm.isConfirmed)await api.removePasskey(choice.value);
}

// Info is the sole Saved Views interface; existing storage and navigation functions remain.
async function onlineProgress(title,operation){
  gpsDialog({title,showConfirmButton:false,allowOutsideClick:false,allowEscapeKey:false,didOpen:()=>Swal.showLoading()});
  return operation();
}
function onlineNotice(title,text,icon){
  return gpsDialog({title,text,icon,allowOutsideClick:false,allowEscapeKey:false,confirmButtonText:"OK"});
}

// Shared explicit JSON online UI. Adapters own local storage and parsing.
function navigationOnlineLocalStatus(adapter,record,snapshot=adapter.read()){
  if(!snapshot?.ok)return {label:"Device storage unavailable",canImport:false,match:null};
  const exact=snapshot.records.filter(r=>adapter.equal(r,record));
  if(adapter.canRestoreHistory&&snapshot.records.filter(r=>adapter.conflict(r,record)).length===1&&snapshot.records.some(r=>adapter.canRestoreHistory(r,record)))return {label:"Restore diagnostic history to loaded track",canImport:true,match:null};
  if(exact.length)return {label:"Already loaded",canImport:false,match:exact.length===1?exact[0]:null};
  if(snapshot.records.some(r=>adapter.conflict(r,record)))return {label:"Loaded record conflict",canImport:false,match:null};
  if(snapshot.records.length>=adapter.limit)return {label:"Device storage full",canImport:false,match:null};
  return {label:"Available to load",canImport:true,match:null};
}
function readOnlineTracks(){
  try{
    const raw=localStorage.getItem(SAVED_TRACKS_KEY),records=raw===null?[]:JSON.parse(raw);
    if(!Array.isArray(records)||records.length>SAVED_TRACK_LIMIT||records.some(r=>!validOnlineTrack(r))||new Set(records.map(trackKey)).size!==records.length)return {ok:false,records:[]};
    return {ok:true,raw,records};
  }catch(_){return {ok:false,records:[]};}
}

function trackOnlineAdapter(){
  return {type:"tracks",label:"track",plural:"Saved tracks",section:"tracks",limit:SAVED_TRACK_LIMIT,read:readOnlineTracks,
    serialize:savedTrackToJson,parse:parseSavedTrackJson,
    sameSaved:(local,remote,meta,include=false)=>!remote.diagnosticsUnavailable&&(local.notes||'')===(remote.notes||'')&&globalThis.NavigationLibrary.trackCodec.same({...meta.version>=2?globalThis.NavigationLibrary.trackCodec.quantize(local):local,name:remote.name},remote)&&JSON.stringify(include?globalThis.TrackingDiagnostics?.validateLocal(local.diagnostics)||null:null)===JSON.stringify(globalThis.TrackingDiagnostics?.validateLocal(remote.diagnostics)||null),
    equal:(a,b)=>!a.diagnosticsUnavailable&&!b.diagnosticsUnavailable&&sameTrack(a,b)&&(a.notes||'')===(b.notes||'')&&JSON.stringify(a.points)===JSON.stringify(b.points)&&JSON.stringify(globalThis.TrackingDiagnostics?.validateLocal(a.diagnostics)||null)===JSON.stringify(globalThis.TrackingDiagnostics?.validateLocal(b.diagnostics)||null),
    canRestoreHistory:(a,b)=>sameTrack(a,b)&&(a.notes||'')===(b.notes||'')&&JSON.stringify(a.points)===JSON.stringify(b.points)&&!globalThis.TrackingDiagnostics?.validateLocal(a.diagnostics)&&!!globalThis.TrackingDiagnostics?.validateLocal(b.diagnostics),
    conflict:(a,b)=>sameTrack(a,b),
    import(record,before){
      const latest=readOnlineTracks();if(!latest.ok||latest.raw!==before.raw||!navigationOnlineLocalStatus(this,record,latest).canImport)return false;
      const {diagnosticsUnavailable,...clean}=record;
      const existing=latest.records.find(r=>this.canRestoreHistory(r,record));
      const records=existing?latest.records.map(r=>r===existing?{...r,diagnostics:clean.diagnostics}:r):[...latest.records,clean];
      try{localStorage.setItem(SAVED_TRACKS_KEY,JSON.stringify(records));return true;}catch(_){return false;}
    },
    remove(record,before){
      const latest=readOnlineTracks();if(!latest.ok||latest.raw!==before.raw)return false;
      const match=navigationOnlineLocalStatus(this,record,latest).match;
      return !!match&&deleteSavedGpsTrack(trackKey(match));
    }};
}

// Local deletion is independent; offer remote deletion only for a verified unique match.
async function findOnlineDeletionMatch(online,adapter,record){
  if(!online?.hasToken()||online.isPending())return null;
  const candidates=(await online.listRecords(adapter.type)).filter(r=>(adapter.type==="tracks" ? record.id===r.id : navigationNameKey(r.name)===navigationNameKey(record.name)));
  if(candidates.length!==1)return null;
  const remote=await adapter.parse(await online.getRecord(adapter.type,candidates[0]),candidates[0]);
  if(adapter.type==="tracks")remote.id=candidates[0].id;
  return adapter.equal(record,remote)?candidates[0]:null;
}
async function deleteLocalWithOnline(adapter,record,before,options={}){
  const online=globalThis.NavigationLibrary;
  let match=null,unavailable=false;
  if(online?.hasToken()&&!online.isPending()){
    try{match=await onlineProgress("Checking saved copy…",()=>findOnlineDeletionMatch(online,adapter,record));}
    catch(_){unavailable=true;}
  }
  const confirm=await gpsDialog({title:options.title||"Remove loaded "+adapter.label.toLowerCase()+"?",text:options.text||record.name,
    icon:"warning",showCancelButton:true,confirmButtonText:"Remove",focusCancel:true,
    ...(match?{input:"checkbox",inputValue:0,inputPlaceholder:"Also delete saved copy"}:{}),
    ...(unavailable?{footer:"Saved copy could not be verified. Only the loaded copy can be removed."}:{})});
  if(!confirm.isConfirmed)return false;
  const unchanged=()=>{const latest=adapter.read();return !!latest?.ok&&!!before?.ok&&JSON.stringify(latest.records)===JSON.stringify(before.records)&&(before.raw===undefined||latest.raw===before.raw);};
  if(!unchanged()){await onlineNotice("Removal not completed","Loaded collection changed. Select the record again.","warning");return false;}
  const both=!!match&&confirm.value===1;
  if(both){
    try{
      // Recheck the unique match and its checksum after explicit confirmation.
      const current=await onlineProgress("Verifying saved copy…",()=>findOnlineDeletionMatch(online,adapter,record));
      if(!current||current.id!==match.id||current.checksum!==match.checksum||!unchanged())throw Error("The loaded or saved copy changed. Select the record again.");
      await onlineProgress("Deleting saved copy…",()=>online.deleteRecord(adapter.type,match.id));
      if(adapter.type==="tracks")forgetTrackSave(match.id);
    }catch(error){await onlineNotice("Removal not completed",error.message+" Loaded copy retained.","warning");return false;}
  }
  const removed=unchanged()&&adapter.remove(record,before);
  if(both)await onlineNotice(removed?"Loaded copy removed and saved copy deleted":"Saved copy deletion acknowledged",removed?"Loaded copy removed. Saved listings may take time to update.":"Saved copy deleted, but the loaded copy could not safely be removed.",""+(removed?"success":"warning"));
  else if(!removed)await onlineNotice("Removal not completed","Loaded copy could not safely be removed.","warning");
  return removed;
}
function viewDeletionAdapter(index){
  return {type:"views",label:"view",read:()=>{const s=readNamedViewsForTransfer();return s?{ok:true,raw:s.raw,records:s.views}:{ok:false,records:[]};},
    parse:parseOnlineSavedView,
    equal:(a,b)=>navigationNameKey(a.name)===navigationNameKey(b.name)&&a.lat===b.lat&&a.lng===b.lng&&a.zoom===b.zoom,
    remove(record,before){const latest=readNamedViewsForTransfer();return !!latest&&latest.raw===before.raw&&JSON.stringify(latest.views[index])===JSON.stringify(record)&&deleteNamedView(index);}};
}

function reopenNavigationInfo(adapter,preferredName){
  showInfo(preferredName);const section=document.getElementById("info-section-"+adapter.section);if(section)section.open=true;
  if(adapter.section==="tracks"){const pane=document.getElementById("info-pane-saved-tracks");if(pane)pane.open=true;}
}
async function saveNavigationOnline(adapter,record,savedLocally=false,directNewSave=false,includeDiagnostics=undefined){
  const online=globalThis.NavigationLibrary;
  try{
    if(!online.hasToken())throw Error("Set your access token in Settings first.");
    let before=adapter.read();
    if(!before.ok||!before.records.some(r=>JSON.stringify(r)===JSON.stringify(record)))throw Error("Loaded record changed or device storage is unreadable.");
    const matches=await onlineProgress("Checking "+adapter.plural.toLowerCase()+"…",()=>online.listRecords(adapter.type));
    if(adapter.type==="tracks"){
      if(!online.trackIdentityAvailable())throw Error("Track saving requires a compatible online storage service. Your loaded track is retained.");
      if(record.notes&&!online.trackNotesAvailable?.())throw Error('Online notes require an updated Worker. Your loaded track is retained.');
      if(!record.id){record=renameLoadedTrack(record,record.name);before=adapter.read();}
      const history=readTrackDiagnostics(record);
      if(includeDiagnostics===undefined&&history){
        const choice=await gpsDialog({title:"Save track",text:record.name,input:"checkbox",inputPlaceholder:"Include tracking diagnostics",inputValue:history.events.some(e=>e.severity==="warning"||e.severity==="error")?1:0,showCancelButton:true,confirmButtonText:"Save"});
        if(!choice.isConfirmed){reopenNavigationInfo(adapter,trackKey(record));return;}
        includeDiagnostics=choice.value===1;directNewSave=true;
      }
      if(includeDiagnostics&&(!history||!online.trackDiagnosticsAvailable()))throw Error("Online diagnostic saving is not available. Your local history is retained; save points only explicitly or update the Worker.");
    }
    let payload=await (adapter.type==="tracks"?onlineProgress("Preparing track…",()=>adapter.serialize(record,includeDiagnostics===true)):adapter.serialize(record));if(!payload)throw Error("Cannot prepare record for saving.");
    if(adapter.type==="tracks"&&online.trackNotesAvailable?.())payload=JSON.stringify({...JSON.parse(payload),notes:record.notes||""});
    const candidates=matches.filter(r=>adapter.type==="tracks"?record.id===r.id:navigationNameKey(r.name)===navigationNameKey(record.name));
    let action="export",label="Available to save",target=null;
    if(candidates.length>1){action=null;label="Multiple saved records match this track or name";}
    else if(candidates.length===1){
      target=candidates[0];const existing=await onlineProgress("Checking record…",async()=>adapter.parse(await online.getRecord(adapter.type,target),target));
      if(adapter.sameSaved?adapter.sameSaved(record,existing,target,includeDiagnostics===true):adapter.equal(record,existing)){action=null;label="Already saved";}
      else{action="replace";label=adapter.type==="tracks"&&target.version===3&&!includeDiagnostics?"Replace saved track with points only? This removes its saved diagnostic history.":"A saved copy exists. Update it?";}
    }
    if(directNewSave&&!action){await onlineNotice("Saved copy unchanged",label,"info");reopenNavigationInfo(adapter,adapter.type==="tracks"?trackKey(record):undefined);return;}
    const confirm=(savedLocally||directNewSave)&&action==="export"?{isConfirmed:true}:await gpsDialog({title:action==="replace"?"Update saved "+adapter.label:"Save "+adapter.label,text:record.name+" — "+label,showCancelButton:true,confirmButtonText:action==="replace"?"Replace":"Save",didOpen:()=>{if(!action)Swal.getConfirmButton().disabled=true;}});
    if(confirm.isConfirmed&&action){
      const latest=adapter.read();
      if(!latest.ok||JSON.stringify(latest.records)!==JSON.stringify(before.records))throw Error("Loaded collection changed. Select the record again.");
      const acknowledged=await onlineProgress("Saving…",()=>action==="replace"?online.replaceRecord(adapter.type,target,payload):online.exportRecord(adapter.type,payload,undefined,adapter.type==="tracks"?record.id:undefined));
      let details="";
      if(adapter.type==="tracks"){
        const submitted=JSON.parse(payload);
        if(acknowledged.version!==submitted.version||acknowledged.id!==record.id||(acknowledged.notes||'')!==(record.notes||''))throw Error("Save acknowledged with unexpected track details. Check Saved Tracks before retrying.");
        rememberTrackSave(record,acknowledged,includeDiagnostics===true);
        details=acknowledged.version===3?" — "+submitted.diagnostics.eventCount+" diagnostic events.":" — Points only.";
      }
      await onlineNotice(savedLocally?"Loaded and saved":"Save acknowledged",record.name+(details||" is saved."),"success");
    }else if(savedLocally)await onlineNotice("Loaded","Saved copy unchanged.","info");
  }catch(error){await onlineNotice(savedLocally?"Loaded — save not confirmed":"Save not completed",error.message,"warning");}
  reopenNavigationInfo(adapter,adapter.type==="tracks"?trackKey(record):undefined);
}
// Status reflects a successful listing and checked contents, never a stored sync flag.
function trackOnlineStatus(adapter,local,records,remote){
  if(!records)return "Unknown";
  const matches=records.filter(r=>local.id===r.id);
  if(!matches.length)return "Not saved";
  if(matches.length!==1||!remote||remote.diagnosticsUnavailable||(local.diagnostics!=null&&!readTrackDiagnostics(local)))return "Unknown";
  return adapter.sameSaved(local,remote,matches[0],!!readTrackDiagnostics(local))?"Saved":"Changed";
}
// Acknowledged writes survive reopening Info and lagging KV listings, never a token change.
const trackSaveAcknowledgments=new Map();
let trackSaveSession;
function trackSaveMemory(){
  const online=globalThis.NavigationLibrary,session=online?.sessionRevision?.();
  if(!online?.hasToken()||trackSaveSession!==session){trackSaveAcknowledgments.clear();trackSaveSession=session;}
  return trackSaveAcknowledgments;
}
function rememberTrackSave(local,meta,include){
  const memory=trackSaveMemory(),key=trackKey(local);
  memory.delete(key);
  if((local.diagnostics==null||readTrackDiagnostics(local))&&(!readTrackDiagnostics(local)||include)){
    if(memory.size>=12)memory.delete(memory.keys().next().value);
    memory.set(key,{snapshot:JSON.stringify(local),meta,observed:false});
  }
}
function forgetTrackSave(id){
  const memory=trackSaveMemory();
  for(const [key,value] of memory)if(value.meta.id===id)memory.delete(key);
}
function acknowledgedTrackStatus(local,listed){
  const memory=trackSaveMemory(),key=trackKey(local),ack=memory.get(key);
  if(!ack||ack.snapshot!==JSON.stringify(local))return false;
  if(listed){
    const named=listed.filter(r=>r.id===key);
    if(named.length===1&&named[0].id===ack.meta.id&&named[0].checksum===ack.meta.checksum){
      ack.observed=true;
    }else if(ack.observed||named.length>1||named.some(r=>r.id!==ack.meta.id||r.createdAt>=ack.meta.createdAt)){
      memory.delete(key);return false;
    }
  }
  return true;
}
function matchingLoadedTrack(adapter,record,meta,snapshot){
  if(!snapshot?.ok||record.diagnosticsUnavailable)return null;
  const matches=snapshot.records.filter(r=>adapter.conflict(r,record));
  return matches.length===1&&(matches[0].diagnostics==null||readTrackDiagnostics(matches[0]))&&adapter.sameSaved(matches[0],record,meta,!!readTrackDiagnostics(matches[0]))?matches[0]:null;
}
async function operateSavedTrack(selected,action){
  const online=globalThis.NavigationLibrary,adapter=trackOnlineAdapter();
  let preferredName,shown=false;
  try{
    if(!canUseSavedRecords()||navigator.onLine===false)throw Error("Connect and set an access token in Settings.");
    if(!["load","load-show","delete","inspect"].includes(action))return;
    if(action==="load-show"&&trackState!=="idle")throw Error("Stop recording or resolve the stopped draft before showing a track.");
    const record=await onlineProgress("Checking saved track…",async()=>({...await adapter.parse(await online.getRecord("tracks",selected),selected),id:selected.id}));
    const snapshot=adapter.read();
    if(action==="inspect"){
      await inspectTrack(record,changes=>online.editTrack(selected,changes),{notesEditable:!!online.trackNotesAvailable()});
      return;
    }
    if(action==="delete"){
      const eligible=!!navigationOnlineLocalStatus(adapter,record,snapshot).match;
      const confirm=await gpsDialog({title:"Delete saved track?",text:selected.name,icon:"warning",showCancelButton:true,confirmButtonText:"Delete",focusCancel:true,...(eligible?{input:"checkbox",inputValue:0,inputPlaceholder:"Also remove loaded copy"}:{})});
      if(!confirm.isConfirmed)return;
      const both=eligible&&confirm.value===1;
      if(both&&adapter.read().raw!==snapshot.raw)throw Error("Loaded collection changed. Select the track again.");
      await onlineProgress("Deleting saved track…",async()=>{
        await online.getRecord("tracks",selected);
        if(both&&adapter.read().raw!==snapshot.raw)throw Error("Loaded collection changed. Select the track again.");
        await online.deleteRecord("tracks",selected.id);
        forgetTrackSave(selected.id);
      });
      const removed=both&&adapter.remove(record,snapshot);
      await onlineNotice(removed?"Loaded copy removed and saved copy deleted":"Saved copy deletion acknowledged",removed?"Loaded copy removed. Saved listings may take time to update.":both?"Saved copy deleted, but the loaded copy could not safely be removed.":"Loaded tracks unchanged. Saved listings may take time to update.",both&&!removed?"warning":"success");
      return;
    }
    if(action==="load-show"&&trackState!=="idle")throw Error("Stop recording or resolve the stopped draft before showing a track.");
    const match=matchingLoadedTrack(adapter,record,selected,snapshot);
    const status=navigationOnlineLocalStatus(adapter,record,snapshot);
    const local=snapshot.records.find(item=>item.id===record.id);
    const notesChanged=local&&(local.notes||'')!==(record.notes||'')&&
      adapter.sameSaved(local,{...record,notes:local.notes},selected,!!readTrackDiagnostics(local));
    if(match)preferredName=trackKey(match);
    else if(notesChanged){
      const choice=await gpsDialog({title:"Replace loaded notes?",text:record.name,showCancelButton:true,confirmButtonText:"Replace"});
      if(!choice.isConfirmed)return;
      preferredName=trackKey(renameLoadedTrack(local,local.name,record.notes||''));
    }
    else if(status.canImport&&adapter.import(record,snapshot)){
      preferredName=trackKey(record);
      if(!preferredName)throw Error("Loaded track could not be selected.");
    }else throw Error(status.canImport?"Load failed; existing records preserved.":status.label+". Existing records preserved.");
    if(action==="load-show"){
      if(!showSavedGpsTrack(preferredName))throw Error("Track loaded, but could not be shown. Use Show in Loaded Tracks.");
      shown=true;
      if(record.diagnosticsUnavailable)await onlineNotice("Track shown","Diagnostic history could not be decoded; points are valid.","warning");
      Swal.close();
      return;
    }
    await onlineNotice(match?"Already loaded":"Loaded",record.name+(record.diagnosticsUnavailable?" — diagnostic history could not be decoded.":" — chart visibility unchanged."),record.diagnosticsUnavailable?"warning":"success");
  }catch(error){await onlineNotice("Operation not completed",error.message,"warning");}
  finally{if(!shown)reopenNavigationInfo(adapter,preferredName);}
}
// Each expansion requests one list and at most one verified payload per loaded track.
function bindSavedTrackManagement(redrawTrack){
  const pane=document.getElementById("info-pane-saved-tracks"),section=document.getElementById("info-section-tracks");
  const select=document.getElementById("track-online-select"),action=document.getElementById("track-online-action"),notice=document.getElementById("track-online-status");
  const online=globalThis.NavigationLibrary,adapter=trackOnlineAdapter();
  let records=null,statuses=new Map(),generation=0,visible=false,loading=false,message="",session=online?.sessionRevision?.();
  const connected=()=>!!online?.hasToken()&&navigator.onLine!==false;
  const active=id=>generation===id&&pane.isConnected&&pane.open&&section.open&&connected()&&session===online?.sessionRevision?.();
  function statusFor(entry){
    const checked=statuses.get(trackKey(entry));
    if(!connected()||session!==online?.sessionRevision?.())return "Unknown";
    if(acknowledgedTrackStatus(entry,records))return "Saved";
    return checked?.snapshot===JSON.stringify(entry)?checked.label:"Unknown";
  }
  function savedStatusFor(item,snapshot){
    if(!snapshot?.ok||!connected()||session!==online?.sessionRevision?.())return "Unknown";
    const matches=snapshot.records.filter(r=>r.id===item.id);
    if(!matches.length)return "Not loaded";
    if(matches.length!==1)return "Unknown";
    const local=matches[0],checked=statuses.get(trackKey(local));
    if(checked?.snapshot!==JSON.stringify(local)||checked.remoteId!==item.id)return "Unknown";
    return checked.label==="Saved"?"Loaded":checked.label==="Changed"?"Changed":"Unknown";
  }
  function render(){
    const selected=select.value;
    select.replaceChildren();
    const placeholder=document.createElement("option");placeholder.value="";placeholder.textContent="Select a track";
    select.appendChild(placeholder);
    const snapshot=records?adapter.read():null;
    for(const item of records||[]){
      const option=document.createElement("option");option.value=item.id;
      option.textContent=trackPickerLabel(item,records)+" — "+savedStatusFor(item,snapshot);
      select.appendChild(option);
    }
    if(Array.from(select.options).some(o=>o.value===selected))select.value=selected;
    notice.textContent=message;
    refreshControls();
  }
  function refreshControls(){
    if((!connected()||session!==online?.sessionRevision?.())&&(records!==null||statuses.size||loading)){
      session=online?.sessionRevision?.();
      generation++;records=null;statuses=new Map();loading=false;
      message=online?.hasToken()?"Offline":"Access token required";
      render();redrawTrack();return;
    }
    const disabled=!connected()||loading||online.isPending()||!records?.length;
    select.disabled=disabled;action.disabled=disabled||!select.value;
    document.getElementById("track-online-load-show").disabled=trackState!=="idle";
    if(!connected()){
      if(!message||message==="Offline"||message==="Access token required"||message==="Reopen Manage Tracks to refresh.")message=online?.hasToken()?"Offline":"Access token required";
      notice.textContent=message;
    }else if(visible&&!loading&&records===null&&(message==="Offline"||message==="Access token required")){
      message="Reopen Manage Tracks to refresh.";notice.textContent=message;
    }
  }
  async function refresh(){
    const id=++generation;
    session=online?.sessionRevision?.();
    records=null;statuses=new Map();loading=connected()&&!online.isPending();
    message=loading?"Checking saved tracks…":!online?.hasToken()?"Access token required":navigator.onLine===false?"Offline":"Another online operation is in progress. Reopen Manage Tracks to retry.";
    render();redrawTrack();
    if(!loading)return;
    try{
      const request=online.listRecords("tracks");
      refreshSavedRecordControls();
      const listed=await request;
      if(!active(id))return;
      records=listed;
      const snapshot=adapter.read();
      if(snapshot.ok){
        for(const local of snapshot.records){
          if(!active(id))return;
          const named=listed.filter(r=>local.id===r.id);
          let remote=null;
          if(named.length===1)try{remote=await adapter.parse(await online.getRecord("tracks",named[0]),named[0]);}catch(_){}
          if(!active(id))return;
          statuses.set(trackKey(local),{snapshot:JSON.stringify(local),remoteId:named.length===1?named[0].id:null,label:trackOnlineStatus(adapter,local,listed,remote)});
        }
      }
      message=listed.length?"":"No saved tracks";
    }catch(error){if(generation===id){records=null;statuses=new Map();message=error.message;}}
    finally{
      if(generation===id&&pane.isConnected){loading=false;if(!connected()){records=null;statuses=new Map();if(!message||message==="Checking saved tracks…")message=online?.hasToken()?"Offline":"Access token required";}render();redrawTrack();}
      if(document.getElementById("info-pane-saved-tracks"))refreshSavedRecordControls();
    }
  }
  function visibilityChanged(){
    const open=section.open&&pane.open;
    if(open===visible)return;
    visible=open;
    if(open)void refresh();
    else{generation++;records=null;statuses=new Map();loading=false;message="";render();redrawTrack();}
  }
  pane.refreshOnlineControls=refreshControls;
  pane.addEventListener("toggle",visibilityChanged);
  section.addEventListener("toggle",visibilityChanged);
  select.addEventListener("change",refreshControls);
  action.addEventListener("change",()=>{
    const chosen=action.selectedOptions[0],value=action.value;action.value="";
    if(action.disabled||!chosen||chosen.disabled||!canUseSavedRecords())return;
    const selected=records?.find(r=>r.id===select.value);
    if(selected)void operateSavedTrack(selected,value);
  });
  const help=document.getElementById("track-online-help"),dialog=document.getElementById("track-online-help-dialog");
  help.addEventListener("click",()=>dialog.showModal());
  document.getElementById("track-online-help-close").addEventListener("click",()=>dialog.close());
  dialog.addEventListener("keydown",event=>event.stopPropagation());
  dialog.addEventListener("close",()=>help.focus());
  render();visibilityChanged();
  return statusFor;
}

async function manageNavigationOnline(adapter){
  const online=globalThis.NavigationLibrary,footer="Recent additions or deletions may take a minute or longer to appear.";
  try{
    if(!online.hasToken())throw Error("Set your access token in Settings first.");
    const records=await onlineProgress("Searching for "+adapter.plural.toLowerCase()+"…",()=>online.listRecords(adapter.type));
    if(!records.length){await gpsDialog({title:adapter.plural,text:"No saved records.",icon:"info",footer});return;}
    const before=adapter.read();
    const choices=Object.fromEntries(records.map(r=>[r.id,r.name+(before?.records.some(x=>navigationNameKey(x.name)===navigationNameKey(r.name))?" (loaded name exists)":"")+" — "+r.createdAt.slice(0,10)+" — "+r.id.slice(0,8)]));
    const picked=await gpsDialog({title:adapter.plural,input:"select",inputOptions:choices,showCancelButton:true,confirmButtonText:"Select",footer});
    if(!picked.isConfirmed)return;
    const selected=records.find(r=>r.id===picked.value);if(!selected)throw Error("Invalid selection");
    const record=await onlineProgress("Checking record…",async()=>adapter.parse(await online.getRecord(adapter.type,selected)));
    const snapshot=adapter.read(),status=navigationOnlineLocalStatus(adapter,record,snapshot);
    const operation=await gpsDialog({title:"Saved "+adapter.label,text:selected.name+" — "+status.label+(record.diagnosticsUnavailable?" — diagnostic history unavailable; points are valid.":""),showCancelButton:true,showDenyButton:true,confirmButtonText:"Load",denyButtonText:"Delete",didOpen:()=>{if(!status.canImport)Swal.getConfirmButton().disabled=true;}});
    if(operation.isConfirmed&&status.canImport){
      if(!adapter.import(record,snapshot))throw Error("Load failed; existing records preserved.");
      await onlineNotice("Loaded",selected.name+" loaded. Saved copy unchanged."+(record.diagnosticsUnavailable?" Diagnostic history could not be decoded.":""),record.diagnosticsUnavailable?"warning":"success");
    }else if(operation.isDenied){
      const deletionSnapshot=adapter.read(),eligible=!!navigationOnlineLocalStatus(adapter,record,deletionSnapshot).match;
      const confirm=await gpsDialog({title:"Delete saved "+adapter.label,text:selected.name,showCancelButton:true,confirmButtonText:"Delete",focusCancel:true,...(eligible?{input:"checkbox",inputValue:0,inputPlaceholder:"Also remove loaded copy"}:{})});
      if(confirm.isConfirmed){
        await onlineProgress("Deleting saved record…",()=>online.deleteRecord(adapter.type,selected.id));
        const both=eligible&&confirm.value===1;
        const removed=both&&adapter.remove(record,deletionSnapshot);
        await onlineNotice(removed?"Loaded copy removed and saved copy deleted":"Saved copy deletion acknowledged",removed?"Loaded copy removed. Saved listings may take time to update.":both?"Saved copy deleted, but the loaded copy could not safely be removed.":"Loaded records unchanged. Saved listings may take time to update.",both&&!removed?"warning":"success");
      }
    }
  }catch(error){await onlineNotice("Operation not completed",error.message,"warning");}
  finally{reopenNavigationInfo(adapter);}
}

function bindInfoSavedViews() {
  const el = id => document.getElementById(id);
  const select=el("info-view-select"), action=el("info-view-action"), result=el("info-views-result");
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
    select.disabled=!snapshot || !entries.length;
    for (const option of action.options) {
      option.disabled=!snapshot || (option.value==="save" ? entries.length>=SAVED_VIEWS_LIMIT :
        option.value!=="" && (!entries.length || (option.value==="export-online" && !canUseSavedRecords())));
    }
    const capacity=el("info-views-capacity");
    capacity.hidden=!!snapshot && entries.length<SAVED_VIEWS_LIMIT;
    capacity.textContent=!snapshot ? "Loaded views storage unreadable" : entries.length>=SAVED_VIEWS_LIMIT ? "Loaded views limit reached" : "";
  };
  select.addEventListener("change",()=>{savedViewsCursor=Number(select.value);});
  const exportSelectedOnline=async(savedView=null)=>{
    const savedLocally=!!savedView;
    if(online.isPending()){
      if(savedLocally){await onlineNotice("Loaded","Another operation is in progress. Use Save later.","info");showInfo();}
      return;
    }
    const snapshot=readNamedViewsForTransfer();
    const selected=savedView || snapshot?.views[Number(select.value)];
    if(!selected)return;
    if(!online.hasToken()){
      if(savedLocally){await onlineNotice("Loaded","Set your access token in Settings, then use Save.","info");showInfo();return;}
      result.textContent="Set your access token in Settings first.";
      const settings=el("info-section-settings"); if(settings)settings.open=true;
      return;
    }
    const payload=JSON.stringify({format:"sailing-gps-map-saved-views",version:1,views:[selected]});
    try{
      const status=await onlineProgress("Checking views…",()=>onlineViewExportStatus(selected,online));
      const replacing=status.action==="replace";
      const response=savedLocally && status.action==="export" ? {isConfirmed:true} : await gpsDialog({title:replacing?"Update saved view":"Save view",
        text:selected.name+" — "+status.label,
        showCancelButton:true,confirmButtonText:replacing?"Replace":"Save",
        didOpen:()=>{if(!status.action)Swal.getConfirmButton().disabled=true;}});
      if(response.isConfirmed && status.action){
        const latest=readNamedViewsForTransfer();
        if(!latest || latest.raw!==snapshot.raw)throw Error("Loaded views changed. Select the view again.");
        const record=await onlineProgress(replacing?"Replacing view…":"Saving view…",()=>replacing?
          online.replaceRecord("views",status.record,payload):online.exportRecord("views",payload));
        await onlineNotice(savedLocally?"Loaded and saved":replacing?"Saved view updated":"View saved",record.name+" is saved.","success");
      }else if(savedLocally && status.action){await onlineNotice("Loaded","The saved copy was not changed.","info");}
    }catch(error){
      await onlineNotice(savedLocally?"Loaded — save not confirmed":"View not saved",error.message,error.code==="identical"?"info":"error");
    }
    showInfo();
  };
  el("info-views-online-manage").addEventListener("click",async()=>{
    if(online.isPending())return;
    if(!online.hasToken()){await onlineNotice("Access token required","Set your access token in Settings first.","info");showInfo();return;}
    try{
      const records=await onlineProgress("Searching for saved views…",()=>online.listRecords("views"));
      if(!records.length){await gpsDialog({title:"Saved views",text:"No saved views.",icon:"info",footer:"Recent additions or deletions may take a minute or longer to appear."});showInfo();return;}
      const snapshot=readNamedViewsForTransfer();
      const choices=Object.fromEntries(records.map(r=>{
        // Name matches are only hints until the actual selected payload is verified.
        const local=snapshot?.views.some(v=>v.name.trim().toLowerCase()===r.name.trim().toLowerCase());
        return [r.id,r.name+(local?" (loaded name exists)":"")+" — "+r.createdAt.slice(0,10)+" — "+r.id.slice(0,8)];
      }));
      const picked=await gpsDialog({title:"Saved views",input:"select",inputOptions:choices,showCancelButton:true,confirmButtonText:"Select",footer:"Recent additions or deletions may take a minute or longer to appear."});
      if(!picked.isConfirmed){showInfo();return;}
      const selectedRecord=records.find(r=>r.id===picked.value);
      if(!selectedRecord)throw Error("Invalid selection");
      const payload=await onlineProgress("Checking view…",()=>online.getRecord("views",selectedRecord));
      const view=parseOnlineSavedView(payload);
      const localSnapshot=readNamedViewsForTransfer();
      const status=onlineViewLocalStatus(view,localSnapshot);
      const operation=await gpsDialog({title:"Saved view",text:selectedRecord.name+" — "+status.label,
        showCancelButton:true,showDenyButton:true,confirmButtonText:"Load",denyButtonText:"Delete",
        didOpen:()=>{if(!status.canImport)Swal.getConfirmButton().disabled=true;},
        preConfirm:()=>{if(!onlineViewLocalStatus(view).canImport){Swal.showValidationMessage("This view cannot be loaded into the current loaded collection.");return false;}return true;}});
      if(operation.isConfirmed && status.canImport){
        const imported=importNamedViewsJson(payload);
        if(!imported.ok)throw Error(imported.error);
        await onlineNotice(imported.imported?"View loaded":"View not loaded",imported.imported?selectedRecord.name+" loaded. Saved copy unchanged.":imported.skipped?"A matching view is already loaded.":"Device collection is full or the view is invalid.",imported.imported?"success":"info");
      }else if(operation.isDenied){
        const deletionSnapshot=readNamedViewsForTransfer();
        const eligible=onlineViewLocalStatus(view,deletionSnapshot).deleteIndex!==null;
        const options={title:"Delete saved view",text:selectedRecord.name,showCancelButton:true,confirmButtonText:"Delete",focusCancel:true};
        if(eligible){
          options.input="checkbox"; options.inputValue=0; options.inputPlaceholder="Also remove loaded copy";
        }
        const confirm=await gpsDialog(options);
        if(confirm.isConfirmed){
          const both=eligible && confirm.value===1;
          await onlineProgress("Deleting saved view…",()=>online.deleteRecord("views",selectedRecord.id));
          if(both){
            const removed=deleteMatchedLocalView(view,deletionSnapshot);
            await onlineNotice(removed?"Loaded copy removed and saved copy deleted":"Saved copy deletion acknowledged",removed?"Loaded copy removed. Saved listings may take time to update.":"Saved copy deleted, but the loaded copy could not safely be removed. Check loaded views.",""+(removed?"success":"warning"));
          }else await onlineNotice("Saved copy deletion acknowledged","Loaded views are unchanged. Saved listings may take time to update.","success");
        }
      }
    }catch(error){await onlineNotice("Operation not completed",error.message,"error");}
    showInfo();
  });
  action.addEventListener("change",async()=>{
    const value=action.value; action.value="";
    const snapshot=readNamedViewsForTransfer();
    if (!snapshot) return;
    const index=Number(select.value), selected=snapshot.views[index];
    if (value==="export-online") {if(selected && canUseSavedRecords())await exportSelectedOnline();return;}
    if (value==="go") {if(selected && goToNamedView(index)) Swal.close();return;}
    if (value==="save" && snapshot.views.length>=SAVED_VIEWS_LIMIT) return;
    if (value!=="save" && !selected) return;
    let response;
    if(value==="save") {
      response=await gpsDialog({title:"Load current map view",
        html:`<label class="save-view-name-label" for="save-view-name">Name</label><input id="save-view-name" class="swal2-input save-view-name" maxlength="40" autocomplete="off"><label class="save-view-online"><input type="checkbox" id="save-view-online"> Save also</label>`,
        showCancelButton:true,confirmButtonText:"Load",
        didOpen:()=>{configureSaveAlso(document.getElementById("save-view-online"));const field=document.getElementById("save-view-name");field.value="View "+(snapshot.views.length+1);field.focus();field.select();},
        preConfirm:()=>{const name=document.getElementById("save-view-name").value.trim();if(!name || duplicateViewName(snapshot.views,name)){Swal.showValidationMessage(!name?"Enter a view name":"A loaded view with this name already exists.");return false;}return {name,online:canUseSavedRecords() && document.getElementById("save-view-online").checked};}});
    } else if(value==="delete") {
      await deleteLocalWithOnline(viewDeletionAdapter(index),selected,{ok:true,raw:snapshot.raw,records:snapshot.views},{title:"Remove loaded view?",text:"Remove "+selected.name+"? The map is unchanged."});
      showInfo();const section=document.getElementById("info-section-views");if(section)section.open=true;return;
    } else if (value==="replace") {
      response=await gpsDialog({title:"Load updated view?",text:"Update "+selected.name+" with the current map center and zoom?",...(canUseSavedRecords()?{input:"checkbox",inputValue:defaultOnlineSave()?1:0,inputPlaceholder:"Save also"}:{}),showCancelButton:true,confirmButtonText:"Load"});
    } else return;
    let ok=true;
    if (response.isConfirmed) {
      const latest=readNamedViewsForTransfer();
      ok=!!latest && latest.raw===snapshot.raw;
      if (ok) {
        if(value==="save") {
          ok=saveNamedView(response.value.name);
          if(ok && response.value.online){const saved=readNamedViewsForTransfer()?.views[savedViewsCursor];if(saved){await exportSelectedOnline(saved);return;}await onlineNotice("Loaded","Unable to read the loaded view for saving.","warning");}
        }
        else if(value==="replace"){ok=saveNamedView(selected.name,index);if(ok && canUseSavedRecords() && response.value===1){const saved=readNamedViewsForTransfer()?.views[index];if(saved){await exportSelectedOnline(saved);return;}await onlineNotice("Loaded","Unable to read the updated view for saving.","warning");}}
      }
    }
    showInfo();
    const section=document.getElementById("info-section-views");
    if(section) section.open=true;
    const notice=document.getElementById("info-views-result");
    if(notice && !ok) notice.textContent="Loaded views change failed — existing views preserved";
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
    for(const entry of entries) select.add(new Option(entry.name+" · "+formatSize(entry.size)+(installed.has(entry.id)?" — Loaded":""),entry.id));
    if(entries.some(item=>item.id===previous)) select.value=previous;
  };
  const selectionStatus=()=>{
    status.textContent=installed.has(select.value)?"Already loaded.":"Select a map to load.";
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
  cancel.onclick=()=>{cancelMapLibrary();progress.hidden=true;status.textContent="Cancelled — no map loaded";ready();};
  load.onclick=async()=>{
    const controller=start();entries=[];installed=new Set();checked=false;select.replaceChildren();progress.hidden=true;
    status.textContent="Searching for maps…";
    try{
      const loaded=await library.loadCatalog(controller.signal);
      if(!active(controller)) return;
      status.textContent="Checking existing maps…";
      const matches=await library.findInstalled(loaded,mapStore,controller.signal);
      if(!active(controller)) return;
      entries=loaded;installed=matches;checked=true;redraw();
      status.textContent=installed.has(select.value)?"Already loaded.":"Select a map to load.";
    }catch(error){if(active(controller))status.textContent="Could not retrieve saved maps. Retry; existing maps unchanged.";}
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
      if(before.has(entry.id)){installed.add(entry.id);redraw();progress.hidden=true;status.textContent="Already loaded.";return;}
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
      if(after.has(entry.id)){installed.add(entry.id);redraw();progress.hidden=true;status.textContent="Already loaded.";return;}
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
          status.textContent=entry.name+" loaded. "+(next?"Select Load for the next map.":"All saved maps loaded.");
        }else status.textContent=result.text;
      }else status.textContent=result?.text || "Installation failed. Existing maps unchanged.";
    }catch(error){
      if(active(controller)){
        progress.hidden=true;
        status.textContent=(error?.message || "Map download failed")+" — no map loaded; retry when connected.";
      }
    }finally{finish(controller);}
  };
  ready();
}
// Build the chooser from actual active-layer state, not the browser's
// automatic first enabled option. An enabled empty placeholder stays selected
// on first use in Safari and never activates a map.
function refreshInfoMapChoices(mapSelect, mapAction) {
  mapSelect.replaceChildren();
  const placeholder = document.createElement("option");
  placeholder.value = ""; placeholder.textContent = "Choose a map";
  mapSelect.appendChild(placeholder);
  const streetOption = document.createElement("option");
  streetOption.value = GpsStreetMap.KEY; streetOption.textContent = "Street Map (online)";
  mapSelect.appendChild(streetOption);
  let activeKey = streetMap?.active() ? GpsStreetMap.KEY : "";
  for (const [key, details] of [...savedMapDetails].sort((a,b) => a[1].name.localeCompare(b[1].name))) {
    const option = document.createElement("option");
    option.value = key; option.textContent = details.name + " (offline)";
    mapSelect.appendChild(option);
    if (layers[key] && map.hasLayer(layers[key])) activeKey = key;
  }
  mapSelect.value = activeKey;
  mapAction.disabled = !activeKey || activeKey === GpsStreetMap.KEY || !savedMapDetails.has(activeKey);
  renderMapSourceStatus();
}

function bindInfoMapChoices(mapSelect, mapAction) {
  const refresh = () => refreshInfoMapChoices(mapSelect, mapAction);
  mapSelect.addEventListener("change", () => {
    if (mapSelect.value) switchBaseLayer(mapSelect.value);
    // Restore the real active choice if the empty placeholder was selected,
    // or if the selected layer could not be activated.
    refresh();
  });
  mapAction.addEventListener("click", () => {
    const key = mapSelect.value;
    const details = savedMapDetails.get(key);
    if (key !== GpsStreetMap.KEY && details && layers[key] && map.hasLayer(layers[key])) {
      removeLayer(key, details.name, details.size);
    }
  });
  refresh();
  return refresh;
}

function showInfo(preferredTrackName) {
  gpsDialog({
    customClass: {
      popup: "compact-info-popup suite-ui",
      title: "info-title"
    },
    title: "Sailing GPS Map",
    html: `
      <div class="compact-info-header"><img class="info-boat-photo" src="data:image/jpeg;base64,/9j/4AAQSkZJRgABAQAASABIAAD/2wBDAAsICAoIBwsKCQoNDAsNERwSEQ8PESIZGhQcKSQrKigkJyctMkA3LTA9MCcnOEw5PUNFSElIKzZPVU5GVEBHSEX/2wBDAQwNDREPESESEiFFLicuRUVFRUVFRUVFRUVFRUVFRUVFRUVFRUVFRUVFRUVFRUVFRUVFRUVFRUVFRUVFRUVFRUX/wAARCACQAHMDASIAAhEBAxEB/8QAGwAAAgMBAQEAAAAAAAAAAAAAAwQAAQIFBgf/xAA5EAACAQMCBAQDBgUDBQAAAAABAgMABBESIQUTMUEiUWFxBjKRFFKBobHBI0Ji0eEzkvAVU3Ki8f/EABkBAAMBAQEAAAAAAAAAAAAAAAABAgMEBf/EAB8RAQEAAwEAAgMBAAAAAAAAAAABAhESIQNBEyIxBP/aAAwDAQACEQMRAD8AlVV1MV7bgVUq6lAZIqtq1VYpBml5pik8MQXPMJyc/LgZzTOKSkIe7tiOh5hH4DFTldHDPaqreNqyRVkxWaJprOmgM4qsVvSarFAYxUrVSgj1VV4q8Z6UBnFTFaxtUCknAGT5UgyBk7VRGDW8bVaKzuFQEsegFIwXIRGdzhVGSaHNbIl7ZqkqN/BclRnw40jFVxwrDFBCsin7TMqAjrpDDO3vinOJ2L2fHVicEaYXbfsNQ3wKxyz3lpcmpsvpq9G5AYbDPvXSfhVx9nilcosTYCkAk4Pc7etL8mKO4UPKroH8Rweg9PWtZlL/ABOiRFUVxTtyiuxe3iKwrtkLjPrjNSe1024njdDFnGOjD3FPotEtJxnG1ZxRWjZDgjtnY1AfAVI9aZBYqUYRMRkISKlPYOCBdGoyAb/KQckedZZYwDpZie2RijxytGeiuPuuMimYoo7jXIo0OB/pBdiPQ+tRbr+nC8EVty5RdGSOQISm2xPbbFF4bDI7xiLDOW3RiMH96ZjMdwSsqxQcs+LUxJb09auMo3EWPMjjdPDG8YCoB3OPOs7b6qQpxHhzWcqAqNJAOFzv9e9duJbRraQM7xTooDxsQpTfpn8qQNzFHcP9oxcMMrv4dXkc/wDDWTfC0thLNHHKzKevVU3OM+faoy3Z6qaleJ+IpSnFoFiGkwuABnPiDA/rXa4/PcR/Elt9pl1ywxePl74yxyPU4rzHFCxaGY/9zJPrsa9VePHefE1w7OiLyVIC7DcnpmsLbrbST6ehvApU2XD2LIqq5llkA9iD360BeEQ3lo0loZH0+DdMZfPU+mK50c0BMYWR25X86PkgdgM7DFFhvJVjEBnZbffA+737VvhLcZcaztkuqbtVltGYzSsjsAmkpqLp/SfU1zpIi91KiRphm0koSwTzI86JPeyXBYT6XBAXIUA4HTHlQVuJYw4ikdQxznO/l1rSY2eotgQSFZWDNqRT4Tj5vT0ocgVnJRNC9AK2RnrUwSMb4HatEsKqY3Jz7f5qVrTUoBvTVkEjBJOPOj6Kmj0pbBcgkYztVaSO9MaarRRsAhQDkDFK8VkVbbCKQ0hwQOgHvXQCVyr8G4vkgXzCfiay+XLWK8JuuXx+3MHw/YuUw0kzsTkfd2/IV1DEtxxWcMWObeMajgYznNT44jC8JtFT5VkwP9hH7UXh8kQ4hM8jAZgh8J3zlfKuTf6uj7MxNHNw+FoDrRRgNqB26Gq0V0IzCkGhEbQB0WM/2pZF1DowxthlwfpW/wDnz85ZfNPdwvoqtFNcupy999q6tsCuiq0U4sIPUn8BRYrTWR4GPQE42FK5SHI52ipXXPCpNRwjEZ6jpUqfyYq5qtHpU5dN8uq5VZ9jkpy6rl+lOcqq5dHY5JsojRnbooya5XB4TdcUMrdEBc+52H610eMycixK95CF/DvV/D9vptXmIOZDsQOw2/vWHy5bbfHjpzfjWEf9HQqOkynPuCKrgRMnMcZ/0YOnogqvi2/tJLVbYXEbzBgSinOPfHShfCU0U1rMzyMrDSmnJHQY7e1Y78afbsc4faAizTHEpUjGR0Bx16b+377hjflpzNZbdSXxkkEjNMBoQMa5G/30G6uIIVD6Zc5yPAx9+tPDLnLZ5zrHTXL9KrR6UxoyKrl12dOPQOpwAAxGOmKhkkOf4jbnJ360Xl1nl0bh+hiSQDAdvrUomipRuD0KPjtpIMgkb47GtHjdgDhpwv8A5CvNjgdhoQrZxkZ38Z39smijgHDt82cWon5VkPT61x910cx35OOcMjUs97CoBwSW7+VBj+JOEyzCKO+iaRugGd/yrkn4f4YdIFpC2fulzj86xJwDhsSSSNa2oRB8zq50n136fpR3T4hX4u45ouIIrYq4CZyemSf8Vxo5+OcWiSDnOluBpAZxEmP3/OvSwcH4RcRxu9rbEMBjUjZQHfG59aZX4e4Q2V+wwZH9B6/Wl0cxcvhnwfZr4r++WU43jhbQv4nqfypiwv7Xg/FbtBG0dosxCiLt4R0puTgXBYygks7ddZwPB1NK2/AbCaO+YcOSXkzMo1YUKBjCgk4pW7OTTup8TcGlxi4kGBvmJtqR41xLhs9swjuWBUZyYmCke+K5UnD+CwzEScOhVMquFljJydsnxdPassvAglwZbGLlxsANBL8xcdcfUfhSN07D4t4T9hjae8COgCyBlbqNsg474rp23HuF3cQkhvodJ+++k/Q4r538NrYXUnEZOI2o5WoGKIodKqM/ptXoBwLg7Q8z7DbjuMrjI9qvuouEeqTiFlNIscd1A7sMhVkBJ9t6McDrtXjE4Lwx5EMdlChHRhvp+lXJY2OoYWOTf7xP4/4p/kpcR7Hw+Y+tSvHNwu1Bx9jU+uT/AHqUfko4hhLqI5VGclsHSoPh/KjG7gnURiVCVXBR1yfw9aUjdpW5wBGdvAO3T2rTc/Vy9LJDvucY+nas1HlngjhDc3QT9zYD8sUG7ZJrWVWlmaOdCuR4tIIIzml+XGoUkN56dXbz9fKjCeMIqYRe51f5NAebPH+K2EzQyNE5TwlZIyPboR/w1u1+Lb23n5jWlpKcDAbVgYz039anxXJbclZ4irXWrB0uGDL646EfpXmLeS6upBHDBlifXb1Pp61W4PXt7v4+vbxFRrVYAARm2lKk/UGvP3fEri5diZbgKwAZC4Ktjpn61IeEkFje39tCoyAEbUx/Talp7YRyMIL62lUAkEhlz6dOtOcj1lXlA2uLnON9lxnzpzh1+9nI7Sc64DDGmQjA+mK50sPE4VDfZNaEZDRnWMee1ZV5iN5oEPlpY0fqPXZTiHLXTFA6ofmBkxqrsw3yfYVLpqmwNIJ2A7jNeRWF5WAa+QD+hCP1r1PD5kFlyZTFqAP8RgSxz3Bqbr6CLcBgMEhjnJUYwffvUWfvIquM52BGfxrQtpBky5mAjO0XhIPYnzoD6CvzSISARvkE0eEjPKzEkk57hDUoWJOzFh5hwKlPwemZ7iSVlLNqCjA8GkAeXWp9pkUrkK6gdGXI/WucGjyf4bn0AxRkkVMlIXAHfUKfhDrORKGlYoOnhXBA9Kksts8xkVpiQPnbAOfwoDTO6hgkoGfmOcflUYvpAHiz2brml4ZW5LSNgy6c7kq/X3oPImztcM2Rj5vwpvEJcnl4GMbHvRIYY26krnOMHqak3LXh0jBir5wOwobWU2sANGD3yDtXYCKzEE6QBnJzURdAJDgZ2OR2o6GiltDeW50pMAmdwpwDXTnitpYf4/D8vpwJdZHSgJBIxIQasdcHH61u4imgIEqOnYb0jKpwledmLl6dOQJG0nOfenIIGjiyUcBSTkD/AO1ScQdhodFdDjKt0+o3oxkstWeQQCvy80gZx1+tPdLxneQF+ayDPn0xWH1SbsXJPr+wo9sLVVkZ4tQZvDlz4R7Y33qrtrVdSKNTY8JU6VBx5ft+dALc4rssRwP6P8VKNHYXLxq0cchVhkESJg/+1SgektYOc6vdlrOdLA6cjrkgftRTlgCIsgjqwBPvmhvMoLaVbT7VWy0tpWaMKsQCDzY/3xRbeaHU/wBoiDA/KqNjf1oRKlC2X3OQoGw+tbDpGoALE9fP60jHRrfkamVmfIJUAYA+uabjeAQ6hazsQP5Bpx6kkmloJ25bHSug7fyjBPvSzTu5OpuncdNvapN0IjY5fXbSPoGQHkP6Ck5RBIQYQ6dcjr7YqoTLJIHjfUwIwuvLfnS7o8UjI5aN+hA2xSAqgMATzc7ggDatvIgJijlkdSMfLpH45oKOQgRmZlG4BoiThUIOrc/ewM0BbJIV/wBRABsGBzqFYRBJlXcAjqW2JrBGrGXJz61QDgbeInqM1UJYSHSWGQCcai3ehkwjJCknt0qHWN2iXOfesBmH8hGPKgjYunAwiNp7YbAqUIXboApWI42yVBNSg3//2Q==" alt="Sailboat under sail">Version: <b>${app.version}</b>${appBuildSuffix()} · <a href='javascript: showCredits();'>Open Source Credits</a></div>
        <form class="compact-info-form" onsubmit="return false;">
          <details class="info-section" id="info-section-maps"><summary>Maps</summary><div class="info-section-body">
          <div class="info-map-choices"><label for="info-map-select">Maps available for loading</label><select id="info-map-select"></select></div>
          <div id="info-map-source-status" role="status" aria-live="polite"></div>
          <button type="button" id="info-street-retry" hidden>Retry street tiles</button>
          <button type="button" id="info-map-action" disabled>Remove</button>
          <div id="info-overlays" hidden></div>
          <div class="track-saved-manager">
            <label class="library-heading" for="map-library-select">Saved maps</label>
            <button type="button" id="map-library-load">Search for saved maps</button>
            <select id="map-library-select" disabled aria-label="Select saved map"></select>
            <button type="button" id="map-library-download" disabled>Load</button>
            <progress id="map-library-progress" hidden aria-label="Map download progress"></progress>
            <button type="button" id="map-library-cancel" hidden>Cancel download</button>
            <div id="map-library-status" role="status" aria-live="polite">Internet required to search and download saved maps and retrieve new street tiles.</div>
          </div>
          </div></details>
          <details class="info-section" id="info-section-tracks"><summary>Tracks</summary><div class="info-section-body">
            <div class="info-pane-with-help">
          <details class="info-pane" id="info-section-recording"><summary>Track Recording</summary><div class="info-section-body">
            <div id="track-status" role="status"></div>
            <button type="button" class="gps-dialog-button" id="track-toggle">Start</button>
            <div id="recording-recovery" hidden>
              <button type="button" class="gps-dialog-button" id="track-save">Load</button>
              <button type="button" class="gps-dialog-button" id="track-recovery-diagnostics">Tracking Diagnostics</button>
              <button type="button" class="gps-dialog-button gps-dialog-danger" id="track-discard">Discard</button>
            </div>
            <div id="recording-wake-status" role="status"></div>
            <button type="button" class="info-view-export" id="pocket-mode-enter">Pocket Mode</button>
          </div></details>
            <button type="button" id="recording-help-open" class="info-pane-help" aria-label="About Track Recording and Pocket Mode" aria-haspopup="dialog" title="About Track Recording and Pocket Mode">ⓘ</button>
            </div>
            <dialog class="gps-suite-dialog info-recording-help-dialog" id="recording-help-dialog" aria-labelledby="recording-help-title">
              <h2 id="recording-help-title">Track Recording &amp; Pocket Mode</h2>
              <p><strong>Recording</strong><br>Records are collected every 30 seconds or after 10 meters of movement while the app is running in the foreground. Do not manually lock the iPhone or switch away: GPS fixes may stop. Dashed gaps indicate missing observations; distance excludes gap connectors. Stop loads the recording locally with a date/time name and opens a review where you can edit the name. Use Loaded Tracks to Show, Hide, Save, Remove, Inspect / Edit or review Tracking Diagnostics. Start activates GPS if needed. Panning pauses following, not recording. Double-tap the GPS bullseye to confirm Start or Stop. Load and Discard appear only for stopped recovery drafts.</p>
              <p><strong>Pocket Mode</strong><br>Darkens the screen and protects against accidental app interactions while GPS and recording continue in foreground Safari. Check screen wake status; do not manually lock the iPhone or switch away. Press and hold the exit button for 1.5 seconds to return to the map. Keyboard Enter or Escape also exits Pocket Mode. Browser and system controls remain available; background GPS and prevention of all system prompts are not guaranteed.</p>
              <button type="button" id="recording-help-close" autofocus>Close</button>
            </dialog>
          <details class="info-pane" id="info-pane-saved-tracks"><summary>Manage Tracks</summary><div class="info-section-body">
            <div class="track-saved-manager">
              <label for="track-saved-select">Loaded Tracks</label>
              <select id="track-saved-select" aria-label="Select a loaded track"></select>
              <div id="track-selected-summary" role="status"></div>
              <select id="saved-track-action" aria-label="Select an action for the loaded track" aria-describedby="track-visibility-status">
                <option value="">Select an action</option>
                <option id="track-show" value="show">Show</option>
                <option id="track-hide" value="hide">Hide</option>
                <option id="track-export-online" value="export-online">Save</option>
                <option id="track-delete" value="delete">Remove</option>
                <option id="track-inspect" value="inspect">Inspect / Edit</option>
                <option id="track-history-open" value="diagnostics">Tracking Diagnostics</option>
              </select>
              <small id="track-visibility-status" role="status" hidden></small>
              </div>
            <div class="track-saved-manager info-control-group">
              <div class="track-online-heading"><label for="track-online-select">Saved Tracks</label><button type="button" id="track-online-help" class="info-pane-help" aria-label="About saved tracks and status labels" aria-haspopup="dialog">ⓘ</button></div>
              <select id="track-online-select" aria-label="Select a saved track" disabled></select>
              <select id="track-online-action" aria-label="Select an action for the saved track" disabled>
                <option value="">Select an action</option>
                <option value="load">Load</option>
                <option value="load-show" id="track-online-load-show">Load and Show</option>
                <option value="inspect">Inspect / Edit</option>
                <option value="delete">Delete</option>
              </select>
              <small id="track-online-status" role="status" aria-live="polite"></small>
            </div>
            <dialog class="gps-suite-dialog info-recording-help-dialog track-management-help" id="track-online-help-dialog" aria-labelledby="track-online-help-title">
              <h2 id="track-online-help-title">Manage Tracks</h2>
              <div class="track-help-content" tabindex="0" role="region" aria-label="Track status and action definitions">
                <p>Loaded tracks are stored in this browser. Saved tracks are stored online. Sign in under Settings and connect to the internet to manage saved tracks.</p>
                <h3>Loaded Tracks — Status</h3>
                <dl>
                  <div><dt>Saved:</dt> <dd>Matching online copy verified.</dd></div>
                  <div><dt>Not saved:</dt> <dd>No matching track ID in the online list.</dd></div>
                  <div><dt>Changed:</dt> <dd>Points, notes or diagnostic history differ.</dd></div>
                  <div><dt>Unknown:</dt> <dd>Unable to verify.</dd></div>
                </dl>
                <h3>Saved Tracks — Status</h3>
                <dl>
                  <div><dt>Loaded:</dt> <dd>Matching browser copy verified.</dd></div>
                  <div><dt>Not loaded:</dt> <dd>No matching track ID in browser storage.</dd></div>
                  <div><dt>Changed:</dt> <dd>Points, notes or diagnostic history differ.</dd></div>
                  <div><dt>Unknown:</dt> <dd>Unable to verify.</dd></div>
                </dl>
                <h3>Actions</h3>
                <p>Inspect / Edit shows the track ID and recording details. Saving a name changes the selected copy.</p>
                <dl>
                  <div><dt>Load:</dt> <dd>Load without changing chart visibility.</dd></div>
                  <div><dt>Load and Show:</dt> <dd>Load and display on the chart.</dd></div>
                  <div><dt>Remove:</dt> <dd>Remove the browser copy.</dd></div>
                  <div><dt>Delete:</dt> <dd>Delete the online copy.</dd></div>
                </dl>
                <p>Saved lists can lag recent changes. Close and reopen Manage Tracks to refresh.</p>
              </div>
              <button type="button" id="track-online-help-close" autofocus>Close</button>
            </dialog>
          </div></details>
          </div></details>
          <details class="info-section" id="info-section-waypoints"><summary>Waypoints</summary><div class="info-section-body">
            <button type="button" class="gps-dialog-button info-picker-open" id="waypoint-filter-open" aria-haspopup="dialog"><span>Show on chart</span><span id="waypoint-filter-summary"></span></button>
            <dialog class="gps-suite-dialog info-picker-dialog" id="waypoint-filter-dialog" aria-labelledby="waypoint-filter-title">
              <div class="info-picker-layout">
                <h2 id="waypoint-filter-title" tabindex="-1">Show on chart</h2>
                <div class="waypoint-picker-toolbar">
                  <div id="waypoint-filter-count" class="navigation-result" aria-live="polite"></div>
                  <button type="button" class="gps-dialog-button" id="waypoint-filter-toggle-all">Select all</button>
                </div>
                <input type="search" id="waypoint-filter-search" class="info-picker-search" aria-label="Find category" placeholder="Find category" autocomplete="off" hidden>
                <div id="waypoint-filter" class="info-picker-list" role="group" aria-label="Visible waypoint categories"></div>
                <div id="waypoint-filter-empty" class="navigation-result" hidden>No matching categories.</div>
                <div id="waypoint-visibility-status" class="navigation-result" role="status"></div>
                <button type="button" class="gps-dialog-button" id="waypoint-filter-done">Done</button>
              </div>
            </dialog>
            <div class="info-control-group">
              <button type="button" id="waypoint-online-manage">Browse saved waypoints</button>
            </div>
            <div class="info-control-group">
              <button type="button" id="online-waypoint-open" class="gps-dialog-button" aria-haspopup="dialog">Browse online waypoints</button>
              <div id="online-waypoint-status" class="online-waypoint-status" role="status" aria-live="polite" hidden></div>
              <button type="button" id="online-waypoint-stop" hidden>Unload online waypoints</button>
              <small>Right-click or hold the chart to create a waypoint. Tap a waypoint to inspect it.</small>
            </div>
            <dialog class="gps-suite-dialog info-picker-dialog" id="online-waypoint-dialog" aria-labelledby="online-waypoint-title">
              <div class="info-picker-layout">
                <h2 id="online-waypoint-title" tabindex="-1">Online waypoints</h2>
                <div id="online-waypoint-picker-status" class="navigation-result" role="status"></div>
                <div id="online-waypoint-viewport" class="online-waypoint-status" role="status"></div>
                <div id="online-waypoint-categories" class="info-picker-list" role="group" aria-label="Online waypoint categories"></div>
                <button type="button" class="gps-dialog-button" id="online-waypoint-done" disabled>Load</button>
                <button type="button" class="gps-dialog-button" id="online-waypoint-cancel">Cancel</button>
              </div>
            </dialog>
          </div></details>
          <details class="info-section" id="info-section-views"><summary>Views</summary><div class="info-section-body">
            <div id="info-views-capacity" role="status"></div>
            <label for="info-view-select">Loaded views</label>
            <select id="info-view-select"></select>
            <select id="info-view-action" aria-label="Loaded view actions">
              <option value="">Loaded view actions</option><option value="go">Show</option>
              <option value="save">Load current view</option><option value="replace">Load updated view</option>
              <option value="export-online">Save</option>
              <option value="delete">Remove</option>
            </select>
            <button type="button" class="info-view-export" id="info-views-online-manage">Browse saved views</button>
            <div class="navigation-result" id="info-views-result" role="status" aria-live="polite"></div>
          </div></details>
          <details class="info-section" id="info-section-settings"><summary>Settings</summary><div class="info-section-body">
          <details class="info-pane" id="info-section-gps"><summary>GPS &amp; Orientation</summary><div class="info-section-body">
          <div class="info-setting-row"><label for="gps-acquisition">GPS acquisition</label>
          <select id="gps-acquisition" aria-describedby="gps-acquisition-status">
            <option value="on" ${gpsAcquisitionEnabled ? "selected" : ""}>On</option>
            <option value="off" ${!gpsAcquisitionEnabled ? "selected" : ""}>Off</option>
          </select></div>
          <small id="gps-acquisition-status" role="status"></small>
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
          <small>GPS starts automatically unless switched off. Stop recording before switching GPS off. Dragging pauses GPS follow, not acquisition, until the bullseye is tapped.</small>
          </div></details>
          <details class="info-pane" id="info-pane-general-settings"><summary>General Settings</summary><div class="info-section-body">
          <label class="wake-row" for="wakelockCheckbox"><input type="checkbox" id="wakelockCheckbox" ${keepScreenAwake ? "checked" : ""}> Keep Screen Awake</label>
           <div id="wake-lock-status" role="status"></div><small>Recording and Pocket Mode request temporary screen wake protection. It cannot override manual screen locking.</small>
          <label class="wake-row" for="waypoint-auto-show"><input type="checkbox" id="waypoint-auto-show" checked> Automatically show newly created waypoints</label>
          <label class="wake-row" for="default-online-save"><input type="checkbox" id="default-online-save"> Save by default</label>
          <small>Sign in to Browse saved, Save and Save also. Loaded records and public maps are available to guests. Save by default is retained when signed out.</small>
          <button type="button" id="reset-instrument-position" class="info-view-export">Reset Instrument Position</button>
          <div id="online-token-status" role="status" aria-live="polite"></div>
          <button type="button" id="online-passkey-sign-in" class="info-view-export" hidden>Sign in with a passkey</button>
          <button type="button" id="online-token-set" class="info-view-export">Set Access Token</button>
          <button type="button" id="online-passkey-manage" class="info-view-export" hidden>Manage passkeys</button>
          <button type="button" id="online-token-clear" class="info-view-export">Sign Out</button>
          </div></details>
          </div></details>
        </form>
    `,
    allowOutsideClick:()=>!mapLibraryInstalling,
    allowEscapeKey:()=>!mapLibraryInstalling,
    willClose: cancelMapLibrary,
    didOpen: () => {
      const mapSelect = document.getElementById("info-map-select");
      const mapAction = document.getElementById("info-map-action");
      const refreshMaps = bindInfoMapChoices(mapSelect, mapAction);
      bindInfoMapLibrary(refreshMaps);
      document.getElementById("info-street-retry").addEventListener("click", () => streetMap?.retry());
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
      const helpButton = document.getElementById("recording-help-open");
      const helpDialog = document.getElementById("recording-help-dialog");
      helpButton.addEventListener("click",()=>helpDialog.showModal());
      document.getElementById("recording-help-close").addEventListener("click",()=>helpDialog.close());
      // Keep native modal keyboard handling (Tab/Escape) inside the help dialog,
      // rather than letting the surrounding SweetAlert interpret those keys.
      helpDialog.addEventListener("keydown",event=>event.stopPropagation());
      helpDialog.addEventListener("close",()=>helpButton.focus());
      const trackStatus = document.getElementById("track-status");
      const toggle = document.getElementById("track-toggle");
      const recovery = document.getElementById("recording-recovery");
      const save = document.getElementById("track-save");
      const discard = document.getElementById("track-discard");
      const deleteSaved = document.getElementById("track-delete");
      const showSaved = document.getElementById("track-show");
      const hideSaved = document.getElementById("track-hide");
      const savedSelect = document.getElementById("track-saved-select");
      const selectedSummary = document.getElementById("track-selected-summary");
      const historyOpen=document.getElementById("track-history-open");
      const recoveryHistory=document.getElementById("track-recovery-diagnostics");
      const visibilityStatus = document.getElementById("track-visibility-status");
      let onlineStatusFor=()=>"Unknown";
      savedSelect.savedStatus=()=>{const entry=readSavedTracks().find(t=>trackKey(t)===savedSelect.value);return entry?onlineStatusFor(entry):"Unknown";};
      const redrawTrack = (preferredName) => {
        trackStatus.textContent = trackStatusText();
        document.getElementById("pocket-mode-enter").disabled = trackState !== "recording";
        updateWakeStatus();
        const state = recordingControlState();
        toggle.textContent = state.label;
        toggle.disabled = state.disabled;
        recovery.hidden = !state.recovery;
        save.disabled = discard.disabled = !state.recovery;
        const selected = typeof preferredName === "string" && preferredName ?
          preferredName : savedSelect.value || displayedSavedTrackName;
        savedSelect.replaceChildren();
        const entries = readSavedTracks();
        for (const entry of entries) {
          const option = document.createElement("option");
          option.value = trackKey(entry);
          option.textContent = trackPickerLabel(entry,entries)+" — "+onlineStatusFor(entry);
          savedSelect.appendChild(option);
        }
        if (Array.from(savedSelect.options).some(option => option.value === selected)) {
          savedSelect.value = selected;
        }
        const hasSaved = savedSelect.options.length > 0;
        savedSelect.disabled = !hasSaved;
        deleteSaved.disabled = !hasSaved;
        document.getElementById("track-export-online").disabled = !hasSaved || !canUseSavedRecords() || navigator.onLine===false || savedSelect.savedStatus()==="Saved";
        const selectedDisplayed = hasSaved && isSavedTrackDisplayed(savedSelect.value);
        showSaved.disabled = !hasSaved || trackState !== "idle" || selectedDisplayed;
        hideSaved.disabled = !hasSaved || trackState !== "idle" || !selectedDisplayed;
        visibilityStatus.hidden = !hasSaved || trackState === "idle";
        visibilityStatus.textContent = visibilityStatus.hidden ? "" :
          (trackState === "recording" ? "Stop recording to load it before showing a loaded track." :
            "Load or Discard the unsaved recording to show a loaded track.");
        selectedSummary.textContent = selectedTrackSummary(savedSelect.value);
        historyOpen.disabled=!hasSaved;recoveryHistory.disabled=!state.recovery;
        document.getElementById("saved-track-action").disabled=!hasSaved;
      };
      const actionHandlers = new Map();
      const bindAction = (option, handler) => actionHandlers.set(option, handler);
      for (const id of ["saved-track-action"]) {
        const select = document.getElementById(id);
        select.addEventListener("change", () => {
          const option = select.selectedOptions[0];
          select.value = "";
          if (option && !option.disabled) actionHandlers.get(option)?.();
        });
      }
      savedSelect.addEventListener("change", redrawTrack);
      bindAction(showSaved, () => {
        showSavedGpsTrack(savedSelect.value);
        redrawTrack();
      });
      bindAction(hideSaved, () => {
        if (isSavedTrackDisplayed(savedSelect.value)) hideGpsTrack();
        redrawTrack();
      });
      bindAction(document.getElementById("track-export-online"),()=>{const r=readOnlineTracks().records.find(t=>trackKey(t)===savedSelect.value);if(r&&savedSelect.savedStatus()!=="Saved"&&canUseSavedRecords()&&navigator.onLine!==false)saveNavigationOnline(trackOnlineAdapter(),r);});
      bindAction(document.getElementById("track-inspect"),async()=>{
        const r=readSavedTracks().find(t=>trackKey(t)===savedSelect.value);
        if(r)reopenNavigationInfo(trackOnlineAdapter(),await inspectTrack(r,({name,notes})=>renameLoadedTrack(r,name,notes)));
      });
      bindAction(historyOpen,()=>{const r=readSavedTracks().find(t=>trackKey(t)===savedSelect.value);if(r)showTrackDiagnostics(r);});
      recoveryHistory.addEventListener("click",()=>{if(trackState==="stopped")showTrackDiagnostics({name:"Recovered recording",points:trackPoints,diagnostics:draftTrackingHistory},{warning:diagnosticStorageWarning,recovery:true});});
      toggle.addEventListener("click", async () => {
        if (toggle.disabled) return;
        if (trackState === "recording") {const name=stopTrackFromInfo();redrawTrack(name);await showStoppedTrackReview(name);}
        else if (trackState === "idle") { startTrackFromControl(activateRecordingGps); redrawTrack(); }
      });
      const discardStoppedTrack = async () => {
        const result = await gpsDialog({
          icon: "warning", title: "Discard recording?",
          text: "This discards only the recording. Loaded tracks are retained.",
          showCancelButton: true, confirmButtonText: "Discard"
        });
        if (result.isConfirmed) {
          discardGpsTrack();
          // SweetAlert replaces Info; user can reopen it to continue.
        }
      };
      discard.addEventListener("click", () => { if (!discard.disabled) discardStoppedTrack(); });
      bindAction(deleteSaved, async () => {
        const name=savedSelect.value,adapter=trackOnlineAdapter(),before=adapter.read();
        const record=before.records.find(t=>trackKey(t)===name);if(!record)return;
        await deleteLocalWithOnline(adapter,record,before,{title:"Remove loaded track?",text:`Remove loaded track "${record.name}"?`});
        reopenNavigationInfo(adapter);
      });
      const loadStoppedTrack = async () => {
        const suggested = `Track ${new Date().toLocaleString()}`;
        const result = await gpsDialog({
          title: "Load track",
          html: '<label class="save-view-name-label" for="save-track-name">Track name</label><input id="save-track-name" class="swal2-input save-view-name" maxlength="60"><label class="save-view-online"><input type="checkbox" id="save-track-online"> Save also</label>',
          showCancelButton: true, showCloseButton: true, confirmButtonText:"Load",
          didOpen:()=>{configureSaveAlso(document.getElementById("save-track-online"));const field=document.getElementById("save-track-name");field.value=suggested;field.focus();field.select();},
          preConfirm:()=>{const name=document.getElementById("save-track-name").value.trim();if(!name){Swal.showValidationMessage("Enter a track name");return false;}return {name,online:canUseSavedRecords() && document.getElementById("save-track-online").checked};}
        });
        if(result.isConfirmed){
          if(!saveGpsTrack(result.value.name))await gpsDialog({icon:"warning",text:trackStatusText()});
          else if(result.value.online){const r=readOnlineTracks().records.find(t=>trackKey(t)===displayedSavedTrackName);if(r)await saveNavigationOnline(trackOnlineAdapter(),r,true);else await onlineNotice("Loaded","Unable to read loaded track for saving.","warning");}
          else await showStoppedTrackReview(displayedSavedTrackName);
        }
      };
      save.addEventListener("click", () => { if (!save.disabled) loadStoppedTrack(); });
      onlineStatusFor=bindSavedTrackManagement(redrawTrack);
      redrawTrack(preferredTrackName);
      const acquisitionSelect = document.getElementById("gps-acquisition");
      const acquisitionStatus = document.getElementById("gps-acquisition-status");
      const refreshAcquisition = () => {
        const state = gpsAcquisitionSettingState();
        acquisitionSelect.value = state.enabled ? "on" : "off";
        acquisitionSelect.disabled = state.disabled;
        if (acquisitionStatus.textContent !== state.status) acquisitionStatus.textContent = state.status;
      };
      acquisitionSelect.addEventListener("change", () => {
        setGpsAcquisition(acquisitionSelect.value === "on", controls.locateCtrl);
        refreshAcquisition();
      });
      refreshAcquisition();
      let lastTrackState = trackState;
      refreshOpenTrackInfo = () => {
        if (document.getElementById("track-toggle") !== toggle) {
          refreshOpenTrackInfo = null;
          return;
        }
        if (trackState !== lastTrackState) {
          lastTrackState = trackState;
          redrawTrack();
        } else trackStatus.textContent = trackStatusText();
        refreshAcquisition();
        document.getElementById("info-pane-saved-tracks")?.refreshOnlineControls?.();
      };
      document.getElementById("pocket-mode-enter").addEventListener("click",()=>{
        if(trackState !== "recording") return;
        Swal.close();
        enterPocketMode();
      });
      globalThis.bindWaypointInfo?.();
      globalThis.bindOnlineWaypointInfo?.();
      bindInfoSavedViews();
      bindOnlineLibrarySettings();
      document.getElementById("gpsFollowMode").addEventListener("change", (event) => {
        setGpsFollowMode(event.target.value);
      });
      document.getElementById("map-orientation").addEventListener("change", event => setMapOrientation(event.target.value));
      document.getElementById("reset-instrument-position").addEventListener("click",()=>gpsInstrumentPosition?.reset());
      const checkbox = document.getElementById("wakelockCheckbox");
      checkbox.addEventListener("change", e => setKeepScreenAwake(e.target.checked));
      updateWakeStatus();
    },
    // preConfirm: () => {
    //   const checkbox = document.getElementById("wakelockCheckbox");
    //   checkboxState = checkbox.checked;
    // },
    showCloseButton: true,
    showConfirmButton: false,
    showCancelButton: false,
    footer: `<div class="info-learn-footer"><a class="gps-dialog-button info-learn-more" href="./guide.html" target="_blank" rel="noopener noreferrer">Learn More</a><span style='font-size:smaller;'><i>Maps made available through this app are provided for informational and planning purposes only. Not responsible for the misuse or misrepresentation of any maps or this app.</i></span></div>`
  });
}

function showCredits() {
  const archiveCredits = [];
  map.eachLayer(layer=>{
    if (typeof layer.options?.archiveAttribution === "string" && layer.options.archiveAttribution.trim())
      archiveCredits.push(layer.options.archiveAttribution);
  });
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
          <a href='https://www.flaticon.com/free-icons/route' title="route icons">Route icons created by redempticon - Flaticon</a><br>
          <a href='https://www.openstreetmap.org/copyright' target='_blank' rel='noopener noreferrer'>© OpenStreetMap contributors</a><br>
          <a href='https://nauticalcharts.noaa.gov/' target='_blank' rel='noopener noreferrer'>NOAA nautical chart source</a><br>
          <a href='https://www.usgs.gov/programs/national-geospatial-program/us-topo-maps-america' target='_blank' rel='noopener noreferrer'>USGS topographic map source</a><br>
          <p>USGS Topo uses The National Map and other public-domain data, including U.S. Census, U.S. Forest Service, Natural Earth, U.S. Department of State and NOAA sources. <a href="https://basemap.nationalmap.gov/arcgis/rest/services/USGSTopo/MapServer" target="_blank" rel="noopener noreferrer">USGS service credits</a>.</p>
          <div id="active-archive-credits" hidden></div>
          <p id="marine-poi-credits" hidden><strong>Regional nautical waypoints</strong><br>California State Parks/DBW, © OpenStreetMap contributors and curated overrides. September 2026 snapshot.</p>
          <p><strong>Online waypoint data</strong><br>Overture Maps Foundation (Places), Foursquare and AllThePlaces contributors. California category and boundary filtering and waypoint normalization applied.<br><a id="online-poi-full-notice" target="_blank" rel="noopener noreferrer">Full data attribution, licenses &amp; notices</a> (internet required).</p>`,
    didOpen:()=>{
      const marineCredits=document.getElementById("marine-poi-credits");
      if(marineCredits)marineCredits.hidden=!globalThis.hasMarinePOI?.();
      const notice=document.getElementById("online-poi-full-notice");
      if(notice && globalThis.GpsOnlineWaypoints)notice.href=globalThis.GpsOnlineWaypoints.endpoint(location.origin)+"/api/poi/attribution";
      const box=document.getElementById("active-archive-credits");
      if (!box || !archiveCredits.length) return;
      box.hidden=false;
      const heading=document.createElement("strong");
      heading.textContent="Active archive attribution";
      box.appendChild(heading);
      for(const credit of archiveCredits) {
        const p=document.createElement("p");
        p.textContent=credit;
        box.appendChild(p);
      }
    }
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

// Pocket overlay is outside Leaflet; the map remains alive but inert to input.
function bindPocketHold(button, exit, visible, schedule=setTimeout, cancel=clearTimeout) {
  let pointer = null, timer = null, startX=0, startY=0;
  const abort = () => {
    if (timer !== null) cancel(timer);
    timer = null;
    const id=pointer; pointer=null;
    if (id !== null && button.hasPointerCapture?.(id)) button.releasePointerCapture(id);
    button.classList.remove("holding");
  };
  button.addEventListener("pointerdown",e=>{
    if (pointer !== null || !e.isPrimary || e.button !== 0) { abort(); return; }
    e.preventDefault(); e.stopPropagation();
    pointer=e.pointerId; startX=e.clientX; startY=e.clientY;
    try { button.setPointerCapture(pointer); } catch (_) { abort(); return; }
    button.classList.add("holding");
    timer=schedule(()=>{if (pointer !== null && visible()) { abort(); exit(); } else abort();},1500);
  });
  button.addEventListener("pointermove",e=>{
    if (e.pointerId===pointer && Math.hypot(e.clientX-startX,e.clientY-startY)>18) abort();
  });
  for (const name of ["pointerup","pointercancel","lostpointercapture"]) button.addEventListener(name,e=>{if(e.pointerId===pointer)abort();});
  button.addEventListener("keydown",e=>{
    if (e.key==="Enter" || e.key===" " || e.key==="Escape") {e.preventDefault(); e.stopPropagation(); abort(); exit();}
  });
  button.addEventListener("click",e=>{e.preventDefault();e.stopPropagation();if(e.detail===0 && pointer===null)exit();});
  return abort;
}

function installPocketMode() {
  pocketOverlay = document.createElement("section");
  pocketOverlay.id = "gps-pocket-overlay";
  pocketOverlay.hidden = true;
  pocketOverlay.setAttribute("role","dialog");
  pocketOverlay.setAttribute("aria-modal","true");
  pocketOverlay.setAttribute("aria-label","Pocket Mode");
  pocketOverlay.innerHTML = '<div class="pocket-heading">Pocket Mode</div><div class="pocket-center"><div id="pocket-rec-status"></div><div id="pocket-gps-status"></div><div id="pocket-wake-status"></div><small>Keep the screen on. Do not lock the phone.</small></div><section class="pocket-history"><h2>Tracking Diagnostics</h2><div class="tracking-diagnostic-history" tabindex="0" role="region" aria-label="Tracking diagnostic history"></div></section><button type="button" id="pocket-mode-exit">Press and hold to exit</button>';
  document.body.appendChild(pocketOverlay);
  const exit = pocketOverlay.querySelector("#pocket-mode-exit");
  pocketCancelHold = bindPocketHold(exit,leavePocketMode,()=>pocketActive && document.visibilityState==="visible");
  for (const name of ["contextmenu","selectstart","copy","cut","paste","dragstart","wheel","touchmove","dblclick"]) {
    pocketOverlay.addEventListener(name,e=>{
      const inHistory=e.target.closest?.(".tracking-diagnostic-history");
      if (!inHistory || (name!=="wheel"&&name!=="touchmove")) e.preventDefault();
      e.stopPropagation();
    },{passive:false});
  }
  for (const name of ["pointerdown","pointerup","pointermove","touchstart","touchend","mousedown","mouseup","click"]) {
    pocketOverlay.addEventListener(name,e=>e.stopPropagation());
  }
  pocketOverlay.addEventListener("keydown",e=>{
    if (e.key==="Escape") { e.preventDefault(); leavePocketMode(); }
    else if(e.key==="Tab") {e.preventDefault();(document.activeElement===exit?pocketOverlay.querySelector(".tracking-diagnostic-history"):exit).focus();}
  });
  document.addEventListener("visibilitychange",()=>{if(document.visibilityState!=="visible") pocketCancelHold();});
  window.addEventListener("blur",()=>pocketCancelHold());
}
function enterPocketMode() {
  if (!pocketOverlay || pocketActive || trackState !== "recording") return;
  pocketActive=true;
  map.getContainer().inert=true;
  pocketOverlay.hidden=false;
  globalThis.TrackingDiagnostics?.attach(pocketOverlay.querySelector(".tracking-diagnostic-history"));
  globalThis.TrackingDiagnostics?.notify("transition","pocket","entered");
  pocketOverlay.querySelector("#pocket-mode-exit").focus({preventScroll:true});
  syncScreenWake();updatePocketStatus();
}
function leavePocketMode() {
  if (!pocketActive) return;
  pocketCancelHold?.();
  globalThis.TrackingDiagnostics?.notify("transition","pocket","exited");
  globalThis.TrackingDiagnostics?.detach();
  pocketActive=false;pocketOverlay.hidden=true;map.getContainer().inert=false;
  syncScreenWake();
  document.querySelector(".map-control-tab")?.focus({preventScroll:true});
}
function updatePocketStatus() {
  if (!pocketActive || !pocketOverlay) return;
  pocketOverlay.querySelector("#pocket-rec-status").textContent = trackState==="recording" ? "● REC" : "Recording stopped — unlock to review";
  pocketOverlay.querySelector("#pocket-gps-status").textContent = gpsPanelData().status;
  updateWakeStatus();
}
