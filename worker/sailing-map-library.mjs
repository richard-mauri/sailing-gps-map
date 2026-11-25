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

// Bounded, deliberately narrow XML parser for our native single-record GPX.
// No DTD, external entities, processing instructions or arbitrary extensions.
function parseNativeGpx(bytes,type) {
  let xml=new TextDecoder('utf-8',{fatal:true}).decode(bytes);
  xml=xml.replace(/^\s*<\?xml version="1\.0" encoding="UTF-8"\?>/,'');
  const fail=()=>{throw Error('Invalid GPX');};
  const decode=s=>s.replace(/&(?:amp|lt|gt|quot|apos|#13);|&/g,m=>{
    const entities={'&amp;':'&','&lt;':'<','&gt;':'>','&quot;':'"','&apos;':"'",'&#13;':'\r'};
    if(!Object.hasOwn(entities,m))fail();return entities[m];
  });
  if(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\ufffe\uffff]/u.test(xml))fail();
  const stack=[], roots=[];
  let pos=0,count=0;
  while(pos<xml.length){
    if(xml[pos]!=='<'){
      let end=xml.indexOf('<',pos);if(end<0)end=xml.length;
      const t=decode(xml.slice(pos,end));
      if(stack.length)stack.at(-1).text+=t;else if(t.trim())fail();
      pos=end;continue;
    }
    const end=xml.indexOf('>',pos);if(end<0)fail();
    const tag=xml.slice(pos+1,end);pos=end+1;
    if(tag.startsWith('/')){
      if(!stack.length||stack.pop().name!==tag.slice(1))fail();continue;
    }
    const head=/^([a-zA-Z][\w:-]*)([\s\S]*)$/.exec(tag);if(!head||++count>10020||stack.length>=6)fail();
    const attrs=Object.create(null);let rest=head[2];const self=rest.endsWith('/');if(self)rest=rest.slice(0,-1);
    while(rest.trim()){
      const a=/^\s+([a-zA-Z][\w:-]*)="([^"<]*)"/.exec(rest);
      if(!a||Object.hasOwn(attrs,a[1]))fail();attrs[a[1]]=decode(a[2]);rest=rest.slice(a[0].length);
    }
    const node={name:head[1],attrs,children:[],text:''};
    (stack.length?stack.at(-1).children:roots).push(node);if(!self)stack.push(node);
  }
  if(stack.length||roots.length!==1)fail();
  const root=roots[0], ns='http://www.topografix.com/GPX/1/1';
  const structure=(n,name,attrs,children)=>{
    if(!n||n.name!==name||Object.keys(n.attrs).some(k=>!attrs.includes(k))||n.text.trim()||
      n.children.some(c=>!children.includes(c.name)))fail();
  };
  const leaf=(n,name,max,required=true)=>{
    if(!n||n.name!==name||Object.keys(n.attrs).length||n.children.length||n.text.length>max||(required&&!n.text.trim()))fail();return n.text;
  };
  const coords=n=>{
    const num=s=>typeof s==='string'&&/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?$/.test(s)?Number(s):NaN;
    const lat=num(n.attrs.lat),lon=num(n.attrs.lon);if(!Number.isFinite(lat)||Math.abs(lat)>90||!Number.isFinite(lon)||Math.abs(lon)>180)fail();return [lat,lon];
  };
  const time=n=>{const s=leaf(n,'time',30);const t=Date.parse(s);if(!/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d{1,3})?Z$/.test(s)||!Number.isFinite(t)||new Date(t).toISOString().replace(/\.000Z$/,'Z')!==s.replace(/(?:\.0{1,3})?Z$/,'Z').replace(/\.(\d{1,2})Z$/,(_,n)=>'.'+n.padEnd(3,'0')+'Z'))fail();return t;};
  structure(root,'gpx',['xmlns','xmlns:sgm','version','creator'],[type==='waypoints'?'wpt':'trk']);
  if(root.attrs.xmlns!==ns||root.attrs.version!=='1.1'||root.attrs.creator!=='Sailing GPS Map'||root.children.length!==1)fail();
  const item=root.children[0];
  if(type==='waypoints'){
    if(root.attrs['xmlns:sgm']!=='urn:sailing-gps-map:waypoints:1')fail();
    structure(item,'wpt',['lat','lon'],['time','name','desc','sym','type','extensions']);
    const [t,n,d,s,c,e]=item.children;if(item.children.length!==6)fail();
    structure(e,'extensions',[],['sgm:id']);if(e.children.length!==1)fail();
    const id=leaf(e.children[0],'sgm:id',80);if(!/^[a-zA-Z0-9_-]{1,80}$/.test(id))fail();
    const category=leaf(c,'type',80);if(!['Anchorage','Fishing spot','Hazard','Marina','General waypoint'].includes(category))fail();
    return {name:leaf(n,'name',80),coords:coords(item),time:time(t),notes:leaf(d,'desc',1000,false),symbol:leaf(s,'sym',80),category};
  }
  structure(item,'trk',[],['name','trkseg']);if(item.children.length!==2)fail();
  const name=leaf(item.children[0],'name',60),seg=item.children[1];
  structure(seg,'trkseg',[],['trkpt']);if(!seg.children.length||seg.children.length>5000)fail();
  let previous=0;const points=seg.children.map(p=>{
    structure(p,'trkpt',['lat','lon'],['time']);if(p.children.length!==1)fail();
    const t=time(p.children[0]);if(t<=0||t<previous)fail();previous=t;return [...coords(p),t];
  });
  return {name,points};
}
function sameGpx(a,b,type){
  const x=parseNativeGpx(a,type),y=parseNativeGpx(b,type);
  x.name=normalizedName(x.name);y.name=normalizedName(y.name);
  return JSON.stringify(x)===JSON.stringify(y);
}

const adapters = Object.freeze({
  waypoints:{contentType:'application/gpx+xml',format:'gpx',version:1,limit:65536,validate:bytes=>parseNativeGpx(bytes,'waypoints').name.trim(),same:(a,b)=>sameGpx(a,b,'waypoints')},
  tracks:{contentType:'application/gpx+xml',format:'gpx',version:1,limit:2000000,validate:bytes=>parseNativeGpx(bytes,'tracks').name.trim(),same:(a,b)=>sameGpx(a,b,'tracks')},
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
async function ownedRecords(kv,prefix,type){
  const records=[]; let cursor;
  for(let page=0;page<20;page++){
    const result=await kv.list({prefix,limit:100,...(cursor?{cursor}:{})});
    for(const key of result.keys){
      const m=key.metadata;
      if(!key.name.startsWith(prefix) || !m || !UUID.test(m.id) || key.name!==prefix+m.id ||
         m.type!==type || typeof m.name!=='string' || !m.name.trim() ||
         !/^[0-9a-f]{64}$/.test(m.checksum) || !Number.isSafeInteger(m.size) ||
         typeof m.createdAt!=='string') throw Error('Invalid record metadata');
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
  if(!m || m.id!==id || m.type!==type || m.format!==adapter.format || m.version!==adapter.version ||
     value.byteLength>adapter.limit || value.byteLength!==m.size || await digest(value)!==m.checksum ||
     normalizedName(adapter.validate(value))!==normalizedName(m.name))throw Error('Invalid stored record');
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
    }catch{return reply({error:'Storage read failed'},502);}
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
    const matches=(await ownedRecords(kv,prefix,type)).filter(m=>normalizedName(m.name)===normalizedName(name));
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
    const recordId=id||crypto.randomUUID();
    const metadata = {id:recordId,type,name,format:adapter.format,version:adapter.version,createdAt:new Date().toISOString(),size:bytes.byteLength,checksum:await digest(bytes)};
    if (encoder.encode(JSON.stringify(metadata)).byteLength > 1024) return reply({error:'Metadata too large'},400);
    await kv.put(prefix+recordId,bytes.buffer,{metadata});
    return reply(metadata,request.method==='PUT'?200:201);
  } catch { return reply({error:'Storage write failed'},502); }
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