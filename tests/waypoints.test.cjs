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
test("native waypoint JSON preserves seven fields, legacy local data and category appearance",()=>{
  const w=record("id",{name:'A < B & "C"',notes:"<script>&\r\nhello"});
  const legacy={...w,symbol:"Custom"};
  const s=storage({[W.KEY]:JSON.stringify({version:1,records:[legacy]})});
  const raw=s.data.get(W.KEY);
  assert.deepEqual(W.read(s).records,[legacy]);
  assert.equal(s.data.get(W.KEY),raw);
  assert.deepEqual(JSON.parse(W.toJson(legacy)),{format:"waypoint",version:1,waypoint:w});
  assert.deepEqual(W.parseJson(W.toJson(w)),w);
  assert.equal(W.equal(w,legacy),true);
  assert.equal(W.equal(w,{...w,id:"other"}),false);
  assert.equal(W.categories.anchorage.icon,"⚓");
  assert.equal(Object.hasOwn(w,"symbol"),false);
});
test("strict waypoint envelope rejects malformed, wrong type, extra fields and invalid values",()=>{
  const w=record("id");
  const envelope=waypoint=>JSON.stringify({format:"waypoint",version:1,waypoint});
  for(const text of ["<gpx/>","{", " ".repeat(65537),JSON.stringify({format:"track",version:1,waypoint:w}),
    JSON.stringify({format:"waypoint",version:2,waypoint:w}),envelope({...w,symbol:"Anchor"}),
    envelope({...w,lat:91}),envelope({...w,category:["anchorage"]}),envelope({...w,created:"2026-02-30T00:00:00Z"}),
    envelope({...w,id:""}),envelope({...w,notes:undefined}),envelope({...w,extra:true})])
    assert.throws(()=>W.parseJson(text));
});
test("mark requires a live in-range GPS fix, not center", () => {
  const fix={latlng:{lat:38,lng:-121}};
  assert.deepEqual(W.currentPosition(true,fix,1000,2000,60000),{lat:38,lon:-121});
  assert.equal(W.currentPosition(false,fix,1000,2000,60000),null);
  assert.equal(W.currentPosition(true,fix,1000,62000,60000),null);
  assert.equal(W.currentPosition(true,{latlng:{lat:91,lng:0}},1000,2000,60000),null);
});
test("UI and offline wiring preserve separate online navigation controls", () => {
  const read=p=>fs.readFileSync(path.join(__dirname,"..",p),"utf8");
  const app=read("assets/js/app.js"),ui=read("assets/js/waypoints-ui.js"),html=read("index.html"),sw=read("service-worker.js");
  for(const id of ["waypoint-select","waypoint-filter","waypoint-action","waypoint-online-manage","track-online-manage"]) assert.ok(app.includes('id="'+id+'"'));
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

test("JSON retains small coordinates and manual file transfer is absent",()=>{
  const w=record("tiny",{lat:1e-8,lon:-2e-7});
  assert.deepEqual(W.parseJson(W.toJson(w)),w);
  const app=fs.readFileSync(path.join(__dirname,"../assets/js/app.js"),"utf8");
  const ui=fs.readFileSync(path.join(__dirname,"../assets/js/waypoints-ui.js"),"utf8");
  assert.doesNotMatch(app,/id="waypoint-import(?:-file|-result)?"|value="export-one"|value="export-all"/);
  assert.doesNotMatch(ui,/wp-export|fileInput.onchange|function download\(/);
  assert.match(ui,/serialize:W.toJson, parse:W.parseJson, equal:W.equal/);
  assert.match(ui,/manageNavigationOnline\(onlineAdapter\(\)\)/);
});
test("category visibility supports independent choices, legacy preferences and additive automatic reveal", () => {
  const s=storage({gpsWaypointFilter:"marina",gpsSavedTracks:"unchanged"});
  const keys=Object.keys(W.categories);
  assert.deepEqual(W.readFilter(s),["marina"]);
  assert.equal(s.data.get(W.FILTER_KEY),"marina");
  assert.equal(W.autoShowEnabled(s),true);
  assert.equal(W.revealNewCategory(s,"anchorage").ok,true);
  assert.deepEqual(W.readFilter(s),["anchorage","marina"]);
  W.revealNewCategory(s,"hazard");
  assert.deepEqual(W.readFilter(s),["anchorage","hazard","marina"]);
  const previous=s.data.get(W.FILTER_KEY);
  W.saveAutoShow(s,false);W.revealNewCategory(s,"fishing");
  assert.equal(s.data.get(W.FILTER_KEY),previous);
  assert.equal(s.data.get("gpsSavedTracks"),"unchanged");
  W.saveAutoShow(s,true);
  s.data.set(W.FILTER_KEY,"none");
  assert.deepEqual(W.readFilter(s),[]);
  W.revealNewCategory(s,"general");assert.deepEqual(W.readFilter(s),["general"]);
  s.data.set(W.FILTER_KEY,"all");W.revealNewCategory(s,"hazard");
  assert.deepEqual(W.readFilter(s),keys);assert.equal(s.data.get(W.FILTER_KEY),"all");
  assert.deepEqual(W.saveFilter(s,["fishing","anchorage","fishing"]).filter,["anchorage","fishing"]);
  assert.deepEqual(W.readFilter(s),["anchorage","fishing"]);
  const raw=s.data.get(W.FILTER_KEY);
  assert.equal(W.saveFilter(s,["unknown"]).ok,false);assert.equal(s.data.get(W.FILTER_KEY),raw);
  assert.equal(W.saveFilter(s,[]).ok,true);assert.deepEqual(W.readFilter(s),[]);
  s.fail=true;assert.equal(W.revealNewCategory(s,"marina").ok,false);assert.deepEqual(W.readFilter(s),[]);
  assert.equal(W.saveAutoShow(s,false),false);
  s.fail=false;s.data.set(W.FILTER_KEY,"broken");assert.deepEqual(W.readFilter(s),keys);assert.equal(s.data.get(W.FILTER_KEY),"broken");
});
test("new waypoint editor reveals category only after successful create, not cancel, failure, edit or import", async () => {
  const vm=require("node:vm");
  const ui=fs.readFileSync(path.join(__dirname,"../assets/js/waypoints-ui.js"),"utf8");
  const start=ui.indexOf("  async function edit("),end=ui.indexOf("  async function inspect(",start);
  const s=storage({gpsWaypointFilter:"none"});
  const inputs={"#wp-category":{value:"anchorage"},"#wp-name":{value:"New anchor"},"#wp-notes":{value:""},"#wp-save-online":{checked:false},"#wp-lat":{value:"38"},"#wp-lon":{value:"-121"}};
  let cancel=true,id=0;
  const actualW={...W,create(fields,key,created){return W.create(fields,key||"id"+(++id),created||time);}};
  const context={W:actualW,canUseSavedRecords:()=>false,localStorage:s,state:W.read(s),filter:[],refresh(){},report(){},reload(){context.state=W.read(s);},
    Swal:{getPopup(){return {querySelector:k=>inputs[k]};},showValidationMessage(){},async fire(opts){if(cancel)return {isConfirmed:false};const value=opts.preConfirm();return {isConfirmed:!!value,value};}}};
  const app=fs.readFileSync(path.join(__dirname,"../assets/js/app.js"),"utf8");
  const dialogSource=app.slice(app.indexOf("function gpsDialog("),app.indexOf("const app ="));
  vm.runInNewContext(dialogSource+"\n"+ui.slice(start,end)+";globalThis.editWaypoint=edit;",context);
  await context.editWaypoint({lat:38,lon:-121});
  assert.deepEqual(W.readFilter(s),[]);assert.equal(W.read(s).records.length,0);
  cancel=false;s.fail=true;
  await context.editWaypoint({lat:38,lon:-121});
  assert.deepEqual(W.readFilter(s),[]);assert.equal(W.read(s).records.length,0);
  s.fail=false;
  await context.editWaypoint({lat:38,lon:-121});
  assert.deepEqual(W.readFilter(s),["anchorage"]);
  inputs["#wp-category"].value="marina";
  await context.editWaypoint(null,W.read(s).records[0].id);
  assert.deepEqual(W.readFilter(s),["anchorage"]);
  W.merge(s,W.read(s),[record("import",{category:"hazard",name:"Imported"})]);
  assert.deepEqual(W.readFilter(s),["anchorage"]);
  await context.editWaypoint({lat:38,lon:-121});
  assert.deepEqual(W.readFilter(s),["anchorage","marina"]);
  W.saveAutoShow(s,false);
  inputs["#wp-category"].value="fishing";
  await context.editWaypoint({lat:38,lon:-121});
  assert.deepEqual(W.readFilter(s),["anchorage","marina"]);
});

test("visibility uses one native checkbox per category and no all/none dropdown", () => {
  const app=fs.readFileSync(path.join(__dirname,"../assets/js/app.js"),"utf8");
  const ui=fs.readFileSync(path.join(__dirname,"../assets/js/waypoints-ui.js"),"utf8");
  assert.match(app,/id="waypoint-filter-open" aria-haspopup="dialog"/);
  assert.match(app,/<dialog[^>]*id="waypoint-filter-dialog"[^>]*>[\s\S]*?id="waypoint-filter-search"[\s\S]*?id="waypoint-filter"[\s\S]*?id="waypoint-filter-done"[\s\S]*?<\/dialog>/);
  assert.doesNotMatch(app,/info-pane-waypoint-visibility/);
  assert.doesNotMatch(app,/<select id="waypoint-filter"/);
  assert.equal(Object.keys(W.categories).length,15);
  assert.match(ui,/Object.entries\(W.categories\).sort\(/);
  assert.match(ui,/input.type = "checkbox"/);
  assert.match(ui,/if \(!filter.includes\(w.category\)\) continue;/);
});

test("waypoint names are editable only at creation and preserved during edits",async()=>{
  const vm=require("node:vm");
  const ui=fs.readFileSync(path.join(__dirname,"../assets/js/waypoints-ui.js"),"utf8");
  const start=ui.indexOf("  async function edit("),end=ui.indexOf("  async function inspect(",start);
  const app=fs.readFileSync(path.join(__dirname,"../assets/js/app.js"),"utf8");
  const dialogSource=app.slice(app.indexOf("function gpsDialog("),app.indexOf("const app ="));
  const s=storage(); const button={disabled:false}; let listener;
  const name={value:"",addEventListener(event,fn){assert.equal(event,"input");listener=fn;}};
  const options=[];
  const inputs={"#wp-name":name,"#wp-coordinates":{},"#wp-category":{add(option){options.push(option);}},"#wp-notes":{},"#wp-save-online":{checked:false},"#wp-lat":{},"#wp-lon":{}};
  let editing=false;
  const ctx={W,defaultOnlineSave:()=>false,canUseSavedRecords:()=>false,configureSaveAlso(input){input.checked=false;input.disabled=true;},localStorage:s,state:W.read(s),filter:[],refresh(){},report(){},reload(){ctx.state=W.read(s);},Option:function(label,value){this.label=label;this.value=value;},
    Swal:{getPopup(){return {querySelector:k=>inputs[k]};},showValidationMessage(){},getConfirmButton(){return button;},async fire(opts){
      options.length=0;opts.didOpen();assert.equal(button.disabled,!editing);assert.equal(name.readOnly,editing);
      const expected=Object.entries(W.categories).sort(([,a],[,b])=>a.label.localeCompare(b.label,"en"));
      assert.equal(options.length,15);
      assert.deepEqual(options.map(o=>o.value),expected.map(([key])=>key));
      assert.deepEqual(options.map(o=>o.label),expected.map(([,cat])=>cat.icon+"  "+cat.label));
      assert.equal(inputs["#wp-category"].value,editing?"anchorage":"general");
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
 const ctx={W,localStorage:s,report(){},reload(){},apply(){},onlineAdapter:()=>({}),saveNavigationOnline:async()=>{online++;}};
 vm.runInNewContext(ui.slice(ui.indexOf("  async function saveWaypointMove("),ui.indexOf("  function moveWaypoint("))+";globalThis.move=saveWaypointMove;",ctx);
 await ctx.move(W.read(s),w,{lat:91,lon:-122},true);assert.equal(online,0);assert.deepEqual(W.read(s).records[0],w);
 const stale=W.read(s);W.save(s,W.read(s),{...w,notes:"new"},true);await ctx.move(stale,w,{lat:39,lon:-122},true);assert.equal(online,0);
 await ctx.move(W.read(s),W.read(s).records[0],{lat:39,lon:-122});assert.equal(online,0);assert.deepEqual(W.read(s).records[0],{...w,lat:39,lon:-122,notes:"new"});
 await ctx.move(W.read(s),W.read(s).records[0],{lat:40,lon:-123},true);assert.equal(online,1);assert.deepEqual(W.read(s).records[0],{...w,lat:40,lon:-123,notes:"new"});
});
test("waypoint relocation controls use temporary draggable marker and guarded chart gestures",()=>{
 const ui=fs.readFileSync(path.join(__dirname,"../assets/js/waypoints-ui.js"),"utf8"),app=fs.readFileSync(path.join(__dirname,"../assets/js/app.js"),"utf8");
 for(const label of ["Create at current position","Move","Save"])assert.ok(app.includes(label));
 assert.match(ui,/draggable:true/);assert.match(ui,/map.removeLayer\(marker\)/);assert.match(ui,/cancel.onclick=cleanup/);assert.match(ui,/Save also/);
});

test("single relocation panel supports direct save and cancel without another confirmation",async()=>{
 const vm=require("node:vm"),ui=fs.readFileSync(path.join(__dirname,"../assets/js/waypoints-ui.js"),"utf8");
 const s=storage(),w=record("move");W.save(s,W.read(s),w);
 const nodes=[];let marker,removed=0,saves=[],position={lat:w.lat,lng:w.lon};
 const make=tag=>({tag,children:[],append(...args){this.children.push(...args);},setAttribute(){},remove(){this.removed=true;}});
 let tokenPresent=false;
 const ctx={W,defaultOnlineSave:()=>false,canUseSavedRecords:()=>tokenPresent,configureSaveAlso(input){input.checked=false;input.disabled=!tokenPresent;},localStorage:s,state:W.read(s),moving:null,gpsFollowSuspended:false,updateGpsBullseye(){},reload(){ctx.state=W.read(s);},refresh(){},cancelHold(){},report(){},Swal:{close(){}},document:{createElement(tag){const n=make(tag);nodes.push(n);return n;},createTextNode(s){return s;},addEventListener(){},removeEventListener(){}},L:{divIcon(){},marker(){marker={addTo(){return this;},on(){},getLatLng(){return position;}};return marker;},DomEvent:{disableClickPropagation(){},disableScrollPropagation(){}}},map:{wrapLatLng(p){return p;},removeLayer(){removed++;},getContainer(){return {appendChild(){}};},panTo(){}},saveWaypointMove:async(...args)=>saves.push(args)};
 vm.runInNewContext(ui.slice(ui.indexOf("  function moveWaypoint("),ui.indexOf("  function bindInfo("))+";globalThis.move=moveWaypoint;",ctx);
 ctx.move(w.id);assert.equal(nodes.find(n=>n.tag==="input").checked,false);nodes.find(n=>n.textContent==="Cancel").onclick();assert.equal(saves.length,0);assert.equal(removed,1);
 nodes.length=0;ctx.move(w.id);assert.equal(nodes.find(n=>n.tag==="input").disabled,true);position={lat:39,lng:-122};nodes.find(n=>n.tag==="input").checked=true;await nodes.find(n=>n.textContent==="Load").onclick();assert.equal(saves.length,1);assert.equal(saves[0][2].lat,39);assert.equal(saves[0][3],false);assert.equal(removed,2);
 tokenPresent=true;nodes.length=0;ctx.move(w.id);assert.equal(nodes.find(n=>n.tag==="input").disabled,false);nodes.find(n=>n.tag==="input").checked=true;await nodes.find(n=>n.textContent==="Load").onclick();assert.equal(saves.length,2);assert.equal(saves[1][3],true);assert.equal(removed,3);
 const css=fs.readFileSync(path.join(__dirname,"../assets/css/app.css"),"utf8");assert.equal((css.match(/#save-map-button, \.waypoint-move-panel \{/g)||[]).length,2);
 assert.match(ui,/Loaded waypoints/);assert.doesNotMatch(ui,/confirmWaypointMove|Confirm position/);
});

test("relocation panel shares the final ambient dialog surface without a local override",()=>{
 const css=fs.readFileSync(path.join(__dirname,"../assets/css/app.css"),"utf8");
 assert.equal((css.match(/\.gps-suite-dialog,\.gps-status-panel,\.map-control-drawer,\.waypoint-move-panel \{/g)||[]).length,2);
 assert.match(css,/\.gps-suite-dialog,\.gps-status-panel,\.map-control-panel,\.waypoint-move-panel \{\s*background:\s*radial-gradient\(ellipse at 100% 0%,var\(--suite-glow\) 0%,transparent 95%\),\s*radial-gradient\(ellipse at 0% 100%,var\(--suite-glow-secondary\) 0%,transparent 90%\),\s*var\(--suite-instrument-bg\);/);
 assert.match(css,/\.gps-suite-dialog, \.waypoint-move-panel \{[^}]*border: 1px solid var\(--suite-line\); border-radius: 17px;[^}]*box-shadow: 0 24px 65px rgba\(0,0,0,\.45\);/);
 const own=css.match(/(?:^|\n)\.waypoint-move-panel \{([^}]+)\}/)[1];
 assert.doesNotMatch(own,/(?:background|box-shadow|border(?:-radius)?):/);
});

test("waypoint inspection offers explicit Save only for a verifiable unsaved or changed copy",async()=>{
 const vm=require("node:vm"),ui=fs.readFileSync(path.join(__dirname,"../assets/js/waypoints-ui.js"),"utf8");
 const w=record("inspect"),meta={name:w.name,waypointId:w.id},button={},status={};
 const popup={querySelector:k=>k==="#wp-save"?button:status};
 let active=popup,token=false,pending=false,list=[],remote=w,failed=false,saves=[],requests=0,closed=0;
 const ctx={W,NavigationLibrary:{hasToken:()=>token,async listRecords(type){assert.equal(type,"waypoints");requests++;if(failed)throw Error("offline");return list;},async getRecord(type,m){assert.equal(m,meta);return W.toJson(remote);}},
  canUseSavedRecords:()=>token&&!pending,navigationNameKey:n=>n.trim().toLowerCase(),
  Swal:{getPopup:()=>active,close(){closed++;active=null;}},onlineAdapter:()=>({type:"waypoints"}),saveNavigationOnline:(...args)=>saves.push(args)};
 vm.runInNewContext(ui.slice(ui.indexOf("  async function checkWaypointSavedCopy("),ui.indexOf("  async function inspect("))+";globalThis.run=configureInspectionSave;",ctx);
 const run=()=>{active=popup;button.textContent="Save";button.onclick=null;status.textContent="";return ctx.run(popup,w);};
 await run();assert.equal(button.disabled,true);assert.equal(requests,0);
 token=true;await run();assert.equal(button.disabled,false);assert.equal(button.textContent,"Save");assert.equal(saves.length,0);
 button.onclick();assert.equal(closed,1);assert.equal(saves.length,1);assert.equal(saves[0][1],w);assert.equal(saves[0][2],false);assert.equal(saves[0][3],true);
 list=[meta];await run();assert.equal(button.disabled,true);assert.equal(button.textContent,"Already saved");
 remote={...w,notes:"changed"};await run();assert.equal(button.disabled,false);assert.equal(button.textContent,"Update saved copy");
 list=[meta,{...meta}];await run();assert.equal(button.disabled,true);
 list=[{name:"Another",waypointId:w.id}];await run();assert.equal(button.disabled,true);
 list=[];failed=true;await run();assert.equal(button.disabled,true);assert.match(status.textContent,/Could not check/);
 failed=false;pending=true;await run();assert.equal(button.disabled,true);
 pending=false;const task=run();active=null;await task;assert.equal(button.disabled,true);assert.equal(saves.length,1);
 assert.match(ui,/class="gps-dialog-button" id="wp-save" disabled>Save/);assert.match(ui,/configureInspectionSave\(popup,w\)/);
});

test("inspection Move and Save use canonical neutral, hover, focus and disabled styling",()=>{
 const ui=fs.readFileSync(path.join(__dirname,"../assets/js/waypoints-ui.js"),"utf8");
 const css=fs.readFileSync(path.join(__dirname,"../assets/css/app.css"),"utf8");
 for(const id of ["wp-move","wp-save"])assert.ok(ui.includes('class="gps-dialog-button" id="'+id+'"'));
 assert.match(css,/\.gps-suite-dialog \.gps-dialog-button,\s*\.gps-suite-dialog \.waypoint-editor button\s*\{[^}]*background:var\(--suite-surface\); color:var\(--suite-text\)/);
 assert.match(css,/\.gps-suite-dialog \.gps-dialog-button:not\(:disabled\):hover,\s*\.gps-suite-dialog \.waypoint-editor button:not\(:disabled\):hover\s*\{[^}]*color:var\(--suite-accent\);border-color:var\(--suite-accent\)/);
 assert.match(css,/\.gps-suite-dialog \.gps-dialog-button:disabled,\s*\.gps-suite-dialog \.waypoint-editor button:disabled,[^{]*\{[^}]*opacity:1; color:var\(--suite-disabled-text\); background:var\(--suite-disabled-bg\);[^}]*border-color:var\(--suite-disabled-line\);[^}]*cursor:not-allowed/);
 assert.match(css,/\.gps-suite-dialog \.gps-dialog-button:focus-visible,[^{]*\{[^}]*outline:2px solid var\(--suite-accent\)/);
});

test("category checkbox changes persist independently and roll back on failed storage",()=>{
 const vm=require("node:vm"),ui=fs.readFileSync(path.join(__dirname,"../assets/js/waypoints-ui.js"),"utf8");
 const s=storage({[W.FILTER_KEY]:"general"});
 const node=()=>({value:"",children:[],options:[],style:{},setAttribute(k,v){this[k]=v;},append(...v){this.children.push(...v);},replaceChildren(){this.children=[];this.options=[];},add(v){this.options.push(v);}});
 const ids=["waypoint-select","waypoint-filter","waypoint-action","waypoint-status","waypoint-online-manage","info-section-waypoints","waypoint-filter-summary","waypoint-visibility-status","waypoint-save-status","waypoint-filter-dialog","waypoint-filter-open","waypoint-filter-done","waypoint-filter-search","waypoint-filter-count","waypoint-filter-empty","waypoint-filter-toggle-all","waypoint-filter-title"];
 const nodes=Object.fromEntries(ids.map(k=>[k,node()]));nodes["waypoint-action"].options=[{value:"export-online"}];nodes["info-section-waypoints"].open=false;
 let renders=0;
 const ctx={W,localStorage:s,state:W.read(s),filter:W.readFilter(s),document:{getElementById:k=>nodes[k],createElement:node},Option:function(label,value){this.label=label;this.value=value;},reload(){},refresh(){renders++;},canUseSavedRecords:()=>false,setFilter(value){const next=W.saveFilter(s,value);if(!next.ok)return false;ctx.filter=next.filter;ctx.refresh();return true;},report(){}};
 vm.runInNewContext(ui.slice(ui.indexOf("  function bindInfo("),ui.indexOf("  // Leaflet contextmenu"))+";globalThis.bind=bindInfo;",ctx);
 ctx.bind();
 const boxes=Object.fromEntries(nodes["waypoint-filter"].children.map(l=>[l.children[0].value,l.children[0]]));
 assert.equal(Object.keys(boxes).length,15);assert.equal(boxes.general.checked,true);assert.equal(boxes.anchorage.checked,false);
 boxes.anchorage.checked=true;boxes.anchorage.onchange();assert.deepEqual(W.readFilter(s),["anchorage","general"]);
 boxes.general.checked=false;boxes.general.onchange();assert.deepEqual(W.readFilter(s),["anchorage"]);
 boxes.anchorage.checked=false;boxes.anchorage.onchange();assert.deepEqual(W.readFilter(s),[]);
 s.fail=true;boxes.hazard.checked=true;boxes.hazard.onchange();assert.equal(boxes.hazard.checked,false);
 assert.match(nodes["waypoint-visibility-status"].textContent,/Could not save/);assert.equal(nodes["waypoint-filter-summary"].textContent,"0 of 15");
 assert.deepEqual(W.read(s).records,[]);assert.equal(renders,4);
 const rows=nodes["waypoint-filter"].children;
 assert.deepEqual(rows.map(l=>l.children[2].textContent),Object.values(W.categories).map(c=>c.label).sort((a,b)=>a.localeCompare(b,"en")));
 for(const row of rows){const cat=W.categories[row.children[0].value],icon=row.children[1];assert.equal(icon.textContent,cat.icon);assert.equal(icon.style.backgroundColor,cat.color);assert.equal(icon["aria-hidden"],"true");}
 const all=nodes["waypoint-filter-toggle-all"];
 assert.equal(all.textContent,"Select all");
 s.fail=false;all.onclick();assert.deepEqual(W.readFilter(s),Object.keys(W.categories));assert.equal(all.textContent,"Deselect all");
 s.fail=true;all.onclick();assert.equal(all.textContent,"Deselect all");assert.equal(W.readFilter(s).length,15);assert.match(nodes["waypoint-visibility-status"].textContent,/Could not save/);
 s.fail=false;all.onclick();assert.deepEqual(W.readFilter(s),[]);assert.equal(all.textContent,"Select all");
 assert.deepEqual(W.read(s).records,[]);
});

test("loaded waypoint saved status follows selection, preserves local actions and rejects stale replies",async()=>{
 const vm=require("node:vm"),ui=fs.readFileSync(path.join(__dirname,"../assets/js/waypoints-ui.js"),"utf8");
 const first=record("first",{name:"First"}),second=record("second",{name:"Second"});
 const s=storage({[W.KEY]:JSON.stringify({version:1,records:[first,second]})});
 const node=()=>({value:"",children:[],options:[],style:{},setAttribute(k,v){this[k]=v;},append(...v){this.children.push(...v);},replaceChildren(){this.children=[];this.options=[];},add(v){this.options.push(v);if(!this.value)this.value=v.value;}});
 const ids=["waypoint-select","waypoint-filter","waypoint-action","waypoint-status","waypoint-online-manage","info-section-waypoints","waypoint-filter-summary","waypoint-visibility-status","waypoint-save-status","waypoint-filter-dialog","waypoint-filter-open","waypoint-filter-done","waypoint-filter-search","waypoint-filter-count","waypoint-filter-empty","waypoint-filter-toggle-all","waypoint-filter-title"];
 const nodes=Object.fromEntries(ids.map(k=>[k,node()]));
 const save={value:"export-online"},inspect={value:"inspect"};nodes["waypoint-action"].options=[save,inspect];
 let token=true,resolveFirst,lists=0,fail=false,busy=false,reads=[],written=[];
 const metadata={name:"Second",waypointId:second.id};
 const online={hasToken:()=>token,isPending:()=>busy,async listRecords(){busy=true;try{lists++;if(fail)throw Error("offline");if(lists===1)return await new Promise(resolve=>{resolveFirst=resolve;});return [metadata];}finally{busy=false;}},async getRecord(type,m){busy=true;try{reads.push(m);return W.toJson(second);}finally{busy=false;}}};
 for(const id of ["track-online-manage","info-views-online-manage","online-token-set","online-token-clear","online-token-status","default-online-save"])nodes[id]=node();
 const ctx={W,localStorage:s,state:W.read(s),filter:W.readFilter(s),document:{getElementById:k=>nodes[k],createElement:node,querySelector:()=>null},Option:function(label,value){this.label=label;this.value=value;},reload(){},refresh(){},NavigationLibrary:online,navigationNameKey:n=>n.toLowerCase(),saveNavigationOnline:(...args)=>written.push(args)};
 const app=fs.readFileSync(path.join(__dirname,"../assets/js/app.js"),"utf8");
 vm.runInNewContext(app.slice(app.indexOf("function readDefaultOnlineSave("),app.indexOf("// Library credentials are independent")),ctx);
 vm.runInNewContext(ui.slice(ui.indexOf("  async function checkWaypointSavedCopy("),ui.indexOf("  async function configureInspectionSave("))+ui.slice(ui.indexOf("  function bindInfo("),ui.indexOf("  // Leaflet contextmenu"))+";globalThis.bind=bindInfo;",ctx);
 ctx.bind();assert.equal(lists,0);assert.equal(nodes["waypoint-status"].textContent,"2 Loaded waypoints");
 const section=nodes["info-section-waypoints"],select=nodes["waypoint-select"],status=nodes["waypoint-save-status"];
 section.open=true;section.ontoggle();assert.equal(lists,1);assert.equal(save.disabled,true);
 const browseIds=["waypoint-online-manage","track-online-manage","info-views-online-manage","online-token-set","online-token-clear","default-online-save"];
 for(const id of browseIds)assert.equal(nodes[id].disabled,true,id);
 assert.match(nodes["waypoint-online-manage"].title,/in progress/);
 select.value="second";select.onchange();resolveFirst([]);await new Promise(setImmediate);
 assert.equal(lists,2);assert.equal(reads.length,1);assert.equal(status.textContent,"Saved copy matches this waypoint.");assert.equal(save.textContent,"Already saved");assert.equal(save.disabled,true);
 for(const id of browseIds)assert.equal(nodes[id].disabled,false,id);
 assert.equal(nodes["waypoint-online-manage"].title,"");assert.equal(lists,2,"no recursive refresh");
 select.value="first";select.onchange();await new Promise(setImmediate);assert.equal(status.textContent,"Not saved online.");assert.equal(save.disabled,false);
 fail=true;select.onchange();await new Promise(setImmediate);assert.match(status.textContent,/Could not check/);assert.equal(save.disabled,true);assert.equal(inspect.disabled,false);
 for(const id of browseIds)assert.equal(nodes[id].disabled,false,id);
 token=false;ctx.refreshSavedRecordControls();assert.match(status.textContent,/access token/);assert.equal(nodes["waypoint-online-manage"].disabled,true);assert.match(nodes["waypoint-online-manage"].title,/access token/);assert.equal(save.disabled,true);assert.equal(written.length,0);
 section.open=false;section.ontoggle();assert.equal(status.textContent,"");
});

test("cancel Browse and reopen Info restores all authenticated controls after waypoint status check",async()=>{
 const vm=require("node:vm"),ui=fs.readFileSync(path.join(__dirname,"../assets/js/waypoints-ui.js"),"utf8"),app=fs.readFileSync(path.join(__dirname,"../assets/js/app.js"),"utf8");
 const w=record("home",{name:"HOME"}),s=storage({[W.KEY]:JSON.stringify({version:1,records:[w]})});
 const meta={id:"remote",name:w.name,createdAt:time,waypointId:w.id};
 const node=()=>({value:"",children:[],options:[],style:{},setAttribute(k,v){this[k]=v;},append(...v){this.children.push(...v);},replaceChildren(){this.children=[];this.options=[];this.value="";},add(v){this.options.push(v);if(!this.value)this.value=v.value;}});
 const ids=["waypoint-select","waypoint-filter","waypoint-action","waypoint-status","waypoint-online-manage","info-section-waypoints","waypoint-filter-summary","waypoint-visibility-status","waypoint-save-status","waypoint-filter-dialog","waypoint-filter-open","waypoint-filter-done","waypoint-filter-search","waypoint-filter-count","waypoint-filter-empty","waypoint-filter-toggle-all","waypoint-filter-title","track-online-manage","info-views-online-manage","online-token-set","online-token-clear","online-token-status","default-online-save"];
 let nodes={},busy=false,lists=0,release,dialogs=0,reopened=0,reads=0;
 const reset=()=>{nodes=Object.fromEntries(ids.map(k=>[k,node()]));nodes["waypoint-action"].options=[{value:"export-online"}];nodes["info-section-waypoints"].open=true;};
 const online={hasToken:()=>true,isPending:()=>busy,async listRecords(){busy=true;try{lists++;if(lists===2)await new Promise(resolve=>{release=resolve;});return [meta];}finally{busy=false;}},async getRecord(){reads++;return W.toJson(w);}};
 const ctx={W,localStorage:s,state:W.read(s),filter:W.readFilter(s),document:{getElementById:k=>nodes[k],createElement:node,querySelector:()=>null},Option:function(label,value){this.label=label;this.value=value;},reload(){},refresh(){},NavigationLibrary:online,navigationNameKey:n=>n.toLowerCase(),onlineProgress:async(t,op)=>op(),gpsDialog:async opts=>{dialogs++;assert.equal(opts.confirmButtonText,"Select");return {isConfirmed:false};},onlineNotice:async()=>assert.fail("unexpected error"),reopenNavigationInfo(){reopened++;reset();ctx.bind();ctx.refreshSavedRecordControls(false);}};
 vm.runInNewContext(app.slice(app.indexOf("function readDefaultOnlineSave("),app.indexOf("// Library credentials are independent"))+app.slice(app.indexOf("async function manageNavigationOnline("),app.indexOf("function bindInfoSavedViews("))+ui.slice(ui.indexOf("  async function checkWaypointSavedCopy("),ui.indexOf("  async function configureInspectionSave("))+ui.slice(ui.indexOf("  function bindInfo("),ui.indexOf("  // Leaflet contextmenu"))+";globalThis.bind=bindInfo;",ctx);
 const adapter={type:"waypoints",label:"waypoint",plural:"Saved waypoints",read:()=>W.read(s)};
 await ctx.manageNavigationOnline(adapter);
 assert.equal(dialogs,1);assert.equal(reopened,1);assert.equal(lists,2);
 assert.equal(nodes["waypoint-online-manage"].disabled,true);
 release();await new Promise(setImmediate);
 assert.equal(nodes["waypoint-save-status"].textContent,"Saved copy matches this waypoint.");
 for(const id of ["waypoint-online-manage","track-online-manage","info-views-online-manage","online-token-set","online-token-clear","default-online-save"])assert.equal(nodes[id].disabled,false,id);
 assert.equal(nodes["waypoint-online-manage"].title,"");assert.equal(reads,1);assert.equal(lists,2);
 assert.equal(nodes["waypoint-action"].options[0].disabled,true);
});

test("compact category picker handles 24 categories, search, persistent selections and close without rebuilding Info",()=>{
 const vm=require("node:vm"),ui=fs.readFileSync(path.join(__dirname,"../assets/js/waypoints-ui.js"),"utf8");
 const css=fs.readFileSync(path.join(__dirname,"../assets/css/app.css"),"utf8");
 const categories=Object.fromEntries(Array.from({length:24},(_,i)=>["c"+i,{label:"Category "+String(i+1).padStart(2,"0"),icon:"◆",color:"#374151"}]));
 let stored=["c0","c23"],focus="",opened=0,closed=0;
 const node=()=>({value:"",children:[],options:[],style:{},setAttribute(k,v){this[k]=v;},append(...v){this.children.push(...v);},replaceChildren(){this.children=[];this.options=[];},add(v){this.options.push(v);}});
 const ids=["waypoint-select","waypoint-filter","waypoint-action","waypoint-status","waypoint-online-manage","info-section-waypoints","waypoint-filter-summary","waypoint-visibility-status","waypoint-save-status","waypoint-filter-dialog","waypoint-filter-open","waypoint-filter-done","waypoint-filter-search","waypoint-filter-count","waypoint-filter-empty","waypoint-filter-toggle-all","waypoint-filter-title"];
 const nodes=Object.fromEntries(ids.map(k=>[k,node()]));
 nodes["waypoint-action"].options=[{value:"export-online"}];nodes["info-section-waypoints"].open=false;
 const dialog=nodes["waypoint-filter-dialog"],search=nodes["waypoint-filter-search"];
 dialog.showModal=()=>{opened++;dialog.open=true;};dialog.close=()=>{closed++;dialog.open=false;dialog.onclose();};
 nodes["waypoint-filter-title"].focus=()=>{focus="title";};nodes["waypoint-filter-open"].focus=()=>{focus="opener";};
 const ctx={W:{...W,categories,readFilter:()=>[...stored]},localStorage:{},state:{ok:true,records:[]},filter:[...stored],document:{getElementById:k=>nodes[k],createElement:node},Option:function(){},reload(){},refresh(){},canUseSavedRecords:()=>false,setFilter(value){stored=Object.keys(categories).filter(k=>value.includes(k));ctx.filter=[...stored];return true;}};
 vm.runInNewContext(ui.slice(ui.indexOf("  function bindInfo("),ui.indexOf("  // Leaflet contextmenu"))+";globalThis.bind=bindInfo;",ctx);
 ctx.bind();assert.equal(search.hidden,false);assert.equal(nodes["waypoint-filter-summary"].textContent,"2 of 24");
 nodes["waypoint-filter-open"].onclick();assert.equal(opened,1);assert.equal(focus,"title");
 const rows=nodes["waypoint-filter"].children;assert.equal(rows.length,24);
 search.value="24";search.oninput();assert.equal(rows.filter(r=>!r.hidden).length,1);assert.equal(rows[23].children[0].checked,true);
 rows[23].children[0].checked=false;rows[23].children[0].onchange();assert.deepEqual(stored,["c0"]);
 assert.equal(nodes["waypoint-filter-count"].textContent,"1 of 24 selected");
 const all=nodes["waypoint-filter-toggle-all"];
 assert.equal(all.textContent,"Select all");all.onclick();assert.equal(stored.length,24);assert.equal(all.textContent,"Deselect all");assert.equal(rows.filter(r=>!r.hidden).length,1);
 all.onclick();assert.deepEqual(stored,[]);assert.equal(all.textContent,"Select all");
 rows[0].children[0].checked=true;rows[0].children[0].onchange();assert.deepEqual(stored,["c0"]);
 search.value="not found";search.oninput();assert.equal(nodes["waypoint-filter-empty"].hidden,false);
 search.value="";search.oninput();assert.equal(rows.filter(r=>!r.hidden).length,24);assert.equal(rows[0].children[0].checked,true);
 let stopped=false;dialog.onkeydown({stopPropagation(){stopped=true;}});assert.equal(stopped,true);
 nodes["waypoint-filter-done"].onclick();assert.equal(closed,1);assert.equal(focus,"opener");assert.deepEqual(stored,["c0"]);
 assert.match(css,/\.info-picker-list\s*\{[^}]*overflow-y:auto/);
 assert.match(css,/\.info-picker-list label\s*\{[^}]*min-height:44px[^}]*margin:0[^}]*padding:0 4px/);
 assert.match(css,/\.info-picker-layout\s*\{[^}]*max-height:min\(72dvh/);
});

const staticCategoryKeys = ["anchorage","fishing","hazard","marina","general","boat_ramp","marine_fuel","pumpout","restaurant","coffee","grocery","fuel","ev_charging","parking","lodging"];
test("static POI categories preserve legacy presentation and strict saved record round trips",()=>{
  assert.deepEqual(Object.keys(W.categories),staticCategoryKeys);
  assert.deepEqual(W.categories.marina,{label:"Marina",icon:"M",color:"#6d28d9"});
  const s=storage({gpsWaypointFilter:JSON.stringify(["anchorage","marina"])});
  const pref=s.data.get(W.FILTER_KEY);
  for(const category of staticCategoryKeys){
    const w=record(category,{name:category,category});
    assert.deepEqual(W.parseJson(W.toJson(w)),w);
    assert.ok(W.save(s,W.read(s),w).ok);
    assert.match(W.categories[category].color,/^#[0-9a-f]{6}$/);
    assert.ok(W.categories[category].icon && W.categories[category].label);
  }
  assert.equal(W.read(s).records.length,15);
  assert.deepEqual(W.readFilter(s),["anchorage","marina"]);
  assert.equal(s.data.get(W.FILTER_KEY),pref);
  assert.throws(()=>W.parseJson(JSON.stringify({format:"waypoint",version:1,waypoint:{...record(),category:"future_category"}})));
});
test("future provider adapter preserves known keys and maps unknown valid keys to General only at import",()=>{
  const w=record("provider",{category:"general",notes:"Existing note"});
  for(const key of staticCategoryKeys){const mapped=W.fromProviderWaypoint(w,key);assert.deepEqual(mapped,{...w,category:key});}
  assert.deepEqual(W.fromProviderWaypoint(w,"future_category"),{...w,category:"general",notes:"Existing note\nProvider category: future_category"});
  const full={...w,notes:"x".repeat(1000)};
  assert.deepEqual(W.fromProviderWaypoint(full,"future_category"),full);
  for(const key of ["__proto__","<script>","",null,["fuel"],"x".repeat(65)])assert.equal(W.fromProviderWaypoint(w,key),null);
  for(const bad of [{...w,lat:91},{...w,id:""},{...w,notes:null},{...w,symbol:"x"},{...w,category:null}])assert.equal(W.fromProviderWaypoint(bad,"fuel"),null);
  assert.deepEqual(w,record("provider",{category:"general",notes:"Existing note"}));
});
