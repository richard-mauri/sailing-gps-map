// Build the small historical fixture from the same stations and validated archive parser.
import {readFileSync, writeFileSync, createReadStream} from 'node:fs';
import {join} from 'node:path';
import {createGunzip} from 'node:zlib';
import {pipeline} from 'node:stream/promises';
import {createInterface} from 'node:readline';
import {archiveRow, classify} from './survey.mjs';

const hours = ['08:00','12:00','17:00'];
const {features} = JSON.parse(readFileSync(new URL('pilot.geojson',import.meta.url)));
const sites = new Map(features.map(({properties:p,geometry:g}) =>
  [p.id,{id:p.id, route:p.route, dir:p.dir, district:p.district, point:g.coordinates, readings:[]}]));
for (const d of ['04','10']) {
  const file = join(process.argv[2],'d'+d+'_text_station_5min_2026_12_17.txt.gz');
  await pipeline(createReadStream(file),createGunzip(),async function(input) {
    for await (const line of createInterface({input, crlfDelay:Infinity})) {
      const slot = hours.indexOf(line.slice(11,16));
      if (slot < 0) continue;
      const row = archiveRow(line);
      const site = sites.get(row[1]);
      if (!site) continue;
      if (row[0] !== '12/17/2026 '+hours[slot]+':00' || site.district !== row[2] ||
          row[2] !== String(+d) || row[3] !== site.route || row[4] !== site.dir ||
          row[5] !== 'ML' || site.readings[slot]) throw Error('Unexpected record '+site.id);
      const quality = classify(row);
      site.readings[slot] = ['full','partial','imputed'].includes(quality) ? [+row[11],+row[8]] : null;
    }
  });
}
for (const site of sites.values()) {
  if (!hours.every((_,i) => i in site.readings)) throw Error('Missing record '+site.id);
}
const data = {date:'Dec 17, 2026', hours, sites:[...sites.values()]};
writeFileSync(process.argv[3], JSON.stringify(data)+'\n',{flag:'wx'});
