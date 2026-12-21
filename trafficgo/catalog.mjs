// Transform the same matched alignments as the regional survey. Never ship
// readings, raw rows or GPS positions in the service's station index.
import {baseline} from '../tools/traffic-survey/congestion.mjs';
export function catalog(study) {
  const roads=[];
  for(const {id,ss,links} of study) {
    const sites=ss.map(s=>({id:s.id,district:s.district,m:s.m,base:baseline(s.speeds,-1)}))
      .filter(s=>s.base>0 && s.base<=120);
    if (!sites.length) continue;
    const route=+id.slice(0,-1),dir=id.at(-1);
    roads.push({route,dir,reverse:route===580 ? dir==='E' : 'WS'.includes(dir),sites,
      edges:links.map(({lo,hi,p,q})=>[lo,hi,...p,...q])});
  }
  return {through:'2026-12-20',roads};
}
