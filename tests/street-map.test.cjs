const {test} = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const read = name => fs.readFileSync(path.join(__dirname, "..", name), "utf8");
const source = read("assets/js/street-map.js");
const app = read("assets/js/app.js");

function harness() {
  const timers = new Map(), handlers = new Map(), network = {onLine:true};
  const browserEvents = {};
  let next = 0, active = false, redraws = 0;
  class TileLayer {
    constructor(url, options) { this.url = url; this.options = options; }
    on(names, fn) { for (const n of names.split(" ")) { if (!handlers.has(n)) handlers.set(n, []); handlers.get(n).push(fn); } }
    fire(name, event = {}) { for (const fn of handlers.get(name) || []) fn(event); }
    createTile(coords, done) { return {coords, complete: done, src: "street-image"}; }
    redraw() { redraws++; }
    static extend(methods) { class Layer extends TileLayer {} Object.assign(Layer.prototype, methods); return Layer; }
  }
  const context = {setTimeout,clearTimeout};
  vm.runInNewContext(source, context);
  const api = context.GpsStreetMap;
  const map = {hasLayer: layer => active && layer === controller.layer};
  const controller = api.create({
    L:{TileLayer,Util:{emptyImageUrl:"empty"}},map,network,
    events:{addEventListener(name,fn){browserEvents[name]=fn;}},
    changed(){},schedule(fn,ms){assert.equal(ms,12000); timers.set(++next,fn); return next;},
    cancel(id){timers.delete(id);}
  });
  const {layer} = controller;
  function addTile() {
    let calls = 0;
    const tile = layer.createTile({z:10,x:1,y:2}, (error, element) => {
      calls++;
      layer.fire(error ? "tileerror" : "tileload", {tile:element,error});
    });
    layer.fire("tileloadstart",{tile});
    return {tile,calls:()=>calls};
  }
  return {api, controller, layer, timers, network, addTile,
    select(){active=true;layer.fire("add");},
    deselect(){active=false;layer.fire("remove");},
    event(name){browserEvents[name]();},redraws:()=>redraws};
}
test("fixed public XYZ URL and provider options; no inactive requests", () => {
  const h=harness(), {api,layer}=h;
  assert.equal(layer.url,"https://weather.themauris.org/api/maps/street/{z}/{x}/{y}.png");
  assert.equal(layer.options.minZoom,0);
  assert.equal(layer.options.maxZoom,19);
  assert.equal(layer.options.maxNativeZoom,19);
  assert.equal(layer.options.tileSize,256);
  assert.equal(layer.options.detectRetina,false);
  assert.equal(layer.options.crossOrigin,undefined);
  assert.match(api.ATTRIBUTION,/© .*openstreetmap\.org\/copyright.*OpenStreetMap contributors/);
  assert.equal(h.controller.active(),false);
  assert.equal(h.timers.size,0);
  assert.equal(h.controller.retry(),false);
  h.event("online");
  assert.equal(h.redraws(),0);
});
test("success, error, timeout, late events and recovery", () => {
  const h=harness(); h.select();
  const first=h.addTile();
  assert.match(h.controller.status(),/Loading/);
  first.tile.complete(null,first.tile);
  assert.equal(first.calls(),1);
  assert.equal(h.timers.size,0);
  assert.match(h.controller.status(),/loaded/);
  const second=h.addTile();
  second.tile.complete(Error("image failed"),second.tile);
  assert.match(h.controller.status(),/Some street tiles unavailable/);
  const third=h.addTile();
  [...h.timers.values()][0]();
  assert.equal(third.tile.src,"empty");
  assert.equal(third.calls(),1);
  assert.match(h.controller.status(),/timeout/);
  third.tile.complete(null,third.tile);
  assert.equal(third.calls(),1);
  for (const entry of [first,second,third]) h.layer.fire("tileunload",{tile:entry.tile});
  const retry=h.addTile(); retry.tile.complete(null,retry.tile);
  assert.match(h.controller.status(),/loaded/);
});
test("connectivity recovery redraws only active source; abort and removal cancel timers", () => {
  const h=harness(); h.select(); const tile=h.addTile();
  h.network.onLine=false; h.event("offline");
  assert.match(h.controller.status(),/Offline/);
  assert.equal(h.controller.retry(),false);
  h.network.onLine=true; h.event("online");
  assert.equal(h.redraws(),1);
  h.layer.fire("tileabort",{tile:tile.tile});
  assert.equal(h.timers.size,0);
  tile.tile.complete(null,tile.tile);
  assert.equal(tile.calls(),0);
  const next=h.addTile();
  h.deselect();
  assert.equal(h.timers.size,0);
  next.tile.complete(null,next.tile);
  assert.equal(next.calls(),0);
  h.event("online");
  assert.equal(h.redraws(),1);
  assert.equal(h.controller.status(),"");
});
test("switching removes only basemap grids and preserves records, GPS and overlays", () => {
  class GridLayer {}
  const noaa=Object.assign(new GridLayer(),{options:{key:"noaa",bounds:[[37,-122],[39,-120]],chartMinZoom:14}});
  const street=Object.assign(new GridLayer(),{options:{key:"street-map-online",onlineStreetMap:true,maxZoom:19}});
  const overlay={},track={},gps={},active=new Set([noaa,overlay,track,gps]),removed=[],added=[];
  const store=new Map([["noaa",{name:"NOAA"}]]);
  let zoom=10,created=0;
  const map={hasLayer:l=>active.has(l),eachLayer:fn=>[...active].forEach(fn),
    removeLayer(l){removed.push(l);active.delete(l);},addLayer(l){added.push(l);active.add(l);},
    fire(){},getZoom:()=>zoom,setZoom:z=>{zoom=z;}};
  const controller={layer:street,active:()=>active.has(street)};
  const context={GpsStreetMap:{KEY:"street-map-online",create(){created++;return controller;}},
    L:{GridLayer},map,savedMapDetails:store,layers:{noaa},streetMap:null,
    navigator:{onLine:true},window:{},renderMapSourceStatus(){},chartZoomFloor:()=>14};
  vm.runInNewContext(app.slice(app.indexOf("function switchBaseLayer(name)"),app.indexOf("function loadSavedMaps()"))+";globalThis.select=switchBaseLayer;",context);
  assert.equal(context.select("invalid"),false);
  assert.equal(created,0);
  assert.equal(context.select("street-map-online"),true);
  assert.equal(created,1);
  assert.deepEqual(removed,[noaa]);
  assert.deepEqual(added,[street]);
  assert.equal(context.select("noaa"),true);
  assert.equal(zoom,14);
  assert.deepEqual(removed,[noaa,street]);
  assert.deepEqual([...active],[overlay,track,gps,noaa]);
  assert.equal(context.select("street-map-online"),true);
  assert.equal(created,1);
  assert.equal(store.size,1);
  assert.equal(store.get("noaa").name,"NOAA");
});
test("street zoom ceiling independent of chart and global ceiling", () => {
  const street={options:{onlineStreetMap:true,maxZoom:19}},chart={options:{bounds:[[37,-122],[39,-120]],chartMinZoom:14}};
  let active=street,max=22;
  const context={layers:{street,chart},map:{hasLayer:l=>l===active,getCenter:()=>({lat:38}),getMaxZoom:()=>max,setMaxZoom:z=>{max=z;}}};
  vm.runInNewContext(app.slice(app.indexOf("const CHART_MIN_SCALE_FEET = 300;"),app.indexOf("// Two independent, touch-sized"))+";globalThis.sync=syncChartZoomLimits;",context);
  context.sync();assert.equal(max,19);
  active=chart;context.sync();assert.equal(max,17);
  active=null;context.sync();assert.equal(max,22);
});
test("street is opt-in, removal stays archive-only and service worker does not cache tiles", () => {
  assert.match(app,/streetOption\.value = GpsStreetMap\.KEY/);
  assert.match(app,/mapAction\.disabled = !savedMapDetails\.has\(mapSelect\.value\)/);
  assert.match(app,/if \(action === "delete" && details\) removeLayer/);
  assert.match(app,/if \(selected === GpsStreetMap\.KEY\)/);
  assert.match(app,/attributionCtrl: L\.control\.attribution/);
  assert.match(app,/map-source-badge/);
  const index=read("index.html"),sw=read("service-worker.js");
  assert.ok(index.indexOf('assets/js/street-map.js')<index.indexOf('assets/js/app.js'));
  assert.match(sw,/url: 'assets\/js\/street-map\.js'/);
  assert.doesNotMatch(sw,/api\/maps\/street|registerRoute|runtimeCaching/);
  assert.doesNotMatch(source,/localStorage|indexedDB|localforage|fetch\(|credentials:|crossOrigin:|cache:|prefetch\(/);
});
