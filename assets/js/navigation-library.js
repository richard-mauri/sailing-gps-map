// Explicit online navigation only. Credentials live in this page's memory.
(function(root,factory){
  const api=factory();
  if(typeof module==="object" && module.exports) module.exports=api;
  else root.NavigationLibrary=api;
})(globalThis,function(){
  "use strict";
// BEGIN shared track-v2 codec (browser and standalone Worker must match)
function createTrackCodec(){
  const encoding="e7-delta-varint+gzip+base64",scale=10000000,maxPoints=5000,maxTime=8640000000000000,maxWire=2000000,maxDecoded=maxPoints*18;
  const exact=(v,keys)=>!!v&&typeof v==="object"&&!Array.isArray(v)&&Object.keys(v).length===keys.length&&keys.every(k=>Object.hasOwn(v,k));
  const nameOK=n=>typeof n==="string"&&!!n.trim()&&n.length<=60&&!/[\u0000-\u0008\u000b\u000c\u000e-\u001f\ufffe\uffff]|[\ud800-\udbff](?![\udc00-\udfff])|(?<![\ud800-\udbff])[\udc00-\udfff]/u.test(n);
  const notesOK=n=>typeof n==="string"&&n.length<=300&&new TextEncoder().encode(JSON.stringify(n)).byteLength<=386&&!/[\u0000-\u0008\u000b\u000c\u000e-\u001f\ufffe\uffff]|[\ud800-\udbff](?![\udc00-\udfff])|(?<![\ud800-\udbff])[\udc00-\udfff]/u.test(n);
  const valid=r=>exact(r,["name","points"])&&nameOK(r.name)&&Array.isArray(r.points)&&r.points.length>0&&r.points.length<=maxPoints&&r.points.every((p,i)=>Array.isArray(p)&&p.length===3&&Number.isFinite(p[0])&&Math.abs(p[0])<=90&&Number.isFinite(p[1])&&Math.abs(p[1])<=180&&Number.isSafeInteger(p[2])&&p[2]>0&&p[2]<=maxTime&&(!i||p[2]>=r.points[i-1][2]));
  const scaled=n=>Math.round(n*scale)||0;
  const quantize=r=>({name:r.name,points:r.points.map(([lat,lon,t])=>[scaled(lat)/scale,scaled(lon)/scale,t])});
  const same=(a,b)=>a.name.trim().toLowerCase()===b.name.trim().toLowerCase()&&JSON.stringify(a.points)===JSON.stringify(b.points);
  function put(out,n){
    if(!Number.isSafeInteger(n)||n<0)throw Error("Invalid track integer");
    while(n>=128){out.push(n%128+128);n=Math.floor(n/128);}
    out.push(n);
  }
  const zig=n=>n<0?-2*n-1:2*n;
  const unzig=n=>n%2?-(n+1)/2:n/2;
  function binary(r){
    if(!valid(r))throw Error("Invalid saved track");
    let a=0,b=0,t=0;const out=[];
    for(const [lat,lon,time] of r.points){
      const x=scaled(lat),y=scaled(lon);
      put(out,zig(x-a));put(out,zig(y-b));put(out,time-t);
      a=x;b=y;t=time;
    }
    return Uint8Array.from(out);
  }
  function unbinary(bytes,name,count){
    let at=0,a=0,b=0,t=0;
    function get(limit){
      let n=0,factor=1;
      for(let i=0;i<8;i++){
        if(at>=bytes.length)throw Error("Truncated track data");
        const byte=bytes[at++],part=byte%128;
        if(part>Math.floor((limit-n)/factor))throw Error("Track integer overflow");
        n+=part*factor;
        if(byte<128){if(i&&part===0)throw Error("Noncanonical track integer");return n;}
        factor*=128;
      }
      throw Error("Track integer overflow");
    }
    const points=[];
    for(let i=0;i<count;i++){
      a+=unzig(get(3600000000));b+=unzig(get(7200000000));t+=get(maxTime-t);
      if(Math.abs(a)>900000000||Math.abs(b)>1800000000||t<=0)throw Error("Invalid decoded track point");
      points.push([a/scale,b/scale,t]);
    }
    if(at!==bytes.length)throw Error("Trailing track data");
    const r={name,points};if(!valid(r))throw Error("Invalid decoded track");return r;
  }
  function base64(bytes){
    let s="";for(let i=0;i<bytes.length;i+=8192)s+=String.fromCharCode(...bytes.subarray(i,i+8192));return btoa(s);
  }
  function fromBase64(s){
    if(typeof s!=="string"||!s.length||s.length>maxWire||s.length%4||!/^[A-Za-z0-9+/]*={0,2}$/.test(s))throw Error("Invalid track Base64");
    const raw=atob(s),bytes=Uint8Array.from(raw,c=>c.charCodeAt(0));
    if(base64(bytes)!==s)throw Error("Noncanonical track Base64");
    return bytes;
  }
  async function transform(bytes,compress,bound){
    const Stream=compress?globalThis.CompressionStream:globalThis.DecompressionStream;
    if(typeof Stream!=="function")throw Error("Track compression is unavailable in this browser.");
    const reader=new Blob([bytes]).stream().pipeThrough(new Stream("gzip")).getReader();
    const chunks=[];let size=0;
    try{
      while(true){
        const {done,value}=await reader.read();if(done)break;
        size+=value.byteLength;if(size>bound){await reader.cancel().catch(()=>{});throw Error("Decoded track exceeds size limit");}
        chunks.push(value);
      }
    }finally{reader.releaseLock();}
    const out=new Uint8Array(size);let at=0;for(const c of chunks){out.set(c,at);at+=c.byteLength;}return out;
  }
  async function encode(r){
    const bytes=binary(r),data=base64(await transform(bytes,true,maxWire));
    const text=JSON.stringify({format:"track",version:2,track:{name:r.name,pointCount:r.points.length,encoding,data}});
    if(new TextEncoder().encode(text).byteLength>maxWire)throw Error("Track exceeds size limit");
    return text;
  }
  async function decode(text){
    if(typeof text!=="string"||new TextEncoder().encode(text).byteLength>maxWire)throw Error("Invalid or oversized track");
    const d=JSON.parse(text);
    if(!exact(d,["format","version","track"])||d.format!=="track")throw Error("Invalid saved track");
    if(d.version===1){if(!valid(d.track))throw Error("Invalid saved track");return {version:1,record:d.track};}
    const r=d.track;
    if(d.version!==2||!exact(r,["name","pointCount","encoding","data"])||!nameOK(r.name)||r.encoding!==encoding||!Number.isSafeInteger(r.pointCount)||r.pointCount<1||r.pointCount>maxPoints)throw Error("Invalid compressed track");
    const compressed=fromBase64(r.data);
    if(compressed.length<18||compressed[0]!==31||compressed[1]!==139||compressed[2]!==8)throw Error("Invalid track gzip header");
    const bytes=await transform(compressed,false,Math.min(maxDecoded,r.pointCount*18));
    // ISIZE must describe the entire decoded stream, not a trailing member.
    const length=new DataView(compressed.buffer,compressed.byteOffset,compressed.byteLength).getUint32(compressed.length-4,true);
    if(length!==bytes.length)throw Error("Invalid track gzip size or trailing data");
    return {version:2,record:unbinary(bytes,r.name,r.pointCount)};
  }

  // Phase 3a: candidate codec only; existing route and UI still use v1/v2.
  const MAX_EVENTS=2000;
  const MAX_LOCAL_BYTES=262144, MAX_DATE=8640000000000000;
  const kinds=new Set(["recording-start","recording-stop","execution-gap","timing-anomaly","gps-gap","gps-recovery",
    "accuracy-degraded","accuracy-recovery","filter-anomaly","filter-recovery","geolocation-error","wake-lock","visibility","pocket"]);
  const integer=(n,min,max=Number.MAX_SAFE_INTEGER)=>Number.isSafeInteger(n)&&n>=min&&n<=max;
  const date=n=>integer(n,0,MAX_DATE);
  const bytes=o=>new TextEncoder().encode(JSON.stringify(o)).length;
  const optional=(e,k,valid)=>!Object.hasOwn(e,k)||e[k]===null||valid(e[k]);
  function validateLocal(history){
    try{
      if(!history||history.version!==1||!integer(history.omitted,0)||!Array.isArray(history.events)||
         history.events.length>MAX_EVENTS)return null;
      let lastId=0;
      const events=[];
      for(const e of history.events){
        if(!e||!integer(e.id,1)||e.id<=lastId||!date(e.at)||!date(e.lastAt)||e.lastAt<e.at||
           !integer(e.count,1)||!kinds.has(e.kind)||!["info","warning","error"].includes(e.severity)||
           typeof e.message!=="string"||e.message.length>500||
           !optional(e,"durationMs",v=>Number.isFinite(v)&&v>=0&&v<=MAX_DATE)||
           !optional(e,"lastObservationAt",date)||!optional(e,"accuracy",Number.isFinite)||
           !optional(e,"code",Number.isFinite))return null;
        const clean={id:e.id,at:e.at,lastAt:e.lastAt,kind:e.kind,severity:e.severity,message:e.message,count:e.count};
        for(const k of ["durationMs","lastObservationAt","accuracy","code"])if(Object.hasOwn(e,k))clean[k]=e[k];
        events.push(clean);lastId=e.id;
      }
      const clean={version:1,omitted:history.omitted,events};
      return bytes(clean)<=MAX_LOCAL_BYTES?clean:null;
    }catch(_){return null;}
  }
  const diagnosticsEncoding="json+gzip+base64",maxDiagnosticWire=360000;
  async function encodeWithDiagnostics(r,history){
    const clean=validateLocal(history);
    if(!clean)throw Error("Invalid tracking diagnostics");
    const d=JSON.parse(await encode(r));
    const bytes=new TextEncoder().encode(JSON.stringify(clean));
    const data=base64(await transform(bytes,true,Math.floor(maxDiagnosticWire/4)*3));
    if(data.length>maxDiagnosticWire)throw Error("Compressed diagnostics exceed size limit");
    d.version=3;
    d.diagnostics={version:1,encoding:diagnosticsEncoding,eventCount:clean.events.length,data};
    const text=JSON.stringify(d);
    if(new TextEncoder().encode(text).byteLength>maxWire)throw Error("Track exceeds size limit");
    return text;
  }
  async function decodeWithDiagnostics(text,{strict=false}={}){
    if(typeof text!=="string"||new TextEncoder().encode(text).byteLength>maxWire)throw Error("Invalid or oversized track");
    const d=JSON.parse(text);
    if(d?.version!==3)return decode(text);
    if(!exact(d,["format","version","track","diagnostics"])||d.format!=="track")throw Error("Invalid diagnostic track");
    const pointRecord=(await decode(JSON.stringify({format:"track",version:2,track:d.track}))).record;
    try{
      const p=d.diagnostics;
      if(!exact(p,["version","encoding","eventCount","data"])||p.version!==1||p.encoding!==diagnosticsEncoding||
        !Number.isSafeInteger(p.eventCount)||p.eventCount<0||p.eventCount>MAX_EVENTS||
        typeof p.data!=="string"||p.data.length>maxDiagnosticWire)throw Error("Invalid diagnostic envelope");
      const compressed=fromBase64(p.data);
      if(compressed.length<18||compressed[0]!==31||compressed[1]!==139||compressed[2]!==8)throw Error("Invalid diagnostic gzip header");
      const bytes=await transform(compressed,false,MAX_LOCAL_BYTES);
      const length=new DataView(compressed.buffer,compressed.byteOffset,compressed.byteLength).getUint32(compressed.length-4,true);
      if(length!==bytes.length)throw Error("Invalid diagnostic gzip size");
      const raw=new TextDecoder("utf-8",{fatal:true}).decode(bytes);
      const clean=validateLocal(JSON.parse(raw));
      // Require canonical normalized history; reject unrecognized fields.
      if(!clean||clean.events.length!==p.eventCount||JSON.stringify(clean)!==raw)throw Error("Invalid diagnostic history");
      return {version:3,record:{...pointRecord,diagnostics:clean}};
    }catch(_){
      if(strict)throw Error("Invalid tracking diagnostics");
      return {version:3,record:pointRecord,diagnosticsUnavailable:true};
    }
  }
  return {encoding,encode,decode,valid,notesOK,quantize,same,encodeWithDiagnostics,decodeWithDiagnostics};
}
// END shared track-v2 codec
  const trackCodec=createTrackCodec();
  const ORIGIN="https://sailing-map-library.richard-ernest-mauri.workers.dev";
  const TYPES=new Set(["views","waypoints","tracks"]);
  const limit=type=>type==="tracks"?2000000:65536;
  let token="", pending=false, diagnosticWrites=false, trackIdentity=false, trackNotes=false, sessionRevision=0;
  function resetCredential(value){
    token=value;passkeyExpiresAt=0;diagnosticWrites=false;trackIdentity=false;trackNotes=false;sessionRevision++;
  }
  function setToken(value){
    if(typeof value!=="string"||!/^[a-f0-9]{64}$/.test(value.trim())||pending||passkeySession())return false;
    resetCredential(value.trim());
    return true;
  }
  function signOut(){if(pending)return false;resetCredential("");return true;}
  function hasToken(){
    if(passkeySession()&&Date.now()>=passkeyExpiresAt)resetCredential("");
    return !!token;
  }
  const PASSKEY_ORIGIN="https://gps.themauris.org";
  let passkeyExpiresAt=0;
  const passkeySession=()=>token.startsWith("pk_");

  function browserSupportsPasskeys(){
    return globalThis.location?.origin===PASSKEY_ORIGIN && globalThis.navigator?.onLine!==false &&
      !!globalThis.PublicKeyCredential && !!globalThis.navigator?.credentials;
  }

  async function passkeyRequest(action,body,credential=""){
    const response=await fetch(ORIGIN+"/navigation/v1/passkeys/"+action,{
      method:body===undefined?"GET":"POST",mode:"cors",credentials:"omit",cache:"no-store",redirect:"error",
      headers:{...(credential?{Authorization:"Bearer "+credential}:{}),...(body===undefined?{}:{"Content-Type":"application/json"})},
      ...(body===undefined?{}:{body:JSON.stringify(body)})
    });
    const result=await response.json();
    if(!response.ok)throw Error(result.error||"Passkey request failed.");
    return result;
  }

  async function passkeyAvailable(){
    if(!browserSupportsPasskeys())return false;
    try{return (await passkeyRequest("status")).available===true;}
    catch(_){return false;}
  }

  function decodePasskeyBytes(text){
    return Uint8Array.from(atob(text.replaceAll("-","+").replaceAll("_","/")),value=>value.charCodeAt(0));
  }

  function encodePasskeyBytes(buffer){
    const bytes=new Uint8Array(buffer);
    let binary="";
    for(const byte of bytes)binary+=String.fromCharCode(byte);
    return btoa(binary).replaceAll("+","-").replaceAll("/","_").replace(/=+$/,"");
  }

  async function completePasskeyCeremony(registering){
    if(!browserSupportsPasskeys())throw Error("Passkeys are unavailable in this browser.");
    if(pending)throw Error("Another online operation is in progress.");
    if(registering&&(!hasToken()||passkeySession()))throw Error("Set your access token before adding a passkey.");
    if(!registering&&passkeySession())throw Error("Sign out before switching passkeys.");
    pending=true;
    try{
      const action=registering?"register":"sign-in";
      const authorization=registering?token:"";
      const {options}=await passkeyRequest(action+"-options",{},authorization);
      const publicKey={...options,challenge:decodePasskeyBytes(options.challenge)};
      if(registering){
        publicKey.user={...options.user,id:decodePasskeyBytes(options.user.id)};
        publicKey.excludeCredentials=(options.excludeCredentials||[]).map(item=>({...item,id:decodePasskeyBytes(item.id)}));
      }else if(options.allowCredentials){
        publicKey.allowCredentials=options.allowCredentials.map(item=>({...item,id:decodePasskeyBytes(item.id)}));
      }
      let credential;
      try{
        credential=await (registering?navigator.credentials.create({publicKey}):navigator.credentials.get({publicKey}));
      }catch(error){
        if(error?.name==="NotAllowedError"||error?.name==="AbortError")throw Error("Passkey request canceled or unavailable.");
        throw error;
      }
      if(!credential)throw Error("No passkey was selected.");
      const response=credential.response;
      const fields=registering?["clientDataJSON","attestationObject"]:["clientDataJSON","authenticatorData","signature","userHandle"];
      const encoded=Object.fromEntries(fields.filter(key=>response[key]!=null).map(key=>[key,encodePasskeyBytes(response[key])]));
      if(registering&&response.getTransports)encoded.transports=response.getTransports();
      const result=await passkeyRequest(action,{challenge:options.challenge,credential:{
        id:credential.id,rawId:encodePasskeyBytes(credential.rawId),type:credential.type,
        response:encoded,clientExtensionResults:credential.getClientExtensionResults()
      }},authorization);
      if(registering){
        if(result.registered!==true)throw Error("Passkey registration was not confirmed.");
        return;
      }
      if(!/^pk_[a-f0-9]{64}$/.test(result.token)||!Number.isSafeInteger(result.expiresAt)||result.expiresAt<=Date.now())
        throw Error("Passkey sign-in was not confirmed.");
      resetCredential(result.token);
      passkeyExpiresAt=result.expiresAt;
    }finally{pending=false;}
  }

  async function managePasskeys(action,body){
    if(!browserSupportsPasskeys()||!hasToken()||passkeySession()||pending)throw Error("Set your access token to manage passkeys.");
    pending=true;
    try{return await passkeyRequest(action,body,token);}
    finally{pending=false;}
  }

  async function signOutOnline(){
    if(pending)return false;
    if(!passkeySession())return signOut();
    pending=true;
    try{
      await passkeyRequest("sign-out",{},token);
      resetCredential("");
      return true;
    }finally{pending=false;}
  }
  function isPending(){return pending;}
  const UUID=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
  const checksum=/^[0-9a-f]{64}$/;
  function validRecord(r,type){return r && r.type===type && UUID.test(r.id) && typeof r.name==="string" && r.format==="json" && (r.version===1 || (type==="tracks" && (r.version===2 || (r.version===3&&Number.isSafeInteger(r.pointSize)&&r.pointSize>0&&r.pointSize<=limit(type)&&checksum.test(r.pointChecksum))))) && Number.isSafeInteger(r.size) && r.size>0 && r.size<=limit(type) && checksum.test(r.checksum) && (type!=="tracks" || (r.notes===undefined&&r.notesRevision===undefined) || (!!r.notes&&trackCodec.notesOK(r.notes)&&checksum.test(r.notesRevision)));}
  async function request(type,method,path,payload,fetcher,expected,decode){
    if(!TYPES.has(type))throw Error("Unsupported navigation type");
    if(!hasToken())throw Error("Sign in with a passkey or access token in Settings first");
    if(pending)throw Error("Another operation is already in progress");
    if(payload!==undefined && (typeof payload!=="string" || new TextEncoder().encode(payload).byteLength>limit(type)))throw Error("Invalid or oversized record");
    pending=true;
    const writing=method!=="GET";
    try{
      let response;
      try{response=await fetcher(ORIGIN+"/navigation/v1/"+type+path+(type==="tracks"?(path.includes("?")?"&":"?")+"diagnostics=1":""),{method,mode:"cors",credentials:"omit",cache:"no-store",redirect:"error",headers:{"Authorization":"Bearer "+token,...(payload!==undefined?{"Content-Type":"application/json"}:{})},...(payload!==undefined?{body:payload}:{})});}
      catch(_){throw Error(writing?"No confirmation received. Save or change may have succeeded; do not retry blindly.":"Could not retrieve saved records.");}
      if(response.status===401){const message=passkeySession()?"Passkey session expired. Sign in again.":"Access token rejected. Enter it again in Settings.";resetCredential("");throw Error(message);}
      if(response.status===409){
        const data=await response.json();
        const messages={diagnostic_client_required:"Update GPS Map before changing a saved track with diagnostic history.",diagnostic_writes_disabled:"Online diagnostic saving is not enabled on the Worker. Your local track is retained.",identical:"This record is already saved.",name_conflict:"A saved record already uses this name.",duplicate_names:"Multiple records use this name. Delete unwanted duplicates before replacing.",record_changed:"The saved record changed. Reload before replacing.",duplicate_id:"A saved waypoint already uses this identity.",legacy_record_format:"A legacy GPX record is blocking saved "+type+". Preserve its contents and have the administrator remove or convert it before browsing or saving again.",unsupported_record_schema:"A saved "+type+" record uses an unsupported format or schema version. Ask the administrator to check the stored record.",invalid_record_metadata:"A saved "+type+" record has invalid storage metadata. Ask the administrator to check it.",invalid_stored_record:"A saved "+type+" record failed integrity or JSON validation. Ask the administrator to check it."};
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
  function exportRecord(type,payload,fetcher=globalThis.fetch,trackId){
    if(trackId!==undefined&&(type!=="tracks"||!UUID.test(trackId)))throw Error("Invalid track ID");
    const path=trackId?"?trackId="+trackId+(trackNotes?"&notes=1":""):"";
    return request(type,"POST",path,payload,fetcher,201,r=>recordResponse(r,type));
  }
  function renameTrack(record,name,fetcher=globalThis.fetch){
    if(!validRecord(record,"tracks"))throw Error("Invalid saved track");
    return request("tracks","PUT","/"+record.id+"?rename=1&checksum="+record.checksum,JSON.stringify({name}),fetcher,200,r=>recordResponse(r,"tracks"));
  }
  function editTrack(record,changes,fetcher=globalThis.fetch){
    if(!trackNotes){
      if(changes.notes)throw Error("Online notes require an updated Worker.");
      return renameTrack(record,changes.name,fetcher);
    }
    if(!validRecord(record,"tracks")||!trackCodec.notesOK(changes.notes))throw Error("Invalid track details");
    return request("tracks","PUT","/"+record.id+"?rename=1&checksum="+record.checksum+notesQuery(record),
      JSON.stringify(changes),fetcher,200,r=>recordResponse(r,"tracks"));
  }
  const notesQuery=record=>"&notes=1&notesRevision="+(record.notesRevision||"none");
  function listRecords(type,fetcher=globalThis.fetch){return request(type,"GET",type==="tracks"?"?notes=1":"",undefined,fetcher,200,async r=>{
    const data=await r.json();
    if(type==="tracks"){diagnosticWrites=data.trackDiagnostics===true;trackIdentity=data.trackIdentity===true;trackNotes=data.trackNotes===true;}
    if(!Array.isArray(data.records)||data.records.length>2000||!data.records.every(x=>validRecord(x,type)&&typeof x.createdAt==="string"))throw Error("Invalid saved list");
    return data.records;
  });}
  async function getRecord(type,record,fetcher=globalThis.fetch){
    if(!validRecord(record,type))throw Error("Invalid saved record");
    return request(type,"GET","/"+record.id+(type==="tracks"&&trackNotes?"?"+notesQuery(record).slice(1):""),undefined,fetcher,200,async r=>{
      if((r.headers.get("Content-Type")||"").split(";")[0].trim().toLowerCase()!=="application/json")throw Error("Unsupported saved record format");
      const bytes=await r.arrayBuffer();
      if(bytes.byteLength>limit(type))throw Error("Saved record too large");
      if(bytes.byteLength!==record.size)throw Error("Saved record changed. Reload the list.");
      const hash=Array.from(new Uint8Array(await globalThis.crypto.subtle.digest("SHA-256",bytes)),b=>b.toString(16).padStart(2,"0")).join("");
      if(hash!==record.checksum)throw Error("Saved record changed. Reload the list.");
      const text=new TextDecoder("utf-8",{fatal:true}).decode(bytes);
      if(type==="tracks"&&JSON.parse(text).version!==record.version)throw Error("Saved track version does not match metadata");
      return text;
    });
  }
  async function replaceRecord(type,record,payload,fetcher=globalThis.fetch){
    if(!validRecord(record,type))throw Error("Invalid saved record");
    return request(type,"PUT","/"+record.id+"?checksum="+record.checksum+(type==="tracks"?"&trackId="+record.id+(trackNotes?notesQuery(record):""):""),payload,fetcher,200,r=>recordResponse(r,type));
  }
  async function deleteRecord(type,id,fetcher=globalThis.fetch){
    if(!UUID.test(id))throw Error("Invalid saved record ID");
    return request(type,"DELETE","/"+id,undefined,fetcher,204,()=>true);
  }
  return {trackCodec,ORIGIN,setToken,signOut,signOutOnline,hasToken,passkeySession,passkeyAvailable,signInWithPasskey:()=>completePasskeyCeremony(false),enrollPasskey:()=>completePasskeyCeremony(true),listPasskeys:()=>managePasskeys("credentials",{}),removePasskey:id=>managePasskeys("remove",{id}),isPending,sessionRevision:()=>sessionRevision,trackIdentityAvailable:()=>trackIdentity,trackNotesAvailable:()=>trackNotes,trackDiagnosticsAvailable:()=>diagnosticWrites,exportRecord,listRecords,getRecord,replaceRecord,renameTrack,editTrack,deleteRecord};
});
