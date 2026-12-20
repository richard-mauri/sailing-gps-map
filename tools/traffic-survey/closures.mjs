// Development survey only. A feed snapshot never establishes that a road is open.
import {readFileSync} from 'node:fs';
import {pathToFileURL} from 'node:url';
import {locate} from './locate.mjs';
import traffic from '../../assets/js/traffic.js';

const {roads} = JSON.parse(readFileSync(new URL('../../assets/js/traffic-roads.json',import.meta.url)));
const coord = s => /^-?\d+\.\d+$/.test(s) ? Number(s) : NaN;

function classify(lcs,asOf) {
  const {location:l,closure:c,recordTimestamp:t,index} = lcs;
  const {begin:b,end:e} = l;
  const dir = l.travelFlowDirection==='West' ? 'W' : l.travelFlowDirection==='East' ? 'E' : null;
  const base = {index,dir,reported:Number(t.recordEpoch)*1000,from:b.beginLocationName,to:e.endLocationName,work:c.typeOfWork};
  const status = state=>({...base,state});
  const age = asOf-Number(t.recordEpoch)*1000;
  if (!(age>=0 && age<900000)) return status('unknown');
  const flags = ['1097','1098','1022'].map(n=>c['code'+n]?.['isCode'+n]);
  if (!flags.every(v=>v==='true'||v==='false')) return status('unknown');
  if (flags[2]==='true') return status('cancelled');
  if (flags[1]==='true') {
    const ended = Number(c.code1098.code1098Timestamp?.code1098Epoch)*1000;
    return {...status('ended'),ended:Number.isSafeInteger(ended) && ended>0 ? ended : null};
  }
  if (flags[0]!=='true') return status('unconfirmed');
  if (c.facility!=='Mainline' || c.typeOfClosure!=='Full') return status('advisory');
  if (!dir || c.lanesClosed!=='All' || e.endRoute!=='SR-4' ||
      e.endDistrict!=='4' || b.beginRouteSuffix || e.endRouteSuffix) return status('unresolved');
  const start = locate([coord(b.beginLongitude),coord(b.beginLatitude)],roads[dir]);
  const stop = locate([coord(e.endLongitude),coord(e.endLatitude)],roads[dir]);
  if (!(start.error<=75 && stop.error<=75 && start.meters<stop.meters)) return status('unresolved');
  return {...status('closed'),start:start.meters,stop:stop.meters,
    endpointErrors:[start.error,stop.error]};
}

export function survey(feed,asOf) {
  if (!Array.isArray(feed.data) || !feed.data.length || !Number.isFinite(asOf))
    throw Error('Missing snapshot or time');
  return feed.data.map(r=>r.lcs).filter(r=>r.location.begin.beginDistrict==='4' &&
    r.location.begin.beginRoute==='SR-4').map(r=>classify(r,asOf));
}

// Offline comparison of one previously confirmed closure against a subsequent
// snapshot. "unknown" means suppress speeds without asserting a current closure.
// It remains a barrier for interpolation until an explicit end is established.
export function followClosure(previous,rows) {
  if (previous.state!=='closed' || !previous.index || !Number.isSafeInteger(previous.reported))
    throw Error('Expected a previously confirmed closure');
  const matches = rows.filter(row=>row.index===previous.index);
  const unknown = {state:'unknown',barrier:previous};
  if (matches.length!==1) return unknown;
  const [next] = matches;
  if (next.dir!==previous.dir || next.from!==previous.from || next.to!==previous.to ||
      !Number.isSafeInteger(next.reported) || next.reported<previous.reported) return unknown;
  if (next.state==='closed') return {state:'closed',barrier:next};
  if (next.state!=='ended' || !Number.isSafeInteger(next.ended) ||
      next.ended<=previous.reported || next.ended>next.reported) return unknown;
  return {state:'ended',ended:next.ended};
}

// Use the same directional barriers and cap clipping as the browser.
export function speedRanges(stations,events) {
  if (events.some(e=>['unknown','unresolved'].includes(e.state))) throw Error('Review closure data');
  return traffic.segments(roads,stations,events).filter(p=>!p.closure)
    .map(({dir,start,stop,a,b,label})=>({dir,start,stop,a:a.id,b:b.id,label}));
}

if (process.argv[1] && import.meta.url===pathToFileURL(process.argv[1]).href) {
  const rows = survey(JSON.parse(readFileSync(0,'utf8')),Date.now());
  console.log('D4 SR-4 records',rows.length,'· snapshot only, no clearance inference');
  for (const row of rows) console.log(JSON.stringify(row));
}
