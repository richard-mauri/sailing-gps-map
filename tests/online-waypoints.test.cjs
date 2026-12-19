const {test}=require("node:test");
const assert=require("node:assert/strict");
const P=require("../assets/js/online-waypoints.js"),W=require("../assets/js/waypoints.js");
const bbox={west:-122.43,south:37.77,east:-122.39,north:37.81};
const source={name:"Overture Maps Places",release:"2026-11-18.0",license:"CDLA-Permissive-2.0",attribution:"Source",url:"https://example.test"};
const s={version:1,available:true,coverage:"California",dataset_version:"2026-11-18.0-test",snapshot_at:"2026-11-18T00:00:00.000Z",registry_revision:"ca-poi-v1",category_counts:{coffee:2},sources:[source],attribution_url:"/api/poi/attribution",notice:"Unverified"};
const c={version:1,registry_revision:s.registry_revision,dataset_version:s.dataset_version,attribution_url:s.attribution_url,categories:Object.fromEntries(P.KEYS.map(k=>[k,{label:k,icon:"x",color:"#123",available:k==="coffee",native_category:k}]))};
const w={id:"poi-ovt-a",lat:37.78,lon:-122.4,name:"Example <b>cafe</b>",category:"coffee",notes:"Source: example",created:"2026-11-18T00:00:00.000Z"};
const q=P.query(bbox,["coffee"]),m=P.metadata(s,c);
const envelope={version:1,dataset_version:s.dataset_version,registry_revision:s.registry_revision,categories:["coffee"],unavailable_categories:[],records:[{provider_categories:["coffee"],waypoint:w}],truncated:false,sources:[source],attribution_url:s.attribution_url,notice:"Unverified"};
const json=(v,init={})=>new Response(JSON.stringify(v),{headers:{"Content-Type":"application/json"},...init});
test("fixed endpoints and serialized geographic constraints",()=>{
  assert.equal(P.endpoint("https://evil.test"),P.PRODUCTION);
  assert.equal(P.endpoint(P.LOOPBACK),P.LOOPBACK);
  assert.equal(P.endpoint("http://127.0.0.1:8000"),P.PRODUCTION);
  assert.ok(q.query.includes("category=coffee"));
  for(const box of [{...bbox,east:-121},{...bbox,east:-123},{...bbox,east:Infinity},{west:179,south:1,east:181,north:1.1},{west:1,south:1,east:1.5,north:1.5}])assert.equal(P.query(box,["coffee"]),null);
  assert.equal(P.query(bbox,["coffee","coffee"]),null);
  assert.equal(P.query(bbox,["coffee","fuel","grocery","lodging","parking"]),null);
});
test("metadata and complete response validation fail atomically",()=>{
  assert.deepEqual(m.keys,["coffee"]);assert.equal(P.result(envelope,m,q,W).records[0].name,w.name);
  assert.throws(()=>P.metadata(s,{...c,dataset_version:"changed"}));
  assert.throws(()=>P.metadata({...s,registry_revision:null},c));
  for(const bad of [{...envelope,dataset_version:"changed"},{...envelope,records:[...envelope.records,...envelope.records]},{...envelope,records:[{provider_categories:["coffee"],waypoint:{...w,extra:1}}]},{...envelope,records:[{provider_categories:["coffee"],waypoint:{...w,lat:30}}]},{...envelope,records:[{provider_categories:["fuel"],waypoint:w}]},{...envelope,unavailable_categories:["coffee"]},{...envelope,records:Array(201).fill(envelope.records[0])}])assert.throws(()=>P.result(bad,m,q,W));
  assert.deepEqual(P.result({...envelope,records:[]},m,q,W).records,[]);
  assert.equal(P.result({...envelope,truncated:true},m,q,W).truncated,true);
});
test("credentialless bounded GET, media type, errors, body cap",async()=>{
  const signal=new AbortController().signal;
  await P.getJSON(async(url,o)=>{
    assert.equal(url,P.PRODUCTION+"/api/poi/status");assert.equal(o.credentials,"omit");assert.equal(o.redirect,"error");assert.equal(o.method,"GET");assert.equal(o.headers,undefined);return json(s);
  },P.PRODUCTION,"status",signal);
  await assert.rejects(()=>P.getJSON(async()=>new Response("x".repeat(P.MAX_BYTES+1),{headers:{"Content-Type":"application/json"}}),P.PRODUCTION,"status",signal),e=>e.code==="invalid");
  await assert.rejects(()=>P.getJSON(async()=>new Response("{}",{headers:{"Content-Type":"text/html"}}),P.PRODUCTION,"status",signal),e=>e.code==="invalid");
  await assert.rejects(()=>P.getJSON(async()=>new Response("",{status:429,headers:{"Retry-After":"3"}}),P.PRODUCTION,"status",signal),e=>e.code==="limited"&&e.retry===3000);
});
test("online discovery has no local import operation",()=>{
  assert.equal(P.loadOne,undefined);
  assert.deepEqual(P.result(envelope,m,q,W).records,[w]);
});
const flush=async()=>{for(let i=0;i<12;i++)await new Promise(resolve=>setImmediate(resolve));};
function clock(){
  let t=1000,id=0;const pending=new Map();
  return {now:()=>t,schedule:(fn,ms)=>{pending.set(++id,{fn,at:t+ms});return id;},cancel:k=>pending.delete(k),
    async advance(ms){const end=t+ms;for(;;){const next=[...pending].sort((a,b)=>a[1].at-b[1].at)[0];if(!next||next[1].at>end)break;t=next[1].at;pending.delete(next[0]);next[1].fn();await flush();}t=end;await flush();}};
}
test("explicit opt-in, viewport debounce, stale cancellation, offline and rate cooldown",async()=>{
  const time=clock();let requests=[],resolveLate=null,mode="normal",isOnline=true;
  const ctrl=P.create({W,origin:P.LOOPBACK,online:()=>isOnline,...time,fetcher:async(url,o)=>{
    requests.push({url,signal:o.signal,time:time.now()});
    if(url.endsWith("/status"))return json(s);
    if(url.endsWith("/categories"))return json(c);
    if(mode==="late")return new Promise(resolve=>{resolveLate=resolve;});
    if(mode==="limited")return new Response("",{status:429,headers:{"Retry-After":"2"}});
    return json(envelope);
  }});
  assert.equal(requests.length,0);ctrl.moved(bbox);assert.equal(requests.length,0);
  ctrl.refresh();await flush();assert.equal(ctrl.snapshot().code,"select");assert.equal(requests.length,2);
  assert.equal(ctrl.show(["coffee"],{...bbox,east:-121}),false);assert.equal(ctrl.snapshot().enabled,false);assert.equal(requests.length,2);
  assert.equal(ctrl.show(["coffee"],bbox),true);assert.equal(ctrl.snapshot().code,"loading");await time.advance(500);assert.equal(ctrl.snapshot().code,"ready");
  assert.equal(ctrl.snapshot().records.length,1);
  ctrl.moved(bbox);await time.advance(600);assert.equal(requests.length,3);
  mode="late";ctrl.moving();ctrl.moved({...bbox,east:bbox.east+.01});await time.advance(500);
  assert.ok(resolveLate);const old=requests.at(-1);ctrl.stop();assert.equal(old.signal.aborted,true);
  resolveLate(json(envelope));await flush();assert.equal(ctrl.snapshot().code,"off");assert.equal(ctrl.snapshot().records.length,0);
  mode="normal";ctrl.refresh();await time.advance(500);assert.equal(ctrl.snapshot().code,"select");
  mode="limited";ctrl.show(["coffee"],bbox);await time.advance(500);assert.equal(ctrl.snapshot().code,"limited");
  const n=requests.length;ctrl.refresh();await time.advance(100);assert.equal(requests.length,n);
  await time.advance(2000);mode="normal";ctrl.refresh();await time.advance(500);assert.ok(requests.length>n);
  isOnline=false;ctrl.offline();assert.equal(ctrl.snapshot().records.length,0);assert.equal(ctrl.snapshot().code,"offline");
  isOnline=true;ctrl.reconnected();assert.equal(ctrl.snapshot().code,"retry");
});
test("valid unknown provider key remains general only at native import boundary",()=>{
  const x=W.fromProviderWaypoint({...w,category:"future_place"},"future_place");assert.equal(x.category,"general");assert.ok(x.notes.includes("future_place"));assert.equal(P.KEYS.includes("future_place"),false);
});

test("reopening Browse recovers failed bbox, preserves selected categories and honors cooldown",async()=>{
  const time=clock();let mode="normal",calls=0,online=true;
  const ctrl=P.create({W,origin:P.LOOPBACK,online:()=>online,...time,fetcher:async(url)=>{
    calls++;
    if(url.endsWith("/status"))return json(s);
    if(url.endsWith("/categories"))return json(c);
    if(mode==="network")throw Error("disconnected");
    if(mode==="limited")return new Response("",{status:429,headers:{"Retry-After":"2"}});
    return json(envelope);
  }});
  ctrl.openBrowse();await flush();
  assert.equal(ctrl.show(["coffee"],bbox),true);await time.advance(500);
  assert.equal(ctrl.snapshot().code,"ready");
  const healthyCalls=calls;ctrl.openBrowse();await time.advance(1000);
  assert.equal(calls,healthyCalls);
  mode="network";ctrl.moving();ctrl.moved({...bbox,east:bbox.east+.01});await time.advance(500);
  assert.equal(ctrl.snapshot().code,"network");assert.equal(ctrl.snapshot().records.length,0);
  assert.deepEqual(ctrl.snapshot().selected,["coffee"]);
  mode="normal";ctrl.openBrowse();await time.advance(1500);
  assert.equal(ctrl.snapshot().code,"ready");assert.deepEqual(ctrl.snapshot().selected,["coffee"]);
  mode="limited";ctrl.moving();ctrl.moved({...bbox,west:bbox.west-.01});await time.advance(500);
  assert.equal(ctrl.snapshot().code,"limited");
  const limitedCalls=calls;ctrl.openBrowse();await time.advance(100);
  assert.equal(calls,limitedCalls);assert.equal(ctrl.snapshot().code,"limited");
  mode="normal";await time.advance(2000);ctrl.openBrowse();await time.advance(1500);
  assert.equal(ctrl.snapshot().code,"ready");
  online=false;ctrl.offline();online=true;ctrl.reconnected();
  const reconnectCalls=calls;await time.advance(5000);assert.equal(calls,reconnectCalls);
  ctrl.openBrowse();await time.advance(1500);assert.equal(ctrl.snapshot().code,"ready");
});
test("online waypoint UI has no dedicated Retry controls",()=>{
  const fs=require("node:fs"),path=require("node:path");
  for(const file of ["app.js","online-waypoints-ui.js"]){
    const source=fs.readFileSync(path.join(__dirname,"../assets/js",file),"utf8");
    assert.doesNotMatch(source,/online-waypoint-(?:picker-)?retry/);
  }
  assert.match(fs.readFileSync(path.join(__dirname,"../assets/js/online-waypoints-ui.js"),"utf8"),/controller\.openBrowse\(\)/);
});

test("online category markers inspect read-only without pan, storage writes or repeated credits",()=>{
  const fs=require("node:fs"),path=require("node:path"),vm=require("node:vm");
  const source=fs.readFileSync(path.join(__dirname,"../assets/js/online-waypoints-ui.js"),"utf8");
  const app=fs.readFileSync(path.join(__dirname,"../assets/js/app.js"),"utf8");
  function element(tag){return {tag,children:[],append(...nodes){this.children.push(...nodes);},setAttribute(){}};}
  const markers=[],dialogs=[],layers={clearLayers(){markers.length=0;},addTo(){return this;}};
  let popup,confirm,deny,close,footer;const controlIDs=["#wp-detail","#wp-created","#wp-description","#wp-website","#wp-move","#wp-save","#wp-save-status"];
  let changed,reads=0,filter=["coffee"],loaded=[];const credit=new Set(),infoStatus={dataset:{}},stop={};
  const events={};
  const snapshot={enabled:true,records:[w],loadedCount:1,unloaded:null,code:"ready",meta:m,selected:["coffee"]};
  const mockW={...W,readFilter(){return filter;},read(){reads++;return {ok:true,records:loaded};}};
  const mockP={...P,create(options){changed=options.changed;return {snapshot:()=>snapshot};}};
  const map={createPane:()=>({style:{}}),on(){},latLngToContainerPoint:([lat,lon])=>({x:lon*10000,y:lat*10000}),panBy(){assert.fail("inspection moved map");}};
  const L={layerGroup:()=>layers,control:()=>assert.fail("unexpected floating control"),divIcon:x=>x,
    marker:(coords,options)=>({on(event,fn){assert.equal(event,"click");this.click=fn;},addTo(){markers.push(this);},bindPopup(){assert.fail("edge-clipped map popup");}})};
  const sandbox={GpsWaypoints:mockW,GpsOnlineWaypoints:mockP,map,L,controls:{attributionCtrl:{addAttribution:v=>credit.add(v),removeAttribution:v=>credit.delete(v)}},document:{createElement:element,getElementById:id=>id==="online-waypoint-status"?infoStatus:id==="online-waypoint-stop"?stop:null},localStorage:{setItem(){assert.fail("online browsing mutated storage");}},
    location:{origin:"https://feature-issue-62-poi-browser.sailing-gps-map.pages.dev"},navigator:{onLine:true},window:{addEventListener(name,fn){events[name]=fn;}},Swal:{getPopup:()=>popup,getConfirmButton:()=>confirm,getDenyButton:()=>deny,getCancelButton:()=>close,getActions:()=>footer},gpsDialog:o=>{const nodes=Object.fromEntries(controlIDs.map(k=>[k,{...element(k),hidden:true}]));popup={querySelector:k=>nodes[k]};confirm={};deny={};close={};footer={append(...buttons){this.buttons=buttons;}};o.didOpen();dialogs.push({options:o,nodes,confirm,deny,close,footer});}};
  vm.runInNewContext(app.slice(app.indexOf("function waypointInspectionOptions("),app.indexOf("const app ="))+source,sandbox);changed(snapshot);
  assert.equal(markers.length,1);assert.equal(reads,1);markers[0].click();
  assert.equal(dialogs.length,1);const first=dialogs[0];assert.equal(first.options.titleText,w.name);
  assert.equal(first.options.confirmButtonText,"Edit");assert.equal(first.options.denyButtonText,"Remove");assert.equal(first.options.cancelButtonText,"Close");assert.equal(first.options.focusCancel,true);
  assert.deepEqual(first.footer.buttons,[first.confirm,first.nodes["#wp-move"],first.nodes["#wp-save"],first.deny,first.close]);
  assert.equal(first.close.disabled,undefined);assert.equal(first.confirm.disabled,true);assert.equal(first.deny.disabled,true);assert.equal(first.nodes["#wp-move"].disabled,true);assert.equal(first.nodes["#wp-save"].disabled,true);
  assert.equal(first.nodes["#wp-move"].onclick,undefined);assert.equal(first.nodes["#wp-save"].onclick,undefined);
  assert.equal(first.options.preConfirm(),false);assert.equal(first.options.preDeny(),false);
  assert.equal(first.nodes["#wp-created"].hidden,true);assert.equal(first.nodes["#wp-description"].hidden,true);assert.equal(first.nodes["#wp-website"].hidden,true);assert.equal(first.nodes["#wp-website"].children.length,0);
  assert.equal(reads,1);assert.match([...credit][0],/Overture Maps · Foursquare · AllThePlaces/);assert.equal(infoStatus.textContent,"1 online waypoint loaded\n1 shown on chart");
  snapshot.meta={...m,sources:[...m.sources,{name:"California State Parks/DBW"}]};changed(snapshot);assert.match([...credit][0],/OpenStreetMap contributors · DBW/);assert.equal(credit.size,1);assert.equal(sandbox.hasMarinePOI(),true);snapshot.meta=m;changed(snapshot);
  snapshot.records=[{...w,website:"https://vendor.com/path"}];changed(snapshot);markers[0].click();
  const link=dialogs[1].nodes["#wp-website"].children[0];assert.equal(dialogs[1].nodes["#wp-website"].hidden,false);assert.equal(link.tag,"a");assert.equal(link.href,"https://vendor.com/path");assert.equal(link.rel,"noopener noreferrer");assert.equal(link.referrerPolicy,"no-referrer");
  const staleClick=markers[0].click;
  snapshot.records.push({...w,id:"poi-ovt-b",name:"Fuel station",category:"fuel",lon:w.lon+.01});snapshot.selected=["coffee","fuel"];snapshot.loadedCount=2;changed(snapshot);
  assert.equal(markers.length,1);assert.equal(infoStatus.textContent,"2 online waypoints loaded\n1 shown on chart");
  filter=[];events["gps-loaded-waypoints-changed"]();assert.equal(markers.length,0);assert.equal(infoStatus.textContent,"2 online waypoints loaded\n0 shown on chart");assert.equal(credit.size,0);
  staleClick();assert.equal(dialogs.length,2);
  filter=["coffee","fuel"];events["gps-loaded-waypoints-changed"]();assert.equal(markers.length,2);assert.equal(infoStatus.textContent,"2 online waypoints loaded\n2 shown on chart");assert.equal(credit.size,1);
  loaded=[w];events["gps-loaded-waypoints-changed"]();assert.equal(markers.length,1);assert.equal(infoStatus.textContent,"2 online waypoints loaded\n1 shown on chart");
  assert.deepEqual(snapshot.selected,["coffee","fuel"]);assert.equal(snapshot.records.length,2);
  changed({...snapshot,records:[]});assert.equal(markers.length,0);assert.equal(credit.size,0);assert.equal(stop.textContent,"Unload 2 online waypoints");
  changed({...snapshot,enabled:false,records:[],loadedCount:0,unloaded:2,code:"off"});assert.equal(infoStatus.textContent,"2 online waypoints unloaded.");assert.equal(infoStatus.hidden,false);assert.equal(stop.hidden,true);
  assert.doesNotMatch(source,/Load waypoint|loadOne\(|\.merge\(|revealNewCategory\(/);
  assert.match(app,/id="online-poi-full-notice"/);
  assert.match(app,/id="online-waypoint-stop" hidden>Unload online waypoints<\/button>/);
  assert.match(app,/GpsOnlineWaypoints\.endpoint\(location\.origin\)\+"\/api\/poi\/attribution"/);
});

test("online category picker uses Load while shared visibility is a separate action",()=>{
  const fs=require("node:fs"),path=require("node:path");
  const app=fs.readFileSync(path.join(__dirname,"../assets/js/app.js"),"utf8");
  assert.match(app,/id="online-waypoint-done" disabled>Load<\/button>/);
  assert.doesNotMatch(app,/id="online-waypoint-done"[^>]*>Show on chart/);
});

test("optional website is separate from native record and unsafe links are omitted",()=>{
  for(const v of ["javascript:alert(1)","https://127.0.0.1","https://host.local","https://user@vendor.com","https://vendor.com:8080","https://vendor.com/%0a","//vendor.com","https://vendor.com\\evil.org",null,123]){
    assert.equal(P.website(v),null);
    assert.deepEqual(P.result({...envelope,records:[{...envelope.records[0],website:v}]},m,q,W).records,[w]);
  }
  const website="https://vendor.com/a%20b";
  assert.equal(P.website(website),website);
  assert.deepEqual(P.result({...envelope,records:[{...envelope.records[0],website}]},m,q,W).records,[{...w,website}]);
  assert.throws(()=>P.result({...envelope,records:[{...envelope.records[0],unknown:true}]},m,q,W));
});

test("personal waypoint filter changes dispatch the shared redraw event",()=>{
 const fs=require("node:fs"),path=require("node:path");
 const source=fs.readFileSync(path.join(__dirname,"../assets/js/waypoints-ui.js"),"utf8");
 assert.match(source,/window\.dispatchEvent\(new Event\("gps-loaded-waypoints-changed"\)\)/);
 assert.match(source,/filter = result\.filter; refresh\(\); return true;/);
});


test("regional marine metadata and native records coexist with terrestrial categories",()=>{
 const marineSource={name:"California State Parks/DBW",release:"2026-09-25",license:"Redistribution not cleared",attribution:"Local study only",url:"https://dbw.parks.ca.gov/ConditionsOfUse"};
 const version="2026-11-18.0-ca-terrestrial-v1-"+"a".repeat(64)+"-web-"+"b".repeat(64)+"-marine-"+"c".repeat(64);
 const status={...s,dataset_version:version,category_counts:{coffee:2,marina:234,boat_ramp:151,marine_fuel:80},sources:[source,marineSource]};
 const cats={...c,dataset_version:version,categories:Object.fromEntries(Object.entries(c.categories).map(([k,v])=>[k,{...v,available:status.category_counts[k]>0}]))};
 const meta=P.metadata(status,cats),query=P.query(bbox,["marina","coffee"]);
 assert.ok(meta.keys.includes("marina"));assert.ok(!meta.keys.includes("pumpout"));
 const marine={...w,id:"poi-marine-"+"a".repeat(64),category:"marina",name:"Marina",created:"2026-09-25T00:00:00Z"};
 const result=P.result({...envelope,dataset_version:version,categories:query.categories,sources:status.sources,records:[{provider_categories:["marina"],waypoint:marine,website:"https://vendor.com"},{provider_categories:["coffee"],waypoint:w}]},meta,query,W);
 assert.equal(result.records[0].category,"marina");assert.equal(result.records[0].website,"https://vendor.com");assert.equal(result.records[1].category,"coffee");
});

 test("screen-space connected components retain each record once and split at larger zoom",()=>{
 const items=[{id:"a",x:0,y:0},{id:"b",x:30,y:0},{id:"c",x:60,y:0},{id:"d",x:200,y:10}];
 assert.deepEqual(P.cluster(items).map(g=>g.map(x=>x.id)),[["a","b","c"],["d"]]);
 assert.deepEqual(P.cluster(items.map(x=>({...x,x:x.x*2,y:x.y*2}))).map(g=>g.length),[1,1,1,1]);
 assert.equal(P.cluster([{x:0,y:0},{x:0,y:0}])[0].length,2);assert.deepEqual(P.cluster([]),[]);
 });
 test("selector and Info feedback have explicit themed status and viewport guard",()=>{
 const fs=require("node:fs"),path=require("node:path");const read=x=>fs.readFileSync(path.join(__dirname,"..",x),"utf8");
 const ui=read("assets/js/online-waypoints-ui.js"),app=read("assets/js/app.js"),css=read("assets/css/app.css");
 assert.match(app,/id="online-waypoint-viewport" class="online-waypoint-status"/);assert.match(ui,/done.disabled=!eligible/);assert.match(ui,/P.viewport\(current\)/);assert.match(ui,/formatChartViewportRange\(current\)/);assert.match(ui,/P.suggestedViewport\(current\)/);assert.doesNotMatch(ui,/square degrees|0\.125/);assert.match(ui,/controller.show\(draft,bounds\(\)\)/);assert.match(ui,/openClusterList\(records\)/);assert.match(ui,/map.setView\(\[lat,lon\],target\)/);assert.match(css,/\.online-waypoint-cluster-icon span/);assert.doesNotMatch(ui+css,/online-waypoint-badge/);
 });

 test("one bounded complete geographic cache retains loaded count, filters locally and unloads exactly",async()=>{
  const time=clock();let bboxCalls=0;
  const second={...w,id:"poi-ovt-b",lon:-122.42};
  const ctrl=P.create({W,origin:P.LOOPBACK,...time,fetcher:async(url)=>{
    if(url.endsWith("/status"))return json(s);
    if(url.endsWith("/categories"))return json(c);
    bboxCalls++;return json({...envelope,records:[...envelope.records,{provider_categories:["coffee"],waypoint:second}]});
  }});
  ctrl.openBrowse();await flush();ctrl.show(["coffee"],bbox);await time.advance(500);
  assert.equal(bboxCalls,1);assert.equal(ctrl.snapshot().loadedCount,2);
  const inner={west:-122.41,south:37.775,east:-122.395,north:37.79};
  ctrl.moving();ctrl.moved(inner);await time.advance(1000);
  assert.equal(bboxCalls,1);assert.equal(ctrl.snapshot().loadedCount,2);assert.deepEqual(ctrl.snapshot().records,[w]);
  ctrl.moving();ctrl.moved(bbox);await time.advance(1000);
  assert.equal(bboxCalls,1);assert.equal(ctrl.snapshot().records.length,2);
  ctrl.moving();ctrl.moved({...bbox,east:bbox.east+.01});await time.advance(500);
  assert.equal(bboxCalls,2);assert.equal(ctrl.snapshot().loadedCount,2);
  ctrl.stop();assert.equal(ctrl.snapshot().loadedCount,0);assert.equal(ctrl.snapshot().unloaded,2);
  ctrl.moved(bbox);await time.advance(1000);assert.equal(bboxCalls,2);
 });
 test("truncated and partial results are not reused for a smaller viewport; complete empty coverage is",async()=>{
  for(const kind of ["truncated","partial","empty"]){
    const time=clock();let calls=0;
    const ctrl=P.create({W,origin:P.LOOPBACK,...time,fetcher:async(url)=>{
      if(url.endsWith("/status"))return json(s);
      if(url.endsWith("/categories"))return json(c);
      calls++;
      return json({...envelope,records:[],truncated:kind==="truncated",unavailable_categories:kind==="partial"?["coffee"]:[]});
    }});
    ctrl.openBrowse();await flush();ctrl.show(["coffee"],bbox);await time.advance(500);
    ctrl.moving();ctrl.moved({...bbox,west:bbox.west+.005});await time.advance(500);
    assert.equal(calls,kind==="empty"?1:2);
    ctrl.stop();assert.equal(ctrl.snapshot().unloaded,0);
  }
 });

test("viewport guidance gives a conservative valid target without changing exact query limits",()=>{
 for(const b of [{west:-123,south:37,east:-121,north:38},{west:-122,south:37,east:-121.2,north:37.1},{west:-122,south:37,east:-121.6,north:37.4},{west:-122,south:65,east:-121,north:66}]){
   assert.equal(P.viewport(b),null);
   const target=P.suggestedViewport(b);assert.ok(target);assert.ok(P.viewport(target));
   assert.ok(target.east-target.west<b.east-b.west);
   assert.ok(target.north-target.south<b.north-b.south);
   assert.ok(Math.abs((target.east-target.west)/(target.north-target.south)-(b.east-b.west)/(b.north-b.south))<1e-8);
 }
 assert.deepEqual(P.suggestedViewport(bbox),bbox);
 assert.equal(P.suggestedViewport({west:179,south:37,east:181,north:38}),null);
 assert.equal(P.suggestedViewport(null),null);
});

const hybrid = require("../assets/js/street-search.js");
const directions = require("../assets/js/street-directions.js");

test("whole-category matching respects named and explicitly distant destinations", async () => {
  for (const key of P.KEYS) assert.equal(hybrid.category(W.categories[key].label), key);
  assert.equal(hybrid.category(" Boat-launch "), "boat_ramp");
  assert.equal(hybrid.category("boat ramps"), "boat_ramp");
  const names = ["Antioch Marina", "Costco", "200 H Street, Antioch", "Portland International Airport, Oregon"];
  let reads = 0;
  const client = directions.create(hybrid.create({
    search: ({query}) => [{name: query, position: {lat: 45, lon: -122}, address: "example"}]
  }, () => { reads++; }, () => {}));
  for (const name of names) {
    const [item] = await client.search(name, {lat: 37.993, lon: -121.81});
    assert.equal(item.name, name);
    assert.equal(item.source, "Stadia");
  }
  assert.equal(reads, 0);
});

test("local category matches come first, remove close duplicates and limit by actual miles", () => {
  const bias = {lat: 37.993, lon: -121.81};
  const item = (name, distance) => ({name, position: {lat: bias.lat + distance / 69, lon: bias.lon}});
  const rows = hybrid.combine(bias,
    [item("Far", 9), item("Boat Ramp", 2), item("Corner", 11)],
    [item("boat-ramp", 2.01), item("Boat Ramp", 3), item("Text", 1), item("Remote", 40)], 10);
  assert.deepEqual(rows.map(r => r.name), ["Boat Ramp", "Far", "Text", "Boat Ramp"]);
  assert.equal(hybrid.combine(bias, rows, [], 2).length, 2);
  assert.equal(hybrid.miles(bias, bias), 0);
  assert.equal(hybrid.area(bias, "boat_ramp").categories[0], "boat_ramp");
});

test("hybrid search validates provider envelopes and discloses partial results", async () => {
  const reads = [];
  let note, failLocal = false, failText = false;
  const read = async path => {
    reads.push(path);
    if (failLocal) throw new Error("limited");
    if (path === "status") return s;
    if (path === "categories") return c;
    return {...envelope, truncated: true};
  };
  const client = directions.create(hybrid.create({search: async () => {
    if (failText) throw new Error("offline");
    return [{name: "Other", address: "", position: {lat: w.lat, lon: w.lon}}];
  }}, read, text => { note = text; }));
  const run = () => client.search("coffee", {lat: w.lat, lon: w.lon});
  const rows = await run();
  assert.deepEqual(rows.map(row => row.source), ["SailingGo", "Stadia"]);
  assert.equal(rows[0].notes, undefined);
  assert.match(note, /Partial category/);
  assert.equal(reads.length, 3);
  assert.match(reads[2], /category=coffee&limit=200$/);
  failText = true;
  assert.equal((await run())[0].source, "SailingGo");
  assert.match(note, /Stadia unavailable/);
  failLocal = true;
  await assert.rejects(run(), /SailingGo unavailable.*Stadia unavailable/);
  failText = false;
  assert.equal((await run())[0].source, "Stadia");
  assert.match(note, /SailingGo unavailable/);
});
