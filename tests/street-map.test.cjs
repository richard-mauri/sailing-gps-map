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
  assert.equal(h.controller.hasFailures(),false);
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
  assert.equal(h.controller.hasFailures(),false);
  const second=h.addTile();
  second.tile.complete(Error("image failed"),second.tile);
  assert.match(h.controller.status(),/Some street tiles unavailable/);
  assert.equal(h.controller.hasFailures(),true);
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
  assert.equal(h.controller.hasFailures(),false);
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
test("first-use map chooser accurately represents no selection and activates street without archives", () => {
  const handlers={}, clicks={}, choices=[], removed=[];
  const streetKey="street-map-online", noaa={}, active=new Set(), layers={noaa};
  const mapSelect={value:"",replaceChildren(){choices.length=0;this.value="";},
    appendChild(option){choices.push(option); if(choices.length===1)this.value=option.value;},
    addEventListener(n,fn){handlers[n]=fn;}};
  const action={disabled:false,addEventListener(n,fn){clicks[n]=fn;}};
  const ctx={document:{createElement(){return {disabled:false};}},
    GpsStreetMap:{KEY:streetKey},streetMap:null,savedMapDetails:new Map(),layers,
    map:{hasLayer:l=>active.has(l)},renderMapSourceStatus(){},
    switchBaseLayer(key){active.clear();if(key===streetKey){ctx.streetMap={active:()=>true};return true;}
      ctx.streetMap={active:()=>false};if(!layers[key])return false;active.add(layers[key]);return true;},
    removeLayer(...args){removed.push(args);}};
  vm.runInNewContext(app.slice(app.indexOf("function refreshInfoMapChoices("),app.indexOf("function showInfo("))+";globalThis.bind=bindInfoMapChoices;",ctx);
  const refresh=ctx.bind(mapSelect,action);
  assert.equal(mapSelect.value,"");
  assert.equal(choices[0].disabled,false);
  assert.equal(action.disabled,true);
  assert.equal(ctx.streetMap,null);
  mapSelect.value=streetKey;handlers.change();
  assert.equal(mapSelect.value,streetKey);
  assert.equal(action.disabled,true);
  clicks.click();assert.equal(removed.length,0);
  mapSelect.value="";handlers.change();assert.equal(mapSelect.value,streetKey);
  ctx.savedMapDetails.set("noaa",{name:"NOAA",size:123});
  refresh();
  mapSelect.value="noaa";handlers.change();
  assert.equal(mapSelect.value,"noaa");
  assert.equal(action.disabled,false);
  clicks.click();assert.deepEqual(removed,[["noaa","NOAA",123]]);
  active.clear();refresh();
  assert.equal(mapSelect.value,"");
  assert.equal(action.disabled,true);
  clicks.click();assert.equal(removed.length,1);
});

test("Retry street tiles is available only for an active failed street layer", () => {
  const retry={hidden:false,disabled:false},info={textContent:""};
  let active=true,failed=false;
  const ctx={streetMap:{active:()=>active,hasFailures:()=>failed,status:()=>failed?"Some street tiles unavailable":"Street tiles loaded"},
    savedMapDetails:new Map(),layers:{},map:{hasLayer:()=>false},
    navigator:{onLine:true},document:{getElementById:id=>id==="info-street-retry"?retry:info}};
  vm.runInNewContext(app.slice(app.indexOf("function renderMapSourceStatus()"),app.indexOf("function switchBaseLayer(name)"))+";globalThis.render=renderMapSourceStatus;",ctx);
  ctx.render();assert.equal(retry.hidden,true);
  failed=true;ctx.render();assert.match(info.textContent,/Some street tiles unavailable/);assert.equal(retry.hidden,false);assert.equal(retry.disabled,false);
  ctx.navigator.onLine=false;ctx.render();assert.equal(retry.disabled,true);
  active=false;ctx.render();assert.equal(retry.hidden,true);
});

test("street is opt-in, removal stays archive-only and service worker does not cache tiles", () => {
  assert.match(app,/streetOption\.value = GpsStreetMap\.KEY/);
  assert.match(app,/mapAction\.disabled = !activeKey \|\| activeKey === GpsStreetMap\.KEY \|\| !savedMapDetails\.has\(activeKey\)/);
  assert.match(app,/if \(key !== GpsStreetMap\.KEY && details && layers\[key\] && map\.hasLayer\(layers\[key\]\)\)/);
  assert.match(app,/<button type="button" id="info-map-action" disabled>Remove<\/button>/);
  assert.doesNotMatch(app,/Loaded map actions|Remove selected map|Internet required for download only/);
  assert.match(app,/if \(selected === GpsStreetMap\.KEY\)/);
  assert.match(app,/attributionCtrl: L\.control\.attribution/);
  assert.doesNotMatch(app,/map-source-badge|mapSourceBadge/);
  const index=read("index.html"),sw=read("service-worker.js");
  assert.ok(index.indexOf('assets/js/street-map.js')<index.indexOf('assets/js/app.js'));
  assert.match(sw,/url: 'assets\/js\/street-map\.js'/);
  assert.doesNotMatch(sw,/api\/maps\/street|registerRoute|runtimeCaching/);
  assert.doesNotMatch(source,/localStorage|indexedDB|localforage|fetch\(|credentials:|crossOrigin:|cache:|prefetch\(/);
});

const directions = require("../assets/js/street-directions.js");
const start = {lat: 38, lon: -121.8};
const pin = {lat: 38.01, lon: -121.81};
const entry = {lat: 38.011, lon: -121.812};
const trip = {optimization: "fastest", path: [start, entry], meters: 2100,
  seconds: 240, traffic: "historical"};

test("single submitted search, optional soft bias, no GPS or implicit routing", async () => {
  const calls = [];
  const client = directions.create({search(request) {
    calls.push(request);
    return [{name: request.query, address: " Test ", position: pin, raw: "discard"}];
  }});
  for (const query of ["100 Example St, Antioch, CA", "Antioch Marina", "Costco",
    "boat ramp", "Portland, Oregon"]) {
    const [match] = await client.search(" " + query + " ", {...start, token: "private"});
    assert.deepEqual(match, {name: query, address: "Test", position: pin, accessPoint: null});
    const {signal, ...params} = calls.at(-1);
    assert.deepEqual(params, {query, bias: start, limit: 10});
  }
  await client.search("Costco");
  assert.equal(calls.at(-1).bias, null);
  await assert.rejects(client.search(" "), /invalid-query/);
  assert.equal(calls.length, 6);
});

test("fastest car request prefers access point, strips unrelated fields and reports ETA", async () => {
  for (const traffic of ["live", "historical", "unavailable"]) {
    let sent;
    const client = directions.create({route(request) {
      sent = request;
      return {...trip, traffic};
    }});
    const result = await client.fastestRoute({...start, notes: "private"},
      {position: pin, accessPoint: entry, name: "private"});
    const {signal, departureMs, ...params} = sent;
    assert.deepEqual(params, {origin: start, destination: entry, mode: "car",
      optimization: "fastest", traffic: "live"});
    assert.deepEqual(result, {path: [start, entry], meters: 2100, seconds: 240,
      arrivalMs: departureMs + 240000, traffic});
  }
});

test("reject missing GPS, malformed results, wrong optimization and unknown traffic", async () => {
  let response = null;
  const client = directions.create({route({destination}) {
    assert.deepEqual(destination, pin);
    return response;
  }, search: () => response});
  const request = () => client.fastestRoute(start, {position: pin});
  await assert.rejects(client.fastestRoute(null, {position: pin}), /gps-unavailable/);
  await assert.rejects(request(), /no-route/);
  for (const optimization of ["balanced", "shortest", undefined]) {
    response = {...trip, optimization};
    await assert.rejects(request(), /unsupported-optimization/);
  }
  for (const bad of [{path: [pin]}, {path: [pin, {lat: 91, lon: 1}]},
    {meters: -1}, {seconds: Infinity}, {traffic: undefined}]) {
    response = {...trip, ...bad};
    await assert.rejects(request(), /invalid-response/);
  }
  response = [{name: "a", position: {lat: 1, lon: NaN}}];
  await assert.rejects(client.search("a"), /invalid-response/);
  response = [];
  assert.deepEqual(await client.search("none"), []);
});

test("late results and failures cannot replace a new intent, even if abort is ignored", async () => {
  let finish, fail, routeSignal;
  const client = directions.create({
    route({signal}) {
      routeSignal = signal;
      return new Promise(resolve => { finish = resolve; });
    },
    search: () => new Promise((resolve, reject) => { fail = reject; })
  });
  const first = client.fastestRoute(start, {position: pin});
  const second = client.search("replacement");
  assert.ok(routeSignal.aborted);
  finish(trip);
  await assert.rejects(first, {name: "AbortError"});
  client.cancel();
  fail(new Error("offline"));
  await assert.rejects(second, {name: "AbortError"});
});

test("network and rate-limit errors do not trigger automatic retries", async () => {
  for (const message of ["offline", "rate-limited"]) {
    let count = 0;
    const client = directions.create({search() { count++; throw new Error(message); }});
    await assert.rejects(client.search("marina"), {message});
    assert.equal(count, 1);
  }
});

const stadia = require("../assets/js/stadia.js");
const probeServer = require("../tools/street-probe/serve.cjs");

test("Stadia probe sends only the query, bias and explicit fastest car request", async t => {
  const calls = [];
  t.mock.method(globalThis, "fetch", async (url, init) => {
    calls.push({url, init});
    return Response.json(init.method === "POST" ? {trip: {
      status: 0, units: "kilometers", summary: {length: 1.25, time: 75},
      legs: [{shape: "_p~iF~ps|U_ulLnnqC_mqNvxq" + String.fromCharCode(96) + "@"}]
    }} : {features: [{geometry: {type: "Point", coordinates: [pin.lon, pin.lat]},
      properties: {name: "Test", label: "Test, CA"}}]});
  });
  const client = directions.create(stadia);
  const [place] = await client.search("A & B", start);
  assert.deepEqual(place.position, pin);
  assert.equal(place.address, "Test, CA");
  assert.equal(calls.length, 1);
  const url = new URL(calls[0].url);
  assert.equal(url.origin + url.pathname, "https://api.stadiamaps.com/geocoding/v1/search");
  assert.deepEqual(Object.fromEntries(url.searchParams), {text: "A & B", size: "10",
    "focus.point.lat": "38", "focus.point.lon": "-121.8"});
  const result = await client.fastestRoute(start, place);
  assert.equal(calls[1].url, "https://api.stadiamaps.com/route/v1");
  const body = JSON.parse(calls[1].init.body);
  assert.deepEqual(body.locations, [start, pin]);
  assert.equal(body.costing, "auto");
  assert.equal(body.costing_options.auto.use_distance, 0);
  assert.equal(body.date_time.type, 0);
  assert.equal(body.shape_format, "polyline6");
  assert.equal(result.meters, 1250);
  assert.equal(result.seconds, 75);
  assert.equal(result.traffic, "unavailable");
  assert.deepEqual(result.path, [{lat: 3.85, lon: -12.02}, {lat: 4.07, lon: -12.095},
    {lat: 4.3252, lon: -12.6453}]);
  for (const {init} of calls) {
    assert.equal(init.credentials, "omit");
    assert.equal(init.redirect, "error");
    assert.equal(init.cache, "no-store");
    assert.equal(init.referrerPolicy, "strict-origin");
  }
});

test("Stadia probe rejects HTTP errors, excess data and broken geometry", async t => {
  let reply;
  t.mock.method(globalThis, "fetch", async () => reply);
  const client = directions.create(stadia);
  for (const status of [401, 403, 429]) {
    reply = new Response(null, {status});
    await assert.rejects(client.search("test"), {message: status === 429 ? "rate-limited" : "HTTP " + status});
  }
  reply = Response.json({features: [], junk: "x".repeat(524288)});
  await assert.rejects(client.search("test"), /response-too-large/);
  for (const shape of ["?", "??__", "________", "!!!!"]) {
    reply = Response.json({trip: {status: 0, units: "kilometers",
      summary: {length: 1, time: 1}, legs: [{shape}]}});
    await assert.rejects(client.fastestRoute(start, {position: pin}), /invalid-response/);
  }
});

test("probe server stays separate from the app and precache", async t => {
  const server = probeServer();
  await new Promise((resolve, reject) => server.once("error", reject).listen(0, "127.0.0.1", resolve));
  t.after(() => server.close());
  const base = "http://127.0.0.1:" + server.address().port;
  for (const file of ["/", "/probe.js", "/street-directions.js", "/stadia.js", "/waypoints.js", "/online-waypoints.js", "/hybrid.js"]) {
    const response = await fetch(base + file);
    assert.equal(response.status, 200);
    assert.equal(response.headers.get("cache-control"), "no-store");
    const content = await response.text();
    if (file.endsWith(".js")) new vm.Script(content);
    else assert.match(content, /<fieldset disabled>/);
  }
  assert.equal((await fetch(base + "/assets/js/app.js")).status, 404);
  assert.equal((await fetch(base, {method: "POST"})).status, 404);
  assert.doesNotMatch(read("index.html") + read("service-worker.js"), /street-probe|probe\.js|serve\.cjs/);
});

test("loopback allows only fixed public POI reads without forwarding browser headers", async t => {
  const calls = [];
  const server = probeServer(async (url, options) => {
    calls.push({url, options});
    return Response.json({example: true});
  });
  await new Promise((resolve, reject) => server.once("error", reject).listen(0, "127.0.0.1", resolve));
  t.after(() => server.close());
  const base = "http://127.0.0.1:" + server.address().port + "/api/poi/";
  const headers = {"X-Street-Probe": "1", Authorization: "fixture"};
  const hybrid = require("../assets/js/street-search.js");
  const query = "bbox?" + hybrid.area({lat: 37.993, lon: -121.81}, "boat_ramp").query;
  for (const path of ["status?extra", "bbox?url=other", query + "&limit=1", "../private"]) {
    assert.equal((await fetch(base + path, {headers})).status, 404);
  }
  assert.equal((await fetch(base + "status")).status, 404);
  assert.equal((await fetch(base + "status", {headers: {...headers, Origin: "https://example.org"}})).status, 404);
  assert.equal(calls.length, 0);
  assert.deepEqual(await (await fetch(base + query, {headers})).json(), {example: true});
  assert.equal(calls[0].url, "https://weather.themauris.org/api/poi/" + query);
  assert.equal(calls[0].options.headers, undefined);
  assert.equal(calls[0].options.credentials, "omit");
  assert.equal(calls[0].options.redirect, "error");
});

function searchPage(search,route) {
  function element() {
    const parts = new Map();
    return {offsetLeft:100,offsetTop:40,offsetHeight:140,offsetWidth:340,value:"", children:[], setAttribute(){}, focus(){}, blur(){},
      showModal(){this.open=true;}, close(){this.open=false;},
      append(...items){this.children.push(...items);},
      insertBefore(item){this.append(item);}, replaceChildren(){this.children=[];},
      querySelector(key){if (!parts.has(key)) parts.set(key,element()); return parts.get(key);}};
  }
  const body=element(), panel=element(), container=element(), pins=new Set(), credits=new Set();
  let active=false;
  const map={getContainer:()=>container, on(name,fn){if(name.includes("layeradd")) this.sync=fn; else this[name]=fn;},
    getSize:()=>({x:900,y:700}),
    fitBounds(bounds,options){assert.equal(this.streetInspection,true);this.fit={bounds,options};},
    getCenter:()=>({wrap:()=>({lat:38,lng:-121})}), getZoom:()=>12,
    setView(point,zoom,options){assert.equal(this.streetInspection,true);
      assert.equal(options.animate,false); this.view=[...point,zoom];}};
  const context={document:{body,createElement:element,getElementById:()=>panel},
    L:{DomEvent:{disableClickPropagation(){},disableScrollPropagation(){}},divIcon:x=>x,
      polyline:(path,options)=>({addTo(){map.line={path,options};return this;},remove(){map.line=null;},
        getBounds(){return {ends:[],extend(point){this.ends.push(point);return this;}};}}),
      marker:point=>({getLatLng:()=>point,on(){},addTo(){pins.add(this);return this;},remove(){pins.delete(this);}})},
    navigator:{onLine:true},map,streetMap:{active:()=>active},
    gpsLastFix:null,gpsLastFixAt:0,gpsLocateActive:false,GPS_FIX_STALE_MS:60000,
    controls:{gpsPanelCtrl:{getContainer:()=>element()},attributionCtrl:{addAttribution:x=>credits.add(x),removeAttribution:x=>credits.delete(x)}},
    gpsFollowSuspended:false,gpsRecenterOnNextFix:true,updateGpsBullseye(){},
    GpsOnlineWaypoints:require("../assets/js/online-waypoints.js"),
    StreetDirections:require("../assets/js/street-directions.js"),
    StreetSearch:require("../assets/js/street-search.js"),StadiaMaps:{search,route}};
  vm.runInNewContext(app.slice(app.indexOf("function suspendGpsFollow()"),app.indexOf('map.on("dragstart", suspendGpsFollow)')),context);
  vm.runInNewContext(read("assets/js/street-search-ui.js"),context);
  const [dialog]=body.children, [card]=container.children, [launch]=panel.children;
  const form=dialog.querySelector("form"), input=form.querySelector("input");
  const results=dialog.querySelector(".street-results");
  assert.equal(launch.hidden,true);
  active=true; map.sync(); assert.equal(launch.hidden,false); launch.onclick();
  return {dialog,card,pins,credits,map,context,results,input,launch,
    leave(){active=false; map.sync();}, type(text){input.value=text; input.oninput();},
    submit:()=>form.onsubmit({preventDefault(){}}),status:()=>dialog.querySelector("[role=status]").textContent};
}

test("Street Map search submits explicitly, renders text and owns one temporary pin",async()=>{
  const requests=[];
  const page=searchPage(async request=>{
    requests.push(request);
    return [{name:"<img>",address:"Antioch",position:{lat:38,lon:-122}}];
  });
  page.type(" Costco ");
  assert.equal(requests.length,0);
  await page.submit();
  assert.equal(requests[0].query,"Costco");
  assert.deepEqual(requests[0].bias,{lat:38,lon:-121});
  assert.match(page.status(),/map center/);
  const [row]=page.results.children;
  assert.equal(row.children[0].textContent,"<img>");
  assert.equal(page.pins.size,0);
  row.onclick();
  assert.deepEqual(page.map.view,[38,-122,16]);
  assert.equal(page.map.streetInspection,false);
  assert.equal(page.context.gpsFollowSuspended,true);
  assert.equal(page.context.gpsRecenterOnNextFix,false);
  assert.match(page.card.innerHTML,/street-route">Fastest Route/);
  page.card.querySelector(".street-change").onclick();
  page.type("Antioch Marina"); await page.submit(); page.results.children[0].onclick();
  assert.equal(page.pins.size,1); assert.equal(page.credits.size,1);
  page.leave();
  assert.equal(page.pins.size+page.credits.size,0);
  assert.ok(page.card.hidden && page.launch.hidden);
});

test("Edits and Escape invalidate pending responses and offline search sends nothing",async()=>{
  let complete,signal,count=0;
  const page=searchPage(request=>new Promise(resolve=>{count++; signal=request.signal; complete=resolve;}));
  page.type("Antioch"); const first=page.submit();
  page.type("Costco"); assert.ok(signal.aborted);
  complete([]); await first;
  assert.doesNotMatch(page.status(),/No matches/);
  const second=page.submit(); page.dialog.oncancel({preventDefault(){}});
  assert.ok(signal.aborted); complete([]); await second;
  assert.equal(page.dialog.open,false);
  page.launch.onclick(); page.context.navigator.onLine=false;
  page.type("Marina"); await page.submit();
  assert.match(page.status(),/Offline/); assert.equal(count,2);
});

test("Search dependencies load in order and ship in the offline shell",()=>{
  let previous=0;
  for(const asset of ["online-waypoints","street-directions","stadia","street-search","street-search-ui"]){
    const file="assets/js/"+asset+".js";
    const position=read("index.html").indexOf(file);
    assert.ok(position>previous); previous=position;
    assert.ok(read("service-worker.js").includes(file));
  }
  assert.match(app,/!mapViewReady \|\| map\.streetInspection/);
  assert.match(read("assets/js/online-waypoints-ui.js"),/if\(!map\.streetInspection\)controller\.moving/);
});

async function routePage(route) {
  const page=searchPage(async()=>[{name:"Launch",address:"CA",position:pin}],route);
  page.type("Launch"); await page.submit(); page.results.children[0].onclick();
  page.button=page.card.querySelector(".street-route");
  page.summary=page.card.querySelector(".street-summary");
  page.live=()=>Object.assign(page.context,{gpsLocateActive:true,gpsLastFixAt:Date.now(),
    gpsLastFix:{latlng:{lat:start.lat,lng:start.lon},timestamp:Date.now()}});
  return page;
}

function drive() {
  return {path:[start,pin],meters:4265,seconds:476,optimization:"fastest",traffic:"unavailable"};
}

test("Routing needs explicit action, active fresh GPS and connectivity",async()=>{
  const calls=[];
  const p=await routePage(async request=>{calls.push(request);return drive();});
  await p.button.onclick(); assert.match(p.summary.textContent,/bullseye/);
  p.live(); p.map.locationerror(); await p.button.onclick();
  assert.match(p.summary.textContent,/bullseye/); p.map.locationfound();
  p.live(); p.context.gpsLastFix.timestamp-=61000;
  await p.button.onclick(); assert.match(p.summary.textContent,/GPS/);
  p.live(); p.context.gpsLastFixAt-=61000; await p.button.onclick();
  p.live(); p.context.navigator.onLine=false; await p.button.onclick();
  assert.equal(calls.length,0); assert.equal(p.pins.size,1);
  p.context.navigator.onLine=true; await p.button.onclick();
  assert.equal(calls.length,1); assert.deepEqual(calls[0].origin,start);
  assert.deepEqual(calls[0].destination,pin);
  assert.match(p.summary.textContent,/2.65 mi · 8 min · ETA .*No live traffic/);
  assert.equal(p.map.line.options.interactive,false);
  assert.equal(p.map.line.path.length,2);
  assert.equal(p.map.fit.bounds.ends.length,2);
  assert.equal(p.map.fit.options.animate,false);
  assert.equal(p.map.streetInspection,false);
  assert.equal(p.button.textContent,"Clear Route");
  p.launch.onclick();
  await p.button.onclick();
  assert.equal(p.map.line,null); assert.equal(p.pins.size,1);
  assert.doesNotMatch(p.summary.textContent,/ETA/);
  await p.button.onclick(); p.leave();
  assert.equal(p.map.line,null); assert.equal(p.pins.size+p.credits.size,0);
});

test("Cancel, Change, Dismiss and source changes invalidate delayed routes",async()=>{
  for(const action of ["route","change","clear","dismiss","leave"]){
    let finish,signal;
    const p=await routePage(request=>new Promise(resolve=>{finish=resolve;signal=request.signal;}));
    p.live(); const pending=p.button.onclick();
    assert.equal(p.button.textContent,"Cancel");
    if(action==="leave") p.leave();
    else p.card.querySelector(".street-"+action).onclick();
    assert.ok(signal.aborted); finish(drive()); await pending;
    assert.ok(!p.map.line); assert.doesNotMatch(p.summary.textContent,/ETA/);
  }
});

test("Route failures keep the destination and allow retry",async()=>{
  for(const [error,pattern] of [[null,/No driving route/],["rate-limited",/Too many/],["HTTP 403",/access/],["timeout",/retry/]]){
    const p=await routePage(async()=>{if(error) throw new Error(error); return null;});
    p.live(); await p.button.onclick();
    assert.equal(p.card.hidden,false);
    assert.match(p.summary.textContent,pattern); assert.equal(p.pins.size,1);
    assert.equal(p.button.textContent,"Fastest Route");
  }
});

test("Dismiss and successful routing hide controls without discarding the search or drive",async()=>{
  let searches=0, routes=0;
  const p=searchPage(async()=>{ searches++; return [{name:"Launch",address:"CA",position:pin}]; },
    async()=>{ routes++; return drive(); });
  p.type("Launch"); await p.submit();
  const row=p.results.children[0];
  row.onclick();
  const action=name=>p.card.querySelector(".street-"+name).onclick();
  action("dismiss");
  assert.ok(p.card.hidden && p.pins.size===1);
  p.launch.onclick();
  assert.equal(p.dialog.querySelector(".street-selection").hidden,false);
  assert.equal(p.input.value,"Launch");
  assert.equal(p.results.children[0],row);
  Object.assign(p.context,{gpsLocateActive:true,gpsLastFixAt:Date.now(),
    gpsLastFix:{latlng:{lat:start.lat,lng:start.lon},timestamp:Date.now()}});
  await action("route");
  const line=p.map.line;
  assert.ok(line && p.map.fit && p.card.hidden && !p.dialog.open);
  for (const close of [()=>action("dismiss"),()=>p.dialog.oncancel({preventDefault(){}})]) {
    p.launch.onclick();
    assert.ok(p.dialog.open && !p.card.hidden);
    assert.match(p.card.querySelector(".street-summary").textContent,/ETA/);
    close();
    assert.ok(!p.dialog.open && p.card.hidden);
    assert.equal(p.map.line,line);
  }
  assert.deepEqual([searches,routes],[1,1]);
  p.launch.onclick(); action("clear");
  assert.equal(p.map.line,null);
  assert.equal(p.pins.size+p.credits.size,0);
  assert.ok(p.dialog.querySelector(".street-selection").hidden);
  row.onclick(); assert.equal(p.pins.size,1);
  action("dismiss"); p.leave();
  assert.equal(p.input.value,"");
  assert.equal(p.results.children.length,0);
});
