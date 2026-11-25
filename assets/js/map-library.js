/* Explicit online downloads; no network activity on application startup. */
(function(root,factory){
  const api=factory();
  if(typeof module==="object" && module.exports) module.exports=api;
  else root.GpsMapLibrary=api;
})(globalThis,function(){
  "use strict";
  const ORIGIN="https://sailing-map-library.richard-ernest-mauri.workers.dev";
  // Independent, trusted digests from the published maps-001 GitHub release.
  // New/updated archives require a reviewed manifest update; never trust a
  // digest supplied only by the same download server.
  const trusted=Object.freeze({
    noaa:Object.freeze({file:"sailinggo-noaa-z14-z15.pmtiles",size:58594534,sha256:"93e708661a16664ec6381375b0b61fd6f4e25c212c44ed1173678447c5bba4a4"}),
    usgs:Object.freeze({file:"sailinggo-usgs-topo-z14-z15.pmtiles",size:186115818,sha256:"9a429a9ae085d5cb080463ce38cce053aee64f19349d99e6479730c4a9963c22"})
  });
  const checkAbort=signal=>{if(signal?.aborted) throw new DOMException("Cancelled","AbortError");};
  function validateCatalog(value,manifest=trusted){
    if(value?.version!==1 || !Array.isArray(value.maps) || !value.maps.length || value.maps.length>32)
      throw Error("Invalid map catalog");
    const seen=new Set(), result=[];
    for(const entry of value.maps){
      if(!entry || typeof entry.id!=="string" || seen.has(entry.id)) throw Error("Invalid map catalog entry");
      seen.add(entry.id);
      if(!Object.hasOwn(manifest,entry.id)) continue;
      const expected=manifest[entry.id];
      if(entry.file!==expected.file || entry.size!==expected.size || entry.url!==ORIGIN+"/maps/"+entry.id ||
         typeof entry.name!=="string" || !entry.name.trim() || entry.name.length>100)
        throw Error("Map catalog does not match verified release");
      result.push({id:entry.id,name:entry.name,file:expected.file,size:expected.size,sha256:expected.sha256,url:entry.url});
    }
    if(!result.length) throw Error("No verified maps available");
    return result;
  }
  async function readBody(response,limit,signal,onProgress){
    if(!response.ok || response.status!==200 || !response.body) throw Error("Download unavailable (HTTP "+response.status+")");
    const length=response.headers.get("Content-Length");
    if(length!==null && (!/^\d+$/.test(length) || Number(length)>limit)) throw Error("Response exceeds expected size");
    const reader=response.body.getReader(), chunks=[];
    let received=0, done=false;
    const cancel=()=>{reader.cancel().catch(()=>{});};
    signal?.addEventListener("abort",cancel,{once:true});
    try{
      while(true){
        checkAbort(signal);
        const part=await reader.read();
        checkAbort(signal);
        if(part.done){done=true;break;}
        received+=part.value.byteLength;
        if(received>limit) throw Error("Response exceeds expected size");
        chunks.push(part.value);
        onProgress?.(received);
      }
      return new Blob(chunks);
    } finally {
      signal?.removeEventListener("abort",cancel);
      if(!done) await reader.cancel().catch(()=>{});
      reader.releaseLock();
    }
  }
  const options=signal=>({signal,mode:"cors",credentials:"omit",cache:"no-store",redirect:"error"});
  async function loadCatalog(signal,fetcher=globalThis.fetch){
    checkAbort(signal);
    const response=await fetcher(ORIGIN+"/catalog.json",options(signal));
    const body=await readBody(response,32768,signal);
    const value=JSON.parse(await body.text());
    checkAbort(signal);
    return validateCatalog(value);
  }
  async function checkStorage(size,estimate=globalThis.navigator?.storage?.estimate?.bind(globalThis.navigator.storage)){
    if(!estimate) return;
    let storage;
    try{storage=await estimate();}catch(_){return;}
    if(Number.isFinite(storage?.quota) && Number.isFinite(storage?.usage) && storage.quota-storage.usage<size)
      throw Error("Insufficient estimated device storage; existing maps unchanged");
  }
  async function sha256(blob,signal,subtle=globalThis.crypto?.subtle){
    checkAbort(signal);
    if(!subtle) throw Error("Secure checksum verification unavailable");
    const bytes=await blob.arrayBuffer();
    checkAbort(signal);
    const hash=Array.from(new Uint8Array(await subtle.digest("SHA-256",bytes)),b=>b.toString(16).padStart(2,"0")).join("");
    checkAbort(signal);
    return hash;
  }
  // Size is only a prefilter. Hash actual stored bytes, including legacy local
  // imports. Sequential reads avoid holding multiple archive buffers at once.
  async function findInstalled(entries,store,signal,subtle=globalThis.crypto?.subtle){
    const installed=new Set();
    checkAbort(signal);
    const keys=await store.keys();
    for(const key of keys){
      checkAbort(signal);
      const value=await store.getItem(key);
      checkAbort(signal);
      if(!value) continue;
      const blob=value.pmtiles;
      if(!blob || !Number.isSafeInteger(blob.size) || typeof blob.arrayBuffer!=="function")
        throw Error("Loaded map storage unreadable");
      const candidates=entries.filter(item=>item.size===blob.size && !installed.has(item.id));
      if(!candidates.length) continue;
      const hash=await sha256(blob,signal,subtle);
      for(const item of candidates) if(hash===item.sha256) installed.add(item.id);
    }
    return installed;
  }
  async function download(entry,{signal,onProgress,onVerify,fetcher=globalThis.fetch,subtle=globalThis.crypto?.subtle,estimate}={}){
    // Revalidate at the download boundary; never fetch arbitrary catalog URLs.
    const item=validateCatalog({version:1,maps:[entry]})[0];
    checkAbort(signal);
    if(!subtle) throw Error("Secure checksum verification unavailable");
    await checkStorage(item.size,estimate);
    checkAbort(signal);
    const response=await fetcher(item.url,options(signal));
    const blob=await readBody(response,item.size,signal,onProgress);
    if(blob.size!==item.size) throw Error("Incomplete map download");
    onVerify?.();
    const hash=await sha256(blob,signal,subtle);
    checkAbort(signal);
    if(hash!==item.sha256) throw Error("Map checksum mismatch");
    return new File([blob],item.file,{type:"application/octet-stream"});
  }
  return {ORIGIN,trusted,validateCatalog,loadCatalog,checkStorage,download,readBody,sha256,findInstalled};
});
