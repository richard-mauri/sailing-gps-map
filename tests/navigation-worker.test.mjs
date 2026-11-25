import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import worker from '../worker/sailing-map-library.mjs';
const token = 'a'.repeat(64), other = 'b'.repeat(64);
const hash = x => createHash('sha256').update(x).digest('hex');
const origin = 'https://gps.themauris.org';
const payload = JSON.stringify({format:'sailing-gps-map-saved-views',version:1,views:[{name:'Synthetic',lat:0,lng:0,zoom:14}]});
function setup() {
  const writes = [], store=new Map();
  const env = {NAVIGATION_USERS:JSON.stringify([{userId:'u1',sha256:hash(token)},{userId:'u2',sha256:hash(other)}]),NAVIGATION_DATA:{async put(...args){writes.push(args);store.set(args[0],{value:args[1],metadata:args[2].metadata});},async list({prefix}){return {keys:[...store].filter(([k])=>k.startsWith(prefix)).map(([name,r])=>({name,metadata:r.metadata})),list_complete:true};},async getWithMetadata(key){return store.get(key)||{value:null,metadata:null};},async delete(key){store.delete(key);}}};
  return {env,writes};
}
function post(env, opts={}) {
  const {path='/navigation/v1/views',body=payload,auth=token,headers={},method='POST'}=opts;
  return worker.fetch(new Request('https://worker.example'+path,{method,headers:{Origin:origin,'Content-Type':'application/json',...(auth?{Authorization:'Bearer '+auth}:{}),...headers},...(['POST','PUT'].includes(method)?{body}:{})}),env);
}
test('export stores exact bytes and metadata under authenticated owner/type/UUID',async()=>{
  const {env,writes}=setup();
  for (const [auth,user] of [[token,'u1'],[other,'u2']]) {
    const r=await post(env,{auth});assert.equal(r.status,201);assert.equal(r.headers.get('Access-Control-Allow-Origin'),origin);
    const m=await r.json(), [key,bytes,options]=writes.at(-1);
    assert.equal(key,'navigation/v1/users/'+user+'/views/'+m.id);
    assert.equal(Buffer.from(bytes).toString(),payload);
    assert.deepEqual(options.metadata,m);assert.equal(m.checksum,hash(payload));assert.equal(m.size,Buffer.byteLength(payload));assert.equal(m.type,'views');
    assert.equal(r.headers.get('Cache-Control'),'no-store');
  }
  assert.notEqual(writes[0][0],writes[1][0]);
});
test('rejects unauthorized, unsupported and malformed requests without writes',async()=>{
  const {env,writes}=setup();
  for(const [opts,status] of [
    [{auth:null},401],[{auth:'c'.repeat(64)},401],
    [{headers:{Origin:'https://evil.example'}},403],
    [{path:'/navigation/v1/tracks'},404],[{path:'/navigation/v1/waypoints'},404],
    [{path:'/navigation/views'},404],[{path:'/navigation/v1/views/abc'},404],
    [{method:'PATCH'},405],[{method:'DELETE'},405],
    [{headers:{'Content-Type':'text/plain'}},415],
    [{body:'{'},400],[{body:' ' .repeat(65537)},413],
    [{body:payload.replace('"lat":0','"lat":91')},400],
    [{body:payload.replace('"name":"Synthetic"','"name":"Synthetic","owner":"u2"')},400]
  ]) assert.equal((await post(env,opts)).status,status,JSON.stringify(opts).slice(0,100));
  assert.equal(writes.length,0);
});
test('preflight allowed only for enabled route and approved origin/method/headers',async()=>{
  const {env,writes}=setup();
  const h={'Access-Control-Request-Method':'POST','Access-Control-Request-Headers':'authorization, content-type'};
  const r=await post(env,{method:'OPTIONS',auth:null,headers:h});assert.equal(r.status,204);
  assert.equal(r.headers.get('Access-Control-Allow-Headers'),'Authorization, Content-Type');
  assert.equal((await post(env,{method:'OPTIONS',headers:{...h,Origin:'https://evil.example'}})).status,403);
  assert.equal((await post(env,{method:'OPTIONS',headers:{...h,'Access-Control-Request-Method':'DELETE'}})).status,403);
  assert.equal(writes.length,0);
});
test('configuration and storage failures fail closed',async()=>{
  const {env}=setup();assert.equal((await post({...env,NAVIGATION_USERS:'bad'})).status,503);
  assert.equal((await post({...env,NAVIGATION_DATA:{...env.NAVIGATION_DATA,async put(){throw Error('private');}}})).status,502);
});
test('public catalog, GET/HEAD map streaming and CORS retained',async()=>{
  const catalog=await worker.fetch(new Request('https://worker.example/catalog.json'),{});
  assert.equal(catalog.status,200);assert.equal(catalog.headers.get('Access-Control-Allow-Origin'),'*');
  const data=await catalog.json();assert.deepEqual(data.maps.map(x=>x.id),['noaa','usgs']);
  const original=globalThis.fetch;
  try {
    for (const item of data.maps) for (const method of ['GET','HEAD']) {
      globalThis.fetch=async (url,opts)=>{assert.ok(url.endsWith(item.file));assert.equal(opts.method,method);return new Response(method==='HEAD'?null:'abc',{headers:{'Content-Length':'3'}});};
      const r=await worker.fetch(new Request(item.url,{method}),{});
      assert.equal(r.status,200);assert.equal(r.headers.get('Content-Length'),'3');assert.equal(await r.text(),method==='HEAD'?'':'abc');
    }
  } finally {globalThis.fetch=original;}
});

test('configured HTTPS branch preview permits authenticated export; HTTP remains rejected',async()=>{
  const {env,writes}=setup();
  const preview='https://feature-issue-42-navigation.sailing-gps-map.pages.dev';
  const h={Origin:preview,'Access-Control-Request-Method':'POST','Access-Control-Request-Headers':'authorization, content-type'};
  assert.equal((await post(env,{method:'OPTIONS',auth:null,headers:h})).status,403);
  env.NAVIGATION_ALLOWED_ORIGINS=JSON.stringify([preview]);
  const pre=await post(env,{method:'OPTIONS',auth:null,headers:h});
  assert.equal(pre.status,204);assert.equal(pre.headers.get('Access-Control-Allow-Origin'),preview);
  assert.equal((await post(env,{auth:null,headers:{Origin:preview}})).status,401);
  const ok=await post(env,{headers:{Origin:preview}});
  assert.equal(ok.status,201);assert.equal(ok.headers.get('Access-Control-Allow-Origin'),preview);
  assert.equal(writes.length,1);
  for(const bad of ['http://127.0.0.1:8000','https://unapproved.pages.dev','null']){
    const r=await post(env,{headers:{Origin:bad}});
    assert.equal(r.status,403);assert.equal(r.headers.get('Access-Control-Allow-Origin'),null);
  }
  assert.equal((await post({...env,NAVIGATION_ALLOWED_ORIGINS:'["http://127.0.0.1:8000"]'})).status,503);
  assert.equal((await post(env)).status,409);
  assert.equal(writes.length,1);
});

test('list, duplicate, replace, retrieve and delete are owner scoped',async()=>{
 const {env,writes}=setup();
 const created=await post(env);assert.equal(created.status,201);const m=await created.json();
 const path='/navigation/v1/views/'+m.id;
 const identical=await post(env,{body:payload.replace('Synthetic',' synthetic ')});
 assert.equal(identical.status,409);assert.equal((await identical.json()).error,'identical');
 const changed=payload.replace('"zoom":14','"zoom":15');
 const conflict=await post(env,{body:changed});assert.equal(conflict.status,409);assert.equal((await conflict.json()).error,'name_conflict');
 assert.equal(writes.length,1);
 assert.equal((await post(env,{path,method:'GET',auth:other})).status,404);
 assert.equal((await post(env,{path,method:'DELETE',auth:other})).status,204);
 assert.equal((await post(env,{path,method:'GET'})).status,200);
 assert.deepEqual((await (await post(env,{method:'GET',auth:other})).json()).records,[]);
 assert.equal((await post(env,{path,method:'PUT',body:changed})).status,409);
 const replaced=await post(env,{path:path+'?checksum='+m.checksum,method:'PUT',body:changed});
 assert.equal(replaced.status,200);assert.equal((await replaced.json()).id,m.id);
 assert.equal(await (await post(env,{path,method:'GET'})).text(),changed);
 assert.equal((await (await post(env,{method:'GET'})).json()).records.length,1);
 assert.equal((await post(env,{path,method:'DELETE'})).status,204);
 assert.equal((await post(env,{path,method:'GET'})).status,404);
});
