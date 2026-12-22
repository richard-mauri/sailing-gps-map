import {test} from 'node:test';
import assert from 'node:assert/strict';
import {normalize,serve,TrafficState} from '../worker/traffic.mjs';
import sites from '../worker/sr4-sites.json' with {type:'json'};
import archive from '../assets/js/traffic-archive.json' with {type:'json'};
import geometry from '../assets/js/traffic-roads.json' with {type:'json'};
import traffic from '../tools/traffic-preview/reference.js';

const stamp = '12/20/2026 06:20:00';
const end = Date.parse('2026-12-20T14:25:00Z');
const row = (id='400615',speed=0,count=40,quality=100)=>
  [id,337,'.0651',speed,139,2,66,'',0,count,quality].join(',')+'\n';
const raw = stamp+'\n'+row();
const data = normalize(raw,end);
test('SR-4 site index excludes sample readings, keeps measured zero and rejects poor quality',()=>{
  assert.deepEqual(sites,archive.stations.map(({id,dir,meters,baseline})=>({id,dir,meters,baseline})));
  assert.deepEqual(data,{end,stations:[{...sites[0],speed:0,observed:100}]});
  for (const args of [[''],[121],[-1],[1,0],[1,1,49],[1,1,101],[1,'']])
    assert.deepEqual(normalize(raw+row('402205',...args)+row('999'),end),data);
  assert.equal(normalize(raw+row('402205',55,2,50),end).stations.length,2);
});
test('Pacific interval end, DST, malformed input and freshness boundaries',()=>{
  const summer = Date.parse('2026-07-20T13:25:00Z');
  assert.equal(normalize(raw.replace('12/','07/'),summer).end,summer);
  for (const text of [raw+row(),raw+'1,2\n',raw.replace(stamp,'02/30/2026 06:20:00')])
    assert.throws(()=>normalize(text,end));
  for (const [wall,utc] of [['11/01/2026 01:20:00','2026-11-01T08:25Z'],
    ['03/08/2026 02:20:00','2026-03-08T10:25Z']])
    assert.throws(()=>normalize(raw.replace(stamp,wall),Date.parse(utc)),/ambiguous/);
  assert.throws(()=>normalize(raw,end-1));
  assert.throws(()=>normalize(raw,end+900000));
  assert.deepEqual(normalize(raw,end+899999),data);
});

const url = 'https://example.org/api/traffic/sr4';
const enabled = {TRAFFIC_ENABLED:'true'};
const closureUrl='https://cwwp2.dot.ca.gov/data/d4/lcs/lcsStatusD04.json';
function report(time,active=false,ended=null) {
  return {data:[{lcs:{index:'event',recordTimestamp:{recordEpoch:String(time/1000)},
    location:{travelFlowDirection:'West',
      begin:{beginDistrict:'4',beginRoute:'SR-4',beginLocationName:'Loveridge Rd',
        beginLongitude:'-121.867030',beginLatitude:'38.011947'},
      end:{endDistrict:'4',endRoute:'SR-4',endLocationName:'Railroad Ave',
        endLongitude:'-121.889449',endLatitude:'38.017150'}},
    closure:{facility:'Mainline',typeOfClosure:'Full',lanesClosed:'All',typeOfWork:'Investigation',
      code1097:{isCode1097:String(active),code1097Timestamp:{code1097Epoch:String(end/1000-60)}},
      code1098:{isCode1098:String(!!ended),code1098Timestamp:{code1098Epoch:String(ended/1000)}},
      code1022:{isCode1022:'false'}}}}]};
}
function memory() {
  const records=new Map();
  return {get:key=>structuredClone(records.get(key)),put:(key,data)=>records.set(key,structuredClone(data))};
}
const worker=(download,now,storage=memory())=>{
  const object=new TrafficState({storage});
  return {...enabled,TRAFFIC_STATE:{idFromName:name=>name,get:id=>({
    fetch(url){
      assert.equal(id,'sr4');
      assert.equal(url,'https://traffic.internal/sr4');
      return object.snapshot(download,now);
    }
  })}};
};

test('disabled by default, same origin, no user data upstream, shared cache',async()=>{
  let now=end,calls=0;
  const env=worker((target,options)=>{
    calls++;
    assert.equal(options.headers,undefined);
    assert.equal(options.redirect,'manual');
    if(target===closureUrl) return Response.json(report(end));
    assert.equal(target,'https://pems.dot.ca.gov/feeds/D4/Data/5min/5minagg_latest.txt');
    return new Response(raw);
  },()=>now);
  assert.equal((await serve(new Request(url),{})).status,404);
  assert.equal((await serve(new Request(url),enabled)).status,503);
  assert.equal((await serve(new Request(url+'?lat=1'),env)).status,404);
  assert.equal((await serve(new Request(url,{method:'POST'}),env)).status,405);
  assert.equal((await serve(new Request(url,{headers:{Origin:'https://elsewhere.example'}}),env)).status,403);
  assert.equal(calls,0);
  const get=()=>serve(new Request(url,{headers:{Cookie:'private'}}),env);
  const [r,b]=await Promise.all([get(),get()]);
  for (const res of [r,b,await get()]) {
    assert.deepEqual(await res.json(),{...data,reported:end,barriers:[]});
    assert.equal(res.headers.get('cache-control'),'no-store');
  }
  assert.equal(calls,2);
  now+=900000;
  assert.equal((await get()).status,503);
  assert.equal(calls,4);
});
test('invalid speeds preserve current closures, failed closure feed suppresses speeds',async()=>{
  for (const response of [new Response('',{status:502}),new Response('bad\n'),new Response(raw.trim())]){
    const env=worker(t=>t===closureUrl?Response.json(report(end,true)):response,()=>end);
    const result=await (await serve(new Request(url),env)).json();
    assert.equal(result.end,null);
    assert.equal(result.barriers[0].state,'closed');
    assert.deepEqual(result.stations,[]);
  }
  for (const feed of [{data:[]},report(end-900000),report(end+1000),{data:[{},{}]}]){
    const env=worker(t=>t===closureUrl?Response.json(feed):new Response(raw),()=>end);
    assert.equal((await serve(new Request(url),env)).status,503);
  }
});

test('Worker to map, expiry during outage, reconnect, late response after disable',async()=>{
  let now=end,fail=false,pending,signal,delay;
  const events = {},timers = new Map(),updates = [];
  const host = {
    addEventListener:(key,f)=>events[key]=f,removeEventListener:key=>delete events[key],
    setInterval(f,ms){assert.equal(ms,300000);events.poll=f;return 'poll';},
    clearInterval(key){delete events[key];},
    setTimeout(f,ms){timers.set(f,ms);return f;},clearTimeout:f=>timers.delete(f),
    fetch(path,options){
      assert.equal(path,'/api/traffic/sr4');
      assert.equal(options.credentials,'omit');
      signal=options.signal;
      if (delay) return new Promise(resolve=>pending=resolve);
      if (fail) throw Error();
      return serve(new Request(url),worker(t=>t===closureUrl?Response.json(report(now)):
        new Response(raw.replace('06:20',now===end?'06:20':'06:35')),()=>now));
    }
  };
  host.document=host;
  const stop=traffic.monitor(geometry.roads,(lines,time)=>updates.push([lines.length,time]),host,()=>now);
  await new Promise(resolve=>setImmediate(resolve));
  assert.deepEqual(updates,[[2,end]]);
  now+=900000;
  const expire=[...timers.keys()][0];
  assert.equal(timers.get(expire),900000);
  expire();
  assert.deepEqual(updates.at(-1),[0,null]);
  fail=true;
  await events.poll();
  assert.deepEqual(updates.at(-1),[0,null]);
  fail=false;
  await events.online();
  assert.deepEqual(updates.at(-1),[2,now]);
  delay=true;
  const request=events.poll();
  const count=updates.length;
  stop();
  assert.ok(signal.aborted);
  pending(Response.json({...data,end:now}));
  await request;
  assert.equal(updates.length,count);
  assert.deepEqual(events,{});
  assert.equal(timers.size,0);
});

import {readFileSync} from 'node:fs';
import vm from 'node:vm';

test('Street Map gates polling, never requests the archive in live mode and stops on switch',async()=>{
  const source = readFileSync(new URL('../tools/traffic-preview/reference.js',import.meta.url),'utf8');
  assert.match(source,/const live = false;/);
  for (const live of [false,true,"regional"]) {
    const regional=live==="regional";
    let active=true,launch,dialog,signal,notice;
    const nodes={},events={},paths=[];
    const element=()=>({
      setAttribute(){},replaceChildren(){},remove(){},prepend(){},
      querySelector(key){return nodes[key]??=element();},
      insertBefore(button){launch=button;},
      showModal(){this.open=true;},close(){this.open=false;this.onclose?.();}
    });
    const document={createDocumentFragment:element,getElementById:element,createElement:element,body:{append(d){dialog=d;}}};
    const map={on(key,fn){events[key]=fn;},getPane:element,
      getBounds:()=>({pad:()=>({intersects:()=>false})}),getZoom:()=>15,
      getPixelOrigin:()=>({}),project:()=>({subtract:()=>({x:1,y:2})})};
    const L={control:()=>({addTo(){notice=this.onAdd();},remove(){notice=null;}}),SVG:{create:element},DomEvent:{disableClickPropagation(){}},latLngBounds:()=>({}),
      Layer:{extend:methods=>class {addTo(){methods.onAdd();} remove(){methods.onRemove();}}}};
    const host={document,map,L,AbortController,streetMap:{active:()=>active},
      setTimeout,clearTimeout,setInterval:(fn,ms)=>setInterval(fn,ms).unref(),clearInterval,
      addEventListener(){},removeEventListener(){},fetch:async(path,opts)=>{
        paths.push(path);
        if(path.endsWith('roads.json')) return Response.json(geometry);
        if(path.endsWith('regional.json')) return Response.json(JSON.parse(readFileSync(new URL('../' + path,import.meta.url),'utf8')));
        signal=opts.signal;
        return Response.json(null,{status:503});
      }};
    document.addEventListener=document.removeEventListener=()=>{};
    host.window=host;
    const app=readFileSync(new URL('../assets/js/traffic.js',import.meta.url),'utf8');
    vm.runInNewContext(regional ? app : live ? source.replace('const live = false;','const live = true;') : source,host);
    await launch.onclick();
    assert.equal(paths.length,regional?0:1);
    nodes.input.checked=true;
    nodes.input.onchange();
    await new Promise(resolve=>setImmediate(resolve));
    if(regional) assert.equal(notice.textContent,"Traffic unavailable");
    active=false;
    events['layeradd layerremove baselayerchange']();
    assert.equal(nodes.input.checked,false);
    if(regional) assert.equal(notice,null);
    assert.deepEqual(paths,regional?['https://traffic.themauris.org/api/traffic/regional']:live?['assets/js/traffic-roads.json','/api/traffic/sr4']:['assets/js/traffic-regional.json']);
    if(live) assert.ok(signal.aborted);
  }
});

test('Worker and map preserve directional gaps across restart, outage and post-clearance delay',async t=>{
  const storage=memory(),events={},timers=new Map();
  let now=end,feed=report(now,true),env,lines,when,uncertain;
  let speedTime='06:20';
  const restart=()=>{env=worker(target=>{
    if (target===closureUrl) return Response.json(feed);
    const readings=['400615','408165','408164','401827'].map(id=>row(id,65)).join('');
    return new Response(stamp.replace('06:20',speedTime)+'\n'+readings);
  },()=>now,storage);};
  restart();
  const host={
    addEventListener:(key,f)=>events[key]=f,removeEventListener:key=>delete events[key],
    setInterval(f){events.poll=f;},clearInterval(){},
    setTimeout(f,ms){timers.set(f,ms);return f;},clearTimeout:f=>timers.delete(f),
    fetch:path=>serve(new Request(new URL(path,url)),env)
  };
  host.document=host;
  t.after(traffic.monitor(geometry.roads,(next,time,reportTime,unknown)=>{
    lines=next;when=time;uncertain=unknown;
  },host,()=>now));
  await new Promise(resolve=>setImmediate(resolve));
  const closed=()=>lines.some(p=>p.closure);
  const spans=()=>lines.some(p=>p.dir==='W' && !p.closure && p.start<14273 && p.stop>12221);
  const east=()=>lines.some(p=>p.dir==='E');
  assert.ok(closed() && !spans() && east());
  assert.equal(lines.find(p=>p.closure).closure.reason,'Investigation');
  const next=async (minutes,closure,speed)=>{
    now=end+minutes*60000;
    feed=closure;
    speedTime=speed;
    await events.poll();
  };
  restart();
  const absent=report(end+300000);
  absent.data[0].lcs.index='different';
  await next(5,absent,'06:25');
  assert.ok(uncertain && !closed() && !spans() && east());
  await next(10,null,'06:30');
  assert.deepEqual(lines,[]);
  restart();
  const ended=end+11*60000;
  await next(15,report(end+900000,true,ended),'06:35');
  assert.ok(!closed() && !spans() && east() && uncertain);
  await next(20,report(end+1200000,true,ended),'06:40');
  assert.ok(!closed() && spans() && east() && !uncertain);
  assert.equal(when,now);
  await next(25,report(end+1500000,true,ended),'06:25');
  assert.deepEqual(lines,[]);
});

test('out-of-order and duplicate D4 publications fail closed across object restarts',async()=>{
  const storage=memory();
  let feed=report(end,true);
  const read=async time=>serve(new Request(url),worker(target=>
    target===closureUrl?Response.json(feed):new Response(raw),()=>time,storage));
  assert.equal((await read(end)).status,200);
  feed=report(end-1000);
  assert.equal((await read(end+300000)).status,503);
  feed=report(end+300000);
  feed.data.push(feed.data[0]);
  assert.equal((await read(end+300000)).status,503);
  feed=report(end+300000,true);
  assert.equal((await (await read(end+300000)).json()).barriers[0].state,'closed');
});

test('speed expiry keeps a newer closure until its own deadline, then clears the map',async t=>{
  let now=end+300000,lines,time;
  const timers=new Map(),listeners={};
  const env=worker(target=>target===closureUrl?Response.json(report(now,true)):new Response(raw),()=>now);
  const host={
    addEventListener:(key,f)=>listeners[key]=f,removeEventListener:key=>delete listeners[key],
    setInterval(){},clearInterval(){},
    setTimeout(f,ms){timers.set(f,ms);return f;},clearTimeout:f=>timers.delete(f),
    fetch:()=>serve(new Request(url),env)
  };
  host.document=host;
  t.after(traffic.monitor(geometry.roads,(result,stamp)=>{lines=result;time=stamp;},host,()=>now));
  await new Promise(resolve=>setImmediate(resolve));
  assert.equal(time,end);
  assert.ok(lines.some(p=>p.closure) && lines.some(p=>!p.closure));
  assert.deepEqual([...timers.values()],[600000]);
  now=end+900000;
  listeners.visibilitychange();
  assert.equal(time,null);
  assert.equal(lines.length,1);
  assert.equal(lines[0].closure.dir,'W');
  assert.deepEqual([...timers.values()],[300000]);
  now+=300000;
  listeners.visibilitychange();
  assert.deepEqual(lines,[]);
  assert.equal(timers.size,0);
});
