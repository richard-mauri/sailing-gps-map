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
  function validRecord(r,type){return r && r.type===type && UUID.test(r.id) && typeof r.name==="string" && r.format==="json" && r.version===1 && Number.isSafeInteger(r.size) && r.size>0 && r.size<=limit(type) && checksum.test(r.checksum);}
  async function request(type,method,path,payload,fetcher,expected,decode){
    if(!TYPES.has(type))throw Error("Unsupported navigation type");
    if(!token)throw Error("Set an access token in Settings first");
    if(pending)throw Error("Another operation is already in progress");
    if(payload!==undefined && (typeof payload!=="string" || new TextEncoder().encode(payload).byteLength>limit(type)))throw Error("Invalid or oversized record");
    pending=true;
    const writing=method!=="GET";
    try{
      let response;
      try{response=await fetcher(ORIGIN+"/navigation/v1/"+type+path,{method,mode:"cors",credentials:"omit",cache:"no-store",redirect:"error",headers:{"Authorization":"Bearer "+token,...(payload!==undefined?{"Content-Type":"application/json"}:{})},...(payload!==undefined?{body:payload}:{})});}
      catch(_){throw Error(writing?"No confirmation received. Save or change may have succeeded; do not retry blindly.":"Could not retrieve saved records.");}
      if(response.status===401){token="";throw Error("Access token rejected. Enter it again in Settings.");}
      if(response.status===409){
        const data=await response.json();
        const messages={identical:"This record is already saved.",name_conflict:"A saved record already uses this name.",duplicate_names:"Multiple records use this name. Delete unwanted duplicates before replacing.",record_changed:"The saved record changed. Reload before replacing.",duplicate_id:"A saved waypoint already uses this identity.",legacy_record_format:"A legacy GPX record is blocking saved "+type+". Preserve its contents and have the administrator remove or convert it before browsing or saving again.",unsupported_record_schema:"A saved "+type+" record uses an unsupported format or schema version. Ask the administrator to check the stored record.",invalid_record_metadata:"A saved "+type+" record has invalid storage metadata. Ask the administrator to check it.",invalid_stored_record:"A saved "+type+" record failed integrity or JSON validation. Ask the administrator to check it."};
        const error=Error(messages[data.error]||"Saved record conflict.");
        error.code=data.error;
        error.records=Array.isArray(data.records)?data.records.filter(r=>validRecord(r,type)):[];
        throw error;
      }
      if(response.status===502&&!writing)throw Error("The saved "+type+" storage service could not complete the read (HTTP 502). Try again later.");
      if(response.status!==expected)throw Error(response.status>=500 && writing?"Server could not confirm change. Check saved records before retrying.":"Operation rejected (HTTP "+response.status+").");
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
    if(!Array.isArray(data.records)||data.records.length>2000||!data.records.every(x=>validRecord(x,type)&&typeof x.createdAt==="string"))throw Error("Invalid saved list");
    return data.records;
  });}
  async function getRecord(type,record,fetcher=globalThis.fetch){
    if(!validRecord(record,type))throw Error("Invalid saved record");
    return request(type,"GET","/"+record.id,undefined,fetcher,200,async r=>{
      if((r.headers.get("Content-Type")||"").split(";")[0].trim().toLowerCase()!=="application/json")throw Error("Unsupported saved record format");
      const bytes=await r.arrayBuffer();
      if(bytes.byteLength>limit(type))throw Error("Saved record too large");
      if(bytes.byteLength!==record.size)throw Error("Saved record changed. Reload the list.");
      const hash=Array.from(new Uint8Array(await globalThis.crypto.subtle.digest("SHA-256",bytes)),b=>b.toString(16).padStart(2,"0")).join("");
      if(hash!==record.checksum)throw Error("Saved record changed. Reload the list.");
      return new TextDecoder("utf-8",{fatal:true}).decode(bytes);
    });
  }
  async function replaceRecord(type,record,payload,fetcher=globalThis.fetch){
    if(!validRecord(record,type))throw Error("Invalid saved record");
    return request(type,"PUT","/"+record.id+"?checksum="+record.checksum,payload,fetcher,200,r=>recordResponse(r,type));
  }
  async function deleteRecord(type,id,fetcher=globalThis.fetch){
    if(!UUID.test(id))throw Error("Invalid saved record ID");
    return request(type,"DELETE","/"+id,undefined,fetcher,204,()=>true);
  }
  return {ORIGIN,setToken,signOut,hasToken,isPending,exportRecord,listRecords,getRecord,replaceRecord,deleteRecord};
});
