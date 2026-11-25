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

// Navigation API: export-first; only the views adapter is enabled.
const encoder = new TextEncoder();
const hex = bytes => Array.from(bytes, b => b.toString(16).padStart(2, '0')).join('');
async function digest(bytes) {
  return hex(new Uint8Array(await crypto.subtle.digest('SHA-256', bytes)));
}
const adapters = Object.freeze({
  views: {
    contentType: 'application/json', format: 'json', version: 1, limit: 65536,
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
      return v.name;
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
async function navigation(request, env, url) {
  const headers = new Headers({'Cache-Control':'no-store','X-Content-Type-Options':'nosniff','Vary':'Origin'});
  const reply = (data, status) => Response.json(data, {status, headers});
  const origin = request.headers.get('Origin');
  let origins;
  try {
    // Exact configured HTTPS previews or the owner's local Mac test origin.
    const extra = JSON.parse(env.NAVIGATION_ALLOWED_ORIGINS || '[]');
    if (!Array.isArray(extra) || extra.length > 10 || extra.some(x =>
      typeof x !== 'string' || (x !== 'http://127.0.0.1:8000' &&
      (new URL(x).protocol !== 'https:' || new URL(x).origin !== x)))) throw new Error('Configuration');
    origins = ['https://gps.themauris.org', ...extra];
  } catch { return reply({error:'Export unavailable'},503); }
  if (origin !== null) {
    if (!origins.includes(origin)) return reply({error:'Origin denied'},403);
    headers.set('Access-Control-Allow-Origin',origin);
  }
  const route = /^\/navigation\/v1\/([a-z]+)$/.exec(url.pathname);
  if (!route || !Object.hasOwn(adapters,route[1])) return reply({error:'Not found'},404);
  const type = route[1], adapter = adapters[type];
  if (request.method === 'OPTIONS') {
    headers.set('Vary','Origin, Access-Control-Request-Method, Access-Control-Request-Headers');
    const requested = (request.headers.get('Access-Control-Request-Headers') || '').toLowerCase().split(',').map(s => s.trim()).filter(Boolean);
    if (!origin || request.headers.get('Access-Control-Request-Method') !== 'POST' ||
        requested.some(h => !['authorization','content-type'].includes(h))) return reply({error:'Preflight denied'},403);
    headers.set('Access-Control-Allow-Methods','POST, OPTIONS');
    headers.set('Access-Control-Allow-Headers','Authorization, Content-Type');
    return new Response(null,{status:204,headers});
  }
  if (request.method !== 'POST') {
    headers.set('Allow','POST, OPTIONS');
    return reply({error:'Method not allowed'},405);
  }
  let entries, user;
  try {
    if (!env.NAVIGATION_DATA || typeof env.NAVIGATION_DATA.put !== 'function') throw new Error('Configuration');
    entries = registry(env);
    user = await authenticate(request,entries);
  } catch { return reply({error:'Export unavailable'},503); }
  if (!user) return reply({error:'Unauthorized'},401);
  if ((request.headers.get('Content-Type') || '').split(';')[0].trim().toLowerCase() !== adapter.contentType)
    return reply({error:'Unsupported media type'},415);
  let bytes, name;
  try {
    bytes = await readBounded(request,adapter.limit);
    if (bytes === null) return reply({error:'File too large'},413);
    name = adapter.validate(bytes);
  } catch { return reply({error:'Invalid payload'},400); }
  try {
    const id = crypto.randomUUID();
    const metadata = {id,type,name,format:adapter.format,version:adapter.version,createdAt:new Date().toISOString(),size:bytes.byteLength,checksum:await digest(bytes)};
    if (encoder.encode(JSON.stringify(metadata)).byteLength > 1024) return reply({error:'Metadata too large'},400);
    await env.NAVIGATION_DATA.put('navigation/v1/users/'+user+'/'+type+'/'+id,bytes.buffer,{metadata});
    return reply(metadata,201);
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