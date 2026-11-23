'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const appSource = fs.readFileSync(path.join(__dirname, '../assets/js/app.js'), 'utf8');

// Exercise the actual view-state functions and listener in app.js with a
// minimal Leaflet/storage harness; no browser, npm packages or map data needed.
function harness(raw) {
  const events = new Map();
  const items = new Map();
  if (raw !== undefined) items.set('savedMapView', raw);
  const localStorage = {
    getItem(key) { return items.has(key) ? items.get(key) : null; },
    setItem(key, value) { items.set(key, String(value)); }
  };
  const map = {
    center: {lat: 38.02, lng: -121.9},
    zoom: 4,
    on(name, listener) { events.set(name, listener); },
    getCenter() { return this.center; },
    getZoom() { return this.zoom; },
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
    localStorage
  };
  vm.runInNewContext(appSource.slice(0, boundary) +
    '\n;globalThis.testApi = {readSavedMapView, restoreSavedMapView};', context);
  return {map, items, events, api: context.testApi};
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
  assert.match(urlHandler, /switchBaseLayer\(localStorage\.getItem\("map"\)\);[\s\S]*restoreSavedMapView\(\)/);
  assert.match(urlHandler, /if \(urlParams\.has\("map"\)\)\s*\{[\s\S]*mapViewReady = true/);
});
