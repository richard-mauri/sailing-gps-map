const {test} = require("node:test");
const assert = require("node:assert/strict");
const {segments,classify,inspectLine} = require("../tools/traffic-preview/reference.js");
const {offset,nearest,projectLines}=require("../assets/js/traffic.js");
const {roads} = require("../assets/js/traffic-roads.json");
const archive = require("../assets/js/traffic-archive.json");
const mapStub = {getPixelOrigin:()=>({x:0,y:0}),
  project:([lat,lon])=>({subtract:()=>({x:lon*87832,y:-lat*111000})})};

test("all eight former gaps close, including around Railroad Avenue in Pittsburg", () => {
  const result = segments(roads,archive.stations);
  const projected = projectLines(mapStub,result,4);
  for (const dir of ["E","W"]) {
    const side = projected.filter(p=>p.dir===dir);
    const ids = new Set(side.flatMap(p=>[p.a.id,p.b.id]));
    assert.equal(ids.size,dir==="E"?20:19);
    assert.ok(side.some(s=>s.path.length>4));
    side.forEach((s,i) => {
      assert.equal(s.a.dir,dir);
      assert.equal(s.b.dir,dir);
      assert.equal(s.path[0][1]<s.path.at(-1)[1],dir==="E");
      if (i) {
        assert.equal(side[i-1].stop,s.start);
        assert.deepEqual(side[i-1].xy.at(-1),s.xy[0]);
      }
    });
  }
  assert.ok(result.some(s=>s.label==="Heavy"));
  assert.ok(result.some(s=>s.label==="Free flowing"));
});

test("bands respect threshold boundaries, measured zero and missing quality",()=>{
  const sample = {observed:50,baseline:100,speed:0};
  for (const [speed,label] of [[0,"Severe"],[20,"Heavy"],[40,"Slow"],[60,"Moderate"],[80,"Free flowing"]])
    assert.equal(classify({...sample,speed}).label,label);
  for (const fields of [{speed:null},{observed:49},{observed:101},{baseline:0},{speed:NaN}])
    assert.equal(classify({...sample,...fields}),null);
});

const site = {dir:"E",speed:30,observed:100,baseline:65};
test("three miles is inclusive, larger gaps stay open even with unreliable readings",()=>{
  const limit = 3*1609.344;
  const at = meters=>({...site,meters});
  const side = gap=>segments(roads,[at(gap),at(0),{...at(2000),observed:0},{...at(0),observed:55}]);
  assert.equal(side(limit)[0].stop,limit);
  const [a,b] = side(limit+.01);
  assert.ok(b.start-a.stop > 4000);
  assert.equal(a.stop,402.336);
  assert.equal(a.a.observed,100);
});

test("changing baselines split the line exactly at speed-ratio crossings",()=>{
  const pair=[{...site,meters:1000,speed:0,baseline:50},{...site,meters:4000,speed:75,baseline:75}];
  const spans=segments(roads,pair).filter(p=>p.a!==p.b);
  assert.deepEqual(spans.map(p=>p.label),["Severe","Heavy","Slow","Moderate","Free flowing"]);
  spans.slice(0,-1).forEach((p,i)=>{
    const t=(p.stop-1000)/3000;
    assert.ok(Math.abs(75*t/(50+25*t)-(i+1)*.2)<1e-10);
  });
});

test("taps use road distance along bends and identify estimated speeds and their sources",()=>{
  const a={...site,id:"A",meters:1000,speed:55},b={...site,id:"B",meters:4000,speed:70};
  const line={a,b,dir:"E",meters:[1000,2000,4000],xy:[{x:0,y:0},{x:10,y:0},{x:10,y:20}]};
  const tap=inspectLine(line,{x:10,y:5});
  assert.equal(tap.speed,"62.5");
  assert.match(tap.source,/Estimated between stations A and B/);
  assert.match(inspectLine(line,{x:0,y:0}).source,/Station A/);
  assert.equal(tap.label,"Free flowing");
});

test("display offsets separate opposite traffic and identify the nearest stroke",()=>{
  const points = [{x:0,y:0},{x:20,y:0}];
  const east = offset(points,4), west = offset(points.reverse(),4);
  assert.equal(nearest(east,{x:5,y:4}).d,0);
  assert.equal(nearest(west,{x:5,y:4}).d,8);
  assert.equal(nearest(east,{x:23,y:8}).d,5);
});
test("clear lines and tap targets at zoom start, redraw once after settling, preserve pans", () => {
  const {layerEvents} = require("../assets/js/traffic.js");
  let children = ["path","hit"], draws = 0;
  const events = layerEvents({replaceChildren(...nodes) { children = nodes; }}, () => {
    draws++;
    children = ["path","hit"];
  });
  const fire = name => events[name]?.();
  for (const sequence of [["zoom","zoomend","moveend","viewreset"], ["zoom","zoom","moveend"]]) {
    draws = 0;
    fire("zoomstart");
    assert.deepEqual(children,[]);
    let settled = false;
    for (const event of sequence) {
      if (event === "moveend") settled = true;
      fire(event);
      assert.deepEqual(children, settled ? ["path","hit"] : []);
    }
    assert.equal(draws,1);
    assert.deepEqual(children,["path","hit"]);
  }
  fire("movestart");
  fire("move");
  assert.deepEqual(children,["path","hit"]);
  fire("moveend");
  assert.equal(draws,2);
});

test("closely spaced road vertices preserve a stable right-of-travel offset",()=>{
  const {projectPath} = require("../assets/js/traffic.js");
  const map = {
    getPixelOrigin:()=>({x:300,y:20}),
    project:([lat,lon])=>({subtract:o=>({x:lon-o.x,y:lat-o.y})})
  };
  const points = projectPath(map,[[20,300],[20,300.125],[20,300.25],[20,301]]);
  assert.deepEqual(offset(points,4).map(p=>p.y),[4,4,4,4]);
  assert.equal(points[1].x,.125);
});

test("the historical westbound closure follows SR-4 and replaces speed hits only there",()=>{
  const {sampleClosure:c} = require("../tools/traffic-preview/reference.js");
  const original = segments(roads,archive.stations);
  const demo = segments(roads,archive.stations,[c]);
  const east = lines=>lines.filter(p=>p.dir==="E");
  assert.deepEqual(east(demo),east(original));
  const projected = projectLines(mapStub,demo,3);
  const blocks = projected.filter(p=>p.closure);
  assert.equal(blocks.length,1);
  const [block] = blocks;
  assert.ok(block.path.length>4);
  assert.equal(block.dir,"W");
  assert.equal(block.start,c.start);
  assert.equal(block.stop,c.stop);
  const hit = inspectLine(block,block.xy[2]);
  assert.equal(hit.closure.to,"Railroad Avenue");
  assert.equal(hit.d,0);
  assert.equal(hit.speed,undefined);
  for (const p of demo.filter(p=>p.dir==="W" && !p.closure)) {
    assert.ok(p.stop<=c.start || p.start>=c.stop);
    assert.ok(p.b.meters<c.start || p.a.meters>c.stop);
  }
  assert.deepEqual(segments(roads,archive.stations,[{...c,state:"ended"}]),original);
  assert.equal(segments(roads,[],[c]).length,1);
});

const {regionalLines,inspectLine:inspectRegional} = require("../assets/js/traffic.js");
const regional = require("../assets/js/traffic-regional.json");

test("regional sample carries only orange and red station speeds across all four directions",()=>{
  const lines=regionalLines(regional);
  assert.equal(new Set(lines.map(p=>p.station)).size,195);
  assert.equal(new Set(lines.map(p=>p.route)).size,17);
  assert.deepEqual(new Set(lines.map(p=>p.dir)),new Set("EWNS"));
  assert.deepEqual(new Set(lines.map(p=>p.label)),new Set(["Slow","Heavy","Severe"]));
  for (const p of lines) {
    const q=inspectRegional({...p,xy:[{x:0,y:0},{x:1,y:1}]},{x:.9,y:.9});
    assert.equal(q.speed,p.speed.toFixed(1));
    assert.equal(q.route,p.route);
    assert.ok(q.source.includes(p.station));
    if (p.route===4) assert.equal(p.path[0][1]<p.path.at(-1)[1],p.dir==="E");
  }
});

test("invalid timestamps, paths, speeds and non-congested samples fail closed",()=>{
  const line=regional.lines[0];
  for (const change of [{speed:-1},{speed:60,baseline:100},{path:[[38,-122]]},
    {path:[[38,-122],[NaN,-122]]},{dir:"?"},{baseline:null}])
    assert.throws(()=>regionalLines({...regional,lines:[{...line,...change}]}));
  assert.throws(()=>regionalLines({...regional,start:"bad"}));
});

const {districtData,monitor,noticeText}=require("../assets/js/traffic.js");
const epoch=Date.parse("2026-12-22T00:50:00Z");
const district=(id,minutesAgo,lines)=>({district:id,stations:2,barriers:0,lines,
  end:new Date(epoch-minutesAgo*60000).toISOString(),reported:new Date(epoch-120000).toISOString()});
const feed=()=>({districts:[{...district("4",10,[regional.lines[0]]),reported:new Date(epoch-600000).toISOString()},district("5",5,[regional.lines[1]])],unavailable:["3","10"]});

test("delayed speeds retain lines until 45 minutes with current closure data",()=>{
  assert.equal(noticeText(null),"Checking traffic…");
  assert.equal(noticeText([]),"Traffic unavailable");
  const body=feed();
  body.districts[0]=district("4",40,[regional.lines[0]]);
  const rows=ms=>districtData(body,epoch+ms,new Map());
  assert.equal(rows(299999)[0].lines.length,1);
  assert.equal(noticeText(rows(299999)),"Traffic delayed");
  assert.equal(noticeText(rows(300000)),"Partial traffic data");
  assert.equal(noticeText(Array(4).fill({delayed:false})),"");
  assert.deepEqual(rows(300000).map(r=>r.district),["5"]);
});

test("delay begins on timer without waiting for the next fetch",async()=>{
  let time=epoch,paint,wait,latest;
  const body=feed();
  body.districts[0]=district("4",10,[regional.lines[0]]);
  const host={setTimeout(fn,ms){paint=fn;wait=ms;},clearTimeout(){},setInterval(){},clearInterval(){},
    addEventListener(){},removeEventListener(){},fetch:async()=>Response.json(body)};
  host.document=host;
  const stop=monitor((_,rows)=>latest=noticeText(rows),host,()=>time);
  await new Promise(resolve=>setImmediate(resolve));
  assert.equal(latest,"Partial traffic data");
  assert.equal(wait,300000);
  time+=wait;
  paint();
  assert.equal(latest,"Traffic delayed");
  stop();
});

test("independent district freshness, empty lines, invalid geometry and rollback",()=>{
  const latest=new Map(),body=feed();
  assert.equal(districtData(body,epoch,latest).length,2);
  assert.deepEqual(districtData(body,epoch+300000,latest).map(x=>x.district),["5"]);
  body.districts[1].end=body.districts[0].end;
  assert.deepEqual(districtData(body,epoch,latest).map(x=>x.district),["4"]);
  delete body.districts[0].lines;
  body.districts[1].lines=[{}];
  const rows=districtData(body,epoch,new Map());
  assert.equal(rows.length,1);
  assert.deepEqual(rows[0].lines,[]);
  body.districts[0].reported=new Date(epoch-900000).toISOString();
  assert.equal(districtData(body,epoch,new Map()).length,0);
  body.unavailable.push("4");
  assert.throws(()=>districtData(body,epoch,new Map()));
});

test("regional polling expires paths independently, clears on failure and ignores late responses",async()=>{
  const flush=()=>new Promise(resolve=>setImmediate(resolve));
  let now=epoch,tick,latest,late,signal,calls=0;
  const timers=new Map(),events={};
  const host={setInterval(fn,ms){assert.equal(ms,300000);tick=fn;return 1;},clearInterval(){tick=null;},
    setTimeout(fn,ms){timers.set(fn,ms);return fn;},clearTimeout(fn){timers.delete(fn);},
    addEventListener(k,f){events[k]=f;},removeEventListener(k){delete events[k];},
    fetch:async(url,options)=>{
      calls++;
      assert.equal(url,"https://traffic.themauris.org/api/traffic/regional");
      assert.equal(options.mode,"cors");
      assert.equal(options.credentials,"omit");
      assert.equal(options.referrerPolicy,"no-referrer");
      assert.equal(options.cache,"no-store");
      signal=options.signal;
      if(calls===2)return new Response(null,{status:503});
      if(calls===4)return new Promise(resolve=>late=resolve);
      return Response.json(feed());
    }};
  host.document=host;
  const stop=monitor(lines=>latest=lines,host,()=>now);
  await flush();
  assert.equal(latest.length,2);
  now+=300000;
  assert.deepEqual([...timers.values()],[300000]);
  [...timers.keys()][0]();
  assert.deepEqual(latest.map(l=>l.district),["5"]);
  await tick();
  assert.deepEqual(latest,[]);
  await events.online();
  assert.equal(latest.length,1);
  const pending=tick();
  stop();
  assert.ok(signal.aborted);
  late(Response.json({districts:[],unavailable:["3","4","5","10"]}));
  await pending;
  assert.equal(latest.length,1);
  assert.equal(tick,null);
  assert.equal(timers.size,0);
  assert.deepEqual(events,{});
});
