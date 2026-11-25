// Explicit online navigation only. Credentials live in this page's memory.
(function(root,factory){
  const api=factory();
  if(typeof module==="object" && module.exports) module.exports=api;
  else root.NavigationLibrary=api;
})(globalThis,function(){
  "use strict";
  const ORIGIN="https://sailing-map-library.richard-ernest-mauri.workers.dev";
  const TYPES=new Set(["views","waypoints","tracks"]);
  const limit=type=>type==="tracks"?2000000:65536;
  let token="", pending=false;
  function setToken(value){
    if(typeof value!=="string" || !/^[a-f0-9]{64}$/.test(value.trim())) return false;
    if(pending) return false;
    token=value.trim(); return true;
  }
  function signOut(){if(pending)return false; token="";return true;}
  function hasToken(){return !!token;}
  function isPending(){return pending;}
  const UUID=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
  const checksum=/^[0-9a-f]{64}$/;
  function validRecord(r,type){return r && r.type===type && UUID.test(r.id) && typeof r.name==="string" && checksum.test(r.checksum);}
  async function request(type,method,path,payload,fetcher,expected,decode){
    if(!TYPES.has(type))throw Error("Unsupported navigation type");
    if(!token)throw Error("Set an Online Library access token in Settings first");
    if(pending)throw Error("An online operation is already in progress");
    if(payload!==undefined && (typeof payload!=="string" || new TextEncoder().encode(payload).byteLength>limit(type)))throw Error("Invalid or oversized export");
    pending=true;
    const writing=method!=="GET";
    try{
      let response;
      try{response=await fetcher(ORIGIN+"/navigation/v1/"+type+path,{method,mode:"cors",credentials:"omit",cache:"no-store",redirect:"error",headers:{"Authorization":"Bearer "+token,...(payload!==undefined?{"Content-Type":type==="views"?"application/json":"application/gpx+xml"}:{})},...(payload!==undefined?{body:payload}:{})});}
      catch(_){throw Error(writing?"No confirmation received. Export or change may have succeeded; do not retry blindly.":"Could not reach Online Library.");}
      if(response.status===401){token="";throw Error("Access token rejected. Enter it again in Settings.");}
      if(response.status===409){
        const data=await response.json();
        const messages={identical:"This record is already saved online.",name_conflict:"This name already exists online.",duplicate_names:"Multiple records use this name. Delete unwanted duplicates before replacing.",record_changed:"The online record changed. Reload before replacing."};
        const error=Error(messages[data.error]||"Online record conflict.");
        error.code=data.error;
        error.records=Array.isArray(data.records)?data.records.filter(r=>validRecord(r,type)):[];
        throw error;
      }
      if(response.status!==expected)throw Error(response.status>=500 && writing?"Server could not confirm change. Check online records before retrying.":"Online operation rejected (HTTP "+response.status+").");
      return await decode(response);
    }finally{pending=false;}
  }
  async function recordResponse(response,type){
    let r;
    try{r=JSON.parse(await response.text());}catch(_){throw Error("Change acknowledged, but record details could not be read. Do not retry blindly.");}
    if(!validRecord(r,type))throw Error("Change acknowledged, but record details were invalid. Do not retry blindly.");
    return r;
  }
  function exportRecord(type,payload,fetcher=globalThis.fetch){return request(type,"POST","",payload,fetcher,201,r=>recordResponse(r,type));}
  function listRecords(type,fetcher=globalThis.fetch){return request(type,"GET","",undefined,fetcher,200,async r=>{
    const data=await r.json();
    if(!Array.isArray(data.records)||data.records.length>2000||!data.records.every(x=>validRecord(x,type)&&typeof x.createdAt==="string"))throw Error("Invalid online list");
    return data.records;
  });}
  async function getRecord(type,record,fetcher=globalThis.fetch){
    if(!validRecord(record,type))throw Error("Invalid online record");
    return request(type,"GET","/"+record.id,undefined,fetcher,200,async r=>{
      const bytes=await r.arrayBuffer();
      if(bytes.byteLength>limit(type))throw Error("Online record too large");
      const hash=Array.from(new Uint8Array(await globalThis.crypto.subtle.digest("SHA-256",bytes)),b=>b.toString(16).padStart(2,"0")).join("");
      if(hash!==record.checksum)throw Error("Online record changed. Reload the list.");
      return new TextDecoder("utf-8",{fatal:true}).decode(bytes);
    });
  }
  async function replaceRecord(type,record,payload,fetcher=globalThis.fetch){
    if(!validRecord(record,type))throw Error("Invalid online record");
    return request(type,"PUT","/"+record.id+"?checksum="+record.checksum,payload,fetcher,200,r=>recordResponse(r,type));
  }
  async function deleteRecord(type,id,fetcher=globalThis.fetch){
    if(!UUID.test(id))throw Error("Invalid online record ID");
    return request(type,"DELETE","/"+id,undefined,fetcher,204,()=>true);
  }
  return {ORIGIN,setToken,signOut,hasToken,isPending,exportRecord,listRecords,getRecord,replaceRecord,deleteRecord};
});
