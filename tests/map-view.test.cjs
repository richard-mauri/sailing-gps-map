'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const appSource = fs.readFileSync(path.join(__dirname, '../assets/js/app.js'), 'utf8');

// Exercise the actual view-state functions and listener in app.js with a
// minimal Leaflet/storage harness; no browser, npm packages or map data needed.
function harness(raw, dialog, diagnostics) {
  const events = new Map();
  const items = new Map();
  if (raw !== undefined) items.set('savedMapView', raw);
  const localStorage = {
    getItem(key) { return items.has(key) ? items.get(key) : null; },
    setItem(key, value) { items.set(key, String(value)); },
    removeItem(key) { items.delete(key); }
  };
  const map = {
    center: {lat: 38.02, lng: -121.9},
    zoom: 4,
    pans: [],
    bearing: 0,
    setBearing(value) { this.bearing = value; },
    on(name, listener) { events.set(name, listener); },
    latLngToContainerPoint(latlng) { return {x: latlng.lng, y: latlng.lat}; },
    getSize() { return {x: 100, y: 100}; },
    panTo(latlng) {
      this.pans.push(latlng);
      this.center = {lat: latlng.lat, lng: latlng.lng};
      events.get('moveend')?.();
    },
    getCenter() { return this.center; },
    getZoom() { return this.zoom; },
    getMaxZoom() { return 22; },
    setView(center, zoom) {
      this.center = {lat: center[0], lng: center[1]};
      this.zoom = zoom;
      events.get('moveend')?.();
    }
  };
  const boundary = appSource.indexOf('map.on("load"');
  assert.ok(boundary > 0, 'expected map-load boundary in app.js');
  const context = {
    L: {Browser: {mobile: false}, map() { return map; }},
    localforage: {createInstance() { return {}; }},
    localStorage, crypto:require("node:crypto").webcrypto, TextEncoder, TrackingDiagnostics:diagnostics, Swal:{fire:dialog}, NavigationLibrary:require('../assets/js/navigation-library.js')
  };
  vm.runInNewContext(appSource.slice(0, boundary) +
    '\n;globalThis.testApi = {renameLoadedTrack, trackPickerLabel, readMapOrientation, setMapOrientation, bindNorthOrientationShortcut, formatTrackAverageSpeed, updateTrackOrientation, readSavedMapView, restoreSavedMapView, readGpsFollowMode, setGpsFollowMode, readGpsAcquisitionPreference, setGpsAcquisition, startGpsOnStartup, prepareBullseyeTap, gpsAcquisitionSettingState, handleGpsPosition, gpsPositionNearEdge, gpsBullseyeState, updateGpsBullseye, startGpsTrack, stopGpsTrack, stopTrackFromInfo, startTrackFromControl, recordingControlState, bindBullseyeRecordingShortcut, confirmTrackShortcut, recordGpsTrackFix, saveGpsTrack, discardGpsTrack, deleteSavedGpsTrack, showSavedGpsTrack, hideGpsTrack, isSavedTrackDisplayed, savedTrackToJson, parseSavedTrackJson, restoreTrackDraft, readTrackDraft, readSavedTracks, trackStatusText, savedTrackMetrics, splitTrackSegments, createScreenWakeController, formatTrackElapsed, displayedTrackSummary, selectedTrackSummary, savedViewsJson, importNamedViewsJson, readNamedViewsForTransfer, readNamedViews, writeNamedViews, captureNamedView, saveNamedView, deleteNamedView, cycleNamedView, goToNamedView, onlineViewLocalStatus, deleteMatchedLocalView, parseOnlineSavedView, onlineViewExportStatus};', context);
  return {map, items, events, api: context.testApi, localStorage};
}

test('initial fitWorld and pre-load map moves do not overwrite saved view', () => {
  const saved = JSON.stringify({lat: 37.94, lng: -122.01, zoom: 13.5});
  const {map, items, events, api} = harness(saved);
  map.center = {lat: 0, lng: 0};
  map.zoom = 1;
  events.get('moveend')();
  assert.equal(items.get('savedMapView'), saved);
  api.restoreSavedMapView();
  assert.equal(map.center.lat, 37.94);
  assert.equal(map.center.lng, -122.01);
  assert.equal(map.zoom, 13.5);
});

test('post-load panning and zooming save exact numeric values', () => {
  const {map, items, events, api} = harness();
  api.restoreSavedMapView();
  map.center = {lat: 38.0332, lng: -121.8912};
  map.zoom = 11.75;
  events.get('moveend')();
  assert.deepEqual(JSON.parse(items.get('savedMapView')),
    {lat: 38.0332, lng: -121.8912, zoom: 11.75});
});

test('missing, invalid and out-of-range saved values fail safely', () => {
  for (const raw of [undefined, '{bad', 'null',
    JSON.stringify({lat: 100, lng: 0, zoom: 5}),
    JSON.stringify({lat: 38, lng: -121, zoom: 23}),
    JSON.stringify({lat: '38', lng: -121, zoom: 5})]) {
    const {map, api} = harness(raw);
    assert.equal(api.readSavedMapView(), null);
    api.restoreSavedMapView();
    assert.equal(map.zoom, 4);
  }
});

test('GPS locate control preserves zoom without bounding-box fit', () => {
  assert.match(appSource, /keepCurrentZoomLevel:\s*true/);
  assert.doesNotMatch(appSource, /keepCurrentZoomLevel:\s*\[/);
  const locateConfig = appSource.slice(appSource.indexOf('locateCtrl:'),
    appSource.indexOf('attributionCtrl:'));
  assert.doesNotMatch(locateConfig, /initialZoomLevel:\s*\d/);
  assert.doesNotMatch(locateConfig, /maxZoom:\s*18/);
  const locateLibrary = fs.readFileSync(path.join(__dirname,
    '../assets/vendor/leaflet-locatecontrol-0.90.0/L.Control.Locate.min.js'), 'utf8');
  assert.match(locateLibrary, /_shouldKeepCurrentZoom\(\)/);
  assert.match(locateLibrary, /"panTo"/);
});

test('map restore follows async saved-map selection and not explicit map links', () => {
  const urlHandler = appSource.slice(appSource.indexOf('function handleURLparams('),
    appSource.indexOf('// function fetchFile'));
  assert.match(urlHandler, /if \(selected === GpsStreetMap\.KEY\) \{[\s\S]*?restoreSavedMapView\(\);[\s\S]*?switchBaseLayer\(selected\);/);
  assert.match(urlHandler, /if \(selected\) switchBaseLayer\(selected\);[\s\S]*restoreSavedMapView\(\)/);
  assert.match(urlHandler, /if \(urlParams\.has\("map"\)\)\s*\{[\s\S]*mapViewReady = true/);
});

test('default follow mode is edge and persists independently of saved map view', () => {
  const {api, items} = harness();
  assert.equal(api.readGpsFollowMode(), 'edge');
  api.setGpsFollowMode('continuous');
  assert.equal(items.get('gpsFollowMode'), 'continuous');
  api.setGpsFollowMode('not-a-mode');
  assert.equal(items.get('gpsFollowMode'), 'continuous');
  api.setGpsFollowMode('off');
  assert.equal(items.get('gpsFollowMode'), 'off');
  assert.equal(items.has('savedMapView'), false);
});

test("GPS defaults on at startup without recording, honors follow Off and remembers explicit Off",()=>{
  const {api,events,items,map}=harness();
  let starts=0,stops=0;
  const control={_event:null,start(){starts++;events.get("locateactivate")();},stop(){stops++;events.get("locatedeactivate")();}};
  api.setGpsFollowMode("off");
  assert.equal(api.gpsAcquisitionSettingState().enabled,true);
  assert.equal(api.startGpsOnStartup(control),true);
  assert.equal(starts,1);
  assert.equal(api.recordingControlState().label,"Start");
  assert.equal(items.has("gpsTrackDraft"),false);
  api.handleGpsPosition({lat:38,lng:-121});assert.equal(map.pans.length,0);
  assert.equal(api.startGpsOnStartup(control),false);assert.equal(starts,1);
  assert.equal(api.setGpsAcquisition(false,control),true);assert.equal(stops,1);
  assert.equal(items.get("gpsAcquisitionEnabled"),"false");
  assert.equal(api.readGpsAcquisitionPreference(),false);
  assert.equal(api.gpsAcquisitionSettingState().enabled,false);
  assert.equal(api.prepareBullseyeTap(control),true);
  assert.equal(starts,2);assert.equal(items.get("gpsAcquisitionEnabled"),"true");
  assert.equal(api.prepareBullseyeTap(control),true,"acquiring tap must not reach plugin toggle-off");
  assert.equal(stops,1);assert.equal(starts,2);
  control._event={latlng:{lat:38,lng:-121}};
  assert.equal(api.prepareBullseyeTap(control),false,"normal cached recenter stays with plugin");
  api.startTrackFromControl(()=>assert.fail("active watch reused"));
  assert.equal(api.gpsAcquisitionSettingState().disabled,true);
  assert.equal(api.setGpsAcquisition(false,control),false);assert.equal(stops,1);
  api.stopTrackFromInfo();
  assert.equal(api.gpsAcquisitionSettingState().disabled,false);
  assert.equal(api.setGpsAcquisition(false,control),true);assert.equal(stops,2);
});

test("startup respects saved Off, never retries permission failure automatically, and recording stays explicit",()=>{
  const {api,events,items}=harness();
  const control={start(){events.get("locateactivate")();},stop(){events.get("locatedeactivate")();}};
  api.setGpsAcquisition(false,control);
  assert.equal(api.startGpsOnStartup(control),false);
  assert.equal(api.gpsBullseyeState(),"inactive");
  api.setGpsAcquisition(true,control);events.get("locatedeactivate")();
  assert.equal(api.gpsAcquisitionSettingState().enabled,true);
  assert.match(api.gpsAcquisitionSettingState().status,/unavailable/);
  assert.equal(api.startGpsOnStartup(control),false);
  assert.equal(api.recordingControlState().label,"Start");
  assert.equal(items.has("gpsTrackDraft"),false);
  assert.match(appSource,/\.finally\(\(\) => \{\s*startGpsOnStartup\(controls\.locateCtrl\);\s*void offerOnlineSignInOnStartup\(\);/);
});

test("acquiring bullseye clicks are consumed before LocateControl can stop",()=>{
  const {api}=harness();
  const handlers={};let taps=0,shortcuts=0,now=1000;
  api.bindBullseyeRecordingShortcut({addEventListener(type,fn){handlers[type]=fn;}},()=>{taps++;return true;},()=>shortcuts++,()=>now);
  const click=()=>{const e={detail:1,preventDefault(){this.prevented=true;},stopImmediatePropagation(){this.stopped=true;}};handlers.click(e);return e;};
  assert.equal(click().stopped,true);now+=200;assert.equal(click().stopped,true);
  assert.equal(taps,1);assert.equal(shortcuts,1);
});

test('edge following pans only near 10% inset; no zoom changes', () => {
  const {map, events, api} = harness();
  api.setGpsFollowMode('edge');
  api.handleGpsPosition({lat: 50, lng: 50});
  assert.equal(map.pans.length, 0);
  api.handleGpsPosition({lat: 12, lng: 40});
  assert.equal(map.pans.length, 0);
  api.handleGpsPosition({lat: 9, lng: 50});
  assert.equal(map.pans.length, 1);
  assert.equal(map.zoom, 4);
  events.get('dragstart')();
  api.handleGpsPosition({lat: 98, lng: 97});
  assert.equal(map.pans.length, 1, 'manual drag suspends automatic following');
  events.get('locateactivate')();
  api.handleGpsPosition({lat: 55, lng: 60});
  assert.equal(map.pans.length, 2, 'bullseye initial activation centers once');
  assert.equal(map.zoom, 4);
});

test('off mode never auto-pans, while continuous mode follows each fix until drag', () => {
  const {map, events, api} = harness();
  api.setGpsFollowMode('off');
  api.handleGpsPosition({lat: 1, lng: 1});
  assert.equal(map.pans.length, 0);
  api.setGpsFollowMode('continuous');
  api.handleGpsPosition({lat: 50, lng: 50});
  api.handleGpsPosition({lat: 51, lng: 51});
  assert.equal(map.pans.length, 2);
  events.get('dragstart')();
  api.handleGpsPosition({lat: 52, lng: 52});
  assert.equal(map.pans.length, 2);
});

test('GPS library is not allowed to auto-recenter; locates remain active', () => {
  const locateConfig = appSource.slice(appSource.indexOf('locateCtrl:'),
    appSource.indexOf('attributionCtrl:'));
  assert.match(locateConfig, /setView:\s*false/);
  assert.match(locateConfig, /keepCurrentZoomLevel:\s*true/);
  assert.match(locateConfig, /inView:\s*"setView"/);
  assert.match(locateConfig, /outOfView:\s*"setView"/);
  assert.doesNotMatch(locateConfig, /setView:\s*"untilPan"/);
  assert.match(appSource, /bindBullseyeRecordingShortcut\(controls\.locateCtrl\._link/);
  assert.doesNotMatch(appSource, /map\.setMaxBounds\(/);
  assert.doesNotMatch(appSource, /_isOutsideMapBounds\s*=\s*function/);
});

test('chart coverage overview honors the native minimum zoom metadata', () => {
  const overview = appSource.slice(appSource.indexOf('function fitChartCoverage('),
    appSource.indexOf('// Dedicated chart zoom buttons'));
  assert.match(overview, /map\.getBoundsZoom\(chartBounds\)/);
  assert.match(overview, /Math\.max\(candidateZoom, floor\)/);
  assert.match(overview, /map\.setView\(chartBounds\.getCenter\(\), zoom/);
  assert.match(appSource, /chartMinZoom:\s*Number\(value\.minZoom\)/);
  assert.doesNotMatch(appSource, /fitChartCoverage\(bounds, e\.layer\.options\.chartMinZoom\)/);
  assert.doesNotMatch(appSource, /map\.fitBounds\(map\.bounds/);
});

test('Info dialog exposes three selectable GPS follow modes', () => {
  for (const mode of ['off', 'edge', 'continuous']) {
    assert.match(appSource, new RegExp('<option value="' + mode + '"'));
  }
  assert.match(appSource, /setGpsFollowMode\(event\.target\.value\)/);
});

test('chart overview executes zoom clamp for NOAA and other archive floors', () => {
  const overview = appSource.slice(appSource.indexOf('function fitChartCoverage('),
    appSource.indexOf('// Dedicated chart zoom buttons'));
  const fakeBounds = {
    getCenter() { return {lat: 38, lng: -122}; }
  };
  const calls = [];
  const map = {
    fit: 4,
    getBoundsZoom() { return this.fit; },
    getMaxZoom() { return 22; },
    setView(center, zoom) { calls.push({center, zoom}); }
  };
  // Run the real helper with a minimal Leaflet API.
  const context = {L: {latLngBounds() { return fakeBounds; }}, map, Number};
  vm.runInNewContext(overview + '\n;globalThis.runFit = fitChartCoverage;', context);
  context.runFit([[-1, -1], [1, 1]], 14);
  assert.equal(calls.at(-1).zoom, 14, 'NOAA z14 native floor');
  map.fit = 11;
  context.runFit([[-1, -1], [1, 1]], 8);
  assert.equal(calls.at(-1).zoom, 11, 'other archives keep valid fit');
  map.fit = 2;
  context.runFit([[-1, -1], [1, 1]], 5);
  assert.equal(calls.at(-1).zoom, 5, 'other archives clamp to their own metadata');
});


test('explicit chart zoom buttons step to whole Leaflet zoom levels and respect chart floor', () => {
  const begin = appSource.indexOf('function activeChartLayer()');
  const end = appSource.indexOf('// Two independent, touch-sized', begin);
  assert.ok(begin > 0 && end > begin);
  const snippet = appSource.slice(begin, end);
  const layer = {options: {bounds: [[37,-123],[39,-121]], chartMinZoom: 14}};
  const calls = [];
  const map = {
    zoom: 14,
    getZoom() { return this.zoom; },
    getMinZoom() { return 0; },
    getMaxZoom() { return 22; },
    hasLayer(candidate) { return candidate === layer; },
    setZoom(level) { this.zoom = level; calls.push(level); }
  };
  const context = {map, layers: {noaa: layer}, Number, Object, Math};
  vm.runInNewContext(snippet + '\n;globalThis.zoomStep = chartZoomStep;', context);
  const step = context.zoomStep;

  step(-1);
  assert.equal(map.zoom, 14, 'no blank zoom below NOAA level 14');
  step(1);
  assert.equal(map.zoom, 15, 'one click, one integer zoom level');
  step(1);
  assert.equal(map.zoom, 16, 'overzoom of a raster is still allowed');
  map.zoom = 15.6;
  step(-1);
  assert.equal(map.zoom, 15, 'fractional pinch zoom rounds down on minus');
  map.zoom = 15.2;
  step(1);
  assert.equal(map.zoom, 16, 'fractional pinch zoom rounds up on plus');
  map.zoom = 10;
  step(1);
  assert.equal(map.zoom, 14, 'recovery from a previously stored empty zoom');
  map.zoom = 22;
  step(1);
  assert.equal(map.zoom, 22, 'upper limit respected');
  assert.ok(calls.length >= 4);

  // The same buttons must obey a different archive's native zoom.
  layer.options.chartMinZoom = 8;
  map.zoom = 8;
  step(-1);
  assert.equal(map.zoom, 8);
  map.zoom = 9;
  step(-1);
  assert.equal(map.zoom, 8);
  // Without an active archive, the controls should operate normally.
  map.hasLayer = () => false;
  map.zoom = 8;
  step(-1);
  assert.equal(map.zoom, 7);
});

test('zoom buttons are accessible, discrete and independent of GPS locate behavior', () => {
  assert.match(appSource, /chartZoomCtrl:\s*L\.control\.chartZoom/);
  assert.match(appSource, /chartZoomCtrl:\s*L\.control\.chartZoom\(\{\s*position:\s*"bottomright"/);
  assert.match(appSource, /btn\.setAttribute\("aria-label", title\)/);
  assert.match(appSource, /chartZoomStep\(direction\)/);
  assert.match(appSource, /L\.DomEvent\.disableClickPropagation\(wrap\)/);
  const css = fs.readFileSync(path.join(__dirname, '../assets/css/app.css'), 'utf8');
  assert.match(css, /\.chart-zoom-btn\s*\{[\s\S]*?width:\s*56px;[\s\S]*?height:\s*56px;/);
});

test('misleading geographic-bound midpoint overview button is absent', () => {
  assert.doesNotMatch(appSource, /L\.Control\.Fitbounds/);
  assert.doesNotMatch(appSource, /zoomToChartCoverage\(/);
  assert.doesNotMatch(appSource, /Zoom To Map/);
  assert.match(appSource, /function fitChartCoverage\(/,
    'native-zoom bounded chart initialization remains');
});

test('100 named map views capture exact center and zoom without overwriting existing views', () => {
  const {api, map, items} = harness();
  for (let i = 1; i <= 100; i++) {
    map.center = {lat: 37 + i / 100, lng: -121 - i / 100};
    map.zoom = 14 + i / 100;
    assert.equal(api.saveNamedView('Location ' + i), true);
  }
  assert.equal(api.readNamedViews().length, 100);
  assert.equal(api.saveNamedView('101st'), false);
  assert.equal(api.readNamedViews()[0].name, 'Location 1');
  assert.equal(api.readNamedViews()[99].name, 'Location 100');
  assert.equal(api.readNamedViews()[99].zoom, 15);
  assert.equal(JSON.parse(api.savedViewsJson()).views.length,100);
  assert.equal(items.has('namedMapViews'), true);
  assert.equal(items.has('savedMapView'), false, 'automatic last view remains independent');
});

test('circular named-view cursor wraps and navigation restores selected map zoom', () => {
  const {api, map} = harness();
  for (const [i, name] of ['Pittsburg', 'Suisun Bay', 'Carquinez'].entries()) {
    map.center = {lat: 38 + i / 10, lng: -122 - i / 10};
    map.zoom = 14 + i;
    assert.equal(api.saveNamedView(name), true);
  }
  assert.equal(api.cycleNamedView(1).name, 'Pittsburg', 'last slot wraps to first');
  assert.equal(api.cycleNamedView(-1).name, 'Carquinez', 'first slot wraps to last');
  map.zoom = 20;
  assert.equal(api.goToNamedView(0), true);
  assert.equal(map.zoom, 14);
  assert.equal(map.center.lat, 38);
  assert.equal(api.goToNamedView(100), false);
});

test('saved views can be explicitly replaced and deleted without renaming', () => {
  const {api, map} = harness();
  assert.equal(api.saveNamedView('Old'), true);
  assert.equal(api.saveNamedView(' old '), false);
  map.zoom = 19;
  assert.equal(api.saveNamedView('New', 0), false);
  assert.equal(api.saveNamedView('Old', 0), true);
  assert.equal(api.readNamedViews()[0].zoom, 19);
  assert.equal(api.readNamedViews()[0].name, 'Old');
  assert.equal(api.saveNamedView('Invalid', 3), false);
  assert.equal(api.deleteNamedView(0), true);
  assert.equal(api.readNamedViews().length, 0);
  assert.equal(api.deleteNamedView(0), false);
});

test('saved-view storage validation rejects malformed records and blocked writes', () => {
  const {api, items, localStorage, map} = harness();
  items.set('namedMapViews', '{malformed');
  assert.equal(api.readNamedViews().length, 0);
  items.set('namedMapViews', JSON.stringify([
    {name: 'Good', lat: 38, lng: -122, zoom: 15},
    {name: '<img src=x onerror=alert(1)>', lat: NaN, lng: -122, zoom: 15},
    {name: 'Bad', lat: 92, lng: -122, zoom: 15},
    {name: 'Bad zoom', lat: 38, lng: -122, zoom: 44}
  ]));
  assert.equal(api.readNamedViews().length, 1);
  const tooMany = Array.from({length: 101}, (_, i) =>
    ({name: 'x'+i, lat: 38, lng: -122, zoom: 15}));
  assert.equal(api.writeNamedViews(tooMany), false);
  localStorage.setItem = () => { throw new Error('QuotaExceededError'); };
  assert.equal(api.saveNamedView('Safe failure'), false);
  map.center = {lat: 99, lng: 1};
  assert.equal(api.captureNamedView('Nope'), null);
});

test("Info is the sole Saved Views interface and retains all actions", () => {
  assert.doesNotMatch(appSource,/savedViewsCtrl|function showSavedViews\(|L\.Control\.SavedViews/);
  assert.match(appSource,/function bindInfoSavedViews\(/);
  for (const action of ["go","save","replace","delete"]) assert.ok(appSource.includes('value="'+action+'"'));
  assert.doesNotMatch(appSource,/value="rename"|function renameNamedView\(/);
  assert.doesNotMatch(appSource,/id="info-views-export"/);
  assert.doesNotMatch(appSource,/id="info-views-import"/);
  const css=fs.readFileSync(path.join(__dirname,"../assets/css/app.css"),"utf8");
  assert.doesNotMatch(css,/\.saved-views-toggle|\.saved-views-dialog/);
});

test('bullseye states: initially black, blue after GPS start, red on manual drag, blue on resume', () => {
  const {events, api, map} = harness();
  assert.equal(api.gpsBullseyeState(), 'inactive', 'black until locate is activated');
  events.get('dragstart')();
  assert.equal(api.gpsBullseyeState(), 'inactive', 'dragging before GPS activation must not turn red');
  events.get('locateactivate')();
  assert.equal(api.gpsBullseyeState(), 'active');
  events.get('dragstart')();
  assert.equal(api.gpsBullseyeState(), 'suspended');
  assert.equal(map.zoom, 4, 'state indicator must not adjust scale');
  events.get('locateactivate')();
  assert.equal(api.gpsBullseyeState(), 'active', 're-activation resumes following');
  events.get('locatedeactivate')();
  assert.equal(api.gpsBullseyeState(), 'inactive', 'GPS stop restores black');
});

test('follow Off never displays suspended red while GPS remains active', () => {
  const {events, api} = harness();
  events.get('locateactivate')();
  api.setGpsFollowMode('off');
  events.get('dragstart')();
  assert.equal(api.gpsBullseyeState(), 'active', 'blue when GPS is on but following disabled');
  api.setGpsFollowMode('edge');
  assert.equal(api.gpsBullseyeState(), 'active', 'changing mode explicitly resets suspension');
  events.get('dragstart')();
  assert.equal(api.gpsBullseyeState(), 'suspended');
  api.setGpsFollowMode('continuous');
  assert.equal(api.gpsBullseyeState(), 'active');
});

test('bullseye status updates class, tooltips and accessible label without extra chart controls', () => {
  const classes = new Set();
  const attributes = {};
  const link = {
    title: '',
    setAttribute(name, value) { attributes[name] = value; }
  };
  const control = {
    classList: { toggle(name, enabled) {
      if (enabled) classes.add(name);
      else classes.delete(name);
    }},
    querySelector(name) { return name === 'a' ? link : null; }
  };
  const {api, events} = harness();
  // The normal function runs without a browser document; test the same real
  // source helper against a controlled minimal DOM with no service worker.
  const start = appSource.indexOf('function gpsBullseyeState()');
  const stop = appSource.indexOf('function setGpsFollowMode(', start);
  assert.ok(start >= 0 && stop > start);
  const ctx = {
    gpsLocateActive: true, gpsFollowMode: 'edge', gpsFollowSuspended: true,
    document: {querySelector(selector) {
      assert.equal(selector, '.leaflet-control-locate');
      return control;
    }}
  };
  vm.runInNewContext(appSource.slice(start, stop) +
    '\n;globalThis.refresh = updateGpsBullseye;', ctx);
  ctx.refresh();
  assert.equal(classes.has('gps-follow-suspended'), true);
  assert.match(attributes['aria-label'], /suspended/);
  assert.match(link.title, /tap to resume/);
  ctx.gpsFollowSuspended = false;
  ctx.refresh();
  assert.equal(classes.has('gps-follow-suspended'), false);
  assert.match(attributes['aria-label'], /active/);
  ctx.gpsLocateActive = false;
  ctx.refresh();
  assert.match(attributes['aria-label'], /inactive/);
  const css = fs.readFileSync(path.join(__dirname, '../assets/css/app.css'), 'utf8');
  assert.match(css, /\.leaflet-control-locate\.gps-follow-suspended\.active a/);
  assert.match(css, /background-color:\s*#c62828/);
  assert.match(css, /content:\s*"Ⅱ"/);
  assert.match(appSource, /map\.on\("locatedeactivate"/);
  assert.match(appSource, /bindBullseyeRecordingShortcut\(controls\.locateCtrl\._link/);
});

test('bottom GPS strip formats geographic coordinates and converts m/s to mph', () => {
  const start = appSource.indexOf('const GPS_MPH_PER_MPS');
  const end = appSource.indexOf('// This is the *actual* GPS/auto-follow state', start);
  assert.ok(start > 0 && end > start);
  const orientationFixes = [];
  const ctx = {gpsLocateActive: false, Date, Number, document: undefined, recordGpsTrackFix() {}, updateTrackOrientation(event) { orientationFixes.push(event); }};
  vm.runInNewContext(appSource.slice(start, end) +
    '\n;globalThis.gpsTest = {formatGpsPosition, formatGpsSpeed, gpsPanelData, receiveGpsFix};', ctx);
  const a = ctx.gpsTest;
  assert.equal(a.formatGpsPosition({lat: 38.123456, lng: -121.987654}), '38.12346° N  121.98765° W');
  assert.equal(a.formatGpsPosition({lat: -12.5, lng: 35}), '12.50000° S  35.00000° E');
  assert.equal(a.formatGpsPosition({lat: 91, lng: 0}), '—');
  assert.equal(a.formatGpsSpeed(5), '11.2');
  assert.equal(a.formatGpsSpeed(0), '0.0');
  assert.equal(a.formatGpsSpeed(null), '—');
  assert.equal(a.formatGpsSpeed(-2), '—');
  assert.equal(a.gpsPanelData().status, 'GPS off');
  ctx.gpsLocateActive = true;
  assert.equal(a.gpsPanelData().status, 'Acquiring GPS');
  a.receiveGpsFix({latlng: {lat: 38, lng: -121}, speed: 2});
  assert.equal(orientationFixes.length, 1, 'existing GPS fix stream feeds orientation');
  assert.equal(a.gpsPanelData().speed, '4.5');
  assert.equal(a.gpsPanelData().position, '38.00000° N  121.00000° W');
  assert.match(a.gpsPanelData(Date.now() + 61000).status, /^GPS stale/);
  assert.equal(a.gpsPanelData(Date.now() + 61000).speed, '—', 'never show stale speed as live');
  ctx.gpsLocateActive = false;
  assert.equal(a.gpsPanelData().status, 'GPS off');
});

test('GPS status panel reuses Locate Control events and moves existing Leaflet scale into panel', () => {
  assert.ok(appSource.includes('map.on("locationfound", receiveGpsFix)'));
  assert.ok(appSource.includes('map.on("locatelocationfound", (event) => {'));
  assert.ok(appSource.includes('map.on("locatedeactivate", () => {'));
  assert.ok(appSource.includes('if (trackState === "recording")'));
  assert.ok(appSource.includes('gpsLocateActive = false;'));
  assert.match(appSource, /L\.Control\.GpsPanel = L\.Control\.extend/);
  assert.match(appSource, /position: "bottomleft"/);
  assert.match(appSource, /\.querySelector\("\.gps-scale-slot"\)\s*\.appendChild\(controls\.scaleCtrl\.getContainer\(\)\)/);
  assert.match(appSource, /setInterval\(updateGpsPanel, 5000\)/);
  assert.doesNotMatch(appSource, /watchPosition\(/, 'no additional GPS watch');
  const css = fs.readFileSync(path.join(__dirname, '../assets/css/app.css'), 'utf8');
  assert.match(css, /\.gps-status-panel\s*\{/);
  assert.match(css, /\.gps-scale-slot \.leaflet-control-scale/);
  assert.match(css, /@media \(max-width: 430px\)/);
});

test('integrated map scale is imperial-only with real dynamic Leaflet control', () => {
  assert.match(appSource, /scaleCtrl:\s*L\.control\.scale\(\{[\s\S]*?metric:\s*false,[\s\S]*?imperial:\s*true/);
  assert.match(appSource, /GPS_FIX_STALE_MS\s*=\s*60000/);
  assert.match(appSource, /gps-panel-rec/);
  const css = fs.readFileSync(path.join(__dirname, '../assets/css/app.css'), 'utf8');
  assert.match(css, /\.gps-panel-rec\s*\{/);
});

test('track requires active GPS and saves a named recording safely', () => {
  const {api, events, items} = harness();
  assert.equal(api.startGpsTrack(), false, 'GPS inactive cannot start track');
  events.get('locateactivate')();
  assert.equal(api.startGpsTrack(), true);
  assert.match(api.trackStatusText(), /^Recording/);
  assert.equal(api.startGpsTrack(), false, 'cannot restart active track');
  api.recordGpsTrackFix({latlng: {lat: 38.1, lng: -121.8}});
  api.recordGpsTrackFix({latlng: {lat: 38.11, lng: -121.81}});
  assert.equal(api.readTrackDraft().length, 2);
  assert.equal(api.stopGpsTrack(), true);
  assert.equal(api.startGpsTrack(), false, 'must save draft first');
  assert.equal(api.saveGpsTrack('Morning Sail'), true);
  assert.equal(api.readSavedTracks().length, 1);
  assert.equal(api.readSavedTracks()[0].name, 'Morning Sail');
  assert.equal(api.readSavedTracks()[0].points.length, 2);
  assert.equal(items.has('gpsTrackDraft'), false, 'draft cleared only after save');
  assert.equal(api.startGpsTrack(), true);
  api.recordGpsTrackFix({latlng: {lat: 38.12, lng: -121.82}});
  api.stopGpsTrack();
  assert.equal(api.saveGpsTrack('Morning Sail'), true);
  const [first,second]=api.readSavedTracks();
  assert.equal(second.name,first.name);
  assert.notEqual(second.id,first.id);
  assert.equal(first.points.length,2);
});

test('track rejects invalid fixes and handles localStorage failure without losing draft', () => {
  const {api, events, items, localStorage} = harness();
  events.get('locateactivate')();
  assert.equal(api.startGpsTrack(), true);
  api.recordGpsTrackFix({latlng: {lat: NaN, lng: -121.8}});
  api.recordGpsTrackFix({latlng: {lat: 100, lng: -121.8}});
  assert.equal(api.readTrackDraft().length, 0);
  api.recordGpsTrackFix({latlng: {lat: 37.9, lng: -121.8}});
  assert.equal(api.readTrackDraft().length, 1);
  api.stopGpsTrack();
  const originalSet = localStorage.setItem;
  localStorage.setItem = () => { throw new Error('storage unavailable'); };
  assert.equal(api.saveGpsTrack('Test'), false);
  assert.equal(api.readTrackDraft().length, 1);
  localStorage.setItem = originalSet;
  assert.equal(api.saveGpsTrack('Test'), true);
});

test('Info manages track Start Stop Save; REC indicator only when recording', () => {
  assert.match(appSource, /id="track-toggle">Start<\/button>/);
  assert.match(appSource, /id="recording-recovery" hidden/);
  assert.match(appSource, /id="track-save"/);
  assert.match(appSource, /toggle\.addEventListener\("click"/);
  assert.match(appSource, /const name=stopTrackFromInfo\(\);redrawTrack\(name\);await showStoppedTrackReview\(name\)/);
  assert.match(appSource, /save\.addEventListener\("click"/);
  assert.match(appSource, /rec\.hidden = trackState !== "recording"/);
  assert.match(appSource, /trackPolyline = L\.polyline/);
  assert.match(appSource, /restoreTrackDraft\(\)/);
  assert.doesNotMatch(appSource, /navigator\.geolocation\.watchPosition/);
});

test("Start activates GPS once, panning continues fixes, Stop leaves GPS active and recovery controls are conditional",()=>{
  const {api,events,items}=harness();
  let activations=0;
  const activate=()=>{activations++;events.get("locateactivate")();};
  assert.deepEqual(JSON.parse(JSON.stringify(api.recordingControlState())),{label:"Start",recovery:false,disabled:false});
  assert.equal(api.startTrackFromControl(activate),true);
  assert.equal(activations,1);
  assert.equal(api.recordingControlState().label,"Stop");
  assert.equal(api.recordingControlState().recovery,false);
  events.get("locationfound")({latlng:{lat:38,lng:-121}});
  events.get("dragstart")();
  assert.equal(api.gpsBullseyeState(),"suspended");
  events.get("locationfound")({latlng:{lat:38.01,lng:-121}});
  assert.equal(api.readTrackDraft().length,2);
  assert.match(api.trackStatusText(),/^Recording/);
  assert.ok(api.stopTrackFromInfo());
  assert.notEqual(api.gpsBullseyeState(),"inactive");
  assert.equal(api.recordingControlState().label,"Start");
  assert.equal(api.startTrackFromControl(activate),true);
  assert.equal(activations,1);
  events.get("locationfound")({latlng:{lat:38.02,lng:-121}});
  events.get("locatedeactivate")();
  assert.equal(api.recordingControlState().recovery,true);
  assert.equal(api.recordingControlState().disabled,true);
  assert.equal(api.startTrackFromControl(activate),false);
  assert.equal(activations,1);
  assert.equal(api.discardGpsTrack(),true);
  assert.equal(api.recordingControlState().recovery,false);
  assert.match(appSource,/activateRecordingGps = \(\) => setGpsAcquisition\(true, controls\.locateCtrl\)/);
  assert.match(appSource,/recovery\.hidden = !state\.recovery/);
});

test("bullseye double tap consumes second click without delaying single or keyboard clicks",()=>{
  const {api}=harness();
  let now=1000,recenters=0,shortcuts=0;
  const handlers={};
  const link={addEventListener(type,fn,capture){assert.equal(capture,true);handlers[type]=fn;}};
  api.bindBullseyeRecordingShortcut(link,()=>recenters++,()=>shortcuts++,()=>now);
  const click=(detail=1)=>{const event={detail,preventDefault(){this.prevented=true;},stopImmediatePropagation(){this.stopped=true;}};handlers.click(event);return event;};
  assert.equal(click().prevented,undefined);assert.equal(recenters,1);
  now+=250;const second=click();assert.equal(second.prevented,true);assert.equal(second.stopped,true);assert.equal(shortcuts,1);assert.equal(recenters,1);
  now+=600;click();now+=500;click();assert.equal(recenters,3);assert.equal(shortcuts,1);
  now+=100;click(0);now+=100;click(0);assert.equal(recenters,5);assert.equal(shortcuts,1);
  const double={preventDefault(){this.prevented=true;},stopImmediatePropagation(){this.stopped=true;}};handlers.dblclick(double);assert.equal(double.prevented,true);assert.equal(double.stopped,true);assert.equal(shortcuts,1);
});

test("shortcut confirmation uses suite styling and shared local Start/Stop; cancellation preserves state",async()=>{
  let confirmed=false,calls=0;
  const {api,events,items}=harness(undefined,async options=>{
    calls++;
    assert.equal(options.buttonsStyling,false);
    assert.match(options.customClass.popup,/gps-suite-dialog/);
    assert.match(options.customClass.confirmButton,/gps-dialog-button/);
    assert.match(options.customClass.cancelButton,/gps-dialog-button/);
    assert.equal(options.showCancelButton,true);
    assert.equal(options.focusCancel,true);
    assert.match(options.title,/^(Start|Stop) track recording\?$/);
    return {isConfirmed:confirmed};
  });
  let starts=0;const activate=()=>{starts++;events.get("locateactivate")();};
  await api.confirmTrackShortcut(activate);assert.equal(starts,0);assert.equal(api.recordingControlState().label,"Start");
  confirmed=true;await api.confirmTrackShortcut(activate);assert.equal(starts,1);
  events.get("locationfound")({latlng:{lat:38,lng:-121}});
  confirmed=false;await api.confirmTrackShortcut(activate);assert.equal(api.recordingControlState().label,"Stop");assert.ok(items.has("gpsTrackDraft"));
  confirmed=true;await api.confirmTrackShortcut(activate);assert.equal(api.recordingControlState().label,"Start");assert.equal(api.readSavedTracks().length,1);assert.equal(items.has("gpsTrackDraft"),false);assert.notEqual(api.gpsBullseyeState(),"inactive");
  assert.equal(starts,1);assert.equal(calls,4);
});

test("explicit Stop automatically loads locally, selects a unique name and preserves the line", () => {
  const {api,events,items}=harness(undefined,()=>assert.fail("Stop must not open a dialog"));
  events.get("locateactivate")();
  assert.equal(api.startGpsTrack(),true);
  api.recordGpsTrackFix({latlng:{lat:38,lng:-121}});
  const first=JSON.parse(items.get("gpsTrackDraft")).points;
  const base="Track "+new Date(first[0][2]).toISOString().slice(0,19).replace("T"," ")+" UTC";
  const original={name:base,points:[[37,-121,1000]]};
  items.set("gpsSavedTracks",JSON.stringify([original,{name:base.toLowerCase()+" (2)",points:[[37,-120,1000]]}]));
  const name=api.stopTrackFromInfo();
  assert.match(name,/^[0-9a-f-]{36}$/);
  const loaded=JSON.parse(items.get("gpsSavedTracks"));
  assert.deepEqual(loaded[0],original);assert.equal(loaded.length,3);
  assert.deepEqual(loaded[2],{id:name,name:base+" (3)",points:first});
  assert.equal(items.has("gpsTrackDraft"),false);
  assert.equal(api.isSavedTrackDisplayed(name),true);
  assert.match(api.trackStatusText(),/Loaded track:/);
  assert.equal(api.hideGpsTrack(),true);assert.equal(api.showSavedGpsTrack(name),true);
  assert.equal(api.startGpsTrack(),true);
  assert.equal(api.stopTrackFromInfo(),null,"zero fixes produce no record");
  assert.equal(api.readSavedTracks().length,3);
  assert.equal(api.startGpsTrack(),true);
  assert.match(appSource,/if \(trackState === "recording"\) \{const name=stopTrackFromInfo\(\);redrawTrack\(name\);await showStoppedTrackReview\(name\)/);
  assert.match(appSource,/const selected = typeof preferredName === "string" && preferredName/);
  assert.match(appSource,/if \(!save.disabled\) loadStoppedTrack\(\)/);
  assert.match(appSource,/if \(!discard.disabled\) discardStoppedTrack\(\)/);
  assert.doesNotMatch(appSource,/title: "Recording stopped"/);
});

test("automatic local Load fails closed on full, unreadable or blocked storage and retains recovery",()=>{
  for(const mode of ["full","malformed","read-error","write-error"]){
    const {api,events,items,localStorage}=harness(undefined,()=>assert.fail("no implicit dialog"));
    events.get("locateactivate")();
    api.startGpsTrack();api.recordGpsTrackFix({latlng:{lat:39,lng:-122}});
    const draft=items.get("gpsTrackDraft");
    const existing={name:"Existing",points:[[38,-121,1000]]};
    const raw=mode==="full"?JSON.stringify(Array.from({length:12},(_,i)=>({...existing,name:"Existing "+i}))):mode==="malformed"?"{invalid":JSON.stringify([existing]);
    items.set("gpsSavedTracks",raw);
    const get=localStorage.getItem,set=localStorage.setItem;
    if(mode==="read-error")localStorage.getItem=k=>{if(k==="gpsSavedTracks")throw Error("blocked read");return get(k);};
    if(mode==="write-error")localStorage.setItem=(k,v)=>{if(k==="gpsSavedTracks")throw Error("blocked write");set(k,v);};
    assert.equal(api.stopTrackFromInfo(),null);
    assert.match(api.trackStatusText(),/draft retained/);
    assert.equal(items.get("gpsTrackDraft"),draft);assert.equal(items.get("gpsSavedTracks"),raw);
    assert.equal(api.startGpsTrack(),false);
    assert.ok(api.displayedTrackSummary());
    api.recordGpsTrackFix({latlng:{lat:40,lng:-123}});assert.equal(items.get("gpsTrackDraft"),draft);
    localStorage.getItem=get;localStorage.setItem=set;
    if(mode==="full"||mode==="malformed")items.set("gpsSavedTracks",JSON.stringify([existing]));
    assert.equal(api.saveGpsTrack("Recovered"),true);
    assert.equal(items.has("gpsTrackDraft"),false);
    assert.equal(api.isSavedTrackDisplayed(api.readSavedTracks().find(t=>t.name==="Recovered")?.id),true);
  }
});

test('GPS deactivation stops an active recording without discarding its draft', () => {
  const {events, api} = harness();
  events.get('locateactivate')();
  assert.equal(api.startGpsTrack(), true);
  api.recordGpsTrackFix({latlng: {lat: 37.98, lng: -121.72}});
  assert.match(api.trackStatusText(), /^Recording/);
  events.get('locatedeactivate')();
  assert.equal(api.readTrackDraft().length, 1);
  assert.match(api.trackStatusText(), /GPS stopped/);
  assert.equal(api.saveGpsTrack('Recovered sail'), true);
  assert.equal(api.readSavedTracks().length, 1);
});

test('10 m OR 30 s sampling is explicit and poor GPS accuracy is rejected', () => {
  const start = appSource.indexOf('function trackDistanceMeters(');
  const end = appSource.indexOf('function recordGpsTrackFix(', start);
  assert.ok(start > 0 && end > start);
  const ctx = {Number, Math, TRACK_MIN_DISTANCE_M: 10, TRACK_MAX_GAP_MS: 30000, TRACK_MAX_ACCURACY_M: 30, trackPointValid(point) {
    return Array.isArray(point) && point.length === 3 &&
      Number.isFinite(point[0]) && Math.abs(point[0]) <= 90 &&
      Number.isFinite(point[1]) && Math.abs(point[1]) <= 180 &&
      Number.isFinite(point[2]) && point[2] > 0;
  }};
  vm.runInNewContext(appSource.slice(start, end) +
    '\n;globalThis.filter = shouldRecordTrackFix;', ctx);
  const accept = ctx.filter;
  const initial = [38, -121, 1000];
  assert.equal(accept(initial, null, 5), true, 'first valid fix is recorded');
  assert.equal(accept([38.00004, -121, 2000], initial, 5), false,
    '4 m movement within 1 s should be filtered');
  assert.equal(accept([38.00010, -121, 2000], initial, 5), true,
    '11 m movement within 1 s should record');
  assert.equal(accept([38.00001, -121, 31000], initial, 5), true,
    '30 s elapsed records even with small movement');
  assert.equal(accept([38.0002, -121, 31000], initial, 50), false,
    'poor accuracy must reject even if distance/time triggers');
  assert.equal(accept([38.0002, -121, 2000], initial, -2), false,
    'negative reported accuracy invalid');
  assert.equal(accept([38.0002, -121, 2000], initial, undefined), true,
    'missing optional accuracy remains supported');
  assert.equal(accept([38, -121, 1000], initial, 2), false,
    'same-time identical GPS fix is filtered');
  assert.equal(accept([95, -121, 31000], initial, 2), false);
});

test('saved recording deletion is selective and does not touch working draft', () => {
  const {api, events, items} = harness();
  events.get('locateactivate')();
  assert.equal(api.startGpsTrack(), true);
  api.recordGpsTrackFix({latlng: {lat: 38.1, lng: -121.8}, accuracy: 5});
  api.stopGpsTrack();
  assert.equal(api.saveGpsTrack('First'), true);
  assert.equal(api.startGpsTrack(), true);
  api.recordGpsTrackFix({latlng: {lat: 38.2, lng: -121.9}, accuracy: 5});
  api.stopGpsTrack();
  assert.equal(api.saveGpsTrack('Second'), true);
  assert.equal(api.startGpsTrack(), true);
  api.recordGpsTrackFix({latlng: {lat: 38.3, lng: -121.7}, accuracy: 5});
  api.stopGpsTrack();
  const draft = items.get('gpsTrackDraft');
  assert.equal(api.deleteSavedGpsTrack('Missing'), false);
  assert.equal(api.deleteSavedGpsTrack(api.readSavedTracks().find(t=>t.name==='First')?.id), true);
  assert.equal(Array.from(api.readSavedTracks(), t => t.name).join(','), 'Second');
  assert.equal(items.get('gpsTrackDraft'), draft, 'saved deletion must not erase draft');
  assert.equal(api.discardGpsTrack(), true);
  assert.equal(items.has('gpsTrackDraft'), false);
  assert.equal(Array.from(api.readSavedTracks(), t => t.name).join(','), 'Second',
    'discard draft does not erase named recordings');
  assert.equal(api.discardGpsTrack(), false, 'cannot discard while idle');
});

test('failed delete keeps saved recordings and failed discard keeps draft', () => {
  const {api, events, localStorage} = harness();
  events.get('locateactivate')();
  api.startGpsTrack();
  api.recordGpsTrackFix({latlng: {lat: 38, lng: -121}, accuracy: 5});
  api.stopGpsTrack();
  api.saveGpsTrack('Safe');
  const oldSet = localStorage.setItem;
  localStorage.setItem = () => { throw Error('blocked'); };
  assert.equal(api.deleteSavedGpsTrack(api.readSavedTracks().find(t=>t.name==='Safe')?.id), false);
  assert.equal(api.readSavedTracks().length, 1);
  localStorage.setItem = oldSet;
  api.startGpsTrack();
  api.recordGpsTrackFix({latlng: {lat: 39, lng: -122}, accuracy: 5});
  api.stopGpsTrack();
  const oldRemove = localStorage.removeItem;
  localStorage.removeItem = () => { throw Error('blocked'); };
  assert.equal(api.discardGpsTrack(), false);
  assert.equal(api.readTrackDraft().length, 1);
  localStorage.removeItem = oldRemove;
  assert.equal(api.discardGpsTrack(), true);
});

test('Info deletion uses selected safe text and requires SweetAlert confirmation', () => {
  assert.match(appSource, /id="track-discard"/);
  assert.match(appSource, /id="track-saved-select"/);
  assert.match(appSource, /id="track-delete"/);
  assert.match(appSource, /option\.textContent = trackPickerLabel/);
  assert.match(appSource, /if \(result\.isConfirmed\) \{\s*discardGpsTrack\(\)/);
  assert.match(appSource, /await deleteLocalWithOnline\(adapter,record,before,\{title:"Remove loaded track\?"/);
  assert.match(appSource, /if\(!confirm.isConfirmed\)return false;/);
  assert.match(appSource, /unchanged\(\)&&adapter.remove\(record,before\)/);
  const css = fs.readFileSync(path.join(__dirname, '../assets/css/app.css'), 'utf8');
  assert.match(css, /\.track-saved-manager/);
});

test('stopping with zero GPS fixes returns to idle and immediately permits restarting', () => {
  const {api, events, items} = harness();
  events.get('locateactivate')();
  assert.equal(api.startGpsTrack(), true);
  assert.equal(api.readTrackDraft().length, 0);
  assert.equal(api.stopGpsTrack(), true);
  assert.match(api.trackStatusText(), /No GPS fixes recorded — ready to start/);
  assert.equal(items.has('gpsTrackDraft'), false, 'empty draft key removed');
  assert.equal(api.discardGpsTrack(), false, 'nothing to discard');
  assert.equal(api.saveGpsTrack('Empty'), false, 'nothing to save');
  assert.equal(api.startGpsTrack(), true, 'Start can be used again without Discard');
  assert.equal(api.stopGpsTrack(), true);
  assert.equal(api.readSavedTracks().length, 0, 'no phantom saved track');
});

test('stopping with accepted GPS fixes still preserves Save and Discard', () => {
  const {api, events, items} = harness();
  events.get('locateactivate')();
  assert.equal(api.startGpsTrack(), true);
  api.recordGpsTrackFix({latlng: {lat: 38.03, lng: -121.88}, accuracy: 5});
  assert.equal(api.stopGpsTrack(), true);
  assert.match(api.trackStatusText(), /Stopped · 1 fixes/);
  assert.equal(api.startGpsTrack(), false, 'unsaved draft blocks new recording');
  assert.equal(api.readTrackDraft().length, 1);
  assert.equal(api.discardGpsTrack(), true, 'nonempty stopped track may be discarded');
  assert.equal(items.has('gpsTrackDraft'), false);
  assert.equal(api.startGpsTrack(), true);
});

test('Info sample wording and zero-fix Discard visibility reflect the idle state', () => {
  assert.match(appSource, /recovery:trackState === "stopped" && trackPoints\.length > 0/);
  assert.match(appSource, /recovery\.hidden = !state\.recovery/);
  assert.match(appSource, /save\.disabled = discard\.disabled = !state\.recovery/);
  const {api,events}=harness();
  events.get("locateactivate")();
  api.startGpsTrack();api.stopTrackFromInfo();
  assert.equal(api.recordingControlState().recovery,false);
  assert.match(appSource, /Records are collected every 30 seconds or after 10 meters of movement while the app is running in the foreground\./);
  assert.doesNotMatch(appSource, /10 m movement or 30 s; fixes with reported accuracy/);
});

test('Info displays a semantic version rather than an upstream calendar build', () => {
  assert.match(appSource, /version: "2\.9\.0"/);
  assert.match(appSource, /Version: <b>\$\{app\.version\}<\/b>/);
  assert.doesNotMatch(appSource, /2026\.07\.23\.3/);
});

test("development build label matches cached app and guide; release has no suffix",()=>{
  const source=appSource.slice(appSource.indexOf("const app = {"),appSource.indexOf("const mapStore ="));
  const info=vm.runInNewContext(source+"\n;({version:app.version,build:app.build,suffix:appBuildSuffix(),release:appBuildSuffix('')})");
  assert.match(info.version,/^\d+\.\d+\.\d+$/);
  assert.equal(info.release,"");
  assert.equal(info.suffix,info.build?" · Build "+info.build:"");
  assert.match(appSource,/Version: <b>\$\{app\.version\}<\/b>\$\{appBuildSuffix\(\)\}/);
  const guide=fs.readFileSync(path.join(__dirname,"../guide.html"),"utf8");
  const sw=fs.readFileSync(path.join(__dirname,"../service-worker.js"),"utf8");
  assert.ok(guide.includes("Sailing GPS Map user guide · v"+info.version+info.suffix+" ·"));
  if(info.build){
    assert.match(info.build,/^\d{2}\.\d{2}\.\d{2}\.\d+$/);
    assert.ok(sw.includes("url: 'assets/js/app.js', revision: '"+info.build+"'"));
    assert.ok(sw.includes("url: 'guide.html', revision: '"+info.build+"'"));
  }else{
    assert.doesNotMatch(guide,/Sailing GPS Map user guide · v[\d.]+ · Build /);
  }
});

test('chart scale ceiling limits active chart at 300 feet in 100px at latitude', () => {
  const begin = appSource.indexOf('const CHART_MIN_SCALE_FEET = 300;');
  const end = appSource.indexOf('// Two independent, touch-sized', begin);
  assert.ok(begin > 0 && end > begin, 'zoom helpers remain testable');
  const layer = {options: {bounds: [[37,-123],[39,-121]], chartMinZoom: 14}};
  const buttons = [{dataset: {direction: '1'}, disabled: false, setAttribute() {}},
    {dataset: {direction: '-1'}, disabled: false, setAttribute() {}}];
  const control = {querySelectorAll() { return buttons; }};
  const map = {
    zoom: 14, max: 22, lat: 38, chartVisible: true, maxCalls: [],
    getCenter() { return {lat: this.lat, lng: -121}; },
    getZoom() { return this.zoom; },
    getMinZoom() { return 0; },
    getMaxZoom() { return this.max; },
    hasLayer(candidate) { return this.chartVisible && candidate === layer; },
    setZoom(z) { this.zoom = Math.min(this.max, z); },
    setMaxZoom(z) { this.max = z; this.maxCalls.push(z); this.zoom = Math.min(z, this.zoom); }
  };
  const document = {querySelector(selector) {
    return selector === '.chart-zoom-control' ? control : null;
  }};
  const context = {map, layers: {noaa: layer}, Number, Object, Math, String, document};
  vm.runInNewContext(appSource.slice(begin, end) +
    '\n;globalThis.zoomAPI = {chartScaleCeiling, syncChartZoomLimits, chartZoomStep, updateChartZoomButtons};', context);
  const a = context.zoomAPI;
  a.syncChartZoomLimits();
  assert.equal(map.max, 17, 'at 38°N do not allow less than 300 ft in the bar');
  assert.equal(buttons[0].disabled, false);
  assert.equal(buttons[1].disabled, true, 'minus disabled at NOAA native floor');
  a.chartZoomStep(1);
  a.chartZoomStep(1);
  a.chartZoomStep(1);
  a.updateChartZoomButtons();
  assert.equal(map.zoom, 17);
  assert.equal(buttons[0].disabled, true, 'plus disabled when at limit');
  assert.equal(buttons[1].disabled, false);
  map.lat = 70;
  a.syncChartZoomLimits();
  assert.ok(map.max < 17, 'higher latitudes have more restrictive zoom limits');
  assert.ok(map.zoom <= map.max);
  map.chartVisible = false;
  a.syncChartZoomLimits();
  assert.equal(map.max, 22, 'chart-specific limit removed without raster');
  assert.equal(a.chartScaleCeiling(38), 17);
  const metersPerPx = 40075016.68557849 * Math.cos(38 * Math.PI / 180) /
    (256 * 2 ** a.chartScaleCeiling(38));
  assert.ok(metersPerPx * 100 >= 300 * 0.3048,
    '300 ft cannot require more than the actual 100px scale width');
});

test('zoom button disabling and all-input zoom bound are kept in sync', () => {
  assert.match(appSource, /btn\.dataset\.direction = String\(direction\)/);
  assert.match(appSource, /button\.disabled = Math\.abs\(chartZoomTarget\(direction\) - map\.getZoom\(\)\)/);
  assert.match(appSource, /button\.setAttribute\("aria-disabled", String\(button\.disabled\)\)/);
  assert.match(appSource, /map\.on\("layeradd layerremove zoomend moveend", syncChartZoomLimits\)/);
  assert.match(appSource, /map\.setMaxZoom\(max\)/);
  const css = fs.readFileSync(path.join(__dirname, '../assets/css/app.css'), 'utf8');
  assert.match(css, /\.chart-zoom-btn:disabled\s*\{/);
});

test('Saved tracks can be shown/hidden/switched without changing stored track data', () => {
  const {api, events, items} = harness();
  events.get('locateactivate')();
  for (const [name, lat] of [['Road Trip', 38], ['Morning Sail', 39]]) {
    assert.equal(api.startGpsTrack(), true);
    api.recordGpsTrackFix({latlng: {lat, lng: -121}, accuracy: 5});
    api.stopGpsTrack();
    assert.equal(api.saveGpsTrack(name), true);
  }
  const original = items.get('gpsSavedTracks');
  assert.equal(api.isSavedTrackDisplayed(api.readSavedTracks().find(t=>t.name==='Morning Sail')?.id), true);
  assert.equal(api.hideGpsTrack(), true);
  assert.equal(api.isSavedTrackDisplayed(api.readSavedTracks().find(t=>t.name==='Morning Sail')?.id), false);
  assert.equal(items.get('gpsSavedTracks'), original, 'hide must not change local storage');
  assert.equal(api.hideGpsTrack(), false, 'idempotent hide');
  assert.equal(api.showSavedGpsTrack(api.readSavedTracks().find(t=>t.name==='Road Trip')?.id), true);
  assert.equal(api.isSavedTrackDisplayed(api.readSavedTracks().find(t=>t.name==='Road Trip')?.id), true);
  assert.equal(api.showSavedGpsTrack('Missing'), false);
  assert.equal(items.get('gpsSavedTracks'), original, 'switch must not modify recordings');
  assert.equal(api.deleteSavedGpsTrack(api.readSavedTracks().find(t=>t.name==='Morning Sail')?.id), true);
  assert.equal(api.isSavedTrackDisplayed(api.readSavedTracks().find(t=>t.name==='Road Trip')?.id), true, 'deleting another track keeps displayed route');
  assert.equal(api.deleteSavedGpsTrack(api.readSavedTracks().find(t=>t.name==='Road Trip')?.id), true);
  assert.equal(api.isSavedTrackDisplayed(api.readSavedTracks().find(t=>t.name==='Road Trip')?.id), false, 'deleted route no longer displayed');
});

test('unsaved active/stopped recording cannot be replaced by viewing saved track', () => {
  const {api, events, items} = harness();
  events.get('locateactivate')();
  api.startGpsTrack();
  api.recordGpsTrackFix({latlng: {lat: 38, lng: -121}});
  api.stopGpsTrack();
  api.saveGpsTrack('First');
  assert.equal(api.startGpsTrack(), true);
  api.recordGpsTrackFix({latlng: {lat: 39, lng: -122}});
  const draft = items.get('gpsTrackDraft');
  assert.equal(api.showSavedGpsTrack(api.readSavedTracks().find(t=>t.name==='First')?.id), false);
  assert.equal(api.hideGpsTrack(), false);
  api.stopGpsTrack();
  assert.equal(api.showSavedGpsTrack(api.readSavedTracks().find(t=>t.name==='First')?.id), false);
  assert.equal(items.get('gpsTrackDraft'), draft);
  assert.equal(api.readTrackDraft().length, 1);
  assert.equal(api.discardGpsTrack(), true);
  assert.equal(api.showSavedGpsTrack(api.readSavedTracks().find(t=>t.name==='First')?.id), true);
});

test("track JSON preserves recorded fix order, timestamps, name and gap metrics",async()=>{
  const {api}=harness();
  const record={name:'Road & <Sea> "Sail"',points:[[38.01234,-121.99876,1000],[38.0125,-121.999,32000],[38.02,-121.98,120000]]};
  const text=await api.savedTrackToJson(record);
  assert.equal(JSON.parse(text).version,2);
  const parsed=await api.parseSavedTrackJson(text);
  assert.deepEqual(await api.parseSavedTrackJson(JSON.stringify({format:"track",version:1,track:record})),record);
  assert.deepEqual(JSON.parse(JSON.stringify(parsed)),record);
  assert.deepEqual(api.savedTrackMetrics(parsed.points),api.savedTrackMetrics(record.points));
  assert.equal(await api.savedTrackToJson({name:"Bad",points:[[200,0,1000]]}),null);
  assert.equal(await api.savedTrackToJson({name:"Empty",points:[]}),null);
  assert.match(appSource,/<option id="track-show" value="show">Show<\/option>/);
  assert.match(appSource,/<option id="track-hide" value="hide">Hide<\/option>/);
  assert.doesNotMatch(appSource,/<button[^>]*id="track-(?:show|hide)"/);
  assert.doesNotMatch(appSource,/id="track-export"/);
  assert.match(appSource,/showSaved\.disabled = !hasSaved \|\| trackState !== "idle" \|\| selectedDisplayed/);
  assert.match(appSource,/hideSaved\.disabled = !hasSaved \|\| trackState !== "idle" \|\| !selectedDisplayed/);
  assert.match(appSource,/document.getElementById\("track-export-online"\).disabled = !hasSaved/);
  assert.match(appSource,/isSavedTrackDisplayed\(savedSelect\.value\)/);
});

test("loaded-track menu Show and Hide are local, selection-specific and draft-safe", () => {
  const start = appSource.indexOf('        const selectedDisplayed = hasSaved');
  const end = appSource.indexOf('        selectedSummary.textContent', start);
  assert.ok(start >= 0 && end > start);
  const listenerStart = appSource.indexOf('      const actionHandlers = new Map();',end);
  const listenerEnd = appSource.indexOf('      bindAction(document.getElementById("track-export-online")', listenerStart);
  assert.ok(listenerStart >= 0 && listenerEnd > listenerStart);
  let displayed = null, showCalls = 0, hideCalls = 0;
  const showSaved = {value:"show"}, hideSaved = {value:"hide"}, visibilityStatus = {};
  const menu = () => ({selectedOptions:[],value:"",addEventListener(type, fn) {assert.equal(type,"change");this.change=fn;}});
  const action = menu(), recording = menu(), savedSelect = {value:"Trip",addEventListener(type,fn){this.change=fn;}};
  const ctx = {hasSaved:true,trackState:"idle",showSaved,hideSaved,visibilityStatus,savedSelect,
    document:{getElementById:id=>id==="recording-action"?recording:action},
    isSavedTrackDisplayed:name=>name===displayed,
    showSavedGpsTrack:name=>{displayed=name;showCalls++;},
    hideGpsTrack:()=>{displayed=null;hideCalls++;}};
  ctx.redrawTrack=()=>vm.runInNewContext("(()=>{"+appSource.slice(start,end)+"})()",ctx);
  vm.runInNewContext(appSource.slice(listenerStart,listenerEnd),ctx);
  function choose(option){action.selectedOptions=[option];action.value=option.value;action.change();assert.equal(action.value,"");}
  // No token, network API or NavigationLibrary is available to these local actions.
  ctx.redrawTrack();
  assert.equal(showSaved.disabled,false);assert.equal(hideSaved.disabled,true);
  assert.equal(visibilityStatus.hidden,true);
  choose(hideSaved);assert.equal(hideCalls,0);
  choose(showSaved);assert.equal(displayed,"Trip");assert.equal(showSaved.disabled,true);assert.equal(hideSaved.disabled,false);
  choose(showSaved);assert.equal(showCalls,1);
  savedSelect.value="Other";savedSelect.change();
  assert.equal(showSaved.disabled,false);assert.equal(hideSaved.disabled,true);
  choose(hideSaved);assert.equal(displayed,"Trip");
  choose(showSaved);assert.equal(displayed,"Other");assert.equal(showCalls,2);
  choose(hideSaved);assert.equal(displayed,null);assert.equal(hideCalls,1);
  assert.equal(showSaved.disabled,false);assert.equal(hideSaved.disabled,true);
  choose(showSaved);assert.equal(showCalls,3);
  for(const state of ["recording","stopped"]){
    ctx.trackState=state;ctx.redrawTrack();
    assert.equal(showSaved.disabled,true);assert.equal(hideSaved.disabled,true);
    assert.equal(visibilityStatus.hidden,false);
    assert.match(visibilityStatus.textContent,state==="recording"?/Stop recording to load/:/Load or Discard/);
    choose(showSaved);choose(hideSaved);assert.equal(showCalls,3);assert.equal(hideCalls,1);
  }
  ctx.trackState="idle";ctx.hasSaved=false;ctx.redrawTrack();
  assert.equal(showSaved.disabled,true);assert.equal(hideSaved.disabled,true);assert.equal(visibilityStatus.hidden,true);
  choose(showSaved);choose(hideSaved);assert.equal(showCalls,3);assert.equal(hideCalls,1);
});

test('shown saved track displays total statute miles and duration', () => {
  const {api, events, items} = harness();
  const t = Date.UTC(2026, 10, 23, 10);
  const m = api.savedTrackMetrics([[0, 0, t], [0, 0.0144927, t + 30000]]);
  assert.ok(Math.abs(m.miles - 1) < .01);
  assert.equal(api.formatTrackElapsed(m.elapsedMs), '30s');
  assert.equal(api.formatTrackElapsed(3723000), '1h 02m 03s');
  events.get('locateactivate')();
  api.startGpsTrack();
  api.recordGpsTrackFix({latlng: {lat: 38, lng: -121}});
  api.stopGpsTrack();
  api.saveGpsTrack('Test trip');
  assert.match(api.displayedTrackSummary(), /mi ·/);
  assert.equal(api.hideGpsTrack(), true);
  assert.equal(api.displayedTrackSummary(), '');
  assert.equal(api.showSavedGpsTrack(api.readSavedTracks().find(t=>t.name==='Test trip')?.id), true);
  assert.match(api.displayedTrackSummary(), /mi ·/);
  assert.ok(items.has('gpsSavedTracks'));
  assert.match(appSource, /class="gps-panel-track-summary"/);
  assert.match(appSource, /id="track-selected-summary"/);
});

test("strict track JSON rejects malformed or unsupported formats, coordinates, times and fields",async()=>{
  const {api}=harness();
  const valid={name:"Trip",points:[[38,-122,1000],[39,-121,2000]]};
  const text=track=>JSON.stringify({format:"track",version:1,track});
  for(const input of ["<gpx/>","{"," ".repeat(2000001),text({...valid,extra:true}),text({...valid,name:" "}),
    text({...valid,points:[[91,0,1000]]}),text({...valid,points:[[0,0,1000],[0,0,999]]}),
    text({...valid,points:[[0,0,1.5]]}),text({...valid,points:[[0,0,0]]}),
    JSON.stringify({format:"waypoint",version:1,track:valid}),JSON.stringify({format:"track",version:2,track:valid})])
    await assert.rejects(()=>api.parseSavedTrackJson(input));
});

test('online track import UI and mph SOG are wired to the saved track interface', () => {
  assert.match(appSource, /id="track-online-select"/);
  assert.doesNotMatch(appSource, /id="track-import(?:-file)?"/);
  assert.match(appSource, /operateSavedTrack\(selected,value\)/);
  assert.match(appSource, /<span class="gps-speed-label">SOG<\/span> <strong class="gps-panel-speed">—<\/strong> <span class="gps-speed-unit">mph<\/span>/);
  assert.match(appSource, /const GPS_MPH_PER_MPS = 2\.2369362921;/);
});

test('Track-up uses GPS course, holds at low speed, and preserves viewport', () => {
  const {api,map,items,events} = harness();
  assert.equal(api.readMapOrientation(), 'north');
  api.setMapOrientation('track');
  api.updateTrackOrientation({heading:90,speed:2,accuracy:5});
  assert.equal(map.bearing,270);
  api.updateTrackOrientation({heading:180,speed:0,accuracy:5});
  assert.equal(map.bearing,270);
  api.updateTrackOrientation({heading:null,speed:2});
  assert.equal(map.bearing,270);
  api.updateTrackOrientation({heading:180,speed:2,accuracy:40});
  assert.equal(map.bearing,270);
  assert.equal(map.zoom,4);
  assert.equal(map.center.lat,38.02);
  assert.equal(items.get('mapOrientation'),'track');
  api.setMapOrientation('north');
  assert.equal(map.bearing,0);
  api.setMapOrientation('track');
  events.get('locatedeactivate')();
  assert.equal(map.bearing,0);
});
test('Track-up smooths course across north by the shortest angular path', () => {
  const {api,map} = harness();
  api.setMapOrientation('track');
  api.updateTrackOrientation({heading:359,speed:2});
  api.updateTrackOrientation({heading:1,speed:2});
  assert.ok(Math.abs(map.bearing - 0.4) < 1e-8);
});
test('compact selectors preserve disabled-action guard and offline rotation loading', () => {
  assert.doesNotMatch(appSource,/id="recording-action"/);
  assert.match(appSource,/id="track-toggle"/);
  assert.match(appSource,/id="saved-track-action"/);
  assert.match(appSource,/if \(option && !option\.disabled\) actionHandlers\.get\(option\)\?\.\(\)/);
  const html=fs.readFileSync(path.join(__dirname,'../index.html'),'utf8');
  const sw=fs.readFileSync(path.join(__dirname,'../service-worker.js'),'utf8');
  const vendor='assets/vendor/leaflet-rotate-0.3.0/leaflet-rotate.umd.min.js';
  assert.ok(html.indexOf('leaflet-1.9.4/leaflet.js') < html.indexOf(vendor));
  assert.ok(html.indexOf(vendor) < html.indexOf('assets/js/app.js'));
  assert.ok(sw.includes(vendor));
  assert.ok(fs.existsSync(path.join(__dirname,'..',vendor)));
});

test('Info map chooser switches registered basemaps without fitting or clearing overlays', () => {
  const start=appSource.indexOf('function switchBaseLayer(name)');
  const end=appSource.indexOf('function loadSavedMaps()',start);
  const noaa={options:{key:'noaa'}}, usgs={options:{key:'usgs'}};
  const events=[], added=[];
  const ctx={GpsStreetMap:{KEY:'street-map-online'},streetMap:null,L:{GridLayer:class {}},savedMapDetails:new Map([['noaa',{}],['usgs',{}]]),layers:{noaa,usgs},map:{hasLayer:()=>false,eachLayer(){},addLayer:l=>added.push(l),fire:(name,e)=>events.push([name,e.layer])}};
  vm.runInNewContext(appSource.slice(start,end)+';globalThis.switchMap=switchBaseLayer;',ctx);
  assert.equal(ctx.switchMap('unknown'),false);
  assert.equal(ctx.switchMap('usgs'),true);
  assert.deepEqual(added,[usgs]);
  assert.deepEqual(events,[['baselayerchange',usgs]]);
  assert.match(appSource,/id="info-map-select"/);
  assert.match(appSource,/id="info-map-action"/);
  assert.match(appSource,/id="info-overlays"/);
  assert.doesNotMatch(appSource,/L\.control\.layers\(/);
});
test('rotation diagnostic is loopback-only and bypasses location events and recording', () => {
  const start=appSource.indexOf('// Local browser diagnostic only:');
  const end=appSource.indexOf('// Add file control',start);
  assert.ok(start>=0 && end>start);
  const make=hostname=>{
    const map={bearing:0,setBearing(b){this.bearing=b},getBearing(){return this.bearing}};
    const ctx={window:{location:{hostname}},map,gpsLocateActive:false,document:{querySelector:()=>null},applyMapOrientation:()=>map.setBearing(0)};
    vm.runInNewContext(appSource.slice(start,end),ctx);return ctx;
  };
  assert.equal(make('gps.themauris.org').window.testTrackUp,undefined);
  const ctx=make('127.0.0.1');
  assert.equal(ctx.window.testTrackUp(90),270);
  assert.equal(ctx.window.testTrackUp(null),0);
  ctx.gpsLocateActive=true;
  assert.throws(()=>ctx.window.testTrackUp(180),/Stop GPS/);
});


// Exercise the actual PMTiles import path, including synchronous and asynchronous
// failures. The browser's IndexedDB implementation is not replaced in production.
function mapImportHarness(failStage, errorName = "QuotaExceededError") {
  const calls = [], saved = new Map([["existing", {name:"Existing chart"}]]);
  const fail = stage => {if (failStage === stage) throw Object.assign(new Error("private path"), {name:errorName});};
  const source = appSource.slice(appSource.indexOf("function mapImportError("), appSource.indexOf("function createRasterLayer("));
  const context = {
    pmtiles: {FileSource: class {constructor(file) {fail("file");}}, PMTiles: class {
      async getMetadata() {fail("metadata"); return failStage === "vector" ? {format:"pbf"} : {name:"Sample"};}
      async getHeader() {fail("header"); return {minLat:37,minLon:-122,maxLat:39,maxLon:-121,minZoom:14,maxZoom:15};}
    }},
    crypto: {getRandomValues(a) {a.fill(1); return a;}},
    mapStore: {async setItem(key, value) {calls.push("write"); fail("storage"); saved.set(key,value); return value;}},
    createRasterLayer() {calls.push("display"); fail("display");},
    Swal: {fire(options) {calls.push(options);}},
    hideLoader() {calls.push("hide");},
    formatSize: bytes => bytes + " bytes"
  };
  const dialogSource = appSource.slice(appSource.indexOf("function gpsDialog("), appSource.indexOf("const app ="));
  vm.runInNewContext(dialogSource + "\n" + source + "\n;globalThis.importMap = saveMap;", context);
  return {run: () => context.importMap({size:186100000},"Sample"),calls,saved};
}
test("PMTiles import hides loader on metadata, header, vector and storage failures", async () => {
  for (const stage of ["file","metadata","header","vector","storage"]) {
    const {run,calls,saved}=mapImportHarness(stage);
    assert.equal(await run(),false,stage);
    assert.equal(calls.at(-1),"hide",stage);
    assert.equal(saved.size,1,stage);
    assert.ok(saved.has("existing"));
    assert.ok(!calls.includes("display"));
    const dialog=calls.find(x=>x.icon==="error");
    assert.ok(dialog);
    assert.equal(dialog.timer,undefined);
    assert.ok(!dialog.text.includes("private path"));
    if(stage==="storage") {
      assert.match(dialog.text,/QuotaExceededError/);
      assert.match(dialog.text,/186100000 bytes/);
      assert.match(dialog.text,/normal Safari tab/);
    }
  }
});
test("PMTiles storage access errors are actionable and do not delete maps", async () => {
  const {run,calls,saved}=mapImportHarness("storage","SecurityError");
  assert.equal(await run(),false);
  assert.match(calls.find(x=>x.icon==="error").text,/unavailable or restricted/);
  assert.equal(saved.size,1);
  assert.equal(calls.at(-1),"hide");
});
test("PMTiles display error after successful write does not misreport storage failure", async () => {
  const {run,calls,saved}=mapImportHarness("display","TypeError");
  assert.equal(await run(),false);
  assert.equal(saved.size,2);
  assert.match(calls.find(x=>x.icon==="error").text,/archive was loaded/);
  assert.equal(calls.at(-1),"hide");
});
test("successful PMTiles import retains existing map and hides loader", async () => {
  const {run,calls,saved}=mapImportHarness();
  assert.equal(await run(),true);
  assert.equal(saved.size,2);
  assert.ok(saved.has("existing"));
  assert.ok(calls.includes("display"));
  assert.ok(calls.some(x=>x.icon==="success"));
  assert.equal(calls.at(-1),"hide");
});


test("track transfers are online-only and map native picker remains available", () => {
  assert.doesNotMatch(appSource,/id="track-import(?:-file|-result)?"|id="track-export"|bindAction\(exportSaved/);
  assert.match(appSource,/id="track-online-select"/);
  assert.match(appSource,/id="track-export-online"/);
  assert.doesNotMatch(appSource,/<input\b[^>]*id="info-map-import-file"[^>]*>/);
  assert.match(appSource,/parse:parseSavedTrackJson/);
});


test("Info selected-track summary is adjacent to selector and independent of displayed track", () => {
  const start=appSource.indexOf("function displayedTrackSummary()");
  const end=appSource.indexOf("// Native, versioned single-track transport",start);
  const records=[{name:"A",points:[1]},{name:"B",points:[2]}];
  const ctx={trackKey:t=>t.id||t.name,trackState:"idle",trackLineVisible:true,displayedSavedTrackName:"A",
    readSavedTracks:()=>records,savedTrackMetrics:p=>({miles:p[0],elapsedMs:p[0]}),formatTrackElapsed:ms=>ms+"s"};
  vm.runInNewContext(appSource.slice(start,end)+";globalThis.selected=selectedTrackSummary;globalThis.displayed=displayedTrackSummary;",ctx);
  assert.equal(ctx.selected("B"),"2.00 mi · 2s");
  assert.equal(ctx.displayed(),"1.00 mi · 1s");
  ctx.trackLineVisible=false;
  assert.equal(ctx.displayed(),"");
  assert.equal(ctx.selected("B"),"2.00 mi · 2s");
  ctx.trackState="recording";
  assert.equal(ctx.selected("A"),"1.00 mi · 1s");
  assert.equal(ctx.selected("missing"),"");
  assert.match(appSource, /id="track-saved-select"[^>]*><\/select>\s*<div id="track-selected-summary"/);
  assert.match(appSource, /selectedSummary.textContent = selectedTrackSummary\(savedSelect.value\)/);
  assert.match(appSource, /id="track-online-select"/);
});


test("Info has five independent initially collapsed sections and nested panes retaining controls", () => {
  const info=appSource.slice(appSource.indexOf("function showInfo("),appSource.indexOf("function showCredits()"));
  const stack=[], sections=[], panes=[], bodies={};
  for(const match of info.matchAll(/<details class="(info-section|info-pane)" id="([^"]+)"([^>]*)>|<\/details>/g)){
    if(match[1]){
      assert.equal(match[3],"","native details initially closed and independently expandable");
      if(match[1]==="info-section"){assert.equal(stack.length,0);sections.push(match[2]);}
      else {assert.equal(stack.length,1);panes.push([stack[0].id,match[2]]);}
      stack.push({id:match[2],start:match.index});
    }else{const node=stack.pop();assert.ok(node);bodies[node.id]=info.slice(node.start,match.index);}
  }
  assert.equal(stack.length,0);
  assert.deepEqual(sections,["info-section-maps","info-section-tracks","info-section-waypoints","info-section-views","info-section-settings"]);
  assert.deepEqual(panes,[["info-section-tracks","info-section-recording"],["info-section-tracks","info-pane-saved-tracks"],["info-section-settings","info-section-gps"],["info-section-settings","info-pane-general-settings"]]);
  const expected={"info-section-maps":["info-map-select","info-map-action","info-overlays","map-library-load","map-library-download"],"info-section-gps":["gps-acquisition","gps-acquisition-status","gpsFollowMode","map-orientation"],"info-section-recording":["track-status","track-toggle","recording-recovery","track-save","track-discard","recording-wake-status","pocket-mode-enter"],"info-pane-saved-tracks":["track-saved-select","track-selected-summary","saved-track-action","track-online-select","track-online-action","track-online-help"],"info-section-waypoints":["waypoint-filter","waypoint-online-manage","online-waypoint-open"],"info-section-views":["info-view-select","info-view-action","info-views-online-manage","info-views-result"],"info-pane-general-settings":["wakelockCheckbox","waypoint-auto-show","default-online-save","online-token-set","online-token-clear","reset-instrument-position"]};
  for(const [pane,ids] of Object.entries(expected)) for(const id of ids) assert.ok(bodies[pane].includes('id="'+id+'"'),id);
  assert.doesNotMatch(bodies["info-section-recording"],/Records are collected/);
  assert.match(info,/<button type="button" id="recording-help-open"[^>]*aria-haspopup="dialog"/);
  assert.match(info,/<dialog[^>]*id="recording-help-dialog"[^>]*>[\s\S]*?Records are collected[\s\S]*?1\.5 seconds[\s\S]*?<\/dialog>/);
  assert.match(info,/helpButton\.addEventListener\("click",\(\)=>helpDialog\.showModal\(\)\)/);
  assert.match(info,/helpDialog\.addEventListener\("close",\(\)=>helpButton\.focus\(\)\)/);
  assert.match(info,/helpDialog\.addEventListener\("keydown",event=>event\.stopPropagation\(\)\)/);
  assert.match(appSource,/if\(adapter\.section==="tracks"\)\{const pane=document\.getElementById\("info-pane-saved-tracks"\);if\(pane\)pane\.open=true;/);
  assert.doesNotMatch(info,/confirmButtonText: "Import Map"|fileInput\.click\(/);
  assert.match(info,/showConfirmButton: false/);
  assert.match(info,/class="info-boat-photo"/);
  assert.match(info,/Open Source Credits/);
  assert.doesNotMatch(info,/ontoggle=/);
});
test("Maps library replaces the manual picker",()=>{assert.doesNotMatch(appSource,/id="info-map-import-file"|mapImport\.addEventListener/);assert.match(appSource,/id="map-library-load">Search for saved maps/);assert.match(appSource,/id="map-library-download" disabled>Load/);});

test("Saved Views JSON round trips and merges without changing map or other storage", () => {
  const {api,items,map}=harness();
  const first={name:"Marina",lat:38,lng:-121,zoom:18.5};
  const second={name:"Bay",lat:37,lng:-122,zoom:14};
  assert.equal(api.writeNamedViews([first]),true);
  items.set("gpsSavedTracks","unchanged");
  map.getMaxZoom=()=>17;
  const json=api.savedViewsJson();
  assert.deepEqual(JSON.parse(json),{format:"sailing-gps-map-saved-views",version:1,views:[first]});
  const result=api.importNamedViewsJson(JSON.stringify({format:"sailing-gps-map-saved-views",version:1,views:[first,{...second,name:"marina"},second,{...first,name:"Same position"},{name:"bad",lat:91,lng:0,zoom:1}]}));
  assert.equal(result.ok,true);assert.equal(result.imported,1);assert.equal(result.skipped,3);assert.equal(result.rejected,1);
  assert.deepEqual(JSON.parse(items.get("namedMapViews")),[first,second]);
  assert.equal(items.get("gpsSavedTracks"),"unchanged");
  assert.equal(map.zoom,4);
  assert.equal(api.importNamedViewsJson(json).skipped,1);
});
test("Saved Views transfer rejects invalid files, capacity overflow and unreadable storage safely", () => {
  const {api,items,localStorage}=harness();
  const views=Array.from({length:100},(_,i)=>({name:"View "+i,lat:i/10,lng:0,zoom:4}));
  const payload=JSON.stringify({format:"sailing-gps-map-saved-views",version:1,views:[{name:"New",lat:20,lng:0,zoom:4}]});
  api.writeNamedViews(views);
  const before=items.get("namedMapViews");
  assert.equal(api.importNamedViewsJson(payload).rejected,1);
  for(const bad of ["{bad","[]",JSON.stringify({format:"sailing-gps-map-saved-views",version:2,views:[]})," ".repeat(65537)]) assert.equal(api.importNamedViewsJson(bad).ok,false);
  assert.equal(items.get("namedMapViews"),before);
  items.set("namedMapViews","{corrupt");
  assert.equal(api.savedViewsJson(),null);
  assert.equal(api.importNamedViewsJson(payload).ok,false);
  assert.equal(items.get("namedMapViews"),"{corrupt");
  items.delete("namedMapViews");
  localStorage.setItem=()=>{throw Error("blocked");};
  assert.equal(api.importNamedViewsJson(payload).ok,false);
  assert.equal(items.has("namedMapViews"),false);
});


test("drawer reuses the existing Info, GPS and zoom controls; north and REC share instrument panel", () => {
  assert.match(appSource,/for \(const control of \[controls\.fileCtrl, controls\.locateCtrl, controls\.chartZoomCtrl\]\)/);
  assert.match(appSource,/panel\.appendChild\(control\.getContainer\(\)\)/);
  const gps=appSource.slice(appSource.indexOf("L.Control.GpsPanel ="),appSource.indexOf("const controls ="));
  for (const name of ["gps-panel-rec","gps-panel-speed","gps-panel-position","gps-scale-slot","map-north-needle"]) assert.ok(gps.includes(name));
  assert.doesNotMatch(appSource,/northIndicator\.addTo\(map\)/);
  const css=fs.readFileSync(path.join(__dirname,"../assets/css/app.css"),"utf8");
  assert.match(css,/\.map-control-panel\[hidden\] \{ display: none; \}/);
  assert.match(css,/\.gps-panel-rec\[hidden\] \{ display: none; \}/);
});

test("drawer hover, touch, timeout, chart interaction and keyboard preserve the original controls", () => {
  const start=appSource.indexOf("function bindMapControlDrawer("),end=appSource.indexOf("function installMapControlDrawer()",start);
  const events={}, tabEvents={}, mapEvents={}, timers=new Map(), attrs={};
  let next=0;
  const document={activeElement:null};
  const tab={textContent:"",setAttribute(k,v){attrs[k]=v;},addEventListener(k,fn){tabEvents[k]=fn;},focus(){document.activeElement=this;}};
  const inner={blur(){document.activeElement=null;}};
  const panel={hidden:false,contains:x=>x===inner};
  const container={addEventListener(k,fn){events[k]=fn;}};
  const map={on(keys,fn){for(const key of keys.split(" "))mapEvents[key]=fn;}};
  const ctx={document,setTimeout(fn,ms){timers.set(++next,{fn,ms});return next;},clearTimeout(id){timers.delete(id);},container,tab,panel,map};
  vm.runInNewContext(appSource.slice(start,end)+";bindMapControlDrawer(container,tab,panel,map);",ctx);
  assert.equal(panel.hidden,true);assert.equal(attrs["aria-expanded"],"false");
  events.pointerenter({pointerType:"touch"});assert.equal(panel.hidden,true);
  tabEvents.click();assert.equal(panel.hidden,false);
  assert.ok([...timers.values()].some(t=>t.ms===5000));
  events.pointerdown();assert.equal(timers.size,0);
  events.pointerup();assert.equal(timers.size,1);
  [...timers.values()][0].fn();assert.equal(panel.hidden,true);
  events.pointerenter({pointerType:"mouse"});assert.equal(panel.hidden,false);assert.equal(timers.size,0);
  events.pointerleave({pointerType:"mouse"});assert.equal(panel.hidden,true);
  tabEvents.click();mapEvents.click();assert.equal(panel.hidden,true);
  tabEvents.click();mapEvents.dragstart();assert.equal(panel.hidden,true);
  tabEvents.click();document.activeElement=inner;
  events.keydown({key:"Escape",preventDefault(){},stopPropagation(){}});
  assert.equal(panel.hidden,true);assert.equal(document.activeElement,tab);
  assert.equal(attrs["aria-expanded"],"false");
});

test("suite navigation chrome preserves live data, status semantics and offline rendering",()=>{
  const css=fs.readFileSync(path.join(__dirname,"../assets/css/app.css"),"utf8");
  assert.match(css,/\.gps-suite-dialog,\s*\.gps-status-panel,\s*\.map-control-panel\s*\{\s*background:\s*radial-gradient/);
  assert.match(css,/--suite-glow: rgba\(48,200,184,\.12\)/);
  assert.match(css,/--suite-glow: rgba\(12,147,150,\.12\)/);
  assert.match(css,/\.gps-status-panel\.gps-live \.gps-panel-status/);
  assert.match(css,/\.gps-status-panel\.gps-stale \.gps-panel-status/);
  assert.match(css,/\.map-control-drawer \.leaflet-control-locate\.gps-follow-suspended\.active a/);
  assert.match(css,/\.gps-scale-slot \.leaflet-control-scale-line/);
  assert.doesNotMatch(css,/@import\s+url/);
  const begin=appSource.indexOf("function updateGpsPanel()"),end=appSource.indexOf("function receiveGpsFix(",begin);
  const elements=new Map(),classes=new Map();
  const panel={querySelector(k){if(!elements.has(k))elements.set(k,{});return elements.get(k);},classList:{toggle(k,v){classes.set(k,v);}}};
  let info={status:"GPS live",speed:"4.5",position:"38 N"};
  const ctx={document:{querySelector:()=>panel},gpsPanelData:()=>info,displayedTrackSummary:()=>"12.53 mi · 35m 08s",trackState:"idle"};
  vm.runInNewContext(appSource.slice(begin,end)+";globalThis.render=updateGpsPanel;",ctx);
  ctx.render();assert.equal(classes.get("gps-live"),true);assert.equal(classes.get("gps-stale"),false);
  assert.equal(elements.get(".gps-panel-speed").textContent,"4.5");
  assert.equal(classes.get("gps-speed-wide"),false);
  info={status:"GPS live",speed:"100.0",position:"38 N"};ctx.render();
  assert.equal(classes.get("gps-speed-wide"),true);assert.equal(classes.get("gps-speed-extra-wide"),false);
  info={status:"GPS live",speed:"1000.0",position:"38 N"};ctx.render();
  assert.equal(classes.get("gps-speed-extra-wide"),true);
  assert.equal(elements.get(".gps-panel-track-summary").textContent,"12.53 mi · 35m 08s");
  info={status:"GPS stale · 1m old",speed:"—",position:"38 N"};
  ctx.render();assert.equal(classes.get("gps-stale"),true);assert.equal(classes.get("gps-live"),false);
  assert.equal(elements.get(".gps-panel-speed").textContent,"—");
  assert.equal(classes.get("gps-speed-wide"),false);assert.equal(classes.get("gps-speed-extra-wide"),false);
  info={status:"Acquiring GPS",speed:"—",position:"—"};ctx.render();assert.equal(classes.get("gps-acquiring"),true);
  info={status:"GPS off",speed:"—",position:"—"};ctx.render();assert.equal(classes.get("gps-acquiring"),false);
});

test("instrument visibility defaults on, persists, and never removes navigation controls",()=>{
  const start=appSource.indexOf("function bindGpsPanelVisibility("),end=appSource.indexOf("function installMapControlDrawer()",start);
  const ctx={};vm.runInNewContext(appSource.slice(start,end),ctx);
  const values=new Map([["gpsSavedTracks","unchanged"]]);
  const storage=()=>({getItem:k=>values.get(k)??null,setItem:(k,v)=>values.set(k,v)});
  const make=()=>{const attrs={},events={},button={setAttribute(k,v){attrs[k]=v;},addEventListener(k,f){events[k]=f;}},instrument={id:"gps-navigation-instrument",setAttribute(k,v){this[k]=v;}};return {attrs,events,button,instrument};};
  const first=make();ctx.bindGpsPanelVisibility(first.button,first.instrument,storage);
  assert.equal(first.instrument.hidden,false);assert.equal(first.attrs["aria-pressed"],"true");
  assert.equal(first.attrs["aria-controls"],"gps-navigation-instrument");
  first.events.click();assert.equal(first.instrument.hidden,false);assert.equal(first.attrs["data-instrument-mode"],"speed");
  assert.equal(values.get("gpsInstrumentMode"),"speed");
  const second=make();ctx.bindGpsPanelVisibility(second.button,second.instrument,storage);
  assert.equal(second.attrs["data-instrument-mode"],"speed");second.events.click();assert.equal(second.instrument.hidden,true);
  assert.equal(second.attrs["aria-pressed"],"false");assert.equal(values.get("gpsInstrumentMode"),"hidden");
  second.events.click();assert.equal(second.instrument.hidden,false);assert.equal(values.get("gpsInstrumentMode"),"detail");
  assert.equal(values.get("gpsSavedTracks"),"unchanged");
  values.delete("gpsInstrumentMode");values.set("gpsInstrumentVisible","false");
  const legacy=make();ctx.bindGpsPanelVisibility(legacy.button,legacy.instrument,storage);assert.equal(legacy.instrument.hidden,true);
  const blocked=make();ctx.bindGpsPanelVisibility(blocked.button,blocked.instrument,()=>{throw Error("blocked");});
  assert.equal(blocked.instrument.hidden,false);blocked.events.click();assert.equal(blocked.attrs["data-instrument-mode"],"speed");
  assert.match(appSource,/bindGpsPanelVisibility\(toggle, controls\.gpsPanelCtrl\.getContainer\(\), \(\) => localStorage, \(\) => gpsInstrumentPosition\?\.reflow\(\)\)/);
  const css=fs.readFileSync(path.join(__dirname,"../assets/css/app.css"),"utf8");
  assert.match(css,/\.gps-status-panel\[hidden\]\s*\{\s*display: none !important/);
  assert.match(css,/\.gps-instrument-toggle\[aria-pressed="true"\]/);
});

test("instrument drag clamps, persists, restores on resize/show, and resets without changing chart",()=>{
  const start=appSource.indexOf("function bindGpsInstrumentPosition("),end=appSource.indexOf("let gpsInstrumentPosition;",start);
  const ctx={};vm.runInNewContext(appSource.slice(start,end),ctx);
  const values=new Map([["gpsSavedTracks","unchanged"]]), events={},listeners={},classes=new Set();
  const storage=()=>({getItem:k=>values.get(k)??null,setItem:(k,v)=>values.set(k,v),removeItem:k=>values.delete(k)});
  let width=800,height=500,baseX=10,baseY=400;
  const chart={getBoundingClientRect:()=>({left:0,top:0,right:width,bottom:height})};
  const handle={addEventListener(k,f){events[k]=f;},setPointerCapture(){}};
  const instrument={hidden:false,style:{transform:""},querySelector:()=>handle,classList:{add:k=>classes.add(k),remove:k=>classes.delete(k)},
    getBoundingClientRect(){const m=this.style.transform.match(/translate\(([-.\d]+)px,([-.\d]+)px\)/);return {left:baseX+Number(m?.[1]||0),top:baseY+Number(m?.[2]||0),width:200,height:80};}};
  const viewport={getComputedStyle:()=>({getPropertyValue:()=>"0px"}),addEventListener(k,f){listeners[k]=f;}};
  const api=ctx.bindGpsInstrumentPosition(instrument,chart,storage,viewport);
  const evt=(x,y,extra={})=>({clientX:x,clientY:y,button:0,isPrimary:true,pointerId:1,preventDefault(){},stopPropagation(){},...extra});
  events.pointerdown(evt(20,410));events.pointermove(evt(1000,-100));events.pointerup(evt(1000,-100));
  assert.equal(instrument.getBoundingClientRect().left,592);assert.equal(instrument.getBoundingClientRect().top,8);
  assert.deepEqual(JSON.parse(values.get("gpsInstrumentPosition")),{x:1,y:0});
  assert.equal(values.get("gpsSavedTracks"),"unchanged");
  width=400;height=300;baseY=200;listeners.resize();
  assert.equal(instrument.getBoundingClientRect().left,192);assert.equal(instrument.getBoundingClientRect().top,8);
  instrument.hidden=true;width=350;listeners.resize();assert.equal(instrument.getBoundingClientRect().left,192);
  instrument.hidden=false;api.reflow();assert.equal(instrument.getBoundingClientRect().left,142);
  events.keydown(evt(0,0,{key:"ArrowLeft"}));assert.equal(instrument.getBoundingClientRect().left,134);
  api.reset();assert.equal(instrument.style.transform,"");assert.equal(values.has("gpsInstrumentPosition"),false);
  assert.equal(values.get("gpsSavedTracks"),"unchanged");
  assert.match(appSource,/id="reset-instrument-position"/);
  const css=fs.readFileSync(path.join(__dirname,"../assets/css/app.css"),"utf8");
  assert.match(css,/--suite-glow:rgba\(48,200,184,\.28\)/);
  assert.match(css,/--suite-section-surface:rgba\(25,38,47,\.55\)/);
  assert.match(css,/\.gps-panel-drag-handle\s*\{[^}]*touch-action:none/);
});


test("instrument avoids attribution without losing requested position or native reset",()=>{
  const start=appSource.indexOf("function bindGpsInstrumentPosition("),end=appSource.indexOf("let gpsInstrumentPosition;",start);
  const ctx={};vm.runInNewContext(appSource.slice(start,end),ctx);
  const values=new Map(),events={},observed=[],classes=new Set();
  const storage=()=>({getItem:k=>values.get(k)??null,setItem:(k,v)=>values.set(k,v),removeItem:k=>values.delete(k)});
  let width=400,height=600,baseX=10,baseY=430,panelWidth=290,panelHeight=150;
  let credit={left:150,top:560,right:400,bottom:600,width:250,height:40};
  const attribution={textContent:"Map credits",getBoundingClientRect:()=>credit};
  const chart={getBoundingClientRect:()=>({left:0,top:0,right:width,bottom:height})};
  const handle={addEventListener(k,f){events[k]=f;},setPointerCapture(){}};
  const instrument={hidden:false,style:{transform:""},querySelector:()=>handle,classList:{add:k=>classes.add(k),remove:k=>classes.delete(k)},
    getBoundingClientRect(){const m=this.style.transform.match(/translate\(([-.\d]+)px,([-.\d]+)px\)/);return {left:baseX+Number(m?.[1]||0),top:baseY+Number(m?.[2]||0),width:panelWidth,height:panelHeight};}};
  let resize;
  const viewport={getComputedStyle:()=>({getPropertyValue:()=>"0px"}),addEventListener(){},ResizeObserver:class{constructor(f){resize=f;}observe(o){observed.push(o);}}};
  const api=ctx.bindGpsInstrumentPosition(instrument,chart,storage,viewport,attribution);
  const pos=()=>instrument.getBoundingClientRect();
  assert.equal(pos().top,406);assert.equal(pos().left,10);
  assert.equal(values.has("gpsInstrumentPosition"),false);
  assert.ok(observed.includes(attribution));
  credit={left:350,top:580,right:400,bottom:600,width:50,height:20};resize();
  assert.equal(pos().top,430); // no horizontal overlap; native placement restored
  credit={left:150,top:560,right:400,bottom:600,width:250,height:40};
  const evt=(x,y,extra={})=>({clientX:x,clientY:y,button:0,isPrimary:true,pointerId:1,preventDefault(){},stopPropagation(){},...extra});
  events.pointerdown(evt(20,440));events.pointermove(evt(100,590));events.pointerup(evt(100,590));
  assert.ok(pos().top+pos().height<=credit.top-4);
  const saved=values.get("gpsInstrumentPosition");assert.ok(saved);
  credit={left:150,top:480,right:400,bottom:600,width:250,height:120};resize();
  assert.ok(pos().top+pos().height<=credit.top-4);
  assert.equal(values.get("gpsInstrumentPosition"),saved);
  instrument.hidden=true;const before=instrument.style.transform;resize();assert.equal(instrument.style.transform,before);
  instrument.hidden=false;api.reflow();api.reset();
  assert.equal(values.has("gpsInstrumentPosition"),false);assert.equal(pos().top,326);
  // Shallow viewport: left placement when above does not fit.
  width=800;height=180;baseX=10;baseY=20;panelWidth=200;panelHeight=150;
  credit={left:600,top:140,right:800,bottom:180,width:200,height:40};resize();
  events.pointerdown(evt(20,30));events.pointermove(evt(750,30));events.pointerup(evt(750,30));
  assert.ok(pos().left+pos().width<=credit.left-4);
  attribution.textContent="";api.reset();assert.equal(instrument.style.transform,"");
});
test("Large Speed has a real 44px drag button without increasing its visual slot",()=>{
  const css=fs.readFileSync(path.join(__dirname,"../assets/css/app.css"),"utf8");
  assert.match(css,/\[data-instrument-mode="speed"\] \.gps-panel-drag-handle\s*\{[^}]*height:44px;[^}]*margin:-2px 0 -28px/);
  assert.match(css,/\.gps-panel-drag-handle\s*\{[^}]*width:100%;[^}]*touch-action:none/);
  assert.match(appSource,/bindGpsInstrumentPosition\(controls\.gpsPanelCtrl\.getContainer\(\),map\.getContainer\(\),\(\)=>localStorage,window,controls\.attributionCtrl\.getContainer\(\)\)/);
});

test('online view eligibility distinguishes exact copies, conflicts, capacity and ambiguous duplicates',()=>{
 const {api}=harness();
 const v={name:'Middle Ground',lat:38,lng:-122,zoom:15};
 assert.equal(api.onlineViewLocalStatus(v).canImport,true);
 api.writeNamedViews([v]);
 assert.equal(api.onlineViewLocalStatus({...v,name:' middle ground '}).deleteIndex,0);
 assert.equal(api.onlineViewLocalStatus(v).canImport,false);
 assert.equal(api.onlineViewLocalStatus({...v,zoom:16}).deleteIndex,null);
 assert.equal(api.onlineViewLocalStatus({...v,zoom:16}).canImport,false);
 assert.equal(api.onlineViewLocalStatus({...v,name:'Different'}).canImport,false);
 api.writeNamedViews([v,v]);
 assert.equal(api.onlineViewLocalStatus(v).deleteIndex,null);
 api.writeNamedViews(Array.from({length:100},(_,i)=>({...v,name:'View '+i,lat:30+i/100})));
 assert.equal(api.onlineViewLocalStatus(v).label,'Device storage full');
});
test('optional local deletion preserves changed snapshots and unrelated copies',()=>{
 const {api,items}=harness();
 const v={name:'A',lat:38,lng:-122,zoom:15}, other={...v,name:'B',zoom:16};
 api.writeNamedViews([v,other]);
 const before=api.readNamedViewsForTransfer();
 api.writeNamedViews([other,v]);
 assert.equal(api.deleteMatchedLocalView(v,before),false);
 assert.equal(api.readNamedViews().length,2);
 assert.equal(api.deleteMatchedLocalView(v,api.readNamedViewsForTransfer()),true);
 assert.equal(api.readNamedViews()[0].name,'B');
 api.writeNamedViews([v,v]);
 assert.equal(api.deleteMatchedLocalView(v,api.readNamedViewsForTransfer()),false);
 items.set('namedMapViews','invalid');
 assert.equal(api.onlineViewLocalStatus(v).canImport,false);
});


test('export eligibility reads online records before any write',async()=>{
 const {api}=harness();
 const v={name:'Middle Ground',lat:38,lng:-122,zoom:15};
 const record={id:'a',name:' middle ground '};
 const payload=view=>JSON.stringify({format:'sailing-gps-map-saved-views',version:1,views:[view]});
 let reads=0;
 const online={listRecords:async()=>[record],getRecord:async()=>{reads++;return payload(v);}};
 assert.equal((await api.onlineViewExportStatus(v,online)).action,null);
 assert.equal(reads,1);
 assert.equal((await api.onlineViewExportStatus({...v,zoom:16},online)).action,'replace');
 assert.equal((await api.onlineViewExportStatus(v,{...online,listRecords:async()=>[]})).action,'export');
 assert.equal((await api.onlineViewExportStatus(v,{...online,listRecords:async()=>[record,record]})).action,null);
 assert.equal(reads,2);
 await assert.rejects(api.onlineViewExportStatus(v,{...online,listRecords:async()=>{throw Error('offline');}}),/offline/);
 assert.match(appSource,/title:"Delete saved view",text:selectedRecord.name,showCancelButton:true,confirmButtonText:"Delete"/);
 assert.match(appSource,/options.inputValue=0; options.inputPlaceholder="Also remove loaded copy"/);
 const css=fs.readFileSync(path.join(__dirname,"../assets/css/app.css"),"utf8");
 assert.match(css,/\.gps-suite-dialog \.swal2-checkbox \{\s*background: transparent/);
});

test('Saved Views accepts imports beyond eight and enforces 100 without eviction',()=>{
 const {api}=harness();
 const entries=Array.from({length:101},(_,i)=>({name:'Place '+i,lat:30+i/100,lng:-122,zoom:15}));
 const result=api.importNamedViewsJson(JSON.stringify({format:'sailing-gps-map-saved-views',version:1,views:entries}));
 assert.equal(result.imported,100);assert.equal(result.rejected,1);
 assert.equal(api.readNamedViews()[99].name,'Place 99');
 assert.match(appSource,/capacity.hidden=!!snapshot && entries.length<SAVED_VIEWS_LIMIT/);
});

test("navigation collection selectors explicitly identify local records",()=>{
 assert.match(appSource,/<details class="info-pane" id="info-pane-saved-tracks"><summary>Manage Tracks<\/summary>/);
 assert.match(appSource,/<select id="track-saved-select" aria-label="Select a loaded track">/);
 assert.match(appSource,/<label for="track-saved-select">Loaded Tracks/);
 const menu=appSource.match(/<select id="saved-track-action"[^>]*>([\s\S]*?)<\/select>/)[1];
 assert.deepEqual(Array.from(menu.matchAll(/<option[^>]*>([^<]+)<\/option>/g),m=>m[1]),["Select an action","Show","Hide","Save","Remove","Inspect / Edit","Tracking Diagnostics"]);
 assert.ok(appSource.includes('<label for="info-view-select">Loaded views</label>'));assert.doesNotMatch(appSource,/id="waypoint-(?:select|action)"/);
});


test('Learn More opens the self-contained offline guide without replacing the app', () => {
  const fs = require('node:fs');
  const guide = fs.readFileSync('guide.html', 'utf8');
  const sw = fs.readFileSync('service-worker.js', 'utf8');
  assert.match(appSource, /href="\.\/guide\.html" target="_blank" rel="noopener noreferrer">Learn More/);
  assert.match(sw, /url: 'guide\.html', revision:/);
  assert.match(guide, /https:\/\/github\.com\/richard-mauri\/sailing-gps-map/);
  assert.doesNotMatch(guide, /href=["\'](?:\.\/index\.html|https:\/\/gps\.themauris\.org\/?)/);
  assert.doesNotMatch(guide, /Open Sailing GPS Map|class="launch"/);
  assert.match(guide, /header \.sub\{color:#cce1e4\}/);
  assert.match(guide, /Close this guide tab to return to your open map/);
  const ids = new Set([...guide.matchAll(/\bid="([^"]+)"/g)].map(m => m[1]));
  for (const m of guide.matchAll(/href="#([^"]+)"/g)) assert.ok(ids.has(m[1]), 'missing anchor '+m[1]);
});


test("track gaps are derived without changing records; distance excludes connectors",()=>{
  const {api}=harness(),t=1700000000000;
  const p=[[0,0,t],[0,.001,t+30000],[0,.1,t+90001],[0,.101,t+120001]];
  const raw=JSON.stringify(p), m=api.savedTrackMetrics(p), split=api.splitTrackSegments(p);
  assert.equal(m.gaps,1);assert.equal(m.elapsedMs,120001);assert.ok(m.miles>.13&&m.miles<.15);
  assert.equal(split.solid.length,2);assert.equal(split.gaps.length,1);
  assert.equal(JSON.stringify(p),raw);
  assert.equal(api.savedTrackMetrics([[0,0,t],[0,.001,t+60000]]).gaps,0);
});
test("active and stopped draft reuse instrument summary; recovered records unchanged",()=>{
  const {api,events,items}=harness();events.get("locateactivate")();
  api.startGpsTrack();assert.equal(api.displayedTrackSummary(),"Waiting for first fix");
  api.recordGpsTrackFix({latlng:{lat:38,lng:-121},accuracy:5});
  assert.match(api.displayedTrackSummary(),/^0\.00 mi ·/);
  api.stopGpsTrack();const frozen=api.displayedTrackSummary(),draft=items.get("gpsTrackDraft");
  api.restoreTrackDraft();assert.equal(api.displayedTrackSummary(),frozen);
  assert.equal(items.get("gpsTrackDraft"),draft);
  api.discardGpsTrack();assert.equal(api.displayedTrackSummary(),"");
});
test("wake controller distinguishes actual acquisition, release, foreground reacquisition and unsupported",async()=>{
  const {api}=harness();let visible=true, count=0, current;
  function lock(){const callbacks={};return {released:false,addEventListener(k,f){callbacks[k]=f;},release(){this.released=true;callbacks.release?.();return Promise.resolve();}}}
  const c=api.createScreenWakeController({request:async()=>{count++;current=lock();return current;},visible:()=>visible,changed:()=>{}});
  await c.sync(true);assert.equal(c.state(),"active");assert.equal(count,1);
  await current.release();assert.equal(c.state(),"released");
  visible=false;await c.sync(true);assert.equal(c.state(),"suspended");
  visible=true;await c.sync(true);assert.equal(c.state(),"active");assert.equal(count,2);
  await c.sync(false);assert.equal(c.state(),"off");
  const denied=api.createScreenWakeController({request:async()=>{throw Error("denied");},visible:()=>true,changed:()=>{}});
  await denied.sync(true);assert.equal(denied.state(),"unavailable");
  const unsupported=api.createScreenWakeController({request:null,visible:()=>true,changed:()=>{}});
  await unsupported.sync(true);assert.equal(unsupported.state(),"unsupported");
});
test("pocket exit requires deliberate hold, cancels on release/movement, keyboard alternative",()=>{
  const start=appSource.indexOf("function bindPocketHold("),end=appSource.indexOf("function installPocketMode()",start);
  const ctx={};vm.runInNewContext(appSource.slice(start,end),ctx);
  const events={},timers=new Map();let n=0, exits=0, captured=null;
  const button={addEventListener(k,f){events[k]=f;},setPointerCapture(id){captured=id;},hasPointerCapture:id=>id===captured,releasePointerCapture(){captured=null;},classList:{add(){},remove(){}}};
  const e={pointerId:1,clientX:4,clientY:4,isPrimary:true,button:0,preventDefault(){},stopPropagation(){}};
  ctx.bindPocketHold(button,()=>exits++,()=>true,(fn,ms)=>{assert.equal(ms,1500);timers.set(++n,fn);return n;},id=>timers.delete(id));
  events.pointerdown(e);events.pointerup(e);assert.equal(timers.size,0);assert.equal(exits,0);
  events.pointerdown(e);events.pointermove({...e,clientX:50});assert.equal(timers.size,0);
  events.pointerdown(e);[...timers.values()][0]();assert.equal(exits,1);
  events.keydown({...e,key:"Enter"});assert.equal(exits,2);
  assert.match(appSource,/map\.getContainer\(\)\.inert=true/);
  assert.match(appSource,/map\.getContainer\(\)\.inert=false/);
});
test("attribution is floating bottom-right and archive credits are preserved",()=>{
  assert.match(appSource,/attributionCtrl: L\.control\.attribution\(\{[\s\S]*?prefix: null,\s*position: "bottomright"/);
  assert.match(appSource,/attribution: compactArchiveAttribution\(value\),\s*archiveAttribution: value\.attribution/);
  const css=fs.readFileSync(path.join(__dirname,"../assets/css/app.css"),"utf8");
  assert.match(css,/height:100dvh/);
  assert.match(css,/#map \.leaflet-control-attribution/);
});

 test("pocket overlay state is initialized before installation on application startup",()=>{
  assert.ok(appSource.indexOf("let pocketOverlay, pocketCancelHold;") < appSource.indexOf("installPocketMode();"));
});


test("large speed mode hides only its native range and prioritizes digits",()=>{
  const css=fs.readFileSync(path.join(__dirname,"../assets/css/app.css"),"utf8");
  assert.match(css,/\[data-instrument-mode="speed"\] \.gps-scale-slot,[\s\S]*?display:none/);
  assert.match(css,/\[data-instrument-mode="speed"\] \.gps-panel-speed\s*\{[\s\S]*?104px/);
  assert.match(appSource,/\.querySelector\("\.gps-scale-slot"\)\s*\.appendChild\(controls\.scaleCtrl\.getContainer\(\)\)/);
  assert.match(appSource,/class="gps-panel-track-summary"/);
});
test("compact NOAA and USGS credit buttons preserve unrecognized archive attribution",()=>{
  const start=appSource.indexOf("function compactArchiveAttribution("),end=appSource.indexOf("function createRasterLayer(",start);
  const ctx={};vm.runInNewContext(appSource.slice(start,end),ctx);
  const compact=ctx.compactArchiveAttribution;
  const usgs="USGS The National Map (USGSTopo); U.S. Census TIGER/Line; USFS; Natural Earth; NOAA";
  assert.match(compact({name:"SailingGo NOAA Nautical Charts z14-z15",attribution:"NOAA"}),/>NOAA Nautical<\/button>/);
  assert.match(compact({name:"USGS Topo z14–15",attribution:usgs}),/>USGS Topo<\/button>/);
  const observed="USGS The National Map; U.S. Census Bureau TIGER/Line; USFS; Natural Earth; NOAA NCEI";
  assert.match(compact({name:"USGS Topo z14–15",attribution:observed}),/>USGS Topo<\/button>/);
  assert.equal(compact({name:"USGS Topo z14–15",attribution:observed+"; Other source"}),observed+"; Other source");
  assert.equal(compact({name:"Custom map",attribution:observed}),observed);
  const custom="USGS; © Other cartographer <a href='https://example.com'>License</a>";
  assert.equal(compact({name:"USGS Topo z14–15",attribution:custom}),custom);
  assert.equal(compact({name:"Custom map",attribution:"NOAA"}),"NOAA");
  assert.match(appSource,/archiveAttribution: value\.attribution/);
  assert.match(appSource,/p\.textContent=credit/);
  assert.match(appSource,/getContainer\(\)\.addEventListener\("click",event=>\{\s*if \(!event\.target\.closest\?\.\("\.map-archive-credit"\)/);
});


test("Large Speed puts mph alongside digits and moves existing statuses below them",()=>{
  const css=fs.readFileSync(path.join(__dirname,"../assets/css/app.css"),"utf8");
  const mode='\\[data-instrument-mode="speed"\\] ';
  const rule=(selector,body)=>assert.match(css,new RegExp(mode+selector+'\\s*\\{[^}]*'+body));
  rule('\\.gps-panel-reading','grid-row:1;[\\s\\S]*?flex-direction:row;[\\s\\S]*?align-items:baseline');
  rule('\\.gps-panel-status','grid-row:2');
  rule('\\.gps-panel-rec','grid-row:2');
  rule('\\.gps-panel-track-summary','margin-top:2px;padding-top:0;border-top:0');
  assert.match(css,/\[data-instrument-mode="speed"\] \.gps-panel-body:has\(\.gps-panel-track-summary\[hidden\]\)\s*\{\s*display:none/);
  assert.match(css,/\.gps-panel-rec\[hidden\] \{ display: none; \}/);
  assert.match(appSource,/summary\.hidden = !displayed/);
});

test("native online track Load preserves recording and stopped drafts, rejects conflicts and stale writes",async()=>{
  const rawDraft=JSON.stringify({points:[[37,-121,1000],[37.1,-121.1,2000]]});
  const original={name:"Existing",points:[[38,-122,1000]]};
  const incoming={name:"Remote track",points:[[38,-122,1000],[38.1,-122.1,100000]]};
  const values=new Map([["gpsSavedTracks",JSON.stringify([original])],["gpsTrackDraft",rawDraft]]);
  let fail=false;
  const localStorage={getItem:k=>values.get(k)??null,setItem(k,v){if(fail)throw Error("quota");values.set(k,v);}};
  const ctx={localStorage,TextEncoder,NavigationLibrary:require("../assets/js/navigation-library.js"),TRACK_POINT_LIMIT:5000,SAVED_TRACK_LIMIT:12,SAVED_TRACKS_KEY:"gpsSavedTracks",
    trackState:"recording",trackPoints:[[37,-121,1000],[37.1,-121.1,2000]]};
  const point=appSource.slice(appSource.indexOf("function trackPointValid("),appSource.indexOf("function readTrackDraft("))+appSource.slice(appSource.indexOf("const navigationNameKey"),appSource.indexOf("function validLoadedTrack("));
  const native=appSource.slice(appSource.indexOf("function validOnlineTrack("),appSource.indexOf("function isSavedTrackDisplayed("));
  const adapter=appSource.slice(appSource.indexOf("function navigationOnlineLocalStatus("),appSource.indexOf("// Local deletion is independent;"));
  vm.runInNewContext(point+native+adapter+";globalThis.adapter=trackOnlineAdapter();",ctx);
  const a=ctx.adapter, parsed=await a.parse(await a.serialize(incoming));
  const precise={name:"Precision",points:[[38.123456789,-122.123456789,1000]]};
  const rounded=await a.parse(await a.serialize(precise));
  assert.equal(a.sameSaved(precise,rounded,{version:2}),true);
  assert.equal(a.sameSaved(precise,rounded,{version:1}),false);
  assert.equal(a.equal(precise,rounded),false); // combined deletion requires exact equality
  assert.equal(a.equal(rounded,rounded),true);
  assert.equal(a.import(parsed,a.read()),true);
  assert.deepEqual(JSON.parse(values.get("gpsSavedTracks")),[original,incoming]);
  assert.equal(values.get("gpsTrackDraft"),rawDraft);
  assert.equal(ctx.trackState,"recording");
  assert.deepEqual(ctx.trackPoints,JSON.parse(rawDraft).points);
  assert.equal(a.import(parsed,a.read()),false);
  assert.equal(a.import({...parsed,name:" remote track "},a.read()),false);
  ctx.trackState="stopped";
  const before=a.read(),next={name:"Next",points:[[39,-123,2000]]};
  fail=true;assert.equal(a.import(next,before),false);fail=false;
  assert.equal(a.import(next,before),true);
  assert.equal(a.import({name:"Stale",points:next.points},before),false);
  assert.equal(values.get("gpsTrackDraft"),rawDraft);assert.equal(ctx.trackState,"stopped");
  assert.deepEqual(ctx.trackPoints,JSON.parse(rawDraft).points);
  const full=Array.from({length:12},(_,i)=>({name:"Full "+i,points:[[0,0,1000]]}));
  values.set("gpsSavedTracks",JSON.stringify(full));
  assert.equal(a.import(next,a.read()),false);
  assert.deepEqual(JSON.parse(values.get("gpsSavedTracks")),full);
});

test("chart range is a shared latitude-aware geographic measurement in statute units",()=>{
 const context={};
 vm.runInNewContext(appSource.slice(appSource.indexOf("function chartViewportBounds("),appSource.indexOf("const app ="))+"\n;globalThis.range={chartViewportBounds,chartViewportRange,formatChartViewportRange};",context);
 const {chartViewportBounds,chartViewportRange,formatChartViewportRange}=context.range;
 const equator={west:0,east:1,south:-.5,north:.5},high={west:0,east:1,south:59.5,north:60.5};
 const a=chartViewportRange(equator),b=chartViewportRange(high);
 assert.ok(Math.abs(a.width-69.0933)<.02);assert.ok(Math.abs(a.height-a.width)<1e-8);
 assert.ok(Math.abs(b.width/a.width-.5)<1e-8);assert.equal(b.height,a.height);
 assert.equal(formatChartViewportRange(equator),"69 × 69 mi");
 assert.equal(formatChartViewportRange({west:0,east:.159,south:-.0795,north:.0795},true),"10 × 10 mi");
 assert.match(formatChartViewportRange({west:0,east:.0001,south:0,north:.0001}),/ft$/);
 assert.equal(formatChartViewportRange(null),"");assert.equal(chartViewportBounds({_loaded:false}),null);
 assert.equal(chartViewportRange({west:0,east:361,south:0,north:1}),null);
 assert.match(appSource,/class="gps-panel-viewport"/);assert.match(appSource,/map.on\("load moveend zoomend resize rotate",updateChartViewportRange\)/);
 const css=fs.readFileSync(path.join(__dirname,"../assets/css/app.css"),"utf8");
 assert.match(css,/\[data-instrument-mode="speed"\] \.gps-panel-viewport,/);
});

test("diagnostic drafts recover and stay with locally loaded track; cloud payload still points-only",async()=>{
  const diagnostic=require("../assets/js/tracking-diagnostics.js");
  const session=diagnostic.createSession({schedule:()=>1,cancel:()=>{}});
  let observer=null;
  const hooks={...diagnostic,setObserver:fn=>observer=fn,notify(method,...args){session[method](...args);if(observer)observer(session.snapshot());}};
  const {api,events,items}=harness(undefined,undefined,hooks);
  events.get("locateactivate")();assert.equal(api.startGpsTrack(),true);
  events.get("locationfound")({latlng:{lat:38,lng:-121},accuracy:5});
  hooks.notify("error",{code:3,message:"timeout"});
  assert.equal(JSON.parse(items.get("gpsTrackDraft")).diagnostics.events.some(e=>e.code===3),true);
  const name=api.stopTrackFromInfo(),record=api.readSavedTracks().find(t=>t.id===name);
  assert.equal(record.diagnostics.events.at(-1).kind,"recording-stop");
  assert.equal(items.has("gpsTrackDraft"),false);
  const wire=JSON.parse(await api.savedTrackToJson(record));
  assert.equal(wire.track.diagnostics,undefined);
  assert.equal((await api.parseSavedTrackJson(JSON.stringify(wire))).points.length,1);
  const second=harness(undefined,undefined,hooks);
  second.items.set("gpsTrackDraft",JSON.stringify({points:record.points,diagnostics:record.diagnostics}));
  second.api.restoreTrackDraft();assert.equal(second.api.saveGpsTrack("Recovered"),true);
  assert.deepEqual(JSON.parse(second.items.get("gpsSavedTracks"))[0].diagnostics,JSON.parse(JSON.stringify(record.diagnostics)));
  assert.equal(second.api.deleteSavedGpsTrack(second.api.readSavedTracks().find(t=>t.name==="Recovered")?.id),true);
  assert.deepEqual(JSON.parse(second.items.get("gpsSavedTracks")),[]);
});
test("diagnostics quota failure does not stop otherwise writable track; corrupt history preserves points",()=>{
  const diagnostic=require("../assets/js/tracking-diagnostics.js");
  const session=diagnostic.createSession({schedule:()=>1,cancel:()=>{}});let observer=null;
  const hooks={...diagnostic,setObserver:fn=>observer=fn,notify(method,...args){session[method](...args);if(observer)observer(session.snapshot());}};
  const {api,events,items,localStorage}=harness(undefined,undefined,hooks);
  const set=localStorage.setItem;localStorage.setItem=(k,v)=>{if(v.includes('"diagnostics"'))throw Error("quota");set(k,v);};
  events.get("locateactivate")();assert.equal(api.startGpsTrack(),true);
  events.get("locationfound")({latlng:{lat:38,lng:-121},accuracy:5});
  assert.equal(api.recordingControlState().label,"Stop");
  const name=api.stopTrackFromInfo();assert.ok(name);assert.match(api.trackStatusText(),/diagnostics could not be retained/);
  assert.equal(JSON.parse(items.get("gpsSavedTracks"))[0].points.length,1);
  localStorage.setItem=set;
  items.set("gpsTrackDraft",JSON.stringify({points:[[38,-121,1000]],diagnostics:{version:99}}));
  api.restoreTrackDraft();assert.equal(api.saveGpsTrack("Old"),true);
  assert.equal(api.readSavedTracks().find(t=>t.name==="Old").diagnostics,undefined);
});


test("Manage Tracks has symmetric selectors and verified online status",()=>{
  const menu=appSource.match(/<select id="track-online-action"[^>]*>([\s\S]*?)<\/select>/)[1];
  assert.deepEqual(Array.from(menu.matchAll(/<option[^>]*>([^<]+)<\/option>/g),m=>m[1]),["Select an action","Load","Load and Show","Inspect / Edit","Delete"]);
  assert.doesNotMatch(appSource,/Browse saved tracks|Loaded track actions|Save to Cloud/);
  const ctx={navigationNameKey:s=>s.trim().toLowerCase(),readTrackDiagnostics:r=>r.diagnostics||null};
  vm.runInNewContext(appSource.slice(appSource.indexOf("function trackOnlineStatus("),appSource.indexOf("async function operateSavedTrack(")),ctx);
  const local={name:"Test",points:[[0,0,1]]},meta={name:"Test",version:2};
  const adapter={sameSaved:(l,r,m,include)=>JSON.stringify(l.points)===JSON.stringify(r.points)&&JSON.stringify(include?l.diagnostics:null)===JSON.stringify(r.diagnostics||null),conflict:(a,b)=>a.name===b.name};
  assert.equal(ctx.trackOnlineStatus(adapter,local,null,null),"Unknown");
  assert.equal(ctx.trackOnlineStatus(adapter,local,[],null),"Not saved");
  assert.equal(ctx.trackOnlineStatus(adapter,local,[meta],null),"Unknown");
  assert.equal(ctx.trackOnlineStatus(adapter,local,[meta,meta],local),"Unknown");
  assert.equal(ctx.trackOnlineStatus(adapter,local,[meta],local),"Saved");
  assert.equal(ctx.trackOnlineStatus(adapter,{...local,diagnostics:{events:[]}},[meta],local),"Changed");
  assert.equal(ctx.trackOnlineStatus(adapter,local,[meta],{...local,diagnosticsUnavailable:true}),"Unknown");
  assert.equal(ctx.matchingLoadedTrack(adapter,local,meta,{ok:true,records:[local]}),local);
  assert.equal(ctx.matchingLoadedTrack(adapter,local,meta,{ok:true,records:[local,local]}),null);
});


function manageTracksHarness(){
  const local={name:"Test",id:"t1",points:[[0,0,1]]},meta={name:"Test",id:"t1",version:2};
  let records=[],listed=[meta],storageOK=true,remote=local,token=true,pending=false,decision={isConfirmed:true,value:0},hold=null,release=null;
  let lists=0,gets=0,deletes=0,imports=0,shown=0,closes=0,reopens=0;
  const notices=[],nodes={};
  const adapter={type:"tracks",limit:12,read:()=>({ok:storageOK,raw:JSON.stringify(records),records:[...records]}),
    parse:async value=>value,conflict:(a,b)=>a.name===b.name,
    equal:(a,b)=>JSON.stringify(a)===JSON.stringify(b),
    sameSaved:(a,b)=>JSON.stringify(a)===JSON.stringify(b),
    import:(r,s)=>{if(s.raw!==JSON.stringify(records))return false;records.push(r);imports++;return true;},
    remove:(r,s)=>{if(s.raw!==JSON.stringify(records))return false;records=records.filter(a=>a.name!==r.name);return true;}};
  function node(id){
    return nodes[id]||(nodes[id]={value:"",options:[],handlers:{},isConnected:true,open:false,
      replaceChildren(){this.options=[];this.value="";},
      appendChild(o){this.options.push(o);if(this.options.length===1)this.value=o.value;},
      addEventListener(k,fn){this.handlers[k]=fn;},showModal(){},close(){},focus(){}});
  }
  const online={hasToken:()=>token,isPending:()=>pending,
    async listRecords(){lists++;pending=true;try{if(hold)await hold;return listed;}finally{pending=false;}},
    async getRecord(){gets++;if(remote===null)throw Error("read failure");return remote;},
    async deleteRecord(){deletes++;listed=[];}};
  const ctx={trackKey:t=>t.id||t.name,trackPickerLabel:t=>t.name,navigator:{onLine:true},document:{getElementById:node,createElement:()=>({})},
    NavigationLibrary:online,trackOnlineAdapter:()=>adapter,trackState:"idle",
    navigationNameKey:s=>s.trim().toLowerCase(),readTrackDiagnostics:r=>r.diagnostics||null,
    canUseSavedRecords:()=>token&&!pending,
    onlineProgress:async(_,fn)=>fn(),gpsDialog:async()=>decision,onlineNotice:async(...args)=>notices.push(args),
    showSavedGpsTrack:()=>{shown++;return true;},Swal:{close(){closes++;}},reopenNavigationInfo(){reopens++;},
    refreshSavedRecordControls:()=>node("info-pane-saved-tracks").refreshOnlineControls?.()};
  vm.runInNewContext(appSource.slice(appSource.indexOf("function navigationOnlineLocalStatus("),appSource.indexOf("function readOnlineTracks("))+
    appSource.slice(appSource.indexOf("function trackOnlineStatus("),appSource.indexOf("async function manageNavigationOnline(")),ctx);
  return {ctx,node,local,meta,notices,setRecords:v=>{records=v;},setToken:v=>{token=v;},setDecision:v=>{decision=v;},
    setListed:v=>{listed=v;},setRemote:v=>{remote=v;},setStorageOK:v=>{storageOK=v;},pauseList(){hold=new Promise(r=>{release=r;});},resumeList(){release();hold=null;},
    counts:()=>({lists,gets,deletes,imports,shown,closes,reopens,records:records.length})};
}
test("Saved Tracks actions load, show without duplicates, protect drafts and confirm deletion",async()=>{
  const h=manageTracksHarness(),{ctx,meta}=h;
  await ctx.operateSavedTrack(meta,"load");
  assert.equal(h.counts().imports,1);assert.equal(h.counts().shown,0);assert.equal(h.counts().reopens,1);
  await ctx.operateSavedTrack(meta,"load-show");
  assert.equal(h.counts().imports,1);assert.equal(h.counts().shown,1);assert.equal(h.counts().closes,1);
  ctx.trackState="recording";const gets=h.counts().gets;
  await ctx.operateSavedTrack(meta,"load-show");assert.equal(h.counts().gets,gets);assert.equal(h.counts().shown,1);
  ctx.trackState="idle";h.setDecision({isConfirmed:false});
  await ctx.operateSavedTrack(meta,"delete");assert.equal(h.counts().deletes,0);
  h.setDecision({isConfirmed:true,value:0});
  await ctx.operateSavedTrack(meta,"delete");assert.equal(h.counts().deletes,1);assert.equal(h.counts().records,1);
  h.setDecision({isConfirmed:true,value:1});
  await ctx.operateSavedTrack(meta,"delete");assert.equal(h.counts().deletes,2);assert.equal(h.counts().records,0);
});
test("Manage Tracks lists only on expansion and clears online controls on sign-out, offline and late replies",async()=>{
  const h=manageTracksHarness(),{ctx,node,local}=h;h.setRecords([local]);
  const pane=node("info-pane-saved-tracks"),section=node("info-section-tracks"),select=node("track-online-select"),action=node("track-online-action");
  const status=ctx.bindSavedTrackManagement(()=>{});
  const settle=()=>new Promise(r=>setImmediate(r));
  const open=()=>{section.open=true;pane.open=true;pane.handlers.toggle();};
  const close=()=>{pane.open=false;pane.handlers.toggle();};
  assert.equal(h.counts().lists,0);h.setToken(false);open();await settle();
  assert.equal(select.disabled,true);assert.equal(status(local),"Unknown");assert.equal(h.counts().lists,0);
  close();h.setToken(true);open();await settle();
  assert.equal(h.counts().lists,1);assert.equal(h.counts().gets,1);assert.equal(status(local),"Saved");
  assert.equal(select.disabled,false);assert.equal(action.disabled,true);
  select.value="t1";select.handlers.change();assert.equal(action.disabled,false);
  ctx.trackState="recording";pane.refreshOnlineControls();assert.equal(node("track-online-load-show").disabled,true);
  h.setToken(false);pane.refreshOnlineControls();assert.equal(select.disabled,true);assert.equal(action.disabled,true);assert.equal(status(local),"Unknown");
  close();h.setToken(true);open();await settle();ctx.navigator.onLine=false;pane.refreshOnlineControls();
  assert.equal(select.disabled,true);assert.equal(status(local),"Unknown");
  close();ctx.navigator.onLine=true;h.pauseList();open();close();h.resumeList();await settle();
  assert.equal(select.disabled,true);assert.equal(status(local),"Unknown");
  h.setListed([]);open();await settle();assert.equal(status(local),"Not saved");assert.equal(select.disabled,true);
});


test("full track save acknowledgment survives stale listings and is scoped to the credential session",()=>{
  const h=manageTracksHarness(),{ctx,local,meta}=h;
  let session=1;ctx.NavigationLibrary.sessionRevision=()=>session;
  const acknowledged={...meta,checksum:"new",createdAt:"2026-11-29T22:00:00Z"};
  ctx.rememberTrackSave(local,acknowledged,false);
  assert.equal(ctx.acknowledgedTrackStatus(local,[]),true);
  assert.equal(ctx.acknowledgedTrackStatus(local,[{...meta,checksum:"old",createdAt:"2026-11-29T21:00:00Z"}]),true);
  assert.equal(ctx.acknowledgedTrackStatus({...local,points:[[1,1,1]]},[]),false);
  assert.equal(ctx.acknowledgedTrackStatus(local,[acknowledged]),true);
  assert.equal(ctx.acknowledgedTrackStatus(local,[]),false);
  ctx.rememberTrackSave(local,acknowledged,false);session++;
  assert.equal(ctx.acknowledgedTrackStatus(local,[]),false);
  ctx.rememberTrackSave(local,acknowledged,false);ctx.forgetTrackSave(meta.id);
  assert.equal(ctx.acknowledgedTrackStatus(local,[]),false);
  const diagnostic={...local,diagnostics:{events:[]}};
  ctx.rememberTrackSave(diagnostic,acknowledged,false);
  assert.equal(ctx.acknowledgedTrackStatus(diagnostic,[]),false);
});


test("Manage Tracks reopening and late listing preserve a full save acknowledgment",async()=>{
  const h=manageTracksHarness(),{ctx,node,local,meta}=h;h.setRecords([local]);
  let session=1;ctx.NavigationLibrary.sessionRevision=()=>session;
  const ack={...meta,checksum:"new",createdAt:"2026-11-29T22:00:00Z"};
  const pane=node("info-pane-saved-tracks"),section=node("info-section-tracks");
  const status=ctx.bindSavedTrackManagement(()=>{});
  ctx.rememberTrackSave(local,ack,false);h.setListed([]);h.pauseList();
  section.open=true;pane.open=true;pane.handlers.toggle();
  assert.equal(status(local),"Saved");h.resumeList();await new Promise(r=>setImmediate(r));
  assert.equal(status(local),"Saved");pane.open=false;pane.handlers.toggle();
  assert.equal(status(local),"Saved");pane.open=true;pane.handlers.toggle();await new Promise(r=>setImmediate(r));
  assert.equal(status(local),"Saved");assert.equal(status({...local,points:[[1,1,1]]}),"Unknown");
  session++;pane.refreshOnlineControls();assert.equal(status(local),"Unknown");
});


test("Saved Tracks option labels reuse bounded verification and distinguish absent, changed and unknown copies",async()=>{
  const h=manageTracksHarness(),{ctx,node,local,meta}=h;
  const pane=node("info-pane-saved-tracks"),section=node("info-section-tracks"),select=node("track-online-select");
  const other={name:"Other",id:"t2",version:2};h.setListed([meta,other]);
  ctx.bindSavedTrackManagement(()=>{});
  const reopen=async()=>{pane.open=false;pane.handlers.toggle();section.open=true;pane.open=true;pane.handlers.toggle();await new Promise(r=>setImmediate(r));};
  const label=id=>select.options.find(o=>o.value===id)?.textContent;
  await reopen();assert.equal(label("t1"),"Test — Not loaded");assert.equal(label("t2"),"Other — Not loaded");assert.equal(h.counts().gets,0);
  h.setRecords([local]);await reopen();assert.equal(label("t1"),"Test — Loaded");assert.equal(label("t2"),"Other — Not loaded");assert.equal(h.counts().gets,1);
  h.setRemote({...local,points:[[1,1,1]]});await reopen();assert.equal(label("t1"),"Test — Changed");assert.equal(h.counts().gets,2);
  h.setRemote(null);await reopen();assert.equal(label("t1"),"Test — Unknown");assert.equal(h.counts().gets,3);
  h.setListed([meta,{...meta,id:"duplicate"}]);await reopen();assert.match(label("t1"),/Unknown$/);assert.match(label("duplicate"),/Not loaded$/);assert.equal(h.counts().gets,4);
  h.setStorageOK(false);await reopen();assert.match(label("t1"),/Unknown$/);assert.equal(h.counts().gets,4);
  h.setStorageOK(true);h.setRecords([]);h.setListed([meta]);await reopen();assert.equal(label("t1"),"Test — Not loaded");assert.equal(h.counts().gets,4);
});


test("Manage Tracks help has individually formatted definitions and a separately scrollable body",()=>{
  const help=appSource.match(/<dialog[^>]*id="track-online-help-dialog"[^>]*>([\s\S]*?)<\/dialog>/)[1];
  assert.match(help,/<h2[^>]*>Manage Tracks<\/h2>/);
  assert.deepEqual(Array.from(help.matchAll(/<h3>([^<]+)<\/h3>/g),m=>m[1]),["Loaded Tracks — Status","Saved Tracks — Status","Actions"]);
  assert.deepEqual(Array.from(help.matchAll(/<div><dt>([^<]+)<\/dt> <dd>[^<]+<\/dd><\/div>/g),m=>m[1]),["Saved:","Not saved:","Changed:","Unknown:","Loaded:","Not loaded:","Changed:","Unknown:","Load:","Load and Show:","Remove:","Delete:"]);
  assert.match(help,/<div class="track-help-content" tabindex="0" role="region"[^>]*>/);
  assert.match(help,/<\/div>\s*<button type="button" id="track-online-help-close" autofocus>Close<\/button>/);
  const css=require("node:fs").readFileSync(require("node:path").join(__dirname,"../assets/css/app.css"),"utf8");
  assert.match(css,/\.track-management-help\[open\]\s*\{[^}]*display:flex;flex-direction:column;overflow:hidden/);
  assert.match(css,/\.track-management-help \.track-help-content\s*\{[^}]*min-height:0;overflow-y:auto/);
  assert.match(css,/\.track-management-help h2,\.track-management-help > button \{flex:none;\}/);
});

test("loaded track rename keeps its ID and displayed line and does not touch another track with the same name",()=>{
  const {api,items,localStorage}=harness();
  const first={id:"09123456-1234-4234-8234-123456789abc",name:"Sunday Sail",points:[[38,-121,1000]]};
  const second={...first,id:"09123456-1234-4234-8234-123456789abd",points:[[39,-121,2000]]};
  const records=[first,second];
  items.set("gpsSavedTracks",JSON.stringify(records));
  assert.notEqual(api.trackPickerLabel(first,records),api.trackPickerLabel(second,records));
  assert.equal(api.showSavedGpsTrack(first.id),true);
  const write=localStorage.setItem;
  localStorage.setItem=()=>{throw Error("Storage full");};
  assert.throws(()=>api.renameLoadedTrack(first,"Delta Sail"),/Storage full/);
  assert.deepEqual(JSON.parse(items.get("gpsSavedTracks")),records);
  localStorage.setItem=write;
  api.renameLoadedTrack(first,"Delta Sail");
  assert.deepEqual(JSON.parse(items.get("gpsSavedTracks")),[{...first,name:"Delta Sail"},second]);
  assert.equal(api.isSavedTrackDisplayed(first.id),true);
  assert.throws(()=>api.renameLoadedTrack(first,"Stale edit"),/Loaded track changed/);
});

test("online startup offers sign-in once and skips offline, previews and existing sessions",async()=>{
  const start=appSource.indexOf("async function enterOnlineAccessToken");
  const end=appSource.indexOf("// Library credentials are independent",start);
  const dialogs=[];
  let signedIn=false;
  const ctx={
    location:{origin:"https://feature-issue-70.sailing-gps-map.pages.dev"},
    navigator:{onLine:true},
    NavigationLibrary:{hasToken:()=>signedIn,passkeyAvailable:async()=>true},
    gpsDialog:async dialog=>{dialogs.push(dialog);return {isDismissed:true};}
  };
  vm.runInNewContext(appSource.slice(start,end),ctx);
  await ctx.offerOnlineSignInOnStartup();
  ctx.location.origin="https://gps.themauris.org";
  ctx.navigator.onLine=false;
  await ctx.offerOnlineSignInOnStartup();
  ctx.navigator.onLine=true;
  signedIn=true;
  await ctx.offerOnlineSignInOnStartup();
  assert.equal(dialogs.length,0);
  signedIn=false;
  await ctx.offerOnlineSignInOnStartup();
  await ctx.offerOnlineSignInOnStartup();
  assert.equal(dialogs.length,1);
  assert.equal(dialogs[0].confirmButtonText,"Sign in with a passkey");
  assert.equal(dialogs[0].denyButtonText,"Use access token");
  assert.equal(dialogs[0].cancelButtonText,"Continue as guest");
});

test("North shortcut toggles once per tap pair or keyboard activation", () => {
  const {api, items} = harness();
  const listeners = new Map();
  let time = 0;
  api.bindNorthOrientationShortcut({addEventListener: (type, listener) => listeners.set(type, listener)},
    () => api.setMapOrientation(api.readMapOrientation() === "north" ? "track" : "north"), () => time);
  const click = listeners.get("click");
  click({detail: 1});
  assert.equal(items.has("mapOrientation"), false);
  time = 200;
  click({detail: 2});
  assert.equal(items.get("mapOrientation"), "track");
  let stopped = false;
  listeners.get("dblclick")({stopPropagation() { stopped = true; }});
  assert.equal(stopped, true);
  assert.equal(items.get("mapOrientation"), "track");
  click({detail: 0});
  assert.equal(items.get("mapOrientation"), "north");

  const touch = {identifier: 1, clientX: 10, clientY: 10};
  let prevented = 0;
  const tap = () => {
    listeners.get("touchstart")({touches: [touch], changedTouches: [touch]});
    listeners.get("touchend")({touches: [], changedTouches: [touch], preventDefault() { prevented++; }});
  };
  tap();
  assert.equal(items.get("mapOrientation"), "north");
  time += 200;
  tap();
  assert.equal(items.get("mapOrientation"), "track");
  assert.equal(prevented, 2);
});

test("Inspect average speed uses elapsed time and handles missing or stationary metrics", () => {
  const {api} = harness();
  const start = 1000;
  const points = [[0, 0, start], [0, .001, start + 30000], [0, 1, start + 120000]];
  const metrics = api.savedTrackMetrics(points);
  assert.equal(metrics.gaps, 1);
  assert.equal(api.formatTrackAverageSpeed(metrics), "2.1 mph");
  assert.equal(api.formatTrackAverageSpeed(api.savedTrackMetrics([[0, 0, start], [0, 0, start + 1000]])), "0.0 mph");
  assert.equal(api.formatTrackAverageSpeed(api.savedTrackMetrics(points.slice(0, 1))), "Unavailable");
  assert.equal(api.formatTrackAverageSpeed(null), "Unavailable");
});


// Selected-point conditions. Use the same browser entry point as the deployed map.
const pointAPI = require("../assets/js/online-waypoints.js");
const pointUI = require("../assets/js/conditions.js");
const samplePoint = {
  observed_wind:{station_name:"9415115 - Pittsburg", distance_nm:3.7, observed_at:"2026-12-22T13:48:00Z",
    age_minutes:5, speed_kt:4.3, gust_kt:5.8, from_deg:266},
  predicted_current:{station_name:"Antioch Point", distance_nm:0.6, predicted_at:"2026-12-22T13:54:00Z",
    speed_kt:0.48, phase:"ebb", mean_toward_deg:314, next_slack:"2026-12-22T16:09:00Z"}
};

test("conditions use local times, wind from and mean flow toward independent stations", () => {
  const [wind, current] = pointUI.readings(samplePoint, value => value.slice(11,16));
  assert.equal(wind.site, "Pittsburg · 3.7 nm");
  assert.equal(wind.value, "4.3 kt");
  assert.deepEqual(wind.details, ["From W 266°","Gust 5.8 kt"]);
  assert.equal(wind.when, "13:48 · 5 min ago");
  assert.equal(current.site, "Antioch Point · 0.6 nm");
  assert.equal(current.value, "Ebb · 0.48 kt");
  assert.deepEqual(current.details, ["Mean flow toward NW 314°"]);
  assert.equal(current.when, "13:54 · Next slack 16:09");
});

test("conditions preserve calm and north, omit absent bearings and handle partial or invalid results", () => {
  const data = structuredClone(samplePoint);
  Object.assign(data.observed_wind, {speed_kt:0, from_deg:0, gust_kt:0});
  Object.assign(data.predicted_current, {phase:"slack", speed_kt:0});
  const [wind, current] = pointUI.readings(data);
  assert.equal(wind.value, "0.0 kt");
  assert.deepEqual(wind.details, ["From N 0°","Gust 0.0 kt"]);
  assert.equal(current.value,"Slack · 0.00 kt");
  assert.deepEqual(current.details.filter(Boolean), []);
  data.observed_wind.age_minutes = 31;
  assert.equal(pointUI.readings(data)[0].value, undefined);
  data.observed_wind = null;
  data.predicted_current.phase = "flood";
  delete data.predicted_current.mean_toward_deg;
  assert.equal(pointUI.readings(data)[1].value,"Flood · 0.00 kt");
  assert.deepEqual(pointUI.readings(data)[1].details.filter(Boolean), []);
  assert.ok(pointUI.readings({predicted_current:{phase:"ebb", speed_kt:-1}}).every(r=>!r.value));
});

test("conditions use only the selected coordinates in a public bounded request", async () => {
  const signal = new AbortController().signal;
  let calls = 0;
  const fetcher = async (url, options) => {
    calls++;
    assert.equal(url,"https://weather.themauris.org/api/conditions?lat=38.017000&lon=-121.814000");
    assert.deepEqual(options,{method:"GET",credentials:"omit",redirect:"error",referrerPolicy:"no-referrer",signal});
    return Response.json(samplePoint);
  };
  assert.deepEqual(await pointAPI.conditions(fetcher,38.017,-121.814,signal),samplePoint);
  assert.equal(calls,1);
  for (const [status,code] of [[429,"limited"],[503,"unavailable"],[200,"invalid"]]) {
    await assert.rejects(pointAPI.conditions(async()=>new Response("bad",{status}),0,0,signal),{code});
  }
});

function pointHarness() {
  const timers = new Map(), events = {}, calls = [], popups = [];
  const host = {
    navigator:{onLine:true}, fetch(){},
    setTimeout(fn, delay){timers.set(fn,delay);return fn;},
    clearTimeout(fn){timers.delete(fn);},
    addEventListener(name,fn){events[name]=fn;}
  };
  const rect = (width,height,left=0,top=0) => ({width,height,left,top,right:left+width,bottom:top+height});
  const element = () => ({
    children:[],style:{},setAttribute(){},append(...nodes){this.children.push(...nodes);},
    replaceChildren(...nodes){this.children=nodes;},
    remove(){this.removed=true;},
    getBoundingClientRect(){
      return this.className==="conditions-popup" ? rect(292, this.children[2].children[0].children.length>1?248:80) :
        rect(304, 470, 8, 52);
    }
  });
  host.append = frame => popups.push(frame);
  host.getBoundingClientRect = () => rect(320,568);
  host.removeEventListener = name => delete events[name];
  const L = {GridLayer:class {}, DomEvent:{disableClickPropagation(){},disableScrollPropagation(){}}};
  const map = {
    on(names,fn){for(const name of names.split(" ")) events[name]=fn;},
    off(names){for(const name of names.split(" ")) delete events[name];},
    closePopup(){},
    getContainer(){return host;},
    latLngToContainerPoint(point){host.anchor=point;return host.pixel || {x:311,y:155};},
    wrapLatLng(p){return {lat:p.lat,lng:p.lng-360};}
  };
  const GpsOnlineWaypoints = {
    conditions(fetcher,lat,lon,signal){
      return new Promise((resolve,reject)=>calls.push({lat,lon,signal,resolve,reject}));
    }
  };
  const ctx = {map,L,GpsOnlineWaypoints,window:host,pocketActive:false,Swal:{isVisible:()=>false},
    AbortController,document:{createElement:element,querySelector:()=>null}};
  vm.runInNewContext(fs.readFileSync("assets/js/conditions.js","utf8"),ctx);
  const click = (detail=1, hit=false, lat=38) => events.click({
    latlng:{lat,lng:238},originalEvent:{button:0,detail,target:{closest:()=>hit}}
  });
  function tick(delay=350) {
    for(const [fn,ms] of [...timers]) if(ms===delay){timers.delete(fn);fn();}
  }
  const text = () => JSON.stringify(popups.at(-1).children);
  return {click,events,host,calls,popups,tick,text,ctx};
}

test("only short blank map taps query, preserving double zoom, dragging, markers and holds", () => {
  const h = pointHarness();
  for (const name of ["dragstart","dblclick","zoomstart","contextmenu","pointerdown","baselayerchange"]) {
    h.click(); h.events[name](); h.tick();
  }
  h.click(2); h.tick();
  h.click(1,true); h.tick();
  h.ctx.pocketActive=true; h.click(); h.tick();
  assert.equal(h.calls.length,0);
  h.ctx.pocketActive=false;
  h.click(); h.tick();
  assert.equal(h.calls.length,1);
  assert.equal(h.calls[0].lon,-122);
  assert.equal(h.host.anchor.lng,238);
});

test("reselection, close, layer removal and timeout discard stale results", async () => {
  const h=pointHarness();
  h.click(); h.tick(); h.click(1,false,39); h.tick();
  assert.equal(h.calls.length,2);
  assert.equal(h.calls[0].signal.aborted,true);
  h.calls[0].resolve(samplePoint);
  await new Promise(setImmediate);
  assert.match(h.text(),/Checking nearby/);
  h.calls[1].resolve({observed_wind:samplePoint.observed_wind,predicted_current:null});
  await new Promise(setImmediate);
  assert.match(h.text(),/Pittsburg/);
  assert.match(h.text(),/Unavailable/);
  h.click(); h.tick(); h.popups.at(-1).children[1].children[1].onclick();
  assert.ok(h.calls[2].signal.aborted);
  h.click(); h.tick(); h.events.layerremove({layer:new h.ctx.L.GridLayer()});
  assert.ok(h.calls[3].signal.aborted);
  h.click(); h.tick(); h.tick(12000);
  assert.match(h.text(),/timed out/);
  assert.ok(h.calls[4].signal.aborted);
  h.calls[4].resolve(samplePoint);
  await new Promise(setImmediate);
  assert.match(h.text(),/timed out/);
});

test("conditions stay offline without fetching and recover on a new selection", async () => {
  const h=pointHarness();
  h.host.navigator.onLine=false; h.click(); h.tick();
  assert.match(h.text(),/Connect to the internet/);
  assert.equal(h.calls.length,0);
  h.host.navigator.onLine=true; h.click(); h.tick();
  h.calls[0].reject({code:"limited"});
  await new Promise(setImmediate);
  assert.match(h.text(),/Service busy/);
  assert.equal(h.calls.length,1);
});

test("conditions stay inside small safe areas at edges in portrait and landscape", () => {
  for (const [w,h] of [[320,480],[320,568],[375,667],[375,530],[390,664],[568,320],[667,310],[812,375]]) {
    const width=w-16-(w>h?88:0), height=h-16-(h>w?78:21);
    for (const cardHeight of [80,248,320,520]) {
      const cw=Math.min(width,292), ch=Math.min(height,cardHeight);
      for (const x of [-8,0,10,width/2,width-1,width+8]) {
        for (const y of [-44,0,10,height/2,height-1,height+34]) {
          const {left,top}=pointUI.placement(x,y,width,height,cw,ch);
          assert.ok(left>=0 && top>=0 && left+cw<=width && top+ch<=height);
        }
      }
    }
  }
});

test("conditions reflow after loading and on rotation and keep close outside the scroller", async () => {
  const h=pointHarness();
  h.click(); h.tick();
  const frame=h.popups[0], panel=frame.children[1];
  const [title,close,body]=panel.children;
  assert.equal(title.textContent,"Wind & Current");
  assert.equal(body.className,"conditions-readings");
  assert.equal(panel.style.top,"11px");
  h.calls[0].resolve(samplePoint);
  await new Promise(setImmediate);
  assert.equal(panel.style.top,"115px");
  assert.equal(panel.style.left,"12px");
  h.host.pixel={x:15,y:510};
  h.events.rotate();
  assert.equal(panel.style.left,"0px");
  assert.equal(panel.style.top,"198px");
  assert.equal(h.calls.length,1);
  close.onclick();
  assert.equal(frame.removed,true);
  assert.equal(h.events.rotate,undefined);
  assert.equal(h.events.keydown,undefined);
  const style=fs.readFileSync("assets/css/app.css","utf8");
  assert.match(style,/\.conditions-readings\s*\{[^}]*overflow:auto/);
  assert.match(style,/\.conditions-popup\s*\{[^}]*max-height:100%/);
});
