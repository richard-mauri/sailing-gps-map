import geometry from '../assets/js/traffic-roads.json' with {type:'json'};
import {locate} from '../tools/traffic-survey/locate.mjs';

const {roads}=geometry;
const coord = s => /^-?\d+\.\d+$/.test(s) ? Number(s) : NaN;

// Feed epochs are decimal seconds. Reject blanks, fractional times and coercions.
function epoch(value) {
  if (typeof value!=='string' || !/^[1-9]\d*$/.test(value)) return null;
  const ms=Number(value)*1000;
  return Number.isSafeInteger(ms) ? ms : null;
}

function classify(lcs,asOf) {
  const {location:l,closure:c,recordTimestamp:t,index} = lcs;
  const {begin:b,end:e} = l;
  const dir = l.travelFlowDirection==='West' ? 'W' : l.travelFlowDirection==='East' ? 'E' : null;
  const reported=epoch(t.recordEpoch);
  const started=epoch(c.code1097?.code1097Timestamp?.code1097Epoch);
  const base = {index,dir,place:b.beginNearbyPlace,reported,started,from:b.beginLocationName,to:e.endLocationName,work:c.typeOfWork};
  const status = state=>({...base,state});
  const age = asOf-reported;
  if (!reported || !(age>=0 && age<900000)) return status('unknown');
  const flags = ['1097','1098','1022'].map(n=>c['code'+n]?.['isCode'+n]);
  if (!flags.every(v=>v==='true'||v==='false')) return status('unknown');
  if (flags[2]==='true') return status('cancelled');
  if (flags[0]!=='true') return status(flags[1]==='true'?'unknown':'unconfirmed');
  if (!started || started>reported) return status('unknown');
  if (c.facility!=='Mainline' || c.typeOfClosure!=='Full') return status('advisory');
  if (!dir || c.lanesClosed!=='All' || e.endRoute!=='SR-4' ||
      e.endDistrict!=='4' || b.beginRouteSuffix || e.endRouteSuffix) return status('unresolved');
  const ended=epoch(c.code1098.code1098Timestamp?.code1098Epoch);
  if (flags[1]==='true' && (!ended || ended<started || ended>reported)) return status('unknown');
  const start = locate([coord(b.beginLongitude),coord(b.beginLatitude)],roads[dir]);
  const stop = locate([coord(e.endLongitude),coord(e.endLatitude)],roads[dir]);
  if (!(start.error<=75 && stop.error<=75 && start.meters<stop.meters)) return status('unresolved');
  const result = flags[1]==='true' ? {...status('ended'),ended} : status('closed');
  return {...result,start:start.meters,stop:stop.meters,
    endpointErrors:[start.error,stop.error]};
}

export function survey(feed,asOf) {
  if (!Array.isArray(feed.data) || !feed.data.length || !Number.isFinite(asOf))
    throw Error('Missing snapshot or time');
  return feed.data.map(r=>r.lcs).filter(r=>r.location.begin.beginDistrict==='4' &&
    r.location.begin.beginRoute==='SR-4').map(r=>classify(r,asOf));
}

// Comparison of one previously confirmed closure against a subsequent
// snapshot. "unknown" means suppress speeds without asserting a current closure.
// It remains a barrier for interpolation until an explicit end is established.
export function followClosure(previous,rows) {
  if (previous.state!=='closed' || !previous.index || !Number.isSafeInteger(previous.reported) ||
      !Number.isSafeInteger(previous.started) || previous.started>previous.reported)
    throw Error('Expected a previously confirmed closure');
  const matches = rows.filter(row=>row.index===previous.index);
  const unknown = {state:'unknown',barrier:previous};
  if (matches.length!==1) return unknown;
  const [next] = matches;
  if (next.started!==previous.started || next.dir!==previous.dir || next.from!==previous.from || next.to!==previous.to ||
      !Number.isSafeInteger(next.reported) || next.reported<previous.reported) return unknown;
  if (next.state==='closed') return {state:'closed',barrier:next};
  if (next.state!=='ended' || !Number.isSafeInteger(next.ended) ||
      !(Math.abs(next.start-previous.start)<0.001 && Math.abs(next.stop-previous.stop)<0.001) ||
      next.ended<=previous.reported || next.ended>next.reported) return unknown;
  return {state:'ended',ended:next.ended};
}

// Validate publication time even when no SR-4 records are present. Only retain
// normalized SR-4 events. Do not store raw district snapshots or request data.
export function reconcile(feed,previous,now) {
  const rows=survey(feed,now);
  const reported=epoch(feed.data[0].lcs.recordTimestamp.recordEpoch);
  if (!reported || reported>now || now-reported>=900000 || reported<(previous?.reported??0) ||
      feed.data.some(({lcs})=>epoch(lcs.recordTimestamp.recordEpoch)!==reported ||
        lcs.location.begin.beginDistrict!=='4' || !lcs.location.begin.beginRoute) ||
      new Set(rows.map(r=>r.index)).size!==rows.length ||
      rows.some(r=>!r.index || r.state==='unknown' || r.state==='unresolved'))
    throw Error('Unreliable D4 publication');

  const events=new Map();
  for (const old of previous?.events??[]) {
    if (old.state==='ended') {
      // A speed sample expires 15 min after its end. A five-minute interval
      // starting before clearance can therefore survive for up to 20 min.
      if (now-old.ended<1200000) events.set(old.index,old);
      continue;
    }
    const next=followClosure({...old,state:'closed'},rows);
    if (next.state==='unknown') events.set(old.index,{...old,state:'unknown'});
    else if (next.state==='ended') events.set(old.index,{...old,state:'ended',ended:next.ended});
    else events.set(old.index,next.barrier);
  }
  for (const row of rows) {
    if (events.has(row.index)) {
      if (row.state==='closed' && events.get(row.index).state!=='closed')
        throw Error('Conflicting active closure');
      continue;
    }
    if (row.state==='closed' || (row.state==='ended' && now-row.ended<1200000))
      events.set(row.index,row);
  }
  return {reported,events:[...events.values()]};
}
