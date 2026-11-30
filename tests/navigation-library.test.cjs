'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const api=require('../assets/js/navigation-library.js');
const fs=require('node:fs'),path=require('node:path');
const token='a'.repeat(64);
const payload=JSON.stringify({format:'sailing-gps-map-saved-views',version:1,views:[{name:'Test',lat:0,lng:0,zoom:14}]});
const record={id:'12345678-1234-4234-8234-123456789abc',type:'views',name:'Test',checksum:'a'.repeat(64),format:'json',version:1,size:Buffer.byteLength(payload)};
test('session credential and exact trusted request; signout',async()=>{
  api.signOut();assert.equal(api.hasToken(),false);
  let calls=0;
  const fetcher=async(url,opts)=>{calls++;assert.equal(url,api.ORIGIN+'/navigation/v1/views');assert.equal(opts.headers.Authorization,'Bearer '+token);assert.equal(opts.body,payload);assert.equal(opts.redirect,'error');assert.equal(opts.credentials,'omit');assert.equal(opts.cache,'no-store');return new Response(JSON.stringify(record),{status:201});};
  await assert.rejects(api.exportRecord('views',payload,fetcher),/token/);
  assert.equal(api.setToken('bad'),false);assert.equal(api.setToken(token),true);
  assert.deepEqual(await api.exportRecord('views',payload,fetcher),record);
  assert.equal(calls,1);assert.equal(api.signOut(),true);assert.equal(api.hasToken(),false);
});
test('invalid credentials clear session; network error does not retry',async()=>{
  api.setToken(token);
  await assert.rejects(api.exportRecord('views',payload,async()=>new Response('',{status:401})),/rejected/);
  assert.equal(api.hasToken(),false);
  api.setToken(token);let calls=0;
  await assert.rejects(api.exportRecord('views',payload,async()=>{calls++;throw Error('private');}),/may have succeeded/);
  assert.equal(calls,1);assert.equal(api.isPending(),false);
  api.signOut();
});
test('concurrent writes across types and credential changes prevented',async()=>{
  api.setToken(token);let release;
  const first=api.exportRecord('views',payload,()=>new Promise(r=>{release=r;}));
  assert.equal(api.isPending(),true);assert.equal(api.signOut(),false);assert.equal(api.setToken('b'.repeat(64)),false);
  await assert.rejects(api.exportRecord('views',payload),/already/);
  await assert.rejects(api.exportRecord('tracks',payload),/already/);
  await assert.rejects(api.exportRecord('unknown',payload),/Unsupported/);
  release(new Response(JSON.stringify(record),{status:201}));await first;api.signOut();
});
test('new script is loaded before app and cached; controls present',()=>{
  const read=p=>fs.readFileSync(path.join(__dirname,'..',p),'utf8');
  const html=read('index.html');assert.ok(html.indexOf('navigation-library.js')<html.indexOf('assets/js/app.js'));
  assert.match(read('service-worker.js'),/assets\/js\/navigation-library\.js/);
  const app=read('assets/js/app.js');for(const id of ['online-token-set','online-token-clear','info-view-action'])assert.ok(app.includes('id="'+id+'"'));
  assert.match(app,/views:\[selected\]/);
});

test('online list, replacement, conflict and delete use explicit scoped requests',async()=>{
 api.setToken(token);
 const m={...record,createdAt:'2026-11-25T00:00:00Z'};
 const response=(data,status)=>new Response(JSON.stringify(data),{status});
 assert.deepEqual(await api.listRecords('views',async(url,o)=>{assert.equal(o.method,'GET');return response({records:[m]},200);}),[m]);
 await assert.rejects(api.exportRecord('views',payload,async()=>response({error:'name_conflict',records:[m]},409)),e=>e.code==='name_conflict'&&e.records[0].id===m.id);
 assert.deepEqual(await api.replaceRecord('views',m,payload,async(url,o)=>{assert.equal(o.method,'PUT');assert.ok(url.endsWith(m.id+'?checksum='+m.checksum));return response(m,200);}),m);
 assert.equal(await api.deleteRecord('views',m.id,async(url,o)=>{assert.equal(o.method,'DELETE');return new Response(null,{status:204});}),true);
 api.signOut();
});

test('selected export is an action and Learn More links to the user guide',()=>{
 const app=fs.readFileSync(path.join(__dirname,'../assets/js/app.js'),'utf8');
 assert.match(app,/<option value="export-online">Save<\/option>/);
 assert.doesNotMatch(app,/id="info-views-online-export"/);
 assert.match(app,/if \(value==="export-online"\) \{if\(selected && canUseSavedRecords\(\)\)await exportSelectedOnline\(\);return;\}/);
 assert.match(app,/class="gps-dialog-button info-learn-more" href="\.\/guide\.html" target="_blank" rel="noopener noreferrer"/);
 assert.match(app,/https:\/\/github.com\/bmcbride\/gps-map/);
});

test('save current view offers opt-in online save and live list discloses propagation',()=>{
 const app=fs.readFileSync(path.join(__dirname,'../assets/js/app.js'),'utf8');
 assert.match(app,/type="checkbox" id="save-view-online"> Save also/);
 assert.match(app,/ok=saveNamedView\(response.value.name\);\s*if\(ok && response.value.online\)/);
 assert.match(app,/savedLocally && status.action==="export" \? \{isConfirmed:true\}/);
 assert.match(app,/Searching for saved views…",\(\)=>online.listRecords\("views"\)/);
 assert.match(app,/footer:"Recent additions or deletions may take a minute or longer to appear."/);
});

test('JSON transport uses the correct media type and scoped route',async()=>{
 api.setToken(token);
 try {for(const type of ['waypoints','tracks']){
  const body=JSON.stringify({format:type==='tracks'?'track':'waypoint',version:1});const m={...record,type,size:Buffer.byteLength(body)};
  await api.exportRecord(type,body,async(url,o)=>{assert.equal(url,api.ORIGIN+'/navigation/v1/'+type+(type==='tracks'?'?diagnostics=1':''));assert.equal(o.headers['Content-Type'],'application/json');assert.equal(o.body,body);return new Response(JSON.stringify(m),{status:201});});
 }} finally {api.signOut();}
});

test('JSON UI uses explicit shared management and opt-in save for both types',()=>{
 const app=fs.readFileSync(path.join(__dirname,'../assets/js/app.js'),'utf8');
 const wp=fs.readFileSync(path.join(__dirname,'../assets/js/waypoints-ui.js'),'utf8');
 for(const id of ['track-export-online','track-online-select','track-online-action','waypoint-online-manage','save-track-online'])assert.ok(app.includes(id));
 assert.match(wp,/wp-save-online/);assert.match(wp,/manageNavigationOnline\(onlineAdapter\(\)\)/);
 assert.match(app,/operateSavedTrack\(selected,value\)/);
});

test('retrieval and export share per-type byte limits and verify checksum',async()=>{
 const {createHash}=require('node:crypto');
 api.setToken(token);
 try{
  const cases=[['views',65536],['waypoints',65536],['tracks',2000000]];
  for(const [type,max] of cases){
   for(const size of [65536,max,max+1]){
    const start=type==="tracks"?'{"version":1}':'';
    const body=start+' '.repeat(size-start.length),m={...record,type,size,checksum:createHash('sha256').update(body).digest('hex')};
    const fetcher=async(url,o)=>{assert.equal(o.method,'GET');return new Response(body,{status:200,headers:{'Content-Type':'application/json'}});};
    if(size<=max)assert.equal((await api.getRecord(type,m,fetcher)).length,size);
    else await assert.rejects(api.getRecord(type,m,fetcher),/Invalid saved record/);
   }
  }
  const body='x'.repeat(100000),m={...record,type:'tracks'};
  await assert.rejects(api.getRecord('tracks',m,async()=>new Response(body,{headers:{'Content-Type':'application/json'}})),/changed/);
 }finally{api.signOut();}
});

test('local deletion checks unique verified online match and preserves local data on failure',async()=>{
 const vm=require('node:vm');
 const app=fs.readFileSync(path.join(__dirname,'../assets/js/app.js'),'utf8');
 const source=app.slice(app.indexOf('async function findOnlineDeletionMatch('),app.indexOf('function viewDeletionAdapter('));
 const local={id:'id',name:'Test',value:1},remote={id:'id',name:'Test',checksum:'hash'};
 let calls=[],records=[local],list=[remote],payload=local,choice=1,fail=false,token=true,dialog;
 const adapter={type:'tracks',label:'Saved Track',read:()=>({ok:true,records:[...records]}),parse:x=>x,equal:(a,b)=>a.name===b.name&&a.value===b.value,remove(){calls.push('local');records=[];return true;}};
 const online={hasToken:()=>token,isPending:()=>false,listRecords:async()=>list,getRecord:async()=>payload,deleteRecord:async()=>{calls.push('online');if(fail)throw Error('network');}};
 const context={NavigationLibrary:online,forgetTrackSave:id=>assert.equal(id,remote.id),navigationNameKey:s=>s.toLowerCase(),onlineProgress:async(t,op)=>op(),onlineNotice:async()=>{},gpsDialog:async o=>{dialog=o;return {isConfirmed:choice!==-1,value:choice};}};
 vm.runInNewContext(source+';globalThis.run=deleteLocalWithOnline;',context);
 const run=()=>context.run(adapter,local,adapter.read());
 await run();assert.equal(dialog.inputPlaceholder,'Also delete saved copy');assert.equal(dialog.inputValue,0);assert.deepEqual(calls,['online','local']);
 records=[local];calls=[];fail=true;await run();assert.deepEqual(calls,['online']);assert.equal(records.length,1);
 fail=false;calls=[];choice=0;await run();assert.deepEqual(calls,['local']);
 records=[local];calls=[];choice=1;list=[remote,{...remote,id:'other'}];await run();assert.equal(dialog.inputPlaceholder,'Also delete saved copy');assert.deepEqual(calls,['online','local']);
 records=[local];calls=[];list=[remote];payload={...local,value:2};await run();assert.equal(dialog.inputPlaceholder,undefined);assert.deepEqual(calls,['local']);
 records=[local];calls=[];payload=local;token=false;await run();assert.equal(dialog.inputPlaceholder,undefined);assert.deepEqual(calls,['local']);
 records=[local];calls=[];token=true;choice=-1;await run();assert.deepEqual(calls,[]);assert.equal(records.length,1);
});

test("default online save persists only a boolean preference and requires a session token",()=>{
 const vm=require("node:vm"),app=fs.readFileSync(path.join(__dirname,"../assets/js/app.js"),"utf8");
 const values=new Map();let hasToken=false,blocked=false;
 const ctx={NavigationLibrary:{hasToken:()=>hasToken},localStorage:{getItem(k){if(blocked)throw Error();return values.get(k);},setItem(k,v){if(blocked)throw Error();values.set(k,v);}}};
 vm.runInNewContext(app.slice(app.indexOf("function readDefaultOnlineSave("),app.indexOf("// Library credentials are independent"))+";globalThis.pref={readDefaultOnlineSave,writeDefaultOnlineSave,defaultOnlineSave};",ctx);
 const p=ctx.pref;assert.equal(p.defaultOnlineSave(),false);assert.equal(p.writeDefaultOnlineSave(true),true);assert.equal(p.defaultOnlineSave(),false);
 hasToken=true;assert.equal(p.defaultOnlineSave(),true);hasToken=false;assert.equal(p.defaultOnlineSave(),false);assert.equal(p.readDefaultOnlineSave(),true);
 hasToken=true;assert.equal(p.writeDefaultOnlineSave(false),true);assert.equal(p.defaultOnlineSave(),false);
 assert.deepEqual([...values],[["gpsDefaultOnlineSave","false"]]);blocked=true;assert.equal(p.writeDefaultOnlineSave(true),false);assert.equal(p.defaultOnlineSave(),false);
 assert.match(app,/configureSaveAlso\(document.getElementById\("save-view-online"\)\)/);assert.match(app,/configureSaveAlso\(document.getElementById\("save-track-online"\)\)/);
 assert.match(app,/inputValue:defaultOnlineSave\(\)\?1:0,inputPlaceholder:"Save also"/);
 assert.match(app,/else if\(value==="replace"\)\{ok=saveNamedView\(selected.name,index\);if\(ok && canUseSavedRecords\(\) && response.value===1\)/);
 const wp=fs.readFileSync(path.join(__dirname,"../assets/js/waypoints-ui.js"),"utf8");
 assert.match(wp,/configureSaveAlso\(popup.querySelector\("#wp-save-online"\)\)/);assert.match(wp,/configureSaveAlso\(online\)/);
 assert.doesNotMatch(app,/inputValue:defaultOnlineSave\(\)[^;]{0,60}Also delete/);
});

test('loaded and saved collections use distinct actions',()=>{
 const app=require('node:fs').readFileSync(require('node:path').join(__dirname,'../assets/js/app.js'),'utf8');
 for(const label of ['Manage Tracks','Loaded Tracks','Saved Tracks','Select an action','Loaded view actions','Browse saved waypoints','Browse saved views']) assert.ok(app.includes(label),label);
 assert.doesNotMatch(app, />(?:Import|Export|Saved track actions|Saved view actions)<\/option>/);
 assert.match(app,/confirmButtonText:"Load",denyButtonText:"Delete"/);
});


test('guest controls and optional saves follow token presence without clearing preferences',()=>{
 const app=fs.readFileSync(path.join(__dirname,'../assets/js/app.js'),'utf8');
 const vm=require('node:vm');let hasToken=false,pending=false;
 const values=new Map([['gpsDefaultOnlineSave','true']]);
 const elements={};for(const id of ['waypoint-online-manage','info-views-online-manage','default-online-save'])elements[id]={};
 for(const [action,select] of [['saved-track-action','track-saved-select'],['info-view-action','info-view-select']]){elements[action]={options:[{value:'export-online'},{value:'delete',disabled:false}]};elements[select]={disabled:false,options:[{}]};}
 const show={value:"show",disabled:false},hide={value:"hide",disabled:true};
 elements["saved-track-action"].options.push(show,hide);
 const moving={checked:true};const ctx={navigator:{onLine:true},NavigationLibrary:{hasToken:()=>hasToken,isPending:()=>pending},localStorage:{getItem:k=>values.get(k)},document:{getElementById:id=>elements[id],querySelector:()=>moving}};
 vm.runInNewContext(app.slice(app.indexOf('function readDefaultOnlineSave('),app.indexOf('// Library credentials are independent'))+';globalThis.controls={canUseSavedRecords,configureSaveAlso,refreshSavedRecordControls};',ctx);
 const c=ctx.controls;const checkbox={};
 for(const mode of ['guest','token','busy','signed out']){hasToken=mode==='token'||mode==='busy';pending=mode==='busy';const enabled=mode==='token';c.refreshSavedRecordControls();c.configureSaveAlso(checkbox);for(const id of ['waypoint-online-manage','info-views-online-manage','default-online-save'])assert.equal(elements[id].disabled,!enabled);for(const id of ['saved-track-action','info-view-action']){assert.equal(elements[id].options[0].disabled,!enabled);assert.equal(elements[id].options[1].disabled,false);}assert.equal(show.disabled,false);assert.equal(hide.disabled,true);assert.equal(checkbox.disabled,!enabled);assert.equal(checkbox.checked,enabled);assert.equal(elements['default-online-save'].checked,true);}
 hasToken=true;pending=false;
 const track=elements["track-saved-select"],save=elements["saved-track-action"].options[0],view=elements["info-view-action"].options[0];
 for(const status of ["Saved","Changed","Not saved","Unknown"]){
  track.savedStatus=()=>status;c.refreshSavedRecordControls();assert.equal(save.disabled,status==="Saved");assert.equal(view.disabled,false);
 }
 ctx.navigator.onLine=false;c.refreshSavedRecordControls();assert.equal(save.disabled,true);assert.equal(view.disabled,false);
 assert.equal(values.get('gpsDefaultOnlineSave'),'true');assert.equal(moving.checked,false);
 assert.doesNotMatch(app,/refreshWaypointInfoSavedStatus/);
});

test('guest transport rejects every private operation locally and rejected tokens clear across types',async()=>{
 const fetcher=async()=>{throw Error('unexpected network request');};
 for(const type of ['views','waypoints','tracks']){
  api.signOut();
  const m={...record,type};
  for(const op of [()=>api.listRecords(type,fetcher),()=>api.getRecord(type,m,fetcher),()=>api.exportRecord(type,payload,fetcher),()=>api.replaceRecord(type,m,payload,fetcher),()=>api.deleteRecord(type,m.id,fetcher)])await assert.rejects(op(),/token/i);
  api.setToken(token);
  await assert.rejects(api.listRecords(type,async()=>new Response('',{status:401})),/rejected/);
  assert.equal(api.hasToken(),false);assert.equal(api.isPending(),false);
 }
});

test("retrieval rejects obsolete formats, wrong schema version, media type and checksum",async()=>{
 const {createHash}=require("node:crypto");
 api.setToken(token);
 try{
  const body='{"format":"track","version":1,"track":{"name":"T","points":[[0,0,1000]]}}';
  const m={...record,type:"tracks",size:Buffer.byteLength(body),checksum:createHash("sha256").update(body).digest("hex")};
  const reply=contentType=>new Response(body,{headers:{"Content-Type":contentType}});
  for(const bad of [{...m,format:"gpx"},{...m,version:3},{...m,size:0}])
   await assert.rejects(api.getRecord("tracks",bad,async()=>{throw Error("unexpected request");}),/Invalid saved record/);
  await assert.rejects(api.getRecord("tracks",m,async()=>reply("application/gpx+xml")),/Unsupported saved record format/);
  await assert.rejects(api.getRecord("tracks",{...m,checksum:"b".repeat(64)},async()=>reply("application/json")),/changed/);
  assert.equal(await api.getRecord("tracks",m,async()=>reply("application/json; charset=utf-8")),body);
 }finally{api.signOut();}
});

test("explicit inspection Save creates without redundant confirmation, still confirms replacement",async()=>{
 const vm=require("node:vm"),app=fs.readFileSync(path.join(__dirname,"../assets/js/app.js"),"utf8");
 const record={name:"Test",value:1},meta={name:"Test",id:"remote"};
 let list=[],remote=record,dialogs=[],notices=[],writes=[],allowed=true,stale=false;
 const adapter={type:"waypoints",label:"waypoint",plural:"Saved waypoints",read:()=>({ok:true,records:stale?[{...record,value:2}]:[record]}),serialize:JSON.stringify,parse:JSON.parse,equal:(a,b)=>a.value===b.value};
 const ctx={NavigationLibrary:{hasToken:()=>true,listRecords:async()=>list,getRecord:async()=>JSON.stringify(remote),exportRecord:async()=>writes.push("create"),replaceRecord:async()=>writes.push("replace")},navigationNameKey:s=>s.toLowerCase(),onlineProgress:async(t,op)=>op(),onlineNotice:async(...args)=>notices.push(args),gpsDialog:async o=>{dialogs.push(o);return {isConfirmed:allowed};},reopenNavigationInfo(){}};
 vm.runInNewContext(app.slice(app.indexOf("async function saveNavigationOnline("),app.indexOf("async function manageNavigationOnline("))+";globalThis.save=saveNavigationOnline;",ctx);
 const run=()=>ctx.save(adapter,record,false,true);
 await run();assert.deepEqual(writes,["create"]);assert.equal(dialogs.length,0);
 list=[meta];await run();assert.equal(dialogs.length,0);assert.equal(writes.length,1);
 remote={...record,value:2};allowed=false;await run();assert.equal(dialogs.at(-1).confirmButtonText,"Replace");assert.equal(writes.length,1);
 allowed=true;await run();assert.deepEqual(writes,["create","replace"]);
 list=[];stale=true;await run();assert.equal(writes.length,2);assert.match(notices.at(-1)[1],/changed/);
 stale=false;await ctx.save(adapter,record);assert.equal(dialogs.at(-1).confirmButtonText,"Save");
});

test("stored-record conflicts are actionable without losing token or retrying writes",async()=>{
 api.setToken(token);
 try{
  for(const [code,message] of [["legacy_record_format",/legacy GPX record is blocking saved tracks/],["unsupported_record_schema",/unsupported format or schema version/],["invalid_record_metadata",/invalid storage metadata/],["invalid_stored_record",/failed integrity or JSON validation/]]){
    let calls=0;const fetcher=async()=>{calls++;return Response.json({error:code},{status:409});};
    await assert.rejects(api.listRecords("tracks",fetcher),e=>e.code===code&&message.test(e.message));
    assert.equal(calls,1);assert.equal(api.hasToken(),true);assert.equal(api.isPending(),false);
  }
  await assert.rejects(api.listRecords("tracks",async()=>Response.json({error:"Storage read failed"},{status:502})),/storage service could not complete the read/);
  let writes=0;
  await assert.rejects(api.exportRecord("tracks",'{}',async()=>{writes++;return Response.json({error:"legacy_record_format"},{status:409});}),/legacy GPX/);
  assert.equal(writes,1);
  await assert.rejects(api.exportRecord("tracks",'{}',async()=>Response.json({error:"Storage write failed"},{status:502})),/could not confirm change/);
 }finally{api.signOut();}
});

test("version 2 codec is bounded, quantizes coordinates only and keeps exact timestamps",async()=>{
 const c=api.trackCodec, {gzipSync,gunzipSync}=require("node:zlib"),{performance}=require("node:perf_hooks");
 const boundaries={name:"Boundary",points:[[-90,-180,1],[90,180,1],[0.123456789,-0.123456789,8640000000000000],[-0.00000005,0.00000005,8640000000000000]]};
 const tiny={name:"One",points:[[38.123456789,-121.123456789,1795791600000]]};
 const max={name:"Synthetic route",points:Array.from({length:5000},(_,i)=>[38+Math.sin(i/100)*0.001+i*0.00000123456789,-121.9+Math.cos(i/100)*0.001+i*0.00000234567891,1795791600000+i*30000+Math.floor(i/250)*120000])};
 for(const r of [boundaries,tiny,max]){
   const t=performance.now(),text=await c.encode(r),encoded=performance.now()-t;
   const d=performance.now(),result=await c.decode(text),decoded=performance.now()-d;
   const envelope=JSON.parse(text);
   assert.equal(envelope.version,2);assert.equal(envelope.track.pointCount,r.points.length);assert.equal(envelope.track.encoding,c.encoding);
   assert.deepEqual(result,{version:2,record:c.quantize(r)});
   assert.equal(result.record.name,r.name);
   for(let i=0;i<r.points.length;i++){const [lat,lon,time]=r.points[i],p=result.record.points[i];assert.ok(Math.abs(lat-p[0])<=0.00000005000005);assert.ok(Math.abs(lon-p[1])<=0.00000005000005);assert.equal(p[2],time);}
   const v1=JSON.stringify({format:"track",version:1,track:r});
   assert.deepEqual((await c.decode(v1)).record,r);
   const gzOnly=JSON.stringify({format:"track",version:2,track:{name:r.name,pointCount:r.points.length,encoding:"gzip+base64",data:gzipSync(JSON.stringify(r.points)).toString("base64")}});
   if(r===max)assert.ok(Buffer.byteLength(text)<Buffer.byteLength(gzOnly)&&Buffer.byteLength(text)<Buffer.byteLength(v1));
   console.log("TRACK_CODEC_BENCH",JSON.stringify({count:r.points.length,v1Bytes:Buffer.byteLength(v1),gzipOnlyBytes:Buffer.byteLength(gzOnly),v2Bytes:Buffer.byteLength(text),encodeMs:encoded.toFixed(3),decodeMs:decoded.toFixed(3)}));
 }
 const one=JSON.parse(await c.encode({name:"One",points:[[0,0,1]]}));
 const bad=(data,pointCount=1)=>JSON.stringify({...one,track:{...one.track,data,pointCount}});
 const pack=b=>gzipSync(Buffer.from(b)).toString("base64");
 const raw=gunzipSync(Buffer.from(one.track.data,"base64"));
 assert.deepEqual([...raw],[0,0,1]); // canonical zero-relative first sample
 const malformed=[bad("AAAA"),bad("not base64"),bad(one.track.data+"="),bad(pack([128,0,0,1])),bad(pack([0,0,0])),bad(pack([0,0])),bad(pack([0,0,1,0])),bad(pack([255,255,255,255,255,255,255,255,255])),bad(pack(Buffer.alloc(90001))),bad(one.track.data,0),bad(one.track.data,2),bad(one.track.data,5001)];
 const corrupt=Buffer.from(one.track.data,"base64");corrupt[corrupt.length-8]^=1;malformed.push(bad(corrupt.toString("base64")));
 malformed.push(bad(Buffer.concat([Buffer.from(one.track.data,"base64"),gzipSync(Buffer.alloc(0))]).toString("base64")));
 malformed.push(JSON.stringify({...one,track:{...one.track,encoding:"unknown"}}),JSON.stringify({...one,track:{...one.track,extra:true}}));
 for(const input of malformed)await assert.rejects(()=>c.decode(input));
 for(const points of [[[91,0,1]],[[0,0,1.5]],[[0,0,0]],[[0,0,2],[0,0,1]],Array.from({length:5001},()=>[0,0,1])])await assert.rejects(()=>c.encode({name:"Invalid",points}));
});

test("track transport accepts mixed JSON metadata versions and verifies exact envelope version",async()=>{
 const c=api.trackCodec, {createHash}=require("node:crypto");
 const v1=JSON.stringify({format:"track",version:1,track:{name:"Old",points:[[0.123456789,0,1]]}});
 const v2=await c.encode({name:"New",points:[[0,0,2]]});
 const meta=(text,version)=>({...record,type:"tracks",version,name:JSON.parse(text).track.name,createdAt:"2026-11-27T00:00:00Z",size:Buffer.byteLength(text),checksum:createHash("sha256").update(text).digest("hex")});
 const old=meta(v1,1),next={...meta(v2,2),id:"22345678-1234-4234-8234-123456789abc"};
 api.setToken(token);
 try{
   assert.deepEqual(await api.listRecords("tracks",async()=>Response.json({records:[old,next]})),[old,next]);
   const response=text=>new Response(text,{headers:{"Content-Type":"application/json"}});
   assert.equal(await api.getRecord("tracks",old,async()=>response(v1)),v1);
   assert.equal(await api.getRecord("tracks",next,async()=>response(v2)),v2);
   await assert.rejects(api.getRecord("tracks",{...next,version:1},async()=>response(v2)),/version does not match/);
   await assert.rejects(api.listRecords("views",async()=>Response.json({records:[{...next,type:"views"}]})),/Invalid saved list/);
 }finally{api.signOut();}
});

test("Phase 3a diagnostic codec is explicit, bounded and preserves points on optional-history failure",async()=>{
  const c=api.trackCodec, D=require('../assets/js/tracking-diagnostics.js'), {gzipSync}=require('node:zlib');
  const r={name:"Synthetic diagnostic track",points:[[38.123456789,-121.9,1795791600000],[38.1234568,-121.9001,1795791900000]]};
  const history={version:1,omitted:2,events:[{id:3,at:1795791600000,lastAt:1795791605000,kind:"geolocation-error",severity:"error",message:"Synthetic error",count:2,code:3,accuracy:null}]};
  const clean=D.validateLocal(history);
  const v2=await c.encode(r),v3=await c.encodeWithDiagnostics(r,history);
  assert.equal(JSON.parse(v2).version,2);assert.deepEqual(await c.decodeWithDiagnostics(v2),await c.decode(v2));
  const v1=JSON.stringify({format:"track",version:1,track:r});
  assert.deepEqual(await c.decodeWithDiagnostics(v1),await c.decode(v1));
  assert.equal(JSON.parse(v3).version,3);
  assert.deepEqual(JSON.parse(v3).track,JSON.parse(v2).track);
  assert.deepEqual(await c.decodeWithDiagnostics(v3,{strict:true}),{version:3,record:{...c.quantize(r),diagnostics:clean}});
  await assert.rejects(c.decode(v3)); // the legacy route remains deliberately disabled for v3
  const bads=[
    d=>{d.diagnostics.eventCount=2;},
    d=>{d.diagnostics.version=2;},
    d=>{d.diagnostics.data="not-base64";},
    d=>{d.diagnostics.data="A".repeat(360004);},
    d=>{d.diagnostics.data=gzipSync(Buffer.alloc(262145,65)).toString("base64");},
    d=>{d.diagnostics.data=gzipSync(JSON.stringify({...clean,unknown:"extra"})).toString("base64");},
    d=>{d.diagnostics.data=gzipSync(JSON.stringify({...clean,events:[{...clean.events[0],kind:"routine-tick"}]})).toString("base64");}
  ];
  for(const corrupt of bads){const d=JSON.parse(v3);corrupt(d);const t=JSON.stringify(d);
    await assert.rejects(c.decodeWithDiagnostics(t,{strict:true}),/Invalid tracking diagnostics/);
    assert.deepEqual(await c.decodeWithDiagnostics(t),{version:3,record:c.quantize(r),diagnosticsUnavailable:true});
  }
  const badPoint=JSON.parse(v3);badPoint.track.pointCount=5001;await assert.rejects(c.decodeWithDiagnostics(JSON.stringify(badPoint)));
  await assert.rejects(c.encodeWithDiagnostics(r,{...history,events:Array(2001).fill(history.events[0])}));
  await assert.rejects(c.encodeWithDiagnostics(r,{...history,events:[{...history.events[0],id:0}]}));
  const maxHistory={version:1,omitted:0,events:Array.from({length:2000},(_,i)=>({id:i+1,at:1,lastAt:1,kind:"visibility",severity:"info",message:"",count:1}))};
  assert.ok(D.validateLocal(maxHistory));
  assert.deepEqual((await c.decodeWithDiagnostics(await c.encodeWithDiagnostics(r,maxHistory),{strict:true})).record.diagnostics,maxHistory);
});

test("cloud save requires negotiated capability and explicit choice; no silent diagnostic downgrade",async()=>{
 const vm=require("node:vm"),app=fs.readFileSync(path.join(__dirname,"../assets/js/app.js"),"utf8");
 const history={version:1,omitted:0,events:[{severity:"warning"}]},record={id:"test",name:"Test",points:[[38,-121,1000]],diagnostics:history};
 let choice=1,confirm=true,cap=false,remote=null,writes=[],dialogs=[],notices=[];
 const adapter={type:"tracks",label:"track",plural:"Saved tracks",read:()=>({ok:true,records:[record]}),
 serialize:async(r,include)=>JSON.stringify({include}),parse:JSON.parse,sameSaved:()=>false};
 const ctx={NavigationLibrary:{hasToken:()=>true,listRecords:async()=>remote?[{name:"Test",version:3,id:"test"}]:[],trackIdentityAvailable:()=>true,trackDiagnosticsAvailable:()=>cap,
 getRecord:async()=>JSON.stringify(remote),exportRecord:async(t,p)=>writes.push(["create",JSON.parse(p).include]),replaceRecord:async(t,m,p)=>writes.push(["replace",JSON.parse(p).include])},
 trackKey:t=>t.id||t.name,readTrackDiagnostics:r=>r.diagnostics,navigationNameKey:s=>s.toLowerCase(),onlineProgress:async(t,op)=>op(),onlineNotice:async(...args)=>notices.push(args),
 gpsDialog:async o=>{dialogs.push(o);return {isConfirmed:confirm,value:choice};},reopenNavigationInfo(){}};
 vm.runInNewContext(app.slice(app.indexOf("async function saveNavigationOnline("),app.indexOf("async function manageNavigationOnline("))+";globalThis.save=saveNavigationOnline;",ctx);
 await ctx.save(adapter,record);assert.equal(writes.length,0);assert.match(notices.at(-1)[1],/not available/);assert.equal(dialogs[0].inputValue,1);
 cap=true;await ctx.save(adapter,record);assert.deepEqual(writes,[["create",true]]);
 choice=0;await ctx.save(adapter,record);assert.deepEqual(writes,[["create",true],["create",false]]);
 confirm=false;await ctx.save(adapter,record);assert.equal(writes.length,2);
 confirm=true;remote={...record};await ctx.save(adapter,record);assert.match(dialogs.at(-1).text,/removes its saved diagnostic history/);assert.deepEqual(writes.at(-1),["replace",false]);
});
