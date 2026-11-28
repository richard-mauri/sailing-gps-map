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
function store(){const v=new Map();return {getItem:k=>v.get(k)??null,setItem:(k,x)=>v.set(k,x)};}
test("explicit single local load retains native schema; duplicate and failed write preserve records",()=>{
  const storage=store();
  assert.equal(P.loadOne(W,storage,w).ok,true);assert.deepEqual(W.read(storage).records,[w]);
  assert.equal(P.loadOne(W,storage,w).ok,false);
  assert.equal(P.loadOne(W,storage,{...w,id:"other"}).ok,false);
  const before=storage.getItem(W.KEY);storage.setItem=()=>{throw Error("blocked");};
  assert.equal(P.loadOne(W,storage,{...w,id:"other",name:"different"}).ok,false);assert.equal(storage.getItem(W.KEY),before);
  const full=store();full.setItem(W.KEY,JSON.stringify({version:1,records:Array.from({length:W.LIMIT},(_,i)=>({...w,id:"id-"+i,name:"n-"+i}))}));
  assert.equal(P.loadOne(W,full,w).ok,false);assert.equal(W.read(full).records.length,W.LIMIT);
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
  assert.equal(ctrl.show(["coffee"],bbox),true);await time.advance(500);assert.equal(ctrl.snapshot().code,"ready");
  assert.equal(ctrl.snapshot().records.length,1);
  ctrl.moved(bbox);await time.advance(600);assert.equal(requests.length,3);
  mode="late";ctrl.moving();ctrl.moved(bbox);await time.advance(500);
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
  mode="network";ctrl.moving();ctrl.moved(bbox);await time.advance(500);
  assert.equal(ctrl.snapshot().code,"network");assert.equal(ctrl.snapshot().records.length,0);
  assert.deepEqual(ctrl.snapshot().selected,["coffee"]);
  mode="normal";ctrl.openBrowse();await time.advance(1500);
  assert.equal(ctrl.snapshot().code,"ready");assert.deepEqual(ctrl.snapshot().selected,["coffee"]);
  mode="limited";ctrl.moving();ctrl.moved(bbox);await time.advance(500);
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
