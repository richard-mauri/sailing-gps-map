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
      validText(w.name, 80, true) && typeof w.category === "string" && ["anchorage","fishing","hazard","marina","general"].includes(w.category) &&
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
  if(m.format!==adapters[type].format || m.version!==adapters[type].version)
    throw new StoredRecordError('unsupported_record_schema');
  if(typeof m.name!=='string' || !m.name.trim() ||
     !/^[0-9a-f]{64}$/.test(m.checksum) || !Number.isSafeInteger(m.size) ||
     typeof m.createdAt!=='string' || m.size<1 || m.size>adapters[type].limit ||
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
async function verifiedRecord(kv,key,adapter,type,id){
  const {value,metadata:m}=await kv.getWithMetadata(key,{type:'arrayBuffer'});
  if(value===null)return null;
  verifyMetadata(m,type,id);
  if(value.byteLength!==m.size || await digest(value)!==m.checksum)
    throw new StoredRecordError('invalid_stored_record');
  try{
    if(normalizedName(adapter.validate(value))!==normalizedName(m.name) ||
       (type==='waypoints' && parseNativeJson(value,type).id!==m.waypointId))
      throw Error('Invalid stored record');
  }catch{throw new StoredRecordError('invalid_stored_record');}
  return {value,m};
}
function sameView(a,b){
  const parse=bytes=>JSON.parse(new TextDecoder().decode(bytes)).views[0];
  const x=parse(a),y=parse(b);
  return normalizedName(x.name)===normalizedName(y.name) && x.lat===y.lat && x.lng===y.lng && x.zoom===y.zoom;
}
async function navigation(request, env, url) {
  const headers = new Headers({'Cache-Control':'no-store','X-Content-Type-Options':'nosniff','Vary':'Origin'});
  const reply = (data, status) => Response.json(data, {status, headers});
  const origin = request.headers.get('Origin');
  let origins;
  try {
    // Explicitly configured preview origins; production origin always allowed.
    const extra = JSON.parse(env.NAVIGATION_ALLOWED_ORIGINS || '[]');
    if (!Array.isArray(extra) || extra.length > 10 || extra.some(x =>
      typeof x !== 'string' || new URL(x).protocol !== 'https:' || new URL(x).origin !== x)) throw new Error('Configuration');
    origins = ['https://gps.themauris.org', ...extra];
  } catch { return reply({error:'Export unavailable'},503); }
  if (origin !== null) {
    if (!origins.includes(origin)) return reply({error:'Origin denied'},403);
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
  const kv=env.NAVIGATION_DATA, prefix='navigation/v1/users/'+user+'/'+type+'/';
  const key=id?prefix+id:null;
  if(request.method==='GET'){
    try{
      if(!id)return reply({records:await ownedRecords(kv,prefix,type)},200);
      const record=await verifiedRecord(kv,key,adapter,type,id);
      if(!record)return reply({error:'Not found'},404);
      headers.set('Content-Type',adapter.contentType);
      return new Response(record.value,{status:200,headers});
    }catch(error){return error instanceof StoredRecordError?reply({error:error.code},409):reply({error:'Storage read failed'},502);}
  }
  if(request.method==='DELETE'){
    try{await kv.delete(key);return new Response(null,{status:204,headers});}
    catch{return reply({error:'Storage delete failed'},502);}
  }
  if ((request.headers.get('Content-Type') || '').split(';')[0].trim().toLowerCase() !== adapter.contentType)
    return reply({error:'Unsupported media type'},415);
  let bytes, name;
  try {
    bytes = await readBounded(request,adapter.limit);
    if (bytes === null) return reply({error:'File too large'},413);
    name = adapter.validate(bytes);
  } catch { return reply({error:'Invalid payload'},400); }
  try {
    const records=await ownedRecords(kv,prefix,type);
    const waypointId=type==='waypoints'?parseNativeJson(bytes,type).id:null;
    const matches=records.filter(m=>normalizedName(m.name)===normalizedName(name));
    if(request.method==='POST' && matches.length){
      const existing=matches.length===1?await verifiedRecord(kv,prefix+matches[0].id,adapter,type,matches[0].id):null;
      return reply({error:matches.length>1?'duplicate_names':existing && adapter.same(existing.value,bytes)?'identical':'name_conflict',records:matches},409);
    }
    if(request.method==='PUT'){
      const previous=await verifiedRecord(kv,key,adapter,type,id);
      if(!previous)return reply({error:'Not found'},404);
      if(normalizedName(previous.m.name)!==normalizedName(name) || matches.some(m=>m.id!==id))
        return reply({error:'duplicate_names',records:matches},409);
      if(url.searchParams.get('checksum')!==previous.m.checksum)return reply({error:'record_changed'},409);
      if(adapter.same(previous.value,bytes))return reply({error:'identical',records:[previous.m]},409);
    }
    if(waypointId && records.some(m=>m.id!==id && m.waypointId===waypointId))
      return reply({error:'duplicate_id'},409);
    const recordId=id||crypto.randomUUID();
    const metadata = {id:recordId,type,name,format:adapter.format,version:adapter.version,createdAt:new Date().toISOString(),size:bytes.byteLength,checksum:await digest(bytes),...(waypointId?{waypointId}:{})};
    if (encoder.encode(JSON.stringify(metadata)).byteLength > 1024) return reply({error:'Metadata too large'},400);
    await kv.put(prefix+recordId,bytes.buffer,{metadata});
    return reply(metadata,request.method==='PUT'?200:201);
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