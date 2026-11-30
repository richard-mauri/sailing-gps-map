const BASE =
  "https://github.com/richard-mauri/sailing-gps-map/releases/download/maps-001/";

const MAPS = {
  "noaa": {
    name: "NOAA Nautical Chart",
    file: "sailinggo-noaa-z14-z15.pmtiles",
    size: 58594534
  },
  "usgs": {
    name: "USGS Topographic Map",
    file: "sailinggo-usgs-topo-z14-z15.pmtiles",
    size: 186115818
  }
};

// Navigation API: shared authenticated dispatcher and native record adapters.
const encoder = new TextEncoder();
const hex = bytes => Array.from(bytes, b => b.toString(16).padStart(2, '0')).join('');
async function digest(bytes) {
  return hex(new Uint8Array(await crypto.subtle.digest('SHA-256', bytes)));
}

// Native single-record JSON; strict shape and matching browser validation.
  const validText = (s, max, required = false) => typeof s === "string" &&
    s.length <= max && (!required || !!s.trim()) &&
    !/[\u0000-\u0008\u000b\u000c\u000e-\u001f\ufffe\uffff]|[\ud800-\udbff](?![\udc00-\udfff])|(?<![\ud800-\udbff])[\udc00-\udfff]/u.test(s);
  const coordinate = (lat, lon) => Number.isFinite(lat) && Math.abs(lat) <= 90 &&
    Number.isFinite(lon) && Math.abs(lon) <= 180;
  const validId = id => typeof id === "string" && /^[a-zA-Z0-9_-]{1,80}$/.test(id);
  const validTime = time => typeof time === "string" &&
    /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,3})?Z$/.test(time) &&
    Number.isFinite(Date.parse(time)) && new Date(time).toISOString().replace(/\.000Z$/, "Z") ===
      time.replace(/(?:\.0{1,3})?Z$/, "Z").replace(/\.(\d{1,2})Z$/, (_, n) => "." + n.padEnd(3, "0") + "Z");
  function valid(w) {
    return !!w && validId(w.id) && coordinate(w.lat, w.lon) &&
      validText(w.name, 80, true) && typeof w.category === "string" && ["anchorage","fishing","hazard","marina","general","boat_ramp","marine_fuel","pumpout","restaurant","coffee","grocery","fuel","ev_charging","parking","lodging"].includes(w.category) &&
      validText(w.notes, 1000) && validTime(w.created);
  }

function trackPointValid(point) {
  return Array.isArray(point) && point.length === 3 &&
    Number.isFinite(point[0]) && Math.abs(point[0]) <= 90 &&
    Number.isFinite(point[1]) && Math.abs(point[1]) <= 180 &&
    Number.isFinite(point[2]) && point[2] > 0;
}


function validOnlineTrack(record) {
  return !!record && typeof record === "object" && !Array.isArray(record) &&
    Object.keys(record).length === 2 && typeof record.name === "string" &&
    !!record.name.trim() && record.name.length <= 60 &&
    !/[\u0000-\u0008\u000b\u000c\u000e-\u001f\ufffe\uffff]|[\ud800-\udbff](?![\udc00-\udfff])|(?<![\ud800-\udbff])[\udc00-\udfff]/u.test(record.name) &&
    Array.isArray(record.points) && record.points.length > 0 && record.points.length <= 5000 &&
    record.points.every((p,i) => trackPointValid(p) && Number.isSafeInteger(p[2]) &&
      p[2] <= 8640000000000000 && (!i || p[2] >= record.points[i-1][2]));
}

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
const waypointFields=["id","lat","lon","name","category","notes","created"];
function exactKeys(value,keys){
  return !!value && typeof value==="object" && !Array.isArray(value) &&
    Object.keys(value).length===keys.length && keys.every(k=>Object.hasOwn(value,k));
}
function parseNativeJson(bytes,type){
  const data=JSON.parse(new TextDecoder("utf-8",{fatal:true}).decode(bytes));
  const format=type==="waypoints"?"waypoint":"track";
  if(!exactKeys(data,["format","version",format]) || data.format!==format || data.version!==1)
    throw Error("Invalid record envelope");
  const record=data[format];
  if(type==="waypoints"){
    if(!exactKeys(record,waypointFields)||!valid(record))throw Error("Invalid waypoint");
  }else if(!validOnlineTrack(record))throw Error("Invalid track");
  return record;
}
function sameNative(a,b,type){
  const x=parseNativeJson(a,type),y=parseNativeJson(b,type);
  const fields=type==="waypoints"?waypointFields:["name","points"];
  return fields.every(k=>k==="name"?normalizedName(x.name)===normalizedName(y.name):JSON.stringify(x[k])===JSON.stringify(y[k]));
}

const adapters = Object.freeze({
  waypoints:{contentType:'application/json',format:'json',version:1,limit:65536,validate:bytes=>parseNativeJson(bytes,'waypoints').name.trim(),same:(a,b)=>sameNative(a,b,'waypoints')},
  tracks:{contentType:'application/json',format:'json',version:1,limit:2000000,validate:bytes=>parseNativeJson(bytes,'tracks').name.trim(),same:(a,b)=>sameNative(a,b,'tracks')},
  views: {
    contentType: 'application/json', format: 'json', version: 1, limit: 65536, same:sameView,
    validate(bytes) {
      const data = JSON.parse(new TextDecoder('utf-8', {fatal: true, ignoreBOM: false}).decode(bytes));
      if (!data || data.format !== 'sailing-gps-map-saved-views' || data.version !== 1 ||
          !Array.isArray(data.views) || data.views.length !== 1) throw new Error('Invalid view');
      const v = data.views[0];
      if (!v || typeof v.name !== 'string' || !v.name.trim() || v.name.length > 40 ||
          !Number.isFinite(v.lat) || Math.abs(v.lat) > 90 ||
          !Number.isFinite(v.lng) || Math.abs(v.lng) > 180 ||
          !Number.isFinite(v.zoom) || v.zoom < 0 || v.zoom > 22) throw new Error('Invalid view');
      // Reject unknown fields rather than storing unvalidated personal data.
      if (Object.keys(data).some(k => !['format','version','views'].includes(k)) ||
          Object.keys(v).some(k => !['name','lat','lng','zoom'].includes(k))) throw new Error('Invalid fields');
      return v.name.trim();
    }
  }
});
function registry(env) {
  const entries = JSON.parse(env.NAVIGATION_USERS || 'null');
  if (!Array.isArray(entries) || !entries.length || entries.length > 100) throw new Error('Configuration');
  const seen = new Set();
  for (const entry of entries) {
    if (!entry || typeof entry.userId !== 'string' || !/^[a-zA-Z0-9_-]{1,64}$/.test(entry.userId) ||
        typeof entry.sha256 !== 'string' || !/^[a-f0-9]{64}$/.test(entry.sha256) ||
        seen.has(entry.sha256)) throw new Error('Configuration');
    seen.add(entry.sha256);
  }
  return entries;
}
async function authenticate(request, entries) {
  const match = /^Bearer ([a-f0-9]{64})$/.exec(request.headers.get('Authorization') || '');
  if (!match) return null;
  const hash = await digest(encoder.encode(match[1]));
  let user = null;
  for (const entry of entries) {
    // Fixed-length comparison; no early return on matching prefix.
    let difference = 0;
    for (let i = 0; i < 64; i++) difference |= hash.charCodeAt(i) ^ entry.sha256.charCodeAt(i);
    if (difference === 0) user = entry.userId;
  }
  return user;
}
async function readBounded(request, limit) {
  if (!request.body) throw new Error('Missing body');
  const reader = request.body.getReader();
  const chunks = [];
  let size = 0;
  try {
    while (true) {
      const {done, value} = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > limit) {
        await reader.cancel().catch(() => {});
        return null;
      }
      chunks.push(value);
    }
  } finally { reader.releaseLock(); }
  const bytes = new Uint8Array(size);
  let offset = 0;
  for (const chunk of chunks) { bytes.set(chunk, offset); offset += chunk.byteLength; }
  return bytes;
}
const UUID=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const normalizedName=name=>name.trim().toLowerCase();
// Distinguish a known stored-data conflict from an actual KV failure.
class StoredRecordError extends Error {
  constructor(code){super(code);this.code=code;}
}
function verifyMetadata(m,type,id){
  if(!m || !UUID.test(id) || m.id!==id || m.type!==type)
    throw new StoredRecordError('invalid_record_metadata');
  if(type!=='views' && m.format==='gpx')
    throw new StoredRecordError('legacy_record_format');
  if(m.format!==adapters[type].format || !(m.version===1 || (type==='tracks' && (m.version===2 ||
      (m.version===3 && Number.isSafeInteger(m.pointSize) && m.pointSize>0 && m.pointSize<=adapters.tracks.limit && /^[0-9a-f]{64}$/.test(m.pointChecksum))))))
    throw new StoredRecordError('unsupported_record_schema');
  if(typeof m.name!=='string' || !m.name.trim() ||
     !/^[0-9a-f]{64}$/.test(m.checksum) || !Number.isSafeInteger(m.size) ||
     typeof m.createdAt!=='string' || m.size<1 || m.size>adapters[type].limit ||
     (type==='tracks'&&(m.notes!==undefined||m.notesRevision!==undefined)&&
       (!m.notes||!trackCodec.notesOK(m.notes)||!(/^[0-9a-f]{64}$/).test(m.notesRevision))) ||
     (type==='waypoints' && !validId(m.waypointId)))
    throw new StoredRecordError('invalid_record_metadata');
}
async function ownedRecords(kv,prefix,type){
  const records=[]; let cursor;
  for(let page=0;page<20;page++){
    const result=await kv.list({prefix,limit:100,...(cursor?{cursor}:{})});
    for(const key of result.keys){
      if(!key.name.startsWith(prefix))throw new StoredRecordError('invalid_record_metadata');
      const m=key.metadata;
      verifyMetadata(m,type,key.name.slice(prefix.length));
      records.push(m);
    }
    if(result.list_complete)return records;
    if(!result.cursor || result.cursor===cursor)throw Error('Invalid cursor');
    cursor=result.cursor;
  }
  throw Error('Collection exceeds supported size');
}
function pointProjection(text){
  const d=JSON.parse(text);
  return encoder.encode(JSON.stringify({format:"track",version:2,track:d.track}));
}
function publicMetadata(m,extended,withNotes=false){
  if(!withNotes&&m.type==='tracks'){
    const {notes,notesRevision,...legacy}=m;
    m=legacy;
  }
  if(m.version!==3||extended)return m;
  const {pointSize,pointChecksum,...legacy}=m;
  return {...legacy,version:2,size:pointSize,checksum:pointChecksum};
}
async function verifiedRecord(kv,key,adapter,type,id){
  const {value,metadata:m}=await kv.getWithMetadata(key,{type:'arrayBuffer'});
  if(value===null)return null;
  verifyMetadata(m,type,id);
  if(value.byteLength!==m.size || await digest(value)!==m.checksum)
    throw new StoredRecordError('invalid_stored_record');
  let track=null,projection=null;
  try{
    if(type==='tracks'){
      if(m.notes&&await digest(encoder.encode(m.notes))!==m.notesRevision)throw Error('Invalid track notes');
      const text=new TextDecoder("utf-8",{fatal:true}).decode(value);
      track=await trackCodec.decodeWithDiagnostics(text);
      if(track.version===3){
        projection=pointProjection(text);
        if(projection.byteLength!==m.pointSize||await digest(projection)!==m.pointChecksum)throw Error('Invalid points projection');
      }
      if(track.version!==m.version||normalizedName(track.record.name)!==normalizedName(m.name))throw Error('Invalid stored track');
    }else if(normalizedName(adapter.validate(value))!==normalizedName(m.name) ||
       (type==='waypoints' && parseNativeJson(value,type).id!==m.waypointId))
      throw Error('Invalid stored record');
  }catch{throw new StoredRecordError('invalid_stored_record');}
  return {value,m,track,projection};
}
function sameView(a,b){
  const parse=bytes=>JSON.parse(new TextDecoder().decode(bytes)).views[0];
  const x=parse(a),y=parse(b);
  return normalizedName(x.name)===normalizedName(y.name) && x.lat===y.lat && x.lng===y.lng && x.zoom===y.zoom;
}
// This is a browser origin policy, never a credential or ownership check.
const NAVIGATION_PRODUCTION_ORIGIN = 'https://gps.themauris.org';
const NAVIGATION_CANONICAL_PREVIEW = /^https:\/\/(feature|fix)-issue-[1-9][0-9]*\.sailing-gps-map\.pages\.dev$/;
function navigationOriginAllowed(origin, env) {
  if (origin === NAVIGATION_PRODUCTION_ORIGIN) return true;
  // Private records: default disabled until the owner verifies the Pages
  // deployment trust boundary and explicitly enables the project-wide rule.
  return env.NAVIGATION_ENABLE_CANONICAL_PREVIEWS === '1' &&
    origin.length <= 'https://'.length + 63 + '.sailing-gps-map.pages.dev'.length &&
    origin === origin.trim() && NAVIGATION_CANONICAL_PREVIEW.test(origin);
}
async function navigation(request, env, url) {
  const headers = new Headers({'Cache-Control':'no-store','X-Content-Type-Options':'nosniff','Vary':'Origin'});
  const reply = (data, status) => Response.json(data, {status, headers});
  const origin = request.headers.get('Origin');
  if (origin !== null) {
    if (!navigationOriginAllowed(origin, env)) return reply({error:'Origin denied'},403);
    headers.set('Access-Control-Allow-Origin',origin);
  }
  const route = /^\/navigation\/v1\/([a-z]+)(?:\/([^/]+))?$/.exec(url.pathname);
  if (!route || !Object.hasOwn(adapters,route[1])) return reply({error:'Not found'},404);
  const type = route[1], adapter = adapters[type], id=route[2];
  if(id && !UUID.test(id))return reply({error:'Not found'},404);
  const methods=id?['GET','PUT','DELETE']:['GET','POST'];
  if (request.method === 'OPTIONS') {
    headers.set('Vary','Origin, Access-Control-Request-Method, Access-Control-Request-Headers');
    const requested = (request.headers.get('Access-Control-Request-Headers') || '').toLowerCase().split(',').map(s => s.trim()).filter(Boolean);
    if (!origin || !methods.includes(request.headers.get('Access-Control-Request-Method')) ||
        requested.some(h => !['authorization','content-type'].includes(h))) return reply({error:'Preflight denied'},403);
    headers.set('Access-Control-Allow-Methods',methods.join(', ')+', OPTIONS');
    headers.set('Access-Control-Allow-Headers','Authorization, Content-Type');
    return new Response(null,{status:204,headers});
  }
  if (!methods.includes(request.method)) {
    headers.set('Allow',methods.join(', ')+', OPTIONS');
    return reply({error:'Method not allowed'},405);
  }
  let entries, user;
  try {
    if (!env.NAVIGATION_DATA || typeof env.NAVIGATION_DATA.put !== 'function') throw new Error('Configuration');
    entries = registry(env);
    user = await authenticate(request,entries);
  } catch { return reply({error:'Export unavailable'},503); }
  if (!user) return reply({error:'Unauthorized'},401);
  const extended=type==='tracks'&&url.searchParams.getAll('diagnostics').length===1&&url.searchParams.get('diagnostics')==='1';
  const withNotes=extended&&url.searchParams.get('notes')==='1';
  const expectedNotes=url.searchParams.get('notesRevision');
  const notesMatch=m=>expectedNotes===(m.notesRevision||'none');
  const applyNotes=async(metadata,notes)=>{
    if(notes){
      metadata.notes=notes;
      metadata.notesRevision=await digest(encoder.encode(notes));
    }else{
      delete metadata.notes;
      delete metadata.notesRevision;
    }
  };
  const diagnosticsEnabled=env.NAVIGATION_ENABLE_TRACK_DIAGNOSTICS==='1';
  const kv=env.NAVIGATION_DATA, prefix='navigation/v1/users/'+user+'/'+type+'/';
  const key=id?prefix+id:null;
  const trackId=type==='tracks'?url.searchParams.get('trackId'):null;
  const rename=type==='tracks'&&request.method==='PUT'&&url.searchParams.get('rename')==='1';
  if(trackId!==null&&(!UUID.test(trackId)||url.searchParams.getAll('trackId').length!==1||
      !['POST','PUT'].includes(request.method)||(id&&id!==trackId)))
    return reply({error:'Invalid track ID'},400);
  if(request.method==='GET'){
    try{
      if(!id)return reply({records:(await ownedRecords(kv,prefix,type)).map(m=>publicMetadata(m,extended,withNotes)),...(extended?{trackDiagnostics:diagnosticsEnabled,trackIdentity:true,trackNotes:true}:{})},200);
      const record=await verifiedRecord(kv,key,adapter,type,id);
      if(!record)return reply({error:'Not found'},404);
      if(withNotes&&!notesMatch(record.m))return reply({error:'record_changed'},409);
      headers.set('Content-Type',adapter.contentType);
      return new Response(record.m.version===3&&!extended?record.projection:record.value,{status:200,headers});
    }catch(error){return error instanceof StoredRecordError?reply({error:error.code},409):reply({error:'Storage read failed'},502);}
  }
  if(request.method==='DELETE'){
    try{
      if(type==='tracks'&&!extended){
        const {metadata}=await kv.getWithMetadata(key,{type:'arrayBuffer'});
        if(metadata?.version===3)return reply({error:'diagnostic_client_required'},409);
      }
      await kv.delete(key);return new Response(null,{status:204,headers});
    }
    catch{return reply({error:'Storage delete failed'},502);}
  }
  if ((request.headers.get('Content-Type') || '').split(';')[0].trim().toLowerCase() !== adapter.contentType)
    return reply({error:'Unsupported media type'},415);
  let bytes, name, track=null, notes='', previousMetadata=null;
  try {
    bytes = await readBounded(request,adapter.limit);
    if (bytes === null) return reply({error:'File too large'},413);
  } catch { return reply({error:'Invalid payload'},400); }
  if(rename){
    try{
      const previous=await verifiedRecord(kv,key,adapter,type,id);
      if(!previous)return reply({error:'Not found'},404);
      if(!extended||url.searchParams.get('checksum')!==previous.m.checksum||(withNotes&&!notesMatch(previous.m)))
        return reply({error:'record_changed'},409);
      let payload;
      try{payload=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(bytes));}
      catch{return reply({error:'Invalid payload'},400);}
      const previousText=new TextDecoder().decode(previous.value);
      const envelope=JSON.parse(previousText);
      if(!payload||Object.keys(payload).length!==(withNotes?2:1)||!Object.hasOwn(payload,"name")||
         (withNotes&&!trackCodec.notesOK(payload.notes)))return reply({error:"Invalid payload"},400);
      const notes=withNotes?payload.notes:previous.m.notes||'';
      const name=typeof payload?.name==='string'?payload.name.trim():'';
      envelope.track.name=name;
      const text=JSON.stringify(envelope),updated=encoder.encode(text);
      try{await trackCodec.decodeWithDiagnostics(text,{strict:true});}
      catch{return reply({error:'Invalid payload'},400);}
      if(name===previous.m.name&&notes===(previous.m.notes||''))return reply(publicMetadata(previous.m,extended,withNotes),200);
      const metadata={...previous.m,name,size:updated.byteLength,checksum:await digest(updated)};
      await applyNotes(metadata,notes);
      if(metadata.version===3){
        const projection=pointProjection(text);
        metadata.pointSize=projection.byteLength;
        metadata.pointChecksum=await digest(projection);
      }
      if(encoder.encode(JSON.stringify(metadata)).byteLength>1024)return reply({error:'Metadata too large'},400);
      await kv.put(key,updated.buffer,{metadata});
      return reply(publicMetadata(metadata,extended,withNotes),200);
    }catch(error){return error instanceof StoredRecordError?reply({error:error.code},409):reply({error:'Storage write failed'},502);}
  }
  try {
    if(type==='tracks'){
      let text=new TextDecoder('utf-8',{fatal:true}).decode(bytes);
      const envelope=JSON.parse(text);
      if(withNotes){
        if(!trackCodec.notesOK(envelope.notes))return reply({error:'Invalid track notes'},400);
        notes=envelope.notes;
        delete envelope.notes;
        text=JSON.stringify(envelope);
        bytes=encoder.encode(text);
      }
      if(envelope.version===3&&(!extended||!diagnosticsEnabled))return reply({error:'diagnostic_writes_disabled'},409);
      track=await trackCodec.decodeWithDiagnostics(text,{strict:true});name=track.record.name.trim();
    }
    else name = adapter.validate(bytes);
  } catch { return reply({error:'Invalid payload'},400); }
  try {
    const records=await ownedRecords(kv,prefix,type);
    const same=existing=>type==='tracks'?(!existing.track.diagnosticsUnavailable&&trackCodec.same(existing.track.record,track.record)&&
      JSON.stringify(existing.track.record.diagnostics||null)===JSON.stringify(track.record.diagnostics||null)&&
      (!withNotes||(existing.m.notes||'')===notes)):adapter.same(existing.value,bytes);
    const waypointId=type==='waypoints'?parseNativeJson(bytes,type).id:null;
    const matches=records.filter(m=>normalizedName(m.name)===normalizedName(name));
    if(request.method==='POST'&&trackId){
      const existing=await verifiedRecord(kv,prefix+trackId,adapter,type,trackId);
      if(existing)return reply({error:same(existing)?'identical':'record_changed'},409);
    }
    if(request.method==='POST' && !trackId && matches.length){
      const existing=matches.length===1?await verifiedRecord(kv,prefix+matches[0].id,adapter,type,matches[0].id):null;
      if(existing?.m.version===3&&!extended)return reply({error:'diagnostic_client_required',records:matches.map(m=>publicMetadata(m,false))},409);
      return reply({error:matches.length>1?'duplicate_names':existing && same(existing)?'identical':'name_conflict',records:matches.map(m=>publicMetadata(m,extended))},409);
    }
    if(request.method==='PUT'){
      const previous=await verifiedRecord(kv,key,adapter,type,id);
      if(!previous)return reply({error:'Not found'},404);
      if(previous.m.version===3&&!extended)return reply({error:'diagnostic_client_required'},409);
      if(!trackId&&(normalizedName(previous.m.name)!==normalizedName(name) || matches.some(m=>m.id!==id)))
        return reply({error:'duplicate_names',records:matches},409);
      if(url.searchParams.get('checksum')!==previous.m.checksum)return reply({error:'record_changed'},409);
      if(withNotes&&!notesMatch(previous.m))return reply({error:'record_changed'},409);
      previousMetadata=previous.m;
      if(!withNotes)notes=previous.m.notes||'';
      if(same(previous))return reply({error:'identical',records:[publicMetadata(previous.m,extended,withNotes)]},409);
    }
    if(waypointId && records.some(m=>m.id!==id && m.waypointId===waypointId))
      return reply({error:'duplicate_id'},409);
    const recordId=id||trackId||crypto.randomUUID();
    const metadata = {id:recordId,type,name,format:adapter.format,version:track?.version??adapter.version,createdAt:(type==='tracks'?previousMetadata?.createdAt:undefined)??new Date().toISOString(),size:bytes.byteLength,checksum:await digest(bytes),...(waypointId?{waypointId}:{})};
    if(type==='tracks')await applyNotes(metadata,notes);
    if(track?.version===3){
      const projection=pointProjection(new TextDecoder('utf-8',{fatal:true}).decode(bytes));
      metadata.pointSize=projection.byteLength;metadata.pointChecksum=await digest(projection);
    }
    if (encoder.encode(JSON.stringify(metadata)).byteLength > 1024) return reply({error:'Metadata too large'},400);
    await kv.put(prefix+recordId,bytes.buffer,{metadata});
    return reply(publicMetadata(metadata,extended,withNotes),request.method==='PUT'?200:201);
  } catch(error) { return error instanceof StoredRecordError?reply({error:error.code},409):reply({error:'Storage write failed'},502); }
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);

    if (url.pathname === '/navigation' || url.pathname.startsWith('/navigation/')) {
      return navigation(request, env, url);
    }

    // Existing map import functionality
    const headers = {
      "Access-Control-Allow-Origin": "*",
      "Access-Control-Allow-Methods": "GET, HEAD, OPTIONS",
      "Access-Control-Expose-Headers": "Content-Length, Content-Disposition",
      "X-Content-Type-Options": "nosniff"
    };

    if (request.method === "OPTIONS") {
      return new Response(null, { status: 204, headers });
    }

    if (!["GET", "HEAD"].includes(request.method)) {
      return new Response("Method not allowed", {
        status: 405, headers
      });
    }

    if (url.pathname === "/catalog.json") {
      const catalog = Object.entries(MAPS).map(([id, item]) => ({
        id,
        ...item,
        url: `${url.origin}/maps/${id}`
      }));

      return Response.json({
        version: 1,
        maps: catalog
      }, { headers });
    }

    const id = url.pathname.split("/")[2];

    if (url.pathname !== `/maps/${id}` ||
        !Object.hasOwn(MAPS, id)) {
      return new Response("Map not found", {
        status: 404, headers
      });
    }

    const item = MAPS[id];

    try {
      const upstream = await fetch(BASE + item.file, {
        method: request.method,
        redirect: "follow"
      });

      if (upstream.status !== 200) {
        return new Response("Map unavailable", {
          status: 502, headers
        });
      }

      headers["Content-Type"] = "application/octet-stream";
      headers["Content-Disposition"] =
        `attachment; filename="${item.file}"`;

      const length = upstream.headers.get("Content-Length");
      if (length) headers["Content-Length"] = length;

      return new Response(upstream.body, {
        status: 200,
        headers
      });

    } catch {
      return new Response("Map download failed", {
        status: 502, headers
      });
    }
  }
};