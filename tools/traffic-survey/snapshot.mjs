import {join} from 'node:path';
// Development only. Read small OSM XML exports and an independent PeMS archive.
import {createReadStream,readFileSync,writeFileSync} from 'node:fs';
import {pipeline} from 'node:stream/promises';
import {createGunzip} from 'node:zlib';
import {createInterface} from 'node:readline';
import {archiveRow,classify} from './survey.mjs';

const [file,out,...extracts] = process.argv.slice(2);
const sites = JSON.parse(readFileSync(new URL('pilot.geojson',import.meta.url))).features
  .filter(f=>f.properties.route === '4' && f.properties.district === '4')
  .map(f=>({...f.properties,point:f.geometry.coordinates, speeds:[]}));
const nodes = new Map(), ways = new Map();
for (const path of extracts) {
  const xml = readFileSync(path,'utf8');
  for (const [,id,lat,lon] of xml.matchAll(/<node id="(\d+)"[^>]* lat="([\d.]+)" lon="(-[\d.]+)"/g)) {
    nodes.set(id,[+lon,+lat]);
  }
  for (const [way,id] of xml.matchAll(/<way id="(\d+)"[^>]*>[\s\S]*?<\/way>/g)) {
    if (!way.includes('k="highway" v="motorway"') || !way.includes('k="ref" v="CA 4"')) continue;
    if (!way.includes('k="oneway" v="yes"')) throw Error('Check direction '+id);
    ways.set(id,[...way.matchAll(/<nd ref="(\d+)"/g)].map(m=>m[1]));
  }
}
// Chain by shared endpoint IDs, never by geographic proximity.
const byStart = new Map(), ends = new Set();
for (const refs of ways.values()) {
  if (byStart.has(refs[0]) || ends.has(refs.at(-1))) throw Error('Ambiguous mainline fork');
  byStart.set(refs[0],refs);
  ends.add(refs.at(-1));
}
const roads = {};
for (const first of [...byStart.keys()].filter(id=>!ends.has(id))) {
  const chain = [first];
  while (byStart.has(chain.at(-1))) {
    const id = chain.at(-1);
    chain.push(...byStart.get(id).slice(1));
    byStart.delete(id);
  }
  const points = chain.map(id=>nodes.get(id));
  const dir = points[0][0] < points.at(-1)[0] ? 'E' : 'W';
  if (roads[dir] || points.some(p=>!p)) throw Error('Broken chain '+dir);
  roads[dir] = points;
}
if (byStart.size || !roads.E || !roads.W) throw Error('Incomplete mainlines');

// Local equirectangular metric at 38 N. Return the nearest point on a segment.
function delta(a,b) { return [(b[0]-a[0])*87832,(b[1]-a[1])*111000]; }
function locate(point,road) {
  let best = {error:Infinity}, meters = 0;
  for (let i=1; i<road.length; ++i) {
    const [x,y] = delta(road[i-1],road[i]);
    const [u,v] = delta(road[i-1],point);
    const len = Math.hypot(x,y);
    if (!len) continue;
    const f = Math.max(0,Math.min(1,(u*x+v*y)/(len*len)));
    const error = Math.hypot(u-f*x,v-f*y);
    if (error < best.error) best = {error,meters:meters+f*len,index:i-1+f};
    meters += len;
  }
  return best;
}
const byID = new Map(sites.map(s=>[s.id,s]));
const stamp = '12/19/2026 17:00:00';
await pipeline(createReadStream(file),createGunzip(),async function(input) {
  for await (const line of createInterface({input,crlfDelay:Infinity})) {
    const row = archiveRow(line);
    const site = byID.get(row[1]);
    if (!site) continue;
    if (row[2] !== '4' || row[3] !== '4' || row[4] !== site.dir || row[5] !== 'ML' ||
        !row[0].startsWith(stamp.slice(0,10))) throw Error('Archive mismatch '+site.id);
    const quality = classify(row);
    if (quality === 'full' || quality === 'partial' && +row[8] >= 50) {
      site.speeds.push(+row[11]);
      if (row[0] === stamp) site.reading = [+row[11],+row[8]];
    }
  }
});
const stations = [];
for (const dir of ['E','W']) {
  const road = roads[dir];
  let prev = null;
  for (const site of sites.filter(s=>s.dir===dir).sort((a,b)=>(a.pm-b.pm)*(dir==='E'?1:-1))) {
    const {error,meters,index} = locate(site.point,road);
    console.log(dir,site.id,site.pm,meters.toFixed(),error.toFixed(),site.reading?.join('/') || '-');
    if (error > 75 || index===0 || index===road.length-1) continue;
    if (prev && meters < prev.meters-50) throw Error('Review postmile ordering '+site.id);
    prev = {meters};
    if (site.speeds.length < 144 || !site.reading) continue;
    site.speeds.sort((a,b)=>a-b);
    stations.push({dir,id:site.id,meters:Math.round(meters),speed:site.reading[0],
      observed:site.reading[1],baseline:site.speeds[Math.floor(.85*site.speeds.length)]});
  }
}
if (!stations.length) throw Error('No usable observations');
console.log('OSM ways',ways.size,'mapped readings',stations.length);
writeFileSync(join(out,'traffic-roads.json'),JSON.stringify({
  source:'© OpenStreetMap contributors · ODbL 1.0',roads})+'\n',{flag:'wx'});
writeFileSync(join(out,'traffic-archive.json'),JSON.stringify({
  start:'2026-12-19T17:00:00-08:00',stations})+'\n',{flag:'wx'});
