// Separate, same-origin Worker. PeMS field mapping checked against six December 20 captures.
import {reconcile} from './closures.mjs';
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

const lcs='https://cwwp2.dot.ca.gov/data/d4/lcs/lcsStatusD04.json';
const interval=300000;
async function read(url,download,limit) {
  const response=await download(url,{redirect:'manual',signal:AbortSignal.timeout(12000)});
  if (response.status!==200) throw Error('Traffic upstream unavailable');
  const text=await response.text();
  if (text.length>limit) throw Error('Oversized traffic response');
  return text;
}

// One object for the corridor across all clients. Coalesce concurrent requests
// and persist unresolved barriers independently of the five-minute refresh.
export class TrafficState {
  constructor(ctx) {
    this.storage=ctx.storage;
  }
  async refresh(download,now) {
    const prior=await this.storage.get('sr4');
    if (prior && now()-prior.fetched<interval && fresh(prior.reported,now()) &&
        (!prior.end || fresh(prior.end,now()))) return prior;
    const [closure,speeds]=await Promise.allSettled([
      read(lcs,download,8000000),read(feed,download,1000000)
    ]);
    if (closure.status!=='fulfilled') throw Error('No closure report');
    const state=reconcile(JSON.parse(closure.value),prior,now());
    const snapshot={...state,fetched:now(),end:null,stations:[],lastEnd:prior?.lastEnd??0};
    // Preserve fresh closure evidence even when the speed feed fails.
    if (speeds.status==='fulfilled' && speeds.value.endsWith('\n')) {
      try {
        const data=normalize(speeds.value,now());
        if (data.end>=snapshot.lastEnd) Object.assign(snapshot,data,{lastEnd:data.end});
      } catch { /* No speeds for an invalid interval. */ }
    }
    await this.storage.put('sr4',snapshot);
    return snapshot;
  }
  async snapshot(download=fetch,now=Date.now) {
    try {
      this.pending??=this.refresh(download,now).finally(()=>{this.pending=null;});
      const {reported,events,end,stations}=await this.pending;
      if (!fresh(reported,now())) throw Error();
      const valid=fresh(end,now());
      const barriers=events.filter(e=>e.state!=='ended' || (valid && end-interval<e.ended))
        .map(e=>({dir:e.dir,start:e.start,stop:e.stop,
          ...(e.state==='closed' ? {state:'closed',since:e.started,from:e.from,to:e.to,
            reason:e.work||'Full closure',place:e.place||''} : {state:'unknown'})}));
      return reply({reported,barriers,end:valid?end:null,stations:valid?stations:[]});
    } catch {
      return reply(null,503);
    }
  }
}

export async function serve(request,env) {
  const url = new URL(request.url);
  if (env.TRAFFIC_ENABLED!=='true' || url.pathname!=='/api/traffic/sr4' || url.search)
    return reply(null,404);
  if (request.method!=='GET') return reply(null,405);
  if (request.headers.has('Origin') && request.headers.get('Origin')!==url.origin)
    return reply(null,403);
  try {
    const ns=env.TRAFFIC_STATE;
    const stub=ns.get(ns.idFromName('sr4'));
    return await stub.fetch('https://traffic.internal/sr4');
  } catch { return reply(null,503); }
}

