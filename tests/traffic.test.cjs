const {test} = require("node:test");
const assert = require("node:assert/strict");
const {offset,nearest,projectLines}=require("../assets/js/traffic.js");
const mapStub = {getPixelOrigin:()=>({x:0,y:0}),
  project:([lat,lon])=>({subtract:()=>({x:lon*87832,y:-lat*111000})})};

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

test("same-direction speed bands meet on a bend and measured zero stays severe",()=>{
  const points=[[38,-122],[38,-121.99],[38.01,-121.98],[38.01,-121.97]];
  const sample={...regional,lines:[0,20,40].map((speed,i)=>({
    ...regional.lines[0],dir:"E",speed,baseline:100,path:points.slice(i,i+2)
  }))};
  const lines=projectLines(mapStub,regionalLines(sample),4);
  assert.deepEqual(lines.map(l=>l.label),["Severe","Heavy","Slow"]);
  for (let i=1;i<lines.length;i++) assert.deepEqual(lines[i-1].xy.at(-1),lines[i].xy[0]);
});
