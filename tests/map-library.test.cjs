"use strict";
const test=require("node:test"),assert=require("node:assert/strict");
const fs=require("node:fs"),path=require("node:path"),vm=require("node:vm");
const {webcrypto}=require("node:crypto");
const L=require("../assets/js/map-library.js");
const entry=id=>({id,name:id.toUpperCase(),file:L.trusted[id].file,size:L.trusted[id].size,url:L.ORIGIN+"/maps/"+id});
test("catalog accepts verified release entries only",()=>{
  assert.equal(L.validateCatalog({version:1,maps:[entry("noaa"),entry("usgs")]}).length,2);
  for(const patch of [{url:"https://evil.example/map"},{size:1},{file:"other.pmtiles"},{name:""}])
    assert.throws(()=>L.validateCatalog({version:1,maps:[{...entry("noaa"),...patch}]}));
  assert.throws(()=>L.validateCatalog({version:1,maps:[entry("noaa"),entry("noaa")]}));
  assert.throws(()=>L.validateCatalog({version:2,maps:[entry("noaa")]}));
  assert.throws(()=>L.validateCatalog({version:1,maps:[{id:"unknown"}]}));
});
test("catalog fetch is explicit, bounded, credential-free, and rejects HTTP errors",async()=>{
  let calls=0;
  const result=await L.loadCatalog(undefined,async(url,opts)=>{
    calls++;assert.equal(url,L.ORIGIN+"/catalog.json");assert.equal(opts.credentials,"omit");assert.equal(opts.redirect,"error");
    return Response.json({version:1,maps:[entry("noaa")]});
  });
  assert.equal(calls,1);assert.equal(result[0].sha256,L.trusted.noaa.sha256);
  await assert.rejects(L.loadCatalog(undefined,async()=>new Response("error",{status:502})),/HTTP 502/);
  await assert.rejects(L.loadCatalog(undefined,async()=>new Response("x".repeat(32769))),/exceeds/);
});
test("stream counts bytes, reports progress, rejects oversize and cancellation",async()=>{
  const progress=[];
  const blob=await L.readBody(new Response(new Uint8Array([1,2,3])),3,undefined,n=>progress.push(n));
  assert.equal(blob.size,3);assert.equal(progress.at(-1),3);
  await assert.rejects(L.readBody(new Response("1234"),3),/exceeds/);
  const c=new AbortController();
  await assert.rejects(L.readBody(new Response("123"),3,c.signal,()=>c.abort()),{name:"AbortError"});
});
test("storage estimate is advisory except known insufficient capacity",async()=>{
  await assert.rejects(L.checkStorage(10,async()=>({quota:100,usage:95})),/Insufficient/);
  await L.checkStorage(10,async()=>({quota:100,usage:20}));
  await L.checkStorage(10,async()=>{throw Error("unsupported");});
});
test("download rejects bad size, invalid catalog, insufficient storage and wrong checksum",async()=>{
  const item=entry("noaa");
  await assert.rejects(L.download(item,{fetcher:async()=>new Response("short"),subtle:webcrypto.subtle}),/Incomplete/);
  await assert.rejects(L.download({...item,url:"https://example.org/"},{fetcher:async()=>{throw Error("unexpected");},subtle:webcrypto.subtle}),/catalog/);
  await assert.rejects(L.download(item,{estimate:async()=>({quota:1,usage:1}),fetcher:async()=>{throw Error("unexpected");},subtle:webcrypto.subtle}),/Insufficient/);
  // Exercise the actual transport using a tiny fixture instead of allocating a real archive in CI.
  const source=fs.readFileSync(path.join(__dirname,"../assets/js/map-library.js"),"utf8");
  const bytes=new Uint8Array([1,2,3]);
  const hash=Buffer.from(await webcrypto.subtle.digest("SHA-256",bytes)).toString("hex");
  const fixture={module:{exports:{}},Response,Blob,File,DOMException};
  vm.runInNewContext(source.replace("58594534","3").replace(L.trusted.noaa.sha256,hash),fixture);
  const api=fixture.module.exports, small={...item,size:3};
  const good=await api.download(small,{fetcher:async()=>new Response(bytes),subtle:webcrypto.subtle});
  assert.equal(good.name,item.file);assert.equal(good.size,3);
  await assert.rejects(api.download(small,{fetcher:async()=>new Response(new Uint8Array([4,5,6])),subtle:webcrypto.subtle}),/checksum mismatch/);
  const c=new AbortController();
  await assert.rejects(api.download(small,{signal:c.signal,fetcher:async()=>new Response(bytes),subtle:webcrypto.subtle,onVerify:()=>c.abort()}),{name:"AbortError"});
});
test("library UI only installs after verified download; cancellation and failure preserve saved maps",async()=>{
  const source=fs.readFileSync(path.join(__dirname,"../assets/js/app.js"),"utf8");
  const start=source.indexOf("let mapLibraryOperation=null;"),end=source.indexOf("function showInfo()",start);
  const elements={};
  const element=id=>elements[id]??=( {value:"noaa",replaceChildren(){},add(){},closest(){return null;}} );
  let saved=0,mode="success",resolve,downloadStarted,matched=false;
  const context={AbortController,mapStore:{},document:{getElementById:element},Option:function(){},formatSize:String,Swal:{close(){}},showLoader(){},
    saveMap:async(file,name,url,report)=>{assert.equal(url,undefined);saved++;report({ok:true,text:"Installed"});},
    GpsMapLibrary:{findInstalled:async()=>new Set(matched?["noaa"]:[]),loadCatalog:async()=>[entry("noaa")],download:async()=>{if(mode==="error")throw Error("network");if(mode==="pending")return new Promise(r=>{resolve=r;downloadStarted();});return {name:"map.pmtiles"};}}};
  vm.runInNewContext(source.slice(start,end)+";bindInfoMapLibrary();",context);
  await element("map-library-load").onclick();
  await element("map-library-download").onclick();assert.equal(saved,1);
  assert.equal(element("map-library-download").disabled,true);
  await element("map-library-load").onclick();
  mode="error";await element("map-library-download").onclick();assert.equal(saved,1);
  mode="pending";
  const started=new Promise(r=>{downloadStarted=r;});
  const p=element("map-library-download").onclick();
  await started;
  assert.equal(typeof resolve,"function");
  element("map-library-cancel").onclick();resolve({name:"map.pmtiles"});await p;assert.equal(saved,1);
  matched=true;await element("map-library-load").onclick();assert.equal(element("map-library-download").disabled,true);
  await element("map-library-download").onclick();assert.equal(saved,1);
  assert.match(source,/willClose: cancelMapLibrary/);
  assert.match(source,/await saveMap\(file,entry.name,undefined,/);
  const html=fs.readFileSync(path.join(__dirname,"../index.html"),"utf8");
  assert.ok(html.indexOf("assets/js/map-library.js")<html.indexOf("assets/js/app.js"));
});

test("installed recognition hashes stored content, not name or size alone",async()=>{
  const good=new Blob(["abc"]),wrong=new Blob(["xyz"]),other=new Blob(["longer"]);
  const hash=await L.sha256(good,undefined,webcrypto.subtle);
  const item={id:"noaa",size:3,sha256:hash};
  const values={a:{name:"NOAA",pmtiles:wrong},b:{name:"Different",pmtiles:good},c:{pmtiles:other}};
  const store={keys:async()=>Object.keys(values),getItem:async k=>values[k]};
  assert.deepEqual([...await L.findInstalled([item],store,undefined,webcrypto.subtle)],["noaa"]);
  delete values.b;
  assert.equal((await L.findInstalled([item],store,undefined,webcrypto.subtle)).size,0);
  const c=new AbortController();c.abort();
  await assert.rejects(L.findInstalled([item],store,c.signal,webcrypto.subtle),{name:"AbortError"});
  await assert.rejects(L.findInstalled([item],{keys:async()=>{throw Error("storage");}},undefined,webcrypto.subtle),/storage/);
});
test("Info style is scoped, locally available and preserves navigation browse controls",()=>{
  const css=fs.readFileSync(path.join(__dirname,"../assets/css/app.css"),"utf8");
  const app=fs.readFileSync(path.join(__dirname,"../assets/js/app.js"),"utf8");
  assert.match(app,/popup: "compact-info-popup suite-ui"/);
  assert.match(css,/--suite-accent: #71d9d5/);
  assert.match(css,/--suite-accent: #126b77/);
  assert.match(css,/prefers-color-scheme: light/);
  assert.match(css,/\.compact-info-popup\.suite-ui \.compact-info-form button/);
  assert.doesNotMatch(css,/\.gpx-picker|\.navigation-picker input\[type="file"\]/);
  assert.doesNotMatch(css,/@import\s+url/);
});

test("all owned dialogs share canonical wrapper and destructive action styling",()=>{
  const app=fs.readFileSync(path.join(__dirname,"../assets/js/app.js"),"utf8");
  const wp=fs.readFileSync(path.join(__dirname,"../assets/js/waypoints-ui.js"),"utf8");
  const start=app.indexOf("function gpsDialog("),end=app.indexOf("const app =");
  let options;
  const ctx={Swal:{fire:value=>{options=value;return value;}}};
  vm.runInNewContext(app.slice(start,end),ctx);
  ctx.gpsDialog({confirmButtonText:"Delete",denyButtonText:"Delete",customClass:{popup:"compact-info-popup suite-ui"},preConfirm:()=>true});
  assert.match(options.customClass.popup,/gps-suite-dialog compact-info-popup suite-ui/);
  assert.match(options.customClass.confirmButton,/gps-dialog-danger/);
  assert.match(options.customClass.denyButton,/gps-dialog-danger/);
  assert.doesNotMatch(options.customClass.cancelButton,/danger/);
  assert.equal(options.buttonsStyling,false);
  assert.equal(options.preConfirm(),true);
  assert.equal((app.match(/Swal\.fire\(/g)||[]).length,1);
  assert.doesNotMatch(wp,/Swal\.fire\(/);
  const css=fs.readFileSync(path.join(__dirname,"../assets/css/app.css"),"utf8");
  assert.doesNotMatch(css,/#map-library-load,\s*[^{}]*#map-library-download\s*\{/);
  assert.match(css,/\.gps-suite-dialog \.gps-dialog-button:not\(:disabled\):hover/);
});
