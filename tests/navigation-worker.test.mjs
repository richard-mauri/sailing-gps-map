import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash,webcrypto} from 'node:crypto';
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
    [{path:'/navigation/v1/unknown'},404],[{path:'/navigation/v1/waypoints'},400],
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

test('private canonical previews default off; one project-wide opt-in, exact reflection, no legacy exceptions',async()=>{
  const {env,writes}=setup();
  const feature='https://feature-issue-42.sailing-gps-map.pages.dev';
  const fix='https://fix-issue-64.sailing-gps-map.pages.dev';
  const legacy='https://feature-issue-42-navigation.sailing-gps-map.pages.dev';
  const requestHeaders={'Access-Control-Request-Method':'POST','Access-Control-Request-Headers':'authorization, content-type'};
  env.NAVIGATION_ALLOWED_ORIGINS=JSON.stringify([feature,legacy,'https://evil.example']);
  for(const setting of [undefined,'','0','true','invalid',1]){
    if(setting===undefined)delete env.NAVIGATION_ENABLE_CANONICAL_PREVIEWS;
    else env.NAVIGATION_ENABLE_CANONICAL_PREVIEWS=setting;
    for(const candidate of [feature,fix,legacy,'https://evil.example']){
      const r=await post(env,{headers:{Origin:candidate}});
      assert.equal(r.status,403);assert.equal(r.headers.get('Access-Control-Allow-Origin'),null);
      assert.equal((await post(env,{method:'OPTIONS',auth:null,headers:{Origin:candidate,...requestHeaders}})).status,403);
    }
    const prod=await post(env,{method:'GET'});
    assert.equal(prod.status,200);assert.equal(prod.headers.get('Access-Control-Allow-Origin'),origin);
  }
  assert.equal(writes.length,0);
  env.NAVIGATION_ENABLE_CANONICAL_PREVIEWS='1';
  // Obsolete configuration is ignored, even malformed; production independent.
  env.NAVIGATION_ALLOWED_ORIGINS='invalid';
  for(const candidate of [feature,fix,
    'https://feature-issue-'+'9'.repeat(49)+'.sailing-gps-map.pages.dev',
    'https://fix-issue-'+'9'.repeat(53)+'.sailing-gps-map.pages.dev']){
    const pre=await post(env,{method:'OPTIONS',auth:null,headers:{Origin:candidate,...requestHeaders}});
    assert.equal(pre.status,204);assert.equal(pre.headers.get('Access-Control-Allow-Origin'),candidate);
    assert.equal(pre.headers.get('Access-Control-Allow-Credentials'),null);
    assert.equal(pre.headers.get('Vary'),'Origin, Access-Control-Request-Method, Access-Control-Request-Headers');
    assert.equal(pre.headers.get('Access-Control-Allow-Headers'),'Authorization, Content-Type');
    for(const auth of [null,'c'.repeat(64)]){
      assert.equal((await post(env,{auth,headers:{Origin:candidate}})).status,401);
    }
    const r=await post(env,{method:'GET',headers:{Origin:candidate}});
    assert.equal(r.status,200);assert.equal(r.headers.get('Access-Control-Allow-Origin'),candidate);
    assert.equal(r.headers.get('Access-Control-Allow-Credentials'),null);
    assert.equal(r.headers.get('Cache-Control'),'no-store');assert.equal(r.headers.get('Vary'),'Origin');
  }
  for(const candidate of [legacy,'https://f7f39230.sailing-gps-map.pages.dev','https://sailing-gps-map.pages.dev',
    'https://feature-issue-0.sailing-gps-map.pages.dev','https://feature-issue-042.sailing-gps-map.pages.dev',
    'https://feature-issue--42.sailing-gps-map.pages.dev','https://feature-issue-.sailing-gps-map.pages.dev',
    'https://feature-issue-'+'9'.repeat(50)+'.sailing-gps-map.pages.dev',
    'https://fix-issue-'+'9'.repeat(54)+'.sailing-gps-map.pages.dev',
    'https://FEATURE-issue-42.sailing-gps-map.pages.dev','https://other.pages.dev',
    'https://feature-issue-42.other.pages.dev','https://a.feature-issue-42.sailing-gps-map.pages.dev',
    'https://*.sailing-gps-map.pages.dev','https://evil.example','http://127.0.0.1:8000',
    feature.replace('https:','http:'),feature+'.evil.example',feature+'.',feature+':443',
    feature+'/',feature+'/path',feature+'?x=1',feature+'#x',feature+', '+fix,
    feature.replace('https://','https://user@'),'null']){
    const r=await post(env,{headers:{Origin:candidate}});
    assert.equal(r.status,403,candidate);assert.equal(r.headers.get('Access-Control-Allow-Origin'),null);
  }
  for(const bad of [{'Access-Control-Request-Method':'DELETE'},{'Access-Control-Request-Headers':'Cookie'},{'Access-Control-Request-Headers':'x-custom'}]){
    assert.equal((await post(env,{method:'OPTIONS',auth:null,headers:{Origin:feature,...requestHeaders,...bad}})).status,403);
  }
  assert.equal(writes.length,0);
  const made=await post(env,{headers:{Origin:feature}});assert.equal(made.status,201);
  const m=await made.json();
  assert.equal((await post(env,{method:'GET',headers:{Origin:fix}})).status,200);
  assert.equal((await post(env,{method:'GET'})).status,200);
  const cli=new Request('https://worker.example/navigation/v1/views/'+m.id,{headers:{Authorization:'Bearer '+token}});
  const read=await worker.fetch(cli,env);assert.equal(read.status,200);assert.equal(read.headers.get('Access-Control-Allow-Origin'),null);
  assert.equal((await worker.fetch(new Request(cli.url),env)).status,401);
  env.NAVIGATION_ENABLE_CANONICAL_PREVIEWS='0';
  assert.equal((await post(env,{method:'GET',headers:{Origin:feature}})).status,403);
  assert.equal((await post(env,{method:'GET'})).status,200);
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

const trk=JSON.stringify({format:"track",version:1,track:{name:"Track A",points:[[38,-122,1000],[39,-121,70000]]}});
const wpt=JSON.stringify({format:"waypoint",version:1,waypoint:{id:"test-id",lat:38,lon:-122,name:"Pin & A",category:"anchorage",notes:"Note",created:"2026-01-01T00:00:00.000Z"}});
const changedTrack=trk.replace("[38,-122","[37,-122");
const changedWaypoint=wpt.replace('"lat":38','"lat":39');
test("both JSON types round trip, reject duplicates, replace and isolate owners",async()=>{
 for(const [type,body,changed] of [["tracks",trk,changedTrack],["waypoints",wpt,changedWaypoint]]){
  const {env}=setup(),base="/navigation/v1/"+type;
  const req=(opts={})=>post(env,{path:base,body,...opts});
  const created=await req();assert.equal(created.status,201);const m=await created.json();
  assert.equal(m.format,"json");assert.equal(m.checksum,hash(body));
  const path=base+"/"+m.id;const received=await req({path,method:"GET"});
  assert.equal(received.headers.get("Content-Type"),"application/json");assert.equal(await received.text(),body);
  assert.equal((await req({path,method:"GET",auth:other})).status,404);
  assert.equal((await (await req()).json()).error,"identical");
  assert.equal((await req({body:changed})).status,409);
  if(type==="waypoints"){
    assert.equal(m.waypointId,"test-id");
    const duplicate=await req({body:body.replace("Pin & A","New name")});
    assert.equal(duplicate.status,409);assert.equal((await duplicate.json()).error,"duplicate_id");
    const conflict=await req({body:body.replace("test-id","different-id")});
    assert.equal(conflict.status,409);assert.equal((await conflict.json()).error,"name_conflict");
  }
  assert.equal((await req({path:path+"?checksum="+m.checksum,method:"PUT",body:changed})).status,200);
  assert.equal((await req({path,method:"DELETE"})).status,204);
 }
});
test("JSON rejects unsupported XML, wrong envelope, invalid fields and coordinates",async()=>{
 const {env,writes}=setup();
 for(const body of [wpt,"<gpx/>","{",trk.replace("[38,-122","[91,-122"),trk.replace("70000","999"),trk.replace('"version":1','"version":2'),trk.replace('"name":','"extra":true,"name":')," ".repeat(2000001)]){
  assert.equal((await post(env,{path:"/navigation/v1/tracks",body})).status,body.length>2000000?413:400);
 }
 for(const body of [trk,wpt.replace('"category":"anchorage"','"category":"invalid"'),wpt.replace('"notes":','"symbol":"Anchor","notes":'),wpt.replace("2026-01-01","2026-02-30"),wpt.replace('"id":"test-id",','')]){
  assert.equal((await post(env,{path:"/navigation/v1/waypoints",body})).status,400);
 }
 assert.equal((await post(env,{path:"/navigation/v1/tracks",body:"<gpx/>",headers:{"Content-Type":"application/gpx+xml"}})).status,415);
 assert.equal(writes.length,0);
});

test('all private navigation types enforce guest rejection, ownership, rotation and revocation',async()=>{
 const {env,writes}=setup();
 const rotated='d'.repeat(64);
 const fixtures=[['views',payload,payload.replace('"zoom":14','"zoom":15'),'application/json'],['tracks',trk,changedTrack,'application/json'],['waypoints',wpt,changedWaypoint,'application/json']];
 const records=[];
 for(const [type,body,changed,media] of fixtures){
  const base='/navigation/v1/'+type,headers={'Content-Type':media};
  const req=(opts={})=>post(env,{path:base,headers,body,...opts});
  const a=await req(),b=await req({auth:other});
  assert.equal(a.status,201);assert.equal(b.status,201);
  const owner=await a.json(),friend=await b.json(),item=base+'/'+owner.id;
  assert.notEqual(owner.id,friend.id);
  for(const auth of [null,'c'.repeat(64)]){
   for(const [method,path] of [['GET',base],['POST',base],['GET',item],['PUT',item+'?checksum='+owner.checksum],['DELETE',item]]){
    assert.equal((await req({auth,method,path})).status,401,type+' '+method);
   }
  }
  const list=async auth=>(await (await req({auth,method:'GET'})).json()).records.map(m=>m.id);
  assert.deepEqual(await list(token),[owner.id]);assert.deepEqual(await list(other),[friend.id]);
  assert.equal((await req({auth:other,path:item,method:'GET'})).status,404);
  assert.equal((await req({auth:other,path:item+'?checksum='+owner.checksum,method:'PUT',body:changed})).status,404);
  assert.equal((await req({auth:other,path:item,method:'DELETE'})).status,204);
  assert.equal(await (await req({path:item,method:'GET'})).text(),body);
  assert.deepEqual(await list(other),[friend.id]);
  const updated=await req({path:item+'?checksum='+owner.checksum,method:'PUT',body:changed});assert.equal(updated.status,200);
  const metadata=await updated.json();assert.equal(metadata.id,owner.id);
  records.push({base,item,headers,body:changed,owner,friend});
 }
 assert.equal(writes.length,9);
 env.NAVIGATION_USERS=JSON.stringify([{userId:'u1',sha256:hash(rotated)},{userId:'u2',sha256:hash(other)}]);
 for(const {base,item,headers,body,owner,friend} of records){
  const req=opts=>post(env,{path:base,headers,body,...opts});
  assert.equal((await req({method:'GET',auth:token})).status,401);
  assert.deepEqual((await (await req({method:'GET',auth:rotated})).json()).records.map(m=>m.id),[owner.id]);
  assert.equal(await (await req({method:'GET',auth:rotated,path:item})).text(),body);
  assert.deepEqual((await (await req({method:'GET',auth:other})).json()).records.map(m=>m.id),[friend.id]);
 }
 env.NAVIGATION_USERS=JSON.stringify([{userId:'u1',sha256:hash(rotated)}]);
 for(const {base,item,headers,body,friend} of records){
  const req=opts=>post(env,{path:base,headers,body,...opts});
  assert.equal((await req({method:'GET',auth:other})).status,401);
  assert.equal((await req({method:'DELETE',auth:other,path:base+'/'+friend.id})).status,401);
  assert.equal(await (await req({method:'GET',auth:rotated,path:item})).text(),body);
 }
 env.NAVIGATION_USERS=JSON.stringify([{userId:'u1',sha256:hash(rotated)},{userId:'u2',sha256:hash(other)}]);
 for(const {base,item,headers,body,friend} of records){
  const req=opts=>post(env,{path:base,headers,body,...opts});
  assert.equal((await req({method:'GET',auth:other,path:base+'/'+friend.id})).status,200);
  assert.equal((await req({method:'DELETE',auth:rotated,path:item})).status,204);
  assert.equal((await req({method:'GET',auth:rotated,path:item})).status,404);
  assert.equal((await req({method:'GET',auth:other,path:base+'/'+friend.id})).status,200);
 }
 assert.equal(writes.length,9);
});

test('canonical private previews retain all-type guest rejection, ownership, rotation and revocation',async()=>{
 const {env,writes}=setup();
 env.NAVIGATION_ENABLE_CANONICAL_PREVIEWS='1';
 const preview='https://feature-issue-64.sailing-gps-map.pages.dev';
 const rotated='d'.repeat(64);
 const fixtures=[['views',payload,payload.replace('"zoom":14','"zoom":15'),'application/json'],['tracks',trk,changedTrack,'application/json'],['waypoints',wpt,changedWaypoint,'application/json']];
 const records=[];
 for(const [type,body,changed,media] of fixtures){
  const base='/navigation/v1/'+type,headers={'Content-Type':media,Origin:preview};
  const req=(opts={})=>post(env,{path:base,headers,body,...opts});
  const a=await req(),b=await req({auth:other});
  assert.equal(a.status,201);assert.equal(b.status,201);
  const owner=await a.json(),friend=await b.json(),item=base+'/'+owner.id;
  assert.notEqual(owner.id,friend.id);
  for(const auth of [null,'c'.repeat(64)]){
   for(const [method,path] of [['GET',base],['POST',base],['GET',item],['PUT',item+'?checksum='+owner.checksum],['DELETE',item]]){
    assert.equal((await req({auth,method,path})).status,401,type+' '+method);
   }
  }
  const list=async auth=>(await (await req({auth,method:'GET'})).json()).records.map(m=>m.id);
  assert.deepEqual(await list(token),[owner.id]);assert.deepEqual(await list(other),[friend.id]);
  assert.equal((await req({auth:other,path:item,method:'GET'})).status,404);
  assert.equal((await req({auth:other,path:item+'?checksum='+owner.checksum,method:'PUT',body:changed})).status,404);
  assert.equal((await req({auth:other,path:item,method:'DELETE'})).status,204);
  assert.equal(await (await req({path:item,method:'GET'})).text(),body);
  assert.deepEqual(await list(other),[friend.id]);
  const updated=await req({path:item+'?checksum='+owner.checksum,method:'PUT',body:changed});assert.equal(updated.status,200);
  const metadata=await updated.json();assert.equal(metadata.id,owner.id);
  records.push({base,item,headers,body:changed,owner,friend});
 }
 assert.equal(writes.length,9);
 env.NAVIGATION_USERS=JSON.stringify([{userId:'u1',sha256:hash(rotated)},{userId:'u2',sha256:hash(other)}]);
 for(const {base,item,headers,body,owner,friend} of records){
  const req=opts=>post(env,{path:base,headers,body,...opts});
  assert.equal((await req({method:'GET',auth:token})).status,401);
  assert.deepEqual((await (await req({method:'GET',auth:rotated})).json()).records.map(m=>m.id),[owner.id]);
  assert.equal(await (await req({method:'GET',auth:rotated,path:item})).text(),body);
  assert.deepEqual((await (await req({method:'GET',auth:other})).json()).records.map(m=>m.id),[friend.id]);
 }
 env.NAVIGATION_USERS=JSON.stringify([{userId:'u1',sha256:hash(rotated)}]);
 for(const {base,item,headers,body,friend} of records){
  const req=opts=>post(env,{path:base,headers,body,...opts});
  assert.equal((await req({method:'GET',auth:other})).status,401);
  assert.equal((await req({method:'DELETE',auth:other,path:base+'/'+friend.id})).status,401);
  assert.equal(await (await req({method:'GET',auth:rotated,path:item})).text(),body);
 }
 env.NAVIGATION_USERS=JSON.stringify([{userId:'u1',sha256:hash(rotated)},{userId:'u2',sha256:hash(other)}]);
 for(const {base,item,headers,body,friend} of records){
  const req=opts=>post(env,{path:base,headers,body,...opts});
  assert.equal((await req({method:'GET',auth:other,path:base+'/'+friend.id})).status,200);
  assert.equal((await req({method:'DELETE',auth:rotated,path:item})).status,204);
  assert.equal((await req({method:'GET',auth:rotated,path:item})).status,404);
  assert.equal((await req({method:'GET',auth:other,path:base+'/'+friend.id})).status,200);
 }
 assert.equal(writes.length,9);
});

test("legacy remote metadata and corrupted JSON fail closed without modifying stored records",async()=>{
  const {env,writes}=setup();
  const base="/navigation/v1/waypoints";
  const created=await post(env,{path:base,body:wpt});assert.equal(created.status,201);
  const metadata=await created.json(), path=base+"/"+metadata.id;
  const original=env.NAVIGATION_DATA;
  const legacy={...metadata,format:"gpx"};
  const listed=await original.list({prefix:"navigation/v1/users/u1/waypoints/"});
  const legacyKV={...original,async list(){return {...listed,keys:listed.keys.map(k=>({...k,metadata:legacy}))};},async getWithMetadata(key){const r=await original.getWithMetadata(key);return {...r,metadata:legacy};}};
  for(const opts of [{path:base,method:"GET"},{path,method:"GET"},{path:base,body:wpt}]){
    const response=await post({...env,NAVIGATION_DATA:legacyKV},opts);
    assert.equal(response.status,409);assert.deepEqual(await response.json(),{error:"legacy_record_format"});
  }
  const corrupted={...original,async getWithMetadata(key){const r=await original.getWithMetadata(key);return {...r,value:new TextEncoder().encode(changedWaypoint).buffer};}};
  {const response=await post({...env,NAVIGATION_DATA:corrupted},{path,method:"GET"});assert.equal(response.status,409);assert.deepEqual(await response.json(),{error:"invalid_stored_record"});}
  const wrongIdentity={...original,async getWithMetadata(key){const r=await original.getWithMetadata(key);return {...r,metadata:{...r.metadata,waypointId:"another-id"}};}};
  {const response=await post({...env,NAVIGATION_DATA:wrongIdentity},{path,method:"GET"});assert.equal(response.status,409);assert.deepEqual(await response.json(),{error:"invalid_stored_record"});}
  assert.equal(writes.length,1);
  assert.equal(await (await post(env,{path,method:"GET"})).text(),wpt);
});

test("two legacy tracks give actionable conflict; valid records and other owners remain intact",async()=>{
  const {env,writes}=setup(),kv=env.NAVIGATION_DATA,base="/navigation/v1/tracks";
  const validTrack=JSON.stringify({format:"track",version:1,track:{name:"New track",points:[[38,-122,1000],[39,-121,2000]]}});
  const good=await post(env,{path:base,body:validTrack});assert.equal(good.status,201);
  const goodMeta=await good.json();
  const friend=await post(env,{path:base,body:validTrack,auth:other});assert.equal(friend.status,201);
  const prefix="navigation/v1/users/u1/tracks/";
  for(const id of ["11111111-1111-4111-8111-111111111111","22222222-2222-4222-8222-222222222222"]){
    const bytes=new TextEncoder().encode("<gpx/>");
    await kv.put(prefix+id,bytes.buffer,{metadata:{id,type:"tracks",name:id,format:"gpx",version:1,createdAt:"2026-11-27T00:00:00Z",size:bytes.length,checksum:hash(bytes)}});
  }
  const before=writes.length;
  for(const opts of [{path:base,method:"GET"},{path:base,body:validTrack},{path:base+"/"+goodMeta.id+"?checksum="+goodMeta.checksum,method:"PUT",body:validTrack}]){
    const res=await post(env,opts);assert.equal(res.status,409);assert.deepEqual(await res.json(),{error:"legacy_record_format"});
  }
  assert.equal((await post(env,{path:base,method:"GET",auth:other})).status,200);
  assert.equal((await post(env,{path:base,method:"GET",auth:null})).status,401);
  assert.equal((await post(env,{path:base+"/"+goodMeta.id,method:"GET"})).status,200);
  assert.equal(writes.length,before);
  const fakeList=metadata=>({...kv,async list(){return {keys:[{name:prefix+goodMeta.id,metadata}],list_complete:true};}});
  for(const [metadata,code] of [[{...goodMeta,version:3},"unsupported_record_schema"],[{...goodMeta,size:-1},"invalid_record_metadata"]]){
    const res=await post({...env,NAVIGATION_DATA:fakeList(metadata)},{path:base,method:"GET"});
    assert.equal(res.status,409);assert.deepEqual(await res.json(),{error:code});
  }
  const broken={...kv,async list(){throw Error("private service error");}};
  const res=await post({...env,NAVIGATION_DATA:broken},{path:base,method:"GET"});
  assert.equal(res.status,502);assert.deepEqual(await res.json(),{error:"Storage read failed"});
  assert.equal(writes.length,before);
});

test("standalone Worker shares exact codec and serves mixed v1/v2 tracks without migration",async()=>{
 const {readFileSync}=await import("node:fs");
 const {default:browser}=await import("../assets/js/navigation-library.js");
 const codec=browser.trackCodec;
 const block=s=>s.slice(s.indexOf("// BEGIN shared track-v2 codec"),s.indexOf("// END shared track-v2 codec"));
 assert.equal(block(readFileSync(new URL("../assets/js/navigation-library.js",import.meta.url),"utf8")),block(readFileSync(new URL("../worker/sailing-map-library.mjs",import.meta.url),"utf8")));
 const {env,writes}=setup(),base="/navigation/v1/tracks";
 const original={name:"Old",points:[[38.123456789,-121.123456789,1000],[38.123457891,-121.123456799,90000]]};
 const v1=JSON.stringify({format:"track",version:1,track:original});
 const old=await (await post(env,{path:base,body:v1})).json();
 assert.equal(old.version,1);
 const v2=await codec.encode({...original,name:"New"});
 const created=await post(env,{path:base,body:v2});assert.equal(created.status,201);
 const m=await created.json();assert.equal(m.version,2);assert.equal(m.size,Buffer.byteLength(v2));assert.equal(m.checksum,hash(v2));
 assert.equal(writes.length,2);
 const list=await (await post(env,{path:base,method:"GET"})).json();
 assert.deepEqual(list.records.map(r=>r.version),[1,2]);
 assert.equal(await (await post(env,{path:base+"/"+old.id,method:"GET"})).text(),v1);
 assert.equal(await (await post(env,{path:base+"/"+m.id,method:"GET"})).text(),v2);
 const duplicate=await post(env,{path:base,body:v2});assert.equal(duplicate.status,409);assert.equal((await duplicate.json()).error,"identical");
 const replacement=await codec.encode({...original,name:"New",points:[[90,180,1000],[-90,-180,8640000000000000]]});
 const put=await post(env,{path:base+"/"+m.id+"?checksum="+m.checksum,method:"PUT",body:replacement});assert.equal(put.status,200);const updated=await put.json();assert.equal(updated.id,m.id);assert.equal(updated.version,2);
 const stale=await post(env,{path:base+"/"+m.id+"?checksum="+m.checksum,method:"PUT",body:v2});assert.equal(stale.status,409);assert.equal((await stale.json()).error,"record_changed");
 const invalid=JSON.parse(v2);invalid.track.pointCount++;
 assert.equal((await post(env,{path:base,body:JSON.stringify(invalid)})).status,400);
 assert.equal((await post(env,{path:base,method:"GET",auth:other})).status,200);
 assert.deepEqual((await (await post(env,{path:base,method:"GET",auth:other})).json()).records,[]);
 assert.equal((await post(env,{path:base+"/"+m.id,method:"GET",auth:other})).status,404);
 const kv=env.NAVIGATION_DATA;
 const mismatch={...kv,async getWithMetadata(key){const r=await kv.getWithMetadata(key);return {...r,metadata:{...r.metadata,version:1}};}};
 const bad=await post({...env,NAVIGATION_DATA:mismatch},{path:base+"/"+m.id,method:"GET"});assert.equal(bad.status,409);assert.equal((await bad.json()).error,"invalid_stored_record");
 assert.equal(writes.length,3);
 assert.equal(await (await post(env,{path:base+"/"+old.id,method:"GET"})).text(),v1);
 assert.equal((await post(env,{path:base+"/"+m.id,method:"DELETE"})).status,204);
 assert.equal(await (await post(env,{path:base+"/"+old.id,method:"GET"})).text(),v1);
});

// Exact acceptance parity with the static browser registry, including new POIs.
test("all static browser categories round trip through the private Worker; unknown rejected",async()=>{
  const {default: W}=await import("../assets/js/waypoints.js");
  const keys=["anchorage","fishing","hazard","marina","general","boat_ramp","marine_fuel","pumpout","restaurant","coffee","grocery","fuel","ev_charging","parking","lodging"];
  assert.deepEqual(Object.keys(W.categories),keys);
  const {env,writes}=setup(),base="/navigation/v1/waypoints";
  for(const category of keys){
    const waypoint={...JSON.parse(wpt).waypoint,id:"test-"+category,name:"Pin "+category,category};
    const body=W.toJson(waypoint);
    assert.ok(body);
    const response=await post(env,{path:base,body});assert.equal(response.status,201,category);
    const m=await response.json(),path=base+"/"+m.id;
    const got=await post(env,{path,method:"GET"});assert.equal(got.status,200);
    assert.deepEqual(W.parseJson(await got.text()),waypoint);
    assert.equal((await post(env,{path,method:"GET",auth:other})).status,404);
  }
  const before=writes.length;
  for(const category of ["future_category","__proto__","constructor",null,["fuel"]]){
    const body=JSON.stringify({format:"waypoint",version:1,waypoint:{...JSON.parse(wpt).waypoint,id:"bad-id",name:"Bad",category}});
    assert.equal((await post(env,{path:base,body})).status,400);
  }
  assert.equal(writes.length,before);
  assert.equal((await (await post(env,{path:base,method:"GET"})).json()).records.length,15);
});

test("diagnostic track negotiation, legacy projection, protected changes and owner isolation",async()=>{
 const {env,writes}=setup(),base="/navigation/v1/tracks",q="?diagnostics=1";
 const c=(await import("../assets/js/navigation-library.js")).default.trackCodec;
 const record={name:"Diagnostic",points:[[38,-121,1000]]};
 const history={version:1,omitted:0,events:[{id:1,at:1000,lastAt:1000,kind:"recording-start",severity:"info",message:"Started",count:1}]};
 const v2=await c.encode(record),v3=await c.encodeWithDiagnostics(record,history);
 const disabled=await post(env,{path:base+q,body:v3});assert.equal(disabled.status,409);assert.equal(writes.length,0);
 env.NAVIGATION_ENABLE_TRACK_DIAGNOSTICS="1";
 const unnegotiated=await post(env,{path:base,body:v3});assert.equal(unnegotiated.status,409);
 const created=await post(env,{path:base+q,body:v3});assert.equal(created.status,201);const m=await created.json();assert.equal(m.version,3);
 const legacy=await (await post(env,{path:base,method:"GET"})).json();assert.equal(legacy.records[0].version,2);assert.equal(legacy.records[0].checksum,hash(v2));
 assert.equal(await (await post(env,{path:base+"/"+m.id,method:"GET"})).text(),v2);
 const modern=await (await post(env,{path:base+q,method:"GET"})).json();assert.equal(modern.trackDiagnostics,true);assert.deepEqual(modern.records,[m]);
 assert.equal(await (await post(env,{path:base+"/"+m.id+q,method:"GET"})).text(),v3);
 assert.equal((await post(env,{path:base+"/"+m.id+"?checksum="+legacy.records[0].checksum,method:"PUT",body:v2})).status,409);
 assert.equal((await post(env,{path:base+"/"+m.id,method:"DELETE"})).status,409);
 assert.equal((await post(env,{path:base+"/"+m.id+q,method:"GET",auth:other})).status,404);
 assert.equal((await post(env,{path:base+q,method:"GET",auth:null})).status,401);
 assert.equal((await (await post(env,{path:base+q,method:"GET",auth:other})).json()).records.length,0);
 const malformed=JSON.parse(v3);malformed.diagnostics.eventCount=9;
 assert.equal((await post(env,{path:base+q,body:JSON.stringify(malformed)})).status,400);
 env.NAVIGATION_ENABLE_TRACK_DIAGNOSTICS="0";
 assert.equal((await (await post(env,{path:base+q,method:"GET"})).json()).trackDiagnostics,false);
 assert.equal(await (await post(env,{path:base+"/"+m.id+q,method:"GET"})).text(),v3);
 const replace=await post(env,{path:base+"/"+m.id+"?checksum="+m.checksum+"&diagnostics=1",method:"PUT",body:v2});assert.equal(replace.status,200);assert.equal((await replace.json()).version,2);
});

test("malformed optional history with valid storage integrity preserves points; full checksum still enforced",async()=>{
 const {env,writes}=setup(),base="/navigation/v1/tracks",q="?diagnostics=1";
 const c=(await import("../assets/js/navigation-library.js")).default.trackCodec;
 const record={name:"Corrupt history",points:[[38,-121,1000]]},history={version:1,omitted:0,events:[]};
 env.NAVIGATION_ENABLE_TRACK_DIAGNOSTICS="1";
 const v3=await c.encodeWithDiagnostics(record,history),m=await (await post(env,{path:base+q,body:v3})).json();
 const [key]=writes.at(-1),d=JSON.parse(v3);d.diagnostics.eventCount=1;const broken=JSON.stringify(d),bytes=new TextEncoder().encode(broken);
 await env.NAVIGATION_DATA.put(key,bytes.buffer,{metadata:{...m,size:bytes.length,checksum:hash(broken)}});
 const get=await post(env,{path:base+"/"+m.id+q,method:"GET"});assert.equal(get.status,200);
 const decoded=await c.decodeWithDiagnostics(await get.text());assert.equal(decoded.diagnosticsUnavailable,true);assert.deepEqual(decoded.record,c.quantize(record));
 const legacy=await post(env,{path:base+"/"+m.id,method:"GET"});assert.equal(legacy.status,200);assert.deepEqual((await c.decode(await legacy.text())).record,c.quantize(record));
 await env.NAVIGATION_DATA.put(key,bytes.buffer,{metadata:m});
 assert.equal((await post(env,{path:base+"/"+m.id+q,method:"GET"})).status,409);
});

test("track IDs allow repeated names and rename preserves the selected record and diagnostic bytes",async()=>{
  const {env,writes}=setup(),base="/navigation/v1/tracks",diagnostics="?diagnostics=1";
  const ids=["09123456-1234-4234-8234-123456789abc","09123456-1234-4234-8234-123456789abd"];
  const codec=(await import("../assets/js/navigation-library.js")).default.trackCodec;
  const track={name:"Sunday Sail",points:[[38,-121,1000],[39,-121,2000]]};
  const history={version:1,omitted:0,events:[]};
  env.NAVIGATION_ENABLE_TRACK_DIAGNOSTICS="1";
  const body=await codec.encodeWithDiagnostics(track,history);
  const metadata=[];
  for(const id of ids){
    const response=await post(env,{path:base+diagnostics+"&trackId="+id,body});
    assert.equal(response.status,201);
    metadata.push(await response.json());
    assert.equal(metadata.at(-1).id,id);
  }
  const listed=await (await post(env,{path:base+diagnostics,method:"GET"})).json();
  assert.equal(listed.trackIdentity,true);
  assert.deepEqual(listed.records.map(r=>r.name),[track.name,track.name]);
  assert.equal((await post(env,{path:base+diagnostics+"&trackId="+ids[0],body})).status,409);
  const rename=options=>post(env,{path:base+"/"+ids[0]+diagnostics+"&rename=1&checksum="+metadata[0].checksum,
    method:"PUT",body:JSON.stringify({name:"Delta Sail"}),...options});
  assert.equal((await rename({auth:other})).status,404);
  assert.equal((await rename({body:JSON.stringify({name:" "})})).status,400);
  env.NAVIGATION_ENABLE_TRACK_DIAGNOSTICS="0";
  const response=await rename();
  assert.equal(response.status,200);
  const updated=await response.json();
  assert.equal(updated.id,ids[0]);
  assert.equal(updated.createdAt,metadata[0].createdAt);
  assert.equal(updated.name,"Delta Sail");
  const updatedBody=await (await post(env,{path:base+"/"+ids[0]+diagnostics,method:"GET"})).text();
  const original=JSON.parse(body);
  original.track.name=updated.name;
  assert.deepEqual(JSON.parse(updatedBody),original);
  assert.equal(updated.checksum,hash(updatedBody));
  assert.equal(await (await post(env,{path:base+"/"+ids[1]+diagnostics,method:"GET"})).text(),body);
  assert.equal((await rename()).status,409);
  assert.equal(writes.length,3);
});


test("track notes round trip, reject stale edits and survive an older client's replacement",async()=>{
  const {env}=setup();
  const base="/navigation/v1/tracks";
  const modern="?diagnostics=1&notes=1";
  const id="09123456-1234-4234-8234-123456789abc";
  const codec=(await import("../assets/js/navigation-library.js")).default.trackCodec;
  const points=[[38,-121,1000],[39,-121,2000]];
  const history={version:1,omitted:0,events:[]};
  env.NAVIGATION_ENABLE_TRACK_DIAGNOSTICS="1";
  const body=await codec.encodeWithDiagnostics({name:"Delta",points},history);
  const listing=async(query=modern)=>(await post(env,{path:base+query,method:"GET"})).json();
  const created=await post(env,{path:base+modern+"&trackId="+id,
    body:JSON.stringify({...JSON.parse(body),notes:"Wind from west\nEasy landing"})});
  assert.equal(created.status,201);
  const original=await created.json();
  assert.equal(original.notes,"Wind from west\nEasy landing");
  assert.equal((await listing()).trackNotes,true);
  assert.equal((await listing()).records[0].notes,original.notes);
  assert.equal((await listing("?diagnostics=1")).records[0].notes,undefined);
  const get=revision=>post(env,{path:base+"/"+id+modern+"&notesRevision="+revision,method:"GET"});
  assert.equal(await (await get(original.notesRevision)).text(),body);
  const edit=(record,notes,auth=token)=>post(env,{
    path:base+"/"+id+modern+"&rename=1&checksum="+record.checksum+"&notesRevision="+(record.notesRevision||"none"),
    method:"PUT",body:JSON.stringify({name:record.name,notes}),auth
  });
  assert.equal((await edit(original,"Private",other)).status,404);
  assert.equal((await edit(original,"x".repeat(301))).status,400);
  const noted=await (await edit(original,"Abbreviated")).json();
  assert.equal(noted.notes,"Abbreviated");
  assert.equal(noted.checksum,original.checksum);
  assert.equal((await edit(original,"Stale")).status,409);
  assert.equal((await get(original.notesRevision)).status,409);
  const differentBody=await codec.encodeWithDiagnostics({name:"Delta",points:[...points,[40,-121,3000]]},history);
  const older=await post(env,{path:base+"/"+id+"?diagnostics=1&trackId="+id+"&checksum="+noted.checksum,method:"PUT",body:differentBody});
  assert.equal(older.status,200);
  const latest=(await listing()).records[0];
  assert.equal(latest.notes,"Abbreviated");
  const cleared=await edit(latest,"");
  assert.equal(cleared.status,200);
  assert.equal((await cleared.json()).notes,undefined);
  const through=(await codec.decodeWithDiagnostics(await (await get("none")).text())).record;
  assert.equal(through.points.length,3);
  assert.deepEqual(through.diagnostics,history);
});

test('passkey registration and sign-in reuse the token owner and revoke sessions',async()=>{
  const {DatabaseSync}=await import('node:sqlite');
  const {readFileSync}=await import('node:fs');
  const {env}=setup();
  const sqlite=new DatabaseSync(':memory:');
  sqlite.exec(readFileSync(new URL('../worker/passkey-schema.sql',import.meta.url),'utf8'));
  env.NAVIGATION_ENABLE_PASSKEYS='1';
  env.NAVIGATION_AUTH={
    prepare(sql){return {bind(...args){
      const stmt=sqlite.prepare(sql);
      return {
        first(){return stmt.get(...args)??null;},
        all(){return {results:stmt.all(...args)};},
        run(){return {meta:stmt.run(...args)};}
      };
    }};},
    batch(statements){
      sqlite.exec('BEGIN');
      try{const results=statements.map(stmt=>stmt.run());sqlite.exec('COMMIT');return results;}
      catch(error){sqlite.exec('ROLLBACK');throw error;}
    }
  };
  const call=(action,body={},auth)=>post(env,{path:'/navigation/v1/passkeys/'+action,
    body:JSON.stringify(body),auth:auth??null});
  const digest=bytes=>createHash('sha256').update(bytes).digest();
  const b64=bytes=>Buffer.from(bytes).toString('base64url');
  const {privateKey,publicKey}=await webcrypto.subtle.generateKey({name:'ECDSA',namedCurve:'P-256'},true,['sign','verify']);
  const jwk=await webcrypto.subtle.exportKey('jwk',publicKey);
  const idBytes=Buffer.alloc(32,77),id=b64(idBytes);
  const cose=Buffer.concat([Buffer.from('a5010203262001215820','hex'),Buffer.from(jwk.x,'base64url'),
    Buffer.from('225820','hex'),Buffer.from(jwk.y,'base64url')]);
  const rpHash=digest('gps.themauris.org');
  assert.equal((await call('register-options')).status,401);
  const {options:registration}=await (await call('register-options',{},token)).json();
  assert.ok(registration, 'registration options');
  const regClient=Buffer.from(JSON.stringify({type:'webauthn.create',challenge:registration.challenge,origin}));
  const authData=Buffer.concat([rpHash,Buffer.from([0x45,0,0,0,0]),Buffer.alloc(16),Buffer.from([0,32]),idBytes,cose]);
  const cborText=text=>Buffer.concat([Buffer.from([0x60+text.length]),Buffer.from(text)]);
  const attestation=Buffer.concat([Buffer.from([0xa3]),cborText('fmt'),cborText('none'),cborText('attStmt'),
    Buffer.from([0xa0]),cborText('authData'),Buffer.from([0x58,authData.length]),authData]);
  const registrationResponse={challenge:registration.challenge,credential:{id,rawId:id,type:'public-key',
    response:{clientDataJSON:b64(regClient),attestationObject:b64(attestation)},clientExtensionResults:{}}};
  assert.equal((await call('register',registrationResponse,other)).status,409);
  const registered=await call('register',registrationResponse,token);
  assert.deepEqual(await registered.json(),{registered:true});
  assert.equal((await call('register',registrationResponse,token)).status,409);
  assert.equal((await post(env)).status,201);
  const {options:authentication}=await (await call('sign-in-options')).json();
  const signClient=Buffer.from(JSON.stringify({type:'webauthn.get',challenge:authentication.challenge,origin}));
  const signedAuthData=Buffer.concat([rpHash,Buffer.from([0x05,0,0,0,1])]);
  const raw=Buffer.from(await webcrypto.subtle.sign({name:'ECDSA',hash:'SHA-256'},privateKey,
    Buffer.concat([signedAuthData,digest(signClient)])));
  const integer=bytes=>{
    while(bytes.length>1&&bytes[0]===0)bytes=bytes.subarray(1);
    if(bytes[0]&128)bytes=Buffer.concat([Buffer.from([0]),bytes]);
    return Buffer.concat([Buffer.from([2,bytes.length]),bytes]);
  };
  const integers=Buffer.concat([integer(raw.subarray(0,32)),integer(raw.subarray(32))]);
  const signature=Buffer.concat([Buffer.from([0x30,integers.length]),integers]);
  const assertion={challenge:authentication.challenge,credential:{id,rawId:id,type:'public-key',clientExtensionResults:{},
    response:{clientDataJSON:b64(signClient),authenticatorData:b64(signedAuthData),signature:b64(signature),userHandle:registration.user.id}}};
  const results=await Promise.all([call('sign-in',assertion),call('sign-in',assertion)]);
  assert.deepEqual(results.map(response=>response.status).sort(),[200,409]);
  const session=await results.find(response=>response.ok).json();
  const saved=await post(env,{method:'GET',auth:session.token});
  assert.equal(saved.status,200);
  assert.equal((await saved.json()).records.length,1);
  assert.equal((await post(env,{method:'GET',auth:session.token,headers:{Origin:'https://feature-issue-70.sailing-gps-map.pages.dev'}})).status,403);
  assert.equal((await call('sign-out',{},session.token)).status,200);
  assert.equal((await post(env,{method:'GET',auth:session.token})).status,401);
  assert.equal((await call('remove',{id},other)).status,200);
  assert.equal((await call('credentials',{},token).then(r=>r.json())).credentials.length,1);
  assert.equal((await call('remove',{id},token)).status,200);
  assert.equal((await call('credentials',{},token).then(r=>r.json())).credentials.length,0);
});
