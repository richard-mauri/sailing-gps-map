// Explicit online navigation only. Credentials live in this page's memory.
(function(root,factory){
  const api=factory();
  if(typeof module==="object" && module.exports) module.exports=api;
  else root.NavigationLibrary=api;
})(globalThis,function(){
  "use strict";
  const ORIGIN="https://sailing-map-library.richard-ernest-mauri.workers.dev";
  const TYPES=new Set(["views"]);
  let token="", pending=false;
  function setToken(value){
    if(typeof value!=="string" || !/^[a-f0-9]{64}$/.test(value.trim())) return false;
    if(pending) return false;
    token=value.trim(); return true;
  }
  function signOut(){if(pending)return false; token="";return true;}
  function hasToken(){return !!token;}
  function isPending(){return pending;}
  async function exportRecord(type,payload,fetcher=globalThis.fetch){
    if(!TYPES.has(type)) throw Error("Unsupported navigation type");
    if(!token) throw Error("Set an Online Library access token in Settings first");
    if(pending) throw Error("An online export is already in progress");
    if(typeof payload!=="string" || new TextEncoder().encode(payload).byteLength>65536) throw Error("Invalid or oversized export");
    pending=true;
    const credential=token;
    try{
      let response;
      try{
        response=await fetcher(ORIGIN+"/navigation/v1/"+type,{
          method:"POST",mode:"cors",credentials:"omit",cache:"no-store",redirect:"error",
          headers:{"Content-Type":"application/json","Authorization":"Bearer "+credential},body:payload
        });
      }catch(_){throw Error("No confirmation received. Export may have succeeded; do not retry blindly.");}
      if(response.status===401){token="";throw Error("Access token rejected. Enter it again in Settings.");}
      if(response.status!==201){
        if(response.status>=500) throw Error("Server could not confirm export. Check online records before retrying.");
        throw Error("Online export rejected (HTTP "+response.status+").");
      }
      let record;
      try{record=JSON.parse(await response.text());}catch(_){throw Error("Export acknowledged, but record details could not be read. Do not retry blindly.");}
      if(!record || record.type!==type || typeof record.id!=="string" ||
        !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(record.id) ||
        typeof record.name!=="string" || !/^[0-9a-f]{64}$/.test(record.checksum))
        throw Error("Export acknowledged, but record details were invalid. Do not retry blindly.");
      return record;
    }finally{pending=false;}
  }
  return {ORIGIN,setToken,signOut,hasToken,isPending,exportRecord};
});
