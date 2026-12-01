const test=require("node:test"),assert=require("node:assert/strict");
const {createSession,createHistory}=require("../assets/js/tracking-diagnostics.js");
function harness(){
  let now=100000,mono=0,updates=0,id=0;const timers=new Map();
  const s=createSession({wall:()=>now,mono:()=>mono,schedule:(fn,ms)=>{assert.equal(ms,5000);timers.set(++id,fn);return id;},
    cancel:i=>timers.delete(i),changed:()=>updates++});
  return {s,timers,updates:()=>updates,advance(ms,run=true,wall=ms){now+=wall;mono+=ms;if(run)for(const fn of timers.values())fn();},
    events:()=>s.snapshot().events};
}
test("normal ticks and stationary callbacks internal, single timer and cleanup",()=>{
  const h=harness();h.s.start();h.s.start();assert.equal(h.timers.size,1);const before=h.updates();
  for(let i=0;i<120;i++){h.advance(5000);h.s.raw({accuracy:5});h.s.filter(null);}
  assert.equal(h.updates(),before);assert.deepEqual(h.events().map(e=>e.kind),["recording-start"]);
  h.s.stop();assert.equal(h.timers.size,0);h.s.stop();h.s.start();assert.equal(h.timers.size,1);h.s.stop();assert.equal(h.timers.size,0);
});
test("timer gap distinct from callback-only gap, recovery duration",()=>{
  const h=harness();h.s.start();h.s.raw({accuracy:9});h.advance(941000);h.s.raw({accuracy:5});let e=h.events();
  assert.equal(e.find(x=>x.kind==="execution-gap").durationMs,941000);
  assert.match(e.find(x=>x.kind==="gps-gap").message,/execution gap may overlap/);
  assert.equal(e.find(x=>x.kind==="gps-recovery").durationMs,941000);
  h.s.stop();h.s.start();h.s.raw({accuracy:8});for(let i=0;i<14;i++)h.advance(5000);
  h.s.raw({accuracy:7});e=h.events();assert.equal(e.filter(x=>x.kind==="execution-gap").length,0);
  assert.match(e.find(x=>x.kind==="gps-gap").message,/no execution gap observed/);
  assert.equal(e.find(x=>x.kind==="gps-recovery").durationMs,70000);h.s.stop();
});
test("raw callback before resumed timer and clock anomalies do not assert cause",()=>{
  const h=harness();h.s.start();h.s.raw({accuracy:5});h.advance(70000,false);h.s.raw({accuracy:5});
  assert.match(h.events().find(e=>e.kind==="gps-gap").message,/may overlap/);
  h.advance(0);assert.ok(h.events().some(e=>e.kind==="execution-gap"));
  h.advance(5000,true,3605000);assert.ok(h.events().some(e=>e.kind==="timing-anomaly"));h.s.stop();
});
test("errors coalesce, accuracy/filter recovery and lifecycle deduplication",()=>{
  const h=harness();h.s.start();h.s.error({code:3,message:"timeout"});h.advance(5000);h.s.error({code:3,message:"timeout"});
  const error=h.events().find(e=>e.kind==="geolocation-error");assert.equal(error.count,2);assert.equal(error.code,3);assert.equal(error.lastAt-error.at,5000);
  h.s.transition("wake-lock","active");h.s.transition("wake-lock","active");h.s.transition("wake-lock","released");
  h.s.transition("visibility","hidden");h.s.transition("pocket","entered");
  for(let i=0;i<14;i++){h.advance(5000);h.s.raw({accuracy:50});h.s.filter("accuracy");}
  h.s.raw({accuracy:5});h.s.filter(null);h.s.transition("pocket","exited");
  const kinds=h.events().map(e=>e.kind);for(const k of ["accuracy-degraded","accuracy-recovery","filter-anomaly","filter-recovery"])assert.ok(kinds.includes(k),k);
  assert.equal(kinds.filter(k=>k==="wake-lock").length,2);assert.ok(!kinds.includes("gps-gap"));h.s.stop();
});
test("history bound and detached snapshots",()=>{
  const h=harness();h.s.start();for(let i=0;i<2100;i++)h.s.transition("pocket",String(i));
  const snap=h.s.snapshot();assert.equal(snap.events.length,2000);assert.equal(snap.omitted,101);
  snap.events[0].message="changed";assert.notEqual(h.events()[0].message,"changed");h.s.stop();
});
test("renderer skips unchanged revisions, text-only and scroll anchor",()=>{
  function node(){return {dataset:{},children:[],scrollTop:0,offsetHeight:20,append(...a){this.children.push(...a);}};}
  const doc={createElement:node,createDocumentFragment:node},c=node();c.ownerDocument=doc;
  let writes=0;c.replaceChildren=f=>{writes++;c.children=f.children;c.children.forEach((el,i)=>el.offsetTop=i*20);};
  const render=createHistory(c),e=(id,at)=>({id,at,lastAt:at,count:1,kind:"geolocation-error",severity:"error",message:"<img onerror=bad>",code:3});
  const events=[e(1,1700000000000),e(2,1700000001000),e(3,1700000002000)];
  render({revision:1,omitted:0,events});assert.equal(c.children[0].dataset.eventId,"3");
  assert.match(c.children[0].children[1].textContent,/<img onerror=bad>/);
  c.scrollTop=22;render({revision:1,omitted:0,events});assert.equal(writes,1);
  render({revision:2,omitted:0,events:[...events,e(4,1700000003000)]});assert.equal(c.scrollTop,42);
});

test("raw Leaflet errors/fixes, precache, scoped scrolling",()=>{
  const fs=require("node:fs"),app=fs.readFileSync("assets/js/app.js","utf8"),css=fs.readFileSync("assets/css/app.css","utf8"),
    html=fs.readFileSync("index.html","utf8"),sw=fs.readFileSync("service-worker.js","utf8");
  assert.ok(app.indexOf('notify("raw",event)')<app.indexOf('recordGpsTrackFix(event);'));
  assert.match(app,/map\.on\("locationerror", event=>globalThis\.TrackingDiagnostics/);
  assert.match(app,/name!=="wheel"&&name!=="touchmove"/);assert.match(css,/\.tracking-diagnostic-history \{[^}]*touch-action:pan-y/);
  assert.ok(html.indexOf("assets/js/tracking-diagnostics.js")<html.indexOf("assets/js/app.js"));
  assert.match(sw,/assets\/js\/tracking-diagnostics\.js/);
});

test("local diagnostic schema validates, detaches, caps bytes and rejects malformed histories",()=>{
  const {toLocal,validateLocal,summary}=require("../assets/js/tracking-diagnostics.js");
  const h=harness();h.s.start();h.s.error({code:3,message:"timeout"});h.s.stop();
  const history=toLocal(h.s.snapshot());assert.equal(history.version,1);assert.equal(history.events.length,3);
  assert.match(summary(history),/3 diagnostic events · 1 warning\/error/);
  const bad=JSON.parse(JSON.stringify(history));bad.events[1].severity="injected";assert.equal(validateLocal(bad),null);
  assert.equal(validateLocal({...history,version:99}),null);
  const large={omitted:0,events:Array.from({length:2000},(_,i)=>({id:i+1,at:1000,lastAt:1000,kind:"geolocation-error",severity:"error",message:"x".repeat(500),count:1,code:3}))};
  const compact=toLocal(large);assert.ok(compact.omitted>0);assert.equal(compact.events.at(-1).id,2000);
  assert.ok(new TextEncoder().encode(JSON.stringify(compact)).length<=262144);
  assert.equal(compact.omitted+compact.events.length,2000);
});

test("post-stop review offers explicit local/cloud choices, never saves on cancellation, restores selected track",async()=>{
  const fs=require("node:fs"),vm=require("node:vm"),app=fs.readFileSync("assets/js/app.js","utf8");
  const start=app.indexOf("async function showTrackDiagnostics("),end=app.indexOf("async function showStoppedTrackReview(",start);
  assert.ok(start>=0&&end>start);
  let token=false,confirmed=false,saveCalls=0,reopens=0,changed=0,options,rendered,includeChoice=false,chosen;
  const points=[[38,-121,1000]],history={version:1,omitted:0,events:[]},record={name:"Review me",points,diagnostics:history};
  const select={options:[{value:record.name}],value:"Other",dispatchEvent(){changed++;}};
  const pane={open:false},container={textContent:""},elements={"track-saved-select":select,"info-section-recording":pane};
  const ctx={
    readTrackDiagnostics:r=>r.diagnostics||null,savedTrackMetrics:p=>p.length?{}:null,formatTrackSummary:()=>"0.00 mi · 0s",
    trackKey:t=>t.id||t.name,navigator:{onLine:true},canUseSavedRecords:()=>token,readOnlineTracks:()=>({records:[record]}),trackOnlineAdapter:()=>({}),
    saveNavigationOnline:async(_,r,_local,_direct,include)=>{assert.equal(r,record);chosen=include;saveCalls++;},reopenNavigationInfo:()=>reopens++,
    Event:class{},document:{getElementById:id=>elements[id]??(elements[id]={textContent:""})},
    Swal:{getHtmlContainer:()=>({querySelector:()=>container})},
    TrackingDiagnostics:{summary:()=>"0 diagnostic events",createHistory:()=>h=>{rendered=h;}},
    gpsDialog:async o=>{options=o;o.didOpen();elements['track-review-include'].checked=includeChoice;return {isConfirmed:confirmed,value:confirmed?o.preConfirm?.():undefined};}
  };
  vm.runInNewContext(app.slice(start,end)+";globalThis.review=showTrackDiagnostics;",ctx);
  await ctx.review(record,{stopped:true,loaded:true});assert.equal(options.confirmButtonText,"Keep Loaded");
  assert.equal(saveCalls,0);assert.equal(select.value,record.name);assert.equal(changed,1);assert.equal(rendered.version,1);
  token=true;await ctx.review(record,{stopped:true,loaded:true});assert.equal(options.confirmButtonText,"Save Online");
  assert.equal(options.denyButtonText,"Keep Loaded");assert.equal(saveCalls,0);
  confirmed=true;includeChoice=true;await ctx.review(record,{stopped:true,loaded:true});assert.equal(saveCalls,1);assert.equal(chosen,true);
  includeChoice=false;await ctx.review(record,{stopped:true,loaded:true});assert.equal(saveCalls,2);assert.equal(chosen,false);
  confirmed=false;await ctx.review({name:"Recovered recording",points,diagnostics:null},{recovery:true});
  assert.equal(options.confirmButtonText,"Close");assert.equal(pane.open,true);assert.equal(container.textContent,"History unavailable.");
  assert.equal(saveCalls,2);assert.equal(reopens,3);
});


test("Inspect returns from Tracking Diagnostics with the unsaved name",async()=>{
  const fs=require("node:fs"),vm=require("node:vm");
  const app=fs.readFileSync("assets/js/app.js","utf8");
  const field={value:""},notes={value:""},details={append(){}},record={id:"track-id",name:"Original",notes:"First note",points:[[38,-121,1000]]};
  let opened=0,shown=0,saved=0;
  const context={
    document:{getElementById:id=>id==="inspect-track-name"?field:id==="inspect-track-notes"?notes:details,createElement:()=>({})},
    savedTrackMetrics:()=>null,trackKey:track=>track.id,NavigationLibrary:require("../assets/js/navigation-library.js"),
    async gpsDialog(options){
      options.didOpen();
      assert.equal(options.denyButtonText,"Tracking Diagnostics");
      if(++opened===1){
        field.value="  New name  ";
        notes.value="One\nTwo";
        return {isDenied:true,value:options.preDeny()};
      }
      assert.equal(field.value,"  New name  ");
      assert.equal(notes.value,"One\nTwo");
      assert.equal(saved,0);
      return {isConfirmed:true,value:await options.preConfirm()};
    },
    async showTrackDiagnostics(track,options){
      assert.equal(track,record);
      assert.equal(options.backToInspect,true);
      assert.equal(track.name,"Original");
      shown++;
    }
  };
  vm.runInNewContext(app.slice(app.indexOf("function formatTrackAverageSpeed("),app.indexOf("function formatTrackElapsed("))+
    app.slice(app.indexOf("async function inspectTrack("),app.indexOf("function validLoadedTrack("))+
    ";globalThis.inspect=inspectTrack;",context);
  assert.equal(await context.inspect(record,({name,notes})=>{
    assert.equal(name,"New name");
    assert.equal(notes,"One\nTwo");
    saved++;
    return {...record,name,notes};
  }),record.id);
  assert.equal(shown,1);
  assert.equal(saved,1);
});
