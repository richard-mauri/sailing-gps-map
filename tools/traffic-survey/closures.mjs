// Development survey only. A feed snapshot never establishes that a road is open.
import {readFileSync} from 'node:fs';
import {pathToFileURL} from 'node:url';
import {survey,followClosure} from '../../worker/closures.mjs';
export {survey,followClosure};
import traffic from '../traffic-preview/reference.js';

const {roads} = JSON.parse(readFileSync(new URL('../../assets/js/traffic-roads.json',import.meta.url)));
// Use the same directional barriers and cap clipping as the browser.
export function speedRanges(stations,events) {
  if (events.some(e=>['unknown','unresolved'].includes(e.state))) throw Error('Review closure data');
  return traffic.segments(roads,stations,events).filter(p=>!p.closure)
    .map(({dir,start,stop,a,b,label})=>({dir,start,stop,a:a.id,b:b.id,label}));
}

// Compare a saved, normalized baseline with a fresh snapshot from stdin.
// Only the original event can be ended. Other closures remain independent.
export function compareSnapshot(previous,feed,asOf) {
  const rows=survey(feed,asOf);
  const result=followClosure(previous,rows);
  const matches=rows.filter(row=>row.index===previous.index);
  return {index:previous.index,state:result.state,previous:previous.reported,
    reported:matches.length===1?matches[0].reported:null,ended:result.ended??null};
}

if (process.argv[1] && import.meta.url===pathToFileURL(process.argv[1]).href) {
  const feed=JSON.parse(readFileSync(0,'utf8'));
  if (process.argv.length===3 && process.argv[2]==='--compare') {
    const previous=JSON.parse(readFileSync(new URL('closure-reference.json',import.meta.url)));
    const result=compareSnapshot(previous,feed,Date.now());
    console.log(JSON.stringify(result,(key,value)=>
      value && ['previous','reported','ended'].includes(key)?new Date(value).toISOString():value));
    if (result.state==='unknown') process.exitCode=2;
  } else if (process.argv.length===2) {
    const rows=survey(feed,Date.now());
    console.log('D4 SR-4 records',rows.length,'· snapshot only, no clearance inference');
    for (const row of rows) console.log(JSON.stringify(row));
  } else throw Error('Usage: node closures.mjs [--compare] < snapshot.json');
}
