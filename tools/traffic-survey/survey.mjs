import { createReadStream, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { createGunzip } from 'node:zlib';
import { createInterface } from 'node:readline';
import { pipeline } from 'node:stream/promises';
import {rolling,timestamp,number,check} from "../../worker/pems-rolling.mjs";
export {rolling};

// Approximate pilot limits in PeMS absolute postmiles, independent of direction.
const bounds = {4:[14.7,31], 24:[0,13.6], 160:[0,6], 680:[29.9,56], 580:[9,31.5], 205:[0,13]};

export function stations(xml, limits = bounds) {
  const selected = new Map();
  // Read only the flat, double-quoted VDS elements in this PeMS export.
  for (const [,district,block] of xml.matchAll(/<district id="(4|10)"[^>]*>([\s\S]*?)<\/district>/g)) {
    for (const [tag] of block.matchAll(/<vds\s[^>]*\/>/g)) {
      const a = Object.fromEntries([...tag.matchAll(/(\w+)="([^"]*)"/g)].map(m => m.slice(1)));
      const route = a.freeway_id, dir = a.freeway_dir, pm = number(a.abs_pm);
      if (a.type !== 'ML' || !Object.hasOwn(limits, route)) continue;
      const [low,high] = limits[route];
      check(Number.isFinite(pm), 'Missing absolute postmile ' + a.id);
      if (pm < low || pm > high) continue;
      const x = number(a.longitude), y = number(a.latitude);
      check(x > -125 && x < -114 && y > 32 && y < 43 && /^[NSEW]$/.test(dir)
        && /^\d+$/.test(a.id) && !selected.has(a.id), 'Invalid station ' + a.id);
      selected.set(a.id, {id:a.id, district, route, dir, pm, x, y, samples:new Map()});
    }
  }
  check(selected.size, 'Missing PeMS mainline metadata');
  return selected;
}

export function classify(row) {
  const samples = number(row[7]), observed = number(row[8]), mph = number(row[11]);
  if (row[11] === '') return 'missing';
  if (!(mph >= 0 && mph <= 120 && observed >= 0 && observed <= 100 &&
        Number.isInteger(samples) && samples >= 0)) return 'invalid';
  if (!observed) return 'imputed';
  if (!samples) return 'invalid';
  return observed === 100 ? 'full' : 'partial';
}


// Daily station % observed is rounded to an integer. Recover the rolling
// precision from independent lane flags and also require the daily % to agree.
export function observedTenths(row) {
  let lanes=0, observed=0;
  for (let i=12; i<52; i+=5) {
    const [samples,flow,occupancy,speed,flag]=row.slice(i,i+5);
    if (samples==='') {
      check(flow==='' && occupancy==='' && speed==='' && flag==='0','Invalid unused lane');
      continue;
    }
    check(/^\d+$/.test(samples) && (flag==='1' || flag==='0'),'Invalid lane samples or flag');
    lanes++;
    if (flag==='1') observed++;
  }
  check(lanes>0 && number(row[8])===Math.round(100*observed/lanes),
    'Inconsistent observed percentage at '+row[0]+' station '+row[1]);
  return Math.round(1000*observed/lanes)/10;
}

// Retain column checksums, not the live records. Compare on an identical
// set of station IDs after the daily archive becomes available.
const candidates = {2:10, 3:11, 4:12, 10:8, 11:9};
export function fingerprints(rows, archive = false) {
  const columns = {};
  const ids = [...rows.keys()].sort();
  for (const [live, daily] of Object.entries(candidates)) {
    const index = (archive ? daily : +live) - 1;
    const values = ids.map(id => {
      const row = rows.get(id);
      if (archive && live==='11') return [id,observedTenths(row)];
      const s = row[index];
      check(s === '' || Number.isFinite(number(s)), 'Non-numeric comparison field');
      return [id, s === '' ? null : Number(s)];
    });
    columns[live] = createHash('sha256').update(JSON.stringify(values)).digest('hex');
  }
  return columns;
}

export function archiveRow(line) {
  const r = line.split(',');
  check(r.length === 52 && timestamp.test(r[0]) && /^\d+$/.test(r[1]), 'Unknown archive format');
  return r;
}

export async function archive(file, district, date, sites, times, snapshots) {
  const gunzip = createGunzip();
  const lines = createInterface({input:gunzip, crlfDelay:Infinity});
  const done = pipeline(createReadStream(file), gunzip);
  // Forward decompression failures even when readline has no next line.
  done.catch(() => lines.close());
  const stamps = new Set();
  try {
    for await (const line of lines) {
      const r = archiveRow(line), [stamp,id,d,route,dir,type] = r;
      check(d === district && stamp.startsWith(date), 'Archive district/date mismatch');
      stamps.add(stamp);
      const site = sites.get(id);
      if (!site) continue;
      check(site.district === d && site.route === route && site.dir === dir && type === 'ML'
        && !site.samples.has(stamp), 'Metadata mismatch or duplicate ' + id);
      site.samples.set(stamp,classify(r));
      const snap = snapshots.get(d + stamp);
      if (snap) snap.daily.set(id,r);
    }
    await done;
  } finally {
    gunzip.destroy();
  }
  check(stamps.size === 288, 'Expected a complete non-DST day ' + file);
  for (const stamp of stamps) times.add(stamp);
}

export function gap(points) {
  const sorted = points.map(p => p.pm).sort((a,b) => a-b);
  if (sorted.length < 2) return null;
  return Math.max(...sorted.slice(1).map((p,i) => p-sorted[i]));
}

function summarize(group, times) {
  const counts = {full:0, partial:0, imputed:0, missing:0, invalid:0};
  const usable = [], gaps = [];
  for (const t of times) {
    const good = group.filter(s => {
      const state = s.samples.get(t) ?? 'missing';
      counts[state]++;
      return state === 'full';
    });
    usable.push(good.length);
    const span = gap(good);
    if (span !== null) gaps.push(span);
  }
  const pct = n => (100*n/(group.length*times.length)).toFixed(1);
  return [Math.min(...usable), Math.max(...usable), ...Object.values(counts).map(pct),
    gaps.length ? Math.max(...gaps).toFixed(2) : '-'].join(' ');
}

export async function survey(folder, output) {
  const sites = stations(readFileSync(join(folder,'vds_config.xml'),'utf8'));
  const times = new Set(), snapshots = new Map(), days = new Map();
  const reference = join(folder,'reference.json');
  if (readdirSync(folder).includes('reference.json')) {
    for (const entry of JSON.parse(readFileSync(reference,'utf8'))) {
      snapshots.set(entry.d+entry.stamp,{...entry,daily:new Map()});
    }
  }
  const files = readdirSync(folder).sort();
  for (const name of files) {
    const match = /^D(4|10)_5minagg_(\d{14})\.txt$/.exec(name);
    if (!match) continue;
    const file = join(folder,name);
    const {stamp,records} = rolling(readFileSync(file,'utf8'));
    const [mm,dd,yyyy,h,m,s] = stamp.split(/[ /:]/);
    check(yyyy+mm+dd+h+m+s === match[2], 'Snapshot filename mismatch');
    const end = Date.parse(yyyy+'-'+mm+'-'+dd+'T'+h+':'+m+':00Z') + 300000;
    const modified = statSync(file).mtimeMs;
    const local = new Intl.DateTimeFormat('sv-SE',{timeZone:'America/Los_Angeles',
      dateStyle:'short',timeStyle:'medium'}).format(modified);
    const lag = (Date.parse(local.replace(' ','T')+'Z')-end)/1000;
    const d = match[1];
    const pilot = new Map([...records].filter(([id]) => sites.get(id)?.district === d));
    check(pilot.size && Number.isFinite(lag), 'Invalid district or timestamp');
    snapshots.set(d+stamp,{stamp,d,lag,rows:records.size,columns:fingerprints(pilot),records,daily:new Map()});
  }
  for (const name of files) {
    const match = /^d(04|10)_text_station_5min_(\d{4})_(\d\d)_(\d\d)\.txt\.gz$/.exec(name);
    if (!match) continue;
    const [,district,y,m,d] = match, date = m+'/'+d+'/'+y;
    days.set(date,(days.get(date) || 0)+1);
    await archive(join(folder,name),String(+district),date,sites,times,snapshots);
  }
  check(days.size && [...days.values()].every(n => n === 2), 'Need matching D4 and D10 archive days');
  const windows = [[7,9],[12,14],[16,18]];
  console.log('Dates',...days.keys());
  const references = [];
  for (const {stamp,d,lag,rows,columns,daily} of snapshots.values()) {
    const actual = daily.size ? fingerprints(daily,true) : null;
    const matches = actual ? Object.keys(candidates).filter(k => columns[k] === actual[k]) : [];
    console.log('D'+d,stamp,'rows',rows,'lag(s)',lag,
      actual ? 'matching rolling columns: '+(matches.join(',') || 'none') : 'archive pending');
    references.push({stamp,d,lag,rows,columns});
  }
  if (references.length) writeFileSync(output+'.json',JSON.stringify(references,null,2)+'\n',{flag:'wx'});
  console.log('Route stations gap | each window: min max full% partial% imputed% missing% invalid% worstGap | rolling present/expected');
  const features = [];
  for (const route of Object.keys(bounds)) {
    for (const dir of ['160','680'].includes(route) ? 'NS' : 'EW') {
      const group = [...sites.values()].filter(p => p.route === route && p.dir === dir);
      if (!group.length) { console.log(route+dir,'no stations'); continue; }
      let present = 0, expected = 0;
      for (const {samples,x,y,...p} of group) {
        for (const snap of snapshots.values()) {
          if (!snap.records || snap.d !== p.district) continue;
          expected++;
          if (snap.records.has(p.id)) present++;
        }
        const full = [...samples.values()].filter(v => v === 'full').length;
        features.push({type:'Feature',geometry:{type:'Point',coordinates:[x,y]},
          properties:{...p,'marker-color':full === times.size ? '#057768' : full ? '#ce7800' : '#788491',fullPercent:+(100*full/times.size).toFixed(1)}});
      }
      console.log(route+dir,group.length,gap(group)?.toFixed(2) ?? '-',
        ...windows.map(([a,b]) => summarize(group,[...times].filter(t => {
          const hour = +t.slice(11,13);
          return hour >= a && hour < b;
        }))),expected ? present+'/'+expected : '-');
    }
  }
  writeFileSync(output,JSON.stringify({type:'FeatureCollection',features})+'\n',{flag:'wx'});
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  await survey(process.argv[2],process.argv[3]);
}
