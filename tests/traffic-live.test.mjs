import {test} from 'node:test';
import assert from 'node:assert/strict';
import {normalize,serve} from '../worker/traffic.mjs';
import sites from '../worker/sr4-sites.json' with {type:'json'};
import archive from '../assets/js/traffic-archive.json' with {type:'json'};
import geometry from '../assets/js/traffic-roads.json' with {type:'json'};
import traffic from '../assets/js/traffic.js';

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
test('disabled by default, fixed path, same origin, no user data to PeMS, shared cache',async()=>{
  let calls=0,hit;
  const cache = {match:()=>hit?.clone(),put:(key,value)=>{hit=value;}};
  const get = (r,env=enabled,time=end)=>serve(r,env,cache,(target,options)=>{
    calls++;
    assert.equal(target,'https://pems.dot.ca.gov/feeds/D4/Data/5min/5minagg_latest.txt');
    assert.equal(options.headers,undefined);
    return new Response(raw);
  },()=>time);
  assert.equal((await get(new Request(url),{})).status,404);
  assert.equal((await get(new Request(url+'?lat=1'))).status,404);
  assert.equal((await get(new Request(url,{method:'POST'}))).status,405);
  assert.equal((await get(new Request(url,{headers:{Origin:'https://elsewhere.example'}}))).status,403);
  assert.equal(calls,0);
  const r = await get(new Request(url,{headers:{Cookie:'private'}}));
  assert.deepEqual(await r.json(),data);
  assert.equal(r.headers.get('cache-control'),'no-store');
  assert.equal(hit.headers.get('cache-control'),'public, max-age=300');
  assert.deepEqual(await (await get(new Request(url))).json(),data);
  assert.equal(calls,1);
  assert.equal((await get(new Request(url),enabled,end+900000)).status,503);
  assert.equal(calls,2);
});
test('outage, malformed response and truncated file fail closed',async()=>{
  for (const response of [new Response('',{status:502}),new Response('bad\n'),new Response(raw.trim())]){
    const result = await serve(new Request(url),enabled,{match:()=>null},()=>response,()=>end);
    assert.equal(result.status,503);
    assert.equal(await result.json(),null);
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
      return serve(new Request(url),enabled,{match:()=>null,put(){}},
        ()=>new Response(raw.replace('06:20',now===end?'06:20':'06:35')),()=>now);
    }
  };
  host.document=host;
  const stop=traffic.monitor(geometry.roads,(lines,time)=>updates.push([lines.length,time]),host,()=>now);
  await new Promise(resolve=>setImmediate(resolve));
  assert.deepEqual(updates,[[2,end]]);
  fail=true;
  now+=300000;
  await events.poll();
  assert.equal(updates.length,1);
  now+=600000;
  const expire=[...timers.keys()][0];
  assert.equal(timers.get(expire),900000);
  expire();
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
  const source = readFileSync(new URL('../assets/js/traffic.js',import.meta.url),'utf8');
  assert.match(source,/const live = false;/);
  for (const live of [false,true]) {
    let active=true,launch,dialog,signal;
    const nodes={},events={},paths=[];
    const element=()=>({
      setAttribute(){},replaceChildren(){},remove(){},prepend(){},
      querySelector(key){return nodes[key]??=element();},
      insertBefore(button){launch=button;},
      showModal(){this.open=true;},close(){this.open=false;this.onclose();}
    });
    const document={createDocumentFragment:element,getElementById:element,createElement:element,body:{append(d){dialog=d;}}};
    const map={on(key,fn){events[key]=fn;},getPane:element,
      getBounds:()=>({pad:()=>({intersects:()=>false})}),getZoom:()=>15,
      getPixelOrigin:()=>({}),project:()=>({subtract:()=>({x:1,y:2})})};
    const L={SVG:{create:element},DomEvent:{disableClickPropagation(){}},latLngBounds:()=>({}),
      Layer:{extend:methods=>class {addTo(){methods.onAdd();} remove(){methods.onRemove();}}}};
    const host={document,map,L,AbortController,streetMap:{active:()=>active},
      setTimeout,clearTimeout,setInterval:(fn,ms)=>setInterval(fn,ms).unref(),clearInterval,
      addEventListener(){},removeEventListener(){},fetch:async(path,opts)=>{
        paths.push(path);
        if(path.endsWith('roads.json')) return Response.json(geometry);
        if(path.endsWith('archive.json')) return Response.json(archive);
        signal=opts.signal;
        return Response.json(null,{status:503});
      }};
    document.addEventListener=document.removeEventListener=()=>{};
    host.window=host;
    vm.runInNewContext(live ? source.replace('const live = false;','const live = true;') : source,host);
    await launch.onclick();
    assert.equal(paths.length,live?1:2);
    nodes.input.checked=true;
    nodes.input.onchange();
    await new Promise(resolve=>setImmediate(resolve));
    active=false;
    events['layeradd layerremove baselayerchange']();
    assert.equal(nodes.input.checked,false);
    assert.deepEqual(paths,['assets/js/traffic-roads.json',live?'/api/traffic/sr4':'assets/js/traffic-archive.json']);
    if(live) assert.ok(signal.aborted);
  }
});
