"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const W = require("../assets/js/waypoints.js");
const time = "2026-11-24T20:00:00.000Z";
function record(id = "a", overrides = {}) {
  return W.create({lat: 38.02, lon: -121.9, name: "Anchor", category: "anchorage", notes: "", ...overrides}, id, time);
}
function storage(initial = {}) {
  const data = new Map(Object.entries(initial));
  return {data, fail: false, getItem(k) {return data.get(k) ?? null;},
    setItem(k,v) {if (this.fail) throw Error("quota"); data.set(k,v);}};
}
test("valid categories, zero coordinates, unicode and bounded fields", () => {
  for (const category of Object.keys(W.categories)) assert.ok(record(category, {category, lat: 0, lon: 0, name: "🐟"}));
  for (const invalid of [{lat: 91},{lon: -181},{lat:"38"},{lat:NaN},{name:" "},{name:"x".repeat(81)},{notes:"\u0000"},{category:"__proto__"},{notes:"\ud800"}]) assert.equal(record("bad",invalid),null);
});
test("create, edit, reload and delete preserve other storage", () => {
  const s = storage({gpsSavedTracks:"tracks",gpsTrackDraft:"draft",map:"chart"});
  assert.ok(W.save(s,W.read(s),record()).ok);
  const before = W.read(s);
  assert.equal(before.records[0].id,"a");
  assert.ok(W.save(s,before,record("a",{notes:"Updated"}),true).ok);
  assert.equal(W.read(s).records[0].name,"Anchor");
  assert.equal(W.read(s).records[0].notes,"Updated");
  assert.ok(W.remove(s,W.read(s),"a").ok);
  assert.deepEqual(W.read(s).records,[]);
  assert.equal(s.data.get("gpsSavedTracks"),"tracks");
  assert.equal(s.data.get("gpsTrackDraft"),"draft");
  assert.equal(s.data.get("map"),"chart");
});
test("corrupt storage, duplicate IDs, stale writes and quota failures preserve data", () => {
  const s = storage({[W.KEY]:"{bad"});
  assert.equal(W.read(s).ok,false);
  assert.equal(W.save(s,W.read(s),record()).ok,false);
  assert.equal(s.data.get(W.KEY),"{bad");
  s.data.delete(W.KEY);
  const stale = W.read(s);
  assert.ok(W.save(s,stale,record()).ok);
  const raw = s.data.get(W.KEY);
  assert.equal(W.save(s,stale,record("b")).ok,false);
  assert.equal(W.save(s,W.read(s),record()).ok,false);
  s.fail = true;
  assert.equal(W.remove(s,W.read(s),"a").ok,false);
  assert.equal(s.data.get(W.KEY),raw);
});
test("merge skips ID and normalized name/coordinate duplicates, rejects invalid records", () => {
  const s = storage();
  assert.ok(W.save(s,W.read(s),record()).ok);
  const result = W.merge(s,W.read(s),[record("a",{name:"Different"}),record("b",{name:" anchor ",lat:38.0200001}),record("c",{name:"New"}),{}],1);
  assert.deepEqual([result.imported,result.skipped,result.rejected],[1,2,2]);
  assert.equal(W.read(s).records[0].name,"Anchor");
  s.fail = true;
  const raw = s.data.get(W.KEY);
  const failed = W.merge(s,W.read(s),[record("d",{name:"Another"})]);
  assert.equal(failed.ok,false);
  assert.equal(failed.imported,0);
  assert.equal(s.data.get(W.KEY),raw);
});
test("capacity is bounded without eviction", () => {
  const s=storage(), records=Array.from({length:W.LIMIT},(_,i)=>record("id"+i,{name:"Pin "+i}));
  assert.ok(W.write(s,W.read(s),records).ok);
  assert.equal(W.save(s,W.read(s),record("overflow")).ok,false);
  const result=W.merge(s,W.read(s),[record("overflow")]);
  assert.equal(result.rejected,1);
  assert.equal(W.read(s).records.length,W.LIMIT);
});
test("GPX export preserves fields and escapes XML", () => {
  const w=record("id",{name:"A < B & \"C\"",notes:"<script>&\r\nhello",symbol:"Custom & icon"});
  const xml=W.toGpx([w]);
  assert.match(xml,/<gpx xmlns="http:\/\/www.topografix.com\/GPX\/1\/1"/);
  assert.match(xml,/<wpt lat="38.02" lon="-121.9">/);
  assert.match(xml,/<name>A &lt; B &amp; &quot;C&quot;<\/name>/);
  assert.match(xml,/<desc>&lt;script&gt;&amp;&#13;\nhello<\/desc>/);
  assert.match(xml,/<sym>Custom &amp; icon<\/sym>/);
  assert.match(xml,/<type>Anchorage<\/type>/);
  assert.match(xml,/<sgm:id>id<\/sgm:id>/);
  assert.match(xml,/<time>2026-11-24T20:00:00.000Z<\/time>/);
  assert.doesNotMatch(xml,/<trk>|<script>/);
  assert.equal(W.toGpx([]),null);
});
// DOM fixture exercises the same traversal and validation used by Safari.
// Real browser XML parser and file picker are additionally owner acceptance.
const NS="http://www.topografix.com/GPX/1/1", EXT="urn:sailing-gps-map:waypoints:1";
function node(name, value="", children=[], attrs={}, ns=NS) {
  return {localName:name,namespaceURI:ns,textContent:value,children,getAttribute:k=>attrs[k]??null};
}
function parser(children, error=false) {
  return class {parseFromString(){return {documentElement:node("gpx","",children),getElementsByTagNameNS:()=>error?[{}]:[]};}};
}
function wpt(children=[],attrs={lat:"38.02",lon:"-121.9"}) {return node("wpt","",children,attrs);}
test("GPX parse preserves waypoint metadata and ignores track elements", () => {
  const w=record("id",{name:"A < B & C",notes:"Note",symbol:"Custom"});
  const nodes=[node("trk","",[node("trkpt")]),wpt([
    node("name",w.name),node("desc",w.notes),node("sym",w.symbol),node("type","Anchorage"),node("time",w.created),
    node("extensions","",[node("id",w.id,[],{},EXT)])
  ])];
  const parsed=W.parseGpx(W.toGpx([w]),parser(nodes),time,()=> "new");
  assert.deepEqual(parsed.records,[w]);
  assert.equal(parsed.rejected,0);
});
test("third-party optional metadata, invalid coordinates, DTD, malformed and oversized inputs", () => {
  const parsed=W.parseGpx("<gpx/>",parser([wpt(),wpt([],{lat:"",lon:"0"}),wpt([],{lat:"1e2",lon:"0"})]),time,()=> "generated");
  assert.equal(parsed.records[0].category,"general");
  assert.equal(parsed.records[0].name,"Imported waypoint");
  assert.equal(parsed.records[0].created,time);
  assert.equal(parsed.rejected,2);
  for(const xml of ["<!DOCTYPE gpx><gpx/>","<!ENTITY x 'x'>","x".repeat(W.MAX_BYTES+1)]) assert.ok(W.parseGpx(xml,parser([wpt()])).error);
  assert.ok(W.parseGpx("<gpx/>",parser([],true)).error);
  assert.ok(W.parseGpx("<gpx/>",parser([node("trk")])).error);
  assert.ok(W.parseGpx("<gpx/>",parser(Array.from({length:501},()=>wpt()))).error);
});
test("mark requires a live in-range GPS fix, not center", () => {
  const fix={latlng:{lat:38,lng:-121}};
  assert.deepEqual(W.currentPosition(true,fix,1000,2000,60000),{lat:38,lon:-121});
  assert.equal(W.currentPosition(false,fix,1000,2000,60000),null);
  assert.equal(W.currentPosition(true,fix,1000,62000,60000),null);
  assert.equal(W.currentPosition(true,{latlng:{lat:91,lng:0}},1000,2000,60000),null);
});
test("UI and offline wiring preserve track import and separate waypoint controls", () => {
  const read=p=>fs.readFileSync(path.join(__dirname,"..",p),"utf8");
  const app=read("assets/js/app.js"),ui=read("assets/js/waypoints-ui.js"),html=read("index.html"),sw=read("service-worker.js");
  for(const id of ["waypoint-select","waypoint-filter","waypoint-action","waypoint-import-file","track-import-file"]) assert.ok(app.includes('id="'+id+'"'));
  assert.match(app,/globalThis\.bindWaypointInfo\?\.\(\)/);
  assert.match(ui,/L\.layerGroup\(\)\.addTo\(map\)/);
  assert.match(ui,/bubblingMouseEvents: false/);
  assert.match(ui,/touches\.length !== 1/);
  assert.match(ui,/dragstart zoomstart movestart/);
  assert.match(ui,/W\.currentPosition\(gpsLocateActive, gpsLastFix, gpsLastFixAt/);
  assert.match(ui,/textContent = w\.notes/);
  assert.ok(html.indexOf("assets/js/waypoints.js")<html.indexOf("assets/js/app.js"));
  assert.ok(html.indexOf("assets/js/app.js")<html.indexOf("assets/js/waypoints-ui.js"));
  for(const p of ["assets/js/waypoints.js","assets/js/waypoints-ui.js"]) assert.ok(sw.includes(p));
});

test('GPX decimal coordinates never use scientific notation', () => {
  const xml=W.toGpx([record('tiny',{lat:1e-8,lon:-2e-7})]);
  assert.match(xml, /lat="0\.00000001" lon="-0\.0000002"/);
});


test("waypoint GPX picker is native, independent and retains validation and retry", async () => {
  const app=fs.readFileSync(path.join(__dirname,"../assets/js/app.js"),"utf8");
  const ui=fs.readFileSync(path.join(__dirname,"../assets/js/waypoints-ui.js"),"utf8");
  const css=fs.readFileSync(path.join(__dirname,"../assets/css/app.css"),"utf8");
  const vm=require("node:vm");
  const input=app.match(/<input\b[^>]*id="waypoint-import-file"[^>]*>/)?.[0];
  assert.ok(input);
  assert.match(input,/type="file"/);
  assert.doesNotMatch(input,/\bhidden\b|display\s*:\s*none/);
  assert.match(app,/<label class="gpx-picker-button" id="waypoint-import" for="waypoint-import-file"><span>Import waypoint GPX<\/span><input/);
  assert.doesNotMatch(ui,/fileInput\.click\(/);
  assert.match(ui,/fileInput.disabled = !state.ok/);
  assert.match(css,/\.gpx-picker input\[type="file"\].*min-height: 44px/);
  const start=ui.indexOf("fileInput.onchange = async");
  const end=ui.indexOf("\n    update();",start);
  assert.ok(start>=0 && end>start);
  const calls=[], fileInput={files:[],value:""}, importResult={textContent:""};
  const context={fileInput,importResult,localStorage:{},state:{},refresh(){},update(){},
    W:{MAX_BYTES:2000000,parseGpx(xml){calls.push(xml);return {records:[],rejected:0};},read(){return {ok:true,records:[]};},merge(){return {ok:true,records:[],imported:0,skipped:1,rejected:0};}}};
  vm.runInNewContext(ui.slice(start,end),context);
  await fileInput.onchange();
  assert.equal(calls.length,0);
  const file={name:"pins.gpx",size:12,text:async()=>"<gpx/>"};
  for(let i=0;i<2;i++){fileInput.files=[file];fileInput.value="pins.gpx";await fileInput.onchange();assert.equal(fileInput.value,"");}
  assert.deepEqual(calls,["<gpx/>","<gpx/>"]);
  assert.match(importResult.textContent,/Imported 0, skipped 1, rejected 0/);
  fileInput.files=[{name:"big.gpx",size:2000001}];
  await fileInput.onchange();
  assert.match(importResult.textContent,/no larger than 2 MB/);
  assert.equal(calls.length,2);
});


test("native file overlay is directly clickable and hides browser filename text", () => {
  const css=fs.readFileSync(path.join(__dirname,"../assets/css/app.css"),"utf8");
  assert.match(css,/\.gpx-picker input\[type="file"\]\s*\{[^}]*position: absolute;[^}]*inset: 0;[^}]*opacity: 0;[^}]*\}/);
  assert.match(css,/\.gpx-picker-button:focus-within/);
  assert.match(css,/\.gpx-import-result:empty \{ display: none; \}/);
});

test("automatic waypoint visibility defaults on and selects exactly the new category", () => {
  const s=storage({gpsWaypointFilter:"marina",gpsSavedTracks:"unchanged"});
  assert.equal(W.autoShowEnabled(s),true);
  assert.equal(W.readFilter(s),"marina");
  assert.equal(W.revealNewCategory(s,"anchorage").ok,true);
  assert.equal(W.readFilter(s),"anchorage");
  W.revealNewCategory(s,"hazard");
  assert.equal(W.readFilter(s),"hazard");
  const previous=s.data.get(W.FILTER_KEY);
  assert.equal(W.saveAutoShow(s,false),true);
  assert.equal(W.autoShowEnabled(s),false);
  W.revealNewCategory(s,"fishing");
  assert.equal(s.data.get(W.FILTER_KEY),previous);
  assert.equal(s.data.get("gpsSavedTracks"),"unchanged");
  assert.equal(W.saveAutoShow(s,true),true);
  s.data.set(W.FILTER_KEY,"none");
  W.revealNewCategory(s,"general");
  assert.equal(W.readFilter(s),"general");
  s.data.set(W.FILTER_KEY,"all");
  W.revealNewCategory(s,"hazard");
  assert.equal(W.readFilter(s),"hazard");
  s.data.set(W.FILTER_KEY,JSON.stringify(["anchorage","fishing"]));
  assert.equal(W.readFilter(s),"all");
  W.revealNewCategory(s,"marina");
  assert.equal(s.data.get(W.FILTER_KEY),"marina");
  s.data.set(W.FILTER_KEY,"none");s.fail=true;
  assert.equal(W.revealNewCategory(s,"marina").ok,false);
  assert.equal(W.readFilter(s),"none");
  assert.equal(W.saveAutoShow(s,false),false);
});
test("new waypoint editor reveals category only after successful create, not cancel, failure, edit or import", async () => {
  const vm=require("node:vm");
  const ui=fs.readFileSync(path.join(__dirname,"../assets/js/waypoints-ui.js"),"utf8");
  const start=ui.indexOf("  async function edit("),end=ui.indexOf("  async function inspect(",start);
  const s=storage({gpsWaypointFilter:"none"});
  const inputs={"#wp-category":{value:"anchorage"},"#wp-name":{value:"New anchor"},"#wp-notes":{value:""},"#wp-save-online":{checked:false},"#wp-lat":{value:"38"},"#wp-lon":{value:"-121"}};
  let cancel=true,id=0;
  const actualW={...W,create(fields,key,created){return W.create(fields,key||"id"+(++id),created||time);}};
  const context={W:actualW,localStorage:s,state:W.read(s),filter:"none",refresh(){},report(){},reload(){context.state=W.read(s);},
    Swal:{getPopup(){return {querySelector:k=>inputs[k]};},showValidationMessage(){},async fire(opts){if(cancel)return {isConfirmed:false};const value=opts.preConfirm();return {isConfirmed:!!value,value};}}};
  const app=fs.readFileSync(path.join(__dirname,"../assets/js/app.js"),"utf8");
  const dialogSource=app.slice(app.indexOf("function gpsDialog("),app.indexOf("const app ="));
  vm.runInNewContext(dialogSource+"\n"+ui.slice(start,end)+";globalThis.editWaypoint=edit;",context);
  await context.editWaypoint({lat:38,lon:-121});
  assert.equal(W.readFilter(s),"none");assert.equal(W.read(s).records.length,0);
  cancel=false;s.fail=true;
  await context.editWaypoint({lat:38,lon:-121});
  assert.equal(W.readFilter(s),"none");assert.equal(W.read(s).records.length,0);
  s.fail=false;
  await context.editWaypoint({lat:38,lon:-121});
  assert.equal(W.readFilter(s),"anchorage");
  inputs["#wp-category"].value="marina";
  await context.editWaypoint(null,W.read(s).records[0].id);
  assert.equal(W.readFilter(s),"anchorage");
  W.merge(s,W.read(s),[record("import",{category:"hazard",name:"Imported"})]);
  assert.equal(W.readFilter(s),"anchorage");
  await context.editWaypoint({lat:38,lon:-121});
  assert.equal(W.readFilter(s),"marina");
  W.saveAutoShow(s,false);
  inputs["#wp-category"].value="fishing";
  await context.editWaypoint({lat:38,lon:-121});
  assert.equal(W.readFilter(s),"marina");
});

test("visibility selector has only the original fixed choices", () => {
  const app=fs.readFileSync(path.join(__dirname,"../assets/js/app.js"),"utf8");
  const ui=fs.readFileSync(path.join(__dirname,"../assets/js/waypoints-ui.js"),"utf8");
  assert.match(app, /<select id="waypoint-filter"><option value="all">Show all<\/option><option value="none">Hide all<\/option><\/select>/);
  assert.equal(Object.keys(W.categories).length,5);
  assert.equal((ui.match(/visibility\.add\(/g)||[]).length,1);
  assert.doesNotMatch(ui,/visibleCategories/);
});

test("waypoint names are editable only at creation and preserved during edits",async()=>{
  const vm=require("node:vm");
  const ui=fs.readFileSync(path.join(__dirname,"../assets/js/waypoints-ui.js"),"utf8");
  const start=ui.indexOf("  async function edit("),end=ui.indexOf("  async function inspect(",start);
  const app=fs.readFileSync(path.join(__dirname,"../assets/js/app.js"),"utf8");
  const dialogSource=app.slice(app.indexOf("function gpsDialog("),app.indexOf("const app ="));
  const s=storage(); const button={disabled:false}; let listener;
  const name={value:"",addEventListener(event,fn){assert.equal(event,"input");listener=fn;}};
  const inputs={"#wp-name":name,"#wp-coordinates":{},"#wp-category":{add(){}},"#wp-notes":{},"#wp-save-online":{checked:false},"#wp-lat":{},"#wp-lon":{}};
  let editing=false;
  const ctx={W,localStorage:s,state:W.read(s),filter:"none",refresh(){},report(){},reload(){ctx.state=W.read(s);},Option:function(){},
    Swal:{getPopup(){return {querySelector:k=>inputs[k]};},showValidationMessage(){},getConfirmButton(){return button;},async fire(opts){
      opts.didOpen();assert.equal(button.disabled,!editing);assert.equal(name.readOnly,editing);
      if(!editing){for(const [value,disabled] of [["  ",true],["Anchor",false],["",true],["Renamed",false]]){name.value=value;listener();assert.equal(button.disabled,disabled);}return {isConfirmed:false};}
      name.value="Attempted rename";listener();assert.equal(button.disabled,false);
      inputs["#wp-lat"].value="";assert.equal(opts.preConfirm(),false);
      inputs["#wp-lat"].value="91";assert.equal(opts.preConfirm(),false);
      inputs["#wp-lat"].value="38.5";inputs["#wp-lon"].value="-122.25";const value=opts.preConfirm();assert.equal(value.record.name,"Anchor");return {isConfirmed:true,value};
    }}};
  vm.runInNewContext(dialogSource+"\n"+ui.slice(start,end)+";globalThis.editWaypoint=edit;",ctx);
  await ctx.editWaypoint({lat:38,lon:-121});
  assert.equal(W.read(s).records.length,0);
  W.save(s,W.read(s),record("a"));editing=true;
  await ctx.editWaypoint(null,"a");assert.equal(W.read(s).records[0].name,"Anchor");assert.equal(W.read(s).records[0].lat,38.5);assert.equal(W.read(s).records[0].lon,-122.25);assert.equal(W.read(s).records[0].created,time);
});
test("compass and LocateControl glyphs use suite contrast tokens",()=>{
  const css=fs.readFileSync(path.join(__dirname,"../assets/css/app.css"),"utf8");
  assert.match(css,/\.gps-status-panel \.map-north-needle \{color:var\(--suite-accent\)/);
  assert.match(css,/--locate-control-icon-color:var\(--suite-text\)/);
  assert.match(css,/--locate-control-active-color:var\(--suite-gps-blue\)/);
  assert.match(css,/--locate-control-following-color:var\(--suite-gps-follow\)/);
  assert.match(css,/\.map-control-drawer \.leaflet-control-locate\.gps-follow-suspended\.active \{\s*--locate-control-active-color:var\(--suite-danger\)/);
});

test("waypoint storage rejects rename without changing existing data",()=>{
 const s=storage();const original=record("immutable");assert.equal(W.save(s,W.read(s),original).ok,true);
 assert.equal(W.save(s,W.read(s),{...original,name:"Changed"},true).ok,false);
 assert.equal(W.read(s).records[0].name,original.name);
 assert.equal(W.save(s,W.read(s),{...original,notes:"Updated"},true).ok,true);
});

test("waypoint relocation saves directly with valid coordinates and retains identity",async()=>{
 const vm=require("node:vm"),ui=fs.readFileSync(path.join(__dirname,"../assets/js/waypoints-ui.js"),"utf8");
 const s=storage(),w=record("move");W.save(s,W.read(s),w);
 let online=0;
 const ctx={W,localStorage:s,report(){},reload(){},apply(){},onlineAdapter:()=>({}),exportGpxOnline:async()=>{online++;}};
 vm.runInNewContext(ui.slice(ui.indexOf("  async function saveWaypointMove("),ui.indexOf("  function moveWaypoint("))+";globalThis.move=saveWaypointMove;",ctx);
 await ctx.move(W.read(s),w,{lat:91,lon:-122},true);assert.equal(online,0);assert.deepEqual(W.read(s).records[0],w);
 const stale=W.read(s);W.save(s,W.read(s),{...w,notes:"new"},true);await ctx.move(stale,w,{lat:39,lon:-122},true);assert.equal(online,0);
 await ctx.move(W.read(s),W.read(s).records[0],{lat:39,lon:-122});assert.equal(online,0);assert.deepEqual(W.read(s).records[0],{...w,lat:39,lon:-122,notes:"new"});
 await ctx.move(W.read(s),W.read(s).records[0],{lat:40,lon:-123},true);assert.equal(online,1);assert.deepEqual(W.read(s).records[0],{...w,lat:40,lon:-123,notes:"new"});
});
test("waypoint relocation controls use temporary draggable marker and guarded chart gestures",()=>{
 const ui=fs.readFileSync(path.join(__dirname,"../assets/js/waypoints-ui.js"),"utf8"),app=fs.readFileSync(path.join(__dirname,"../assets/js/app.js"),"utf8");
 for(const label of ["Create at current position","Move waypoint","Export to local","Export all to local","Export to online"])assert.ok(app.includes(label));
 assert.match(ui,/draggable:true/);assert.match(ui,/map.removeLayer\(marker\)/);assert.match(ui,/cancel.onclick=cleanup/);assert.match(ui,/Create online also/);
});

test("single relocation panel supports direct save and cancel without another confirmation",async()=>{
 const vm=require("node:vm"),ui=fs.readFileSync(path.join(__dirname,"../assets/js/waypoints-ui.js"),"utf8");
 const s=storage(),w=record("move");W.save(s,W.read(s),w);
 const nodes=[];let marker,removed=0,saves=[],position={lat:w.lat,lng:w.lon};
 const make=tag=>({tag,children:[],append(...args){this.children.push(...args);},setAttribute(){},remove(){this.removed=true;}});
 const ctx={W,localStorage:s,state:W.read(s),moving:null,gpsFollowSuspended:false,updateGpsBullseye(){},reload(){ctx.state=W.read(s);},refresh(){},cancelHold(){},report(){},Swal:{close(){}},document:{createElement(tag){const n=make(tag);nodes.push(n);return n;},createTextNode(s){return s;},addEventListener(){},removeEventListener(){}},L:{divIcon(){},marker(){marker={addTo(){return this;},on(){},getLatLng(){return position;}};return marker;},DomEvent:{disableClickPropagation(){},disableScrollPropagation(){}}},map:{wrapLatLng(p){return p;},removeLayer(){removed++;},getContainer(){return {appendChild(){}};},panTo(){}},saveWaypointMove:async(...args)=>saves.push(args)};
 vm.runInNewContext(ui.slice(ui.indexOf("  function moveWaypoint("),ui.indexOf("  function download("))+";globalThis.move=moveWaypoint;",ctx);
 ctx.move(w.id);assert.equal(nodes.find(n=>n.tag==="input").checked,false);nodes.find(n=>n.textContent==="Cancel").onclick();assert.equal(saves.length,0);assert.equal(removed,1);
 nodes.length=0;ctx.move(w.id);position={lat:39,lng:-122};nodes.find(n=>n.tag==="input").checked=true;await nodes.find(n=>n.textContent==="Save").onclick();assert.equal(saves.length,1);assert.equal(saves[0][2].lat,39);assert.equal(saves[0][3],true);assert.equal(removed,2);
 const css=fs.readFileSync(path.join(__dirname,"../assets/css/app.css"),"utf8");assert.equal((css.match(/#save-map-button, \.waypoint-move-panel \{/g)||[]).length,2);
 assert.match(ui,/locally saved waypoints/);assert.doesNotMatch(ui,/confirmWaypointMove|Confirm position/);
});

test("relocation panel shares the final ambient dialog surface without a local override",()=>{
 const css=fs.readFileSync(path.join(__dirname,"../assets/css/app.css"),"utf8");
 assert.equal((css.match(/\.gps-suite-dialog,\.gps-status-panel,\.map-control-drawer,\.waypoint-move-panel \{/g)||[]).length,2);
 assert.match(css,/\.gps-suite-dialog,\.gps-status-panel,\.map-control-panel,\.waypoint-move-panel \{\s*background:\s*radial-gradient\(ellipse at 100% 0%,var\(--suite-glow\) 0%,transparent 95%\),\s*radial-gradient\(ellipse at 0% 100%,var\(--suite-glow-secondary\) 0%,transparent 90%\),\s*var\(--suite-instrument-bg\);/);
 assert.match(css,/\.gps-suite-dialog, \.waypoint-move-panel \{[^}]*border: 1px solid var\(--suite-line\); border-radius: 17px;[^}]*box-shadow: 0 24px 65px rgba\(0,0,0,\.45\);/);
 const own=css.match(/(?:^|\n)\.waypoint-move-panel \{([^}]+)\}/)[1];
 assert.doesNotMatch(own,/(?:background|box-shadow|border(?:-radius)?):/);
});
