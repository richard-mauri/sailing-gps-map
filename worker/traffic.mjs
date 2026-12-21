// Separate, same-origin Worker. PeMS field mapping checked against six December 20 captures.
import {rolling} from './pems-rolling.mjs';
import sites from './sr4-sites.json' with {type:'json'};

const feed = 'https://pems.dot.ca.gov/feeds/D4/Data/5min/5minagg_latest.txt';
const pacific = new Intl.DateTimeFormat('en-US', {
  timeZone:'America/Los_Angeles',year:'numeric',month:'2-digit',day:'2-digit',
  hourCycle:'h23',hour:'2-digit',minute:'2-digit',second:'2-digit'
});

// Match wall time in both possible offsets. Reject skipped and repeated hours.
function intervalEnd(stamp) {
  const local = stamp.replace(/^(..)[/](..)[/](....) /,'$3-$1-$2T');
  const times = ['-07:00','-08:00'].map(zone=>Date.parse(local+zone))
    .filter(t=>Number.isFinite(t) && pacific.format(t).replace(',','')===stamp);
  if (times.length !== 1) throw Error('Invalid or ambiguous timestamp');
  return times[0]+300000;
}

function fresh(end,now) {
  return Number.isSafeInteger(end) && end<=now && now-end<900000;
}

export function normalize(text,now) {
  const {stamp,records} = rolling(text);
  const end = intervalEnd(stamp);
  if (!fresh(end,now)) throw Error('Outside observation window');
  const stations = [];
  for (const site of sites) {
    const row = records.get(site.id);
    if (!row || !row[3] || !row[9] || !row[10]) continue;
    const speed = Number(row[3]), samples = Number(row[9]), observed = Number(row[10]);
    if (Number.isSafeInteger(samples) && samples>0 && speed>=0 && speed<=120 &&
        observed>=50 && observed<=100) stations.push({...site,speed,observed});
  }
  return {end,stations};
}

const reply = (value,status=200)=>Response.json(value,{status,headers:{'Cache-Control':'no-store'}});

export async function serve(request,env,cache,download=fetch,now=Date.now) {
  const url = new URL(request.url);
  if (env.TRAFFIC_ENABLED!=='true' || url.pathname!=='/api/traffic/sr4' || url.search)
    return reply(null,404);
  if (request.method!=='GET') return reply(null,405);
  if (request.headers.has('Origin') && request.headers.get('Origin')!==url.origin)
    return reply(null,403);
  const key = new Request(url.origin+'/api/traffic/sr4');
  try {
    const hit = await cache.match(key);
    if (hit) {
      const data = await hit.json();
      if (fresh(data.end,now())) return reply(data);
    }
    const response = await download(feed,{redirect:'error',signal:AbortSignal.timeout(12000)});
    if (response.status!==200) throw Error();
    const text = await response.text();
    if (text.length>1000000 || !text.endsWith('\n')) throw Error();
    const data = normalize(text,now());
    const ttl = Math.min(300,Math.floor((data.end+900000-now())/1000));
    if (ttl>0) await cache.put(key,Response.json(data,{headers:{'Cache-Control':'public, max-age='+ttl}}));
    return reply(data);
  } catch {
    return reply(null,503);
  }
}

export default {
  fetch(request,env) { return serve(request,env,caches.default); }
};
