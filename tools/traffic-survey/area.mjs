import fs from 'node:fs';
import { createGunzip } from 'node:zlib';
import { classify, archiveRow } from './survey.mjs';
import assert from 'node:assert/strict';
process.chdir(process.argv[2]);
const study = (process.argv.includes('--congestion') || process.argv.includes('--slowdowns') || process.argv.includes('--trafficgo')) ? [] : null;
const firstDay = process.argv.includes('--previous-week') ? 10 : 17;
const byId = new Map();
for (const [, district, block] of fs
  .readFileSync('vds_config.xml', 'utf8')
  .matchAll(/<district id="(3|4|5|10)"[^>]*>([\s\S]*?)<\/district>/g)) {
  for (const [tag] of block.matchAll(/<vds\s[^>]*\/>/g)) {
    let a = Object.fromEntries(
        [...tag.matchAll(/(\w+)="([^"]*)"/g)].map((m) => m.slice(1)),
      ),
      x = +a.longitude,
      y = +a.latitude;
    if (
      a.type !== 'ML' ||
      !(x >= -123.13 && x <= -121.28 && y >= 36.53 && y <= 38.36)
    )
      continue;
    assert(!byId.has(a.id));
    byId.set(a.id, {
      id: a.id,
      route: +a.freeway_id,
      dir: a.freeway_dir,
      district,
      x,
      y,
      values: Array(1152).fill(0),
      speeds: study ? new Array(1152).fill(null) : null,
      full: study ? new Uint8Array(1152) : null,
    });
  }
}
console.log('sites', byId.size);
for (let d of ['4', '5', '10', '3'])
  for (let day = firstDay; day < firstDay + 4; day++) {
    let name =
      'd' +
      d.padStart(2, '0') +
      '_text_station_5min_2026_12_' +
      day +
      '.txt.gz';
    let stamps = new Set(),
      last = '',
      n = 0;
    for await (const chunk of fs
      .createReadStream(name)
      .pipe(createGunzip({ chunkSize: 262144 }))) {
      let lines = (last + chunk.toString()).split('\n');
      last = lines.pop();
      for (const line of lines) {
        let stamp = line.slice(0, 19);
        stamps.add(stamp);
        n++;
        let id = line.slice(20, line.indexOf(',', 20)),
          s = byId.get(id);
        if (!s) continue;
        let row = archiveRow(line.trimEnd()),
          i =
            (day - firstDay) * 288 +
            Number(stamp.slice(11, 13)) * 12 +
            Number(stamp.slice(14, 16)) / 5;
        assert(
          s.district === d &&
            row[2] === d &&
            s.route === +row[3] &&
            s.dir === row[4] &&
            row[5] === 'ML' &&
            !s.values[i] &&
            stamp.startsWith('12/' + day + '/2026 '),
          line,
        );
        let q = classify(row);
        s.values[i] =
          q === 'full' || (q === 'partial' && +row[8] >= 50) ? 2 : 1;
        if (study && s.values[i] === 2) {
          s.speeds[i] = Number(row[11]);
          s.full[i] = Number(q === 'full');
        }
      }
    }
    assert.equal(stamps.size, 288);
    assert.equal(last.trim(), '');
    console.log(d, day, n);
  }

import { snap, spans } from './region.mjs';
const read = (f) => JSON.parse(fs.readFileSync(f)),
  files = (p) =>
    fs
      .readdirSync('.')
      .filter((n) => n.match('^' + p + '[0-9]+.json$'))
      .flatMap((f) => read(f).features);
const raw = files('p'),
  fc = files('c');
assert.equal(new Set(raw.map((f) => f.id)).size, read('p-count.json').count);
assert.equal(new Set(fc.map((f) => f.id)).size, read('c-count.json').count);
const grid = new Map(),
  key = (r, x, y) => [r, x, y].join(':'),
  metric = (p) => [p[0] * 88000, p[1] * 111000];
for (const {
  geometry: g,
  properties: { RouteID, F_System: k },
} of fc) {
  if (!/^SHS_\d{3}\._[PS]$/.test(RouteID)) continue;
  let r = +RouteID.slice(4, 7);
  for (const a of g.type === 'LineString' ? [g.coordinates] : g.coordinates)
    for (let i = 1; i < a.length; i++) {
      let [x, y] = metric(a[i - 1]),
        [u, v] = metric(a[i]);
      for (
        let j = Math.floor(Math.min(x, u) / 100) - 1;
        j <= Math.floor(Math.max(x, u) / 100) + 1;
        j++
      )
        for (
          let h = Math.floor(Math.min(y, v) / 100) - 1;
          h <= Math.floor(Math.max(y, v) / 100) + 1;
          h++
        ) {
          let q = key(r, j, h);
          if (!grid.has(q)) grid.set(q, []);
          grid.get(q).push([x, y, u - x, v - y, k]);
        }
    }
}
function cls(p, r) {
  let [x, y] = metric(p),
    best = 100,
    k = 0;
  for (let [a, b, dx, dy, f] of grid.get(
    key(r, Math.floor(x / 100), Math.floor(y / 100)),
  ) || []) {
    let t = Math.min(
      1,
      Math.max(0, ((x - a) * dx + (y - b) * dy) / (dx * dx + dy * dy || 1)),
    );
    let dist = Math.hypot(x - a - t * dx, y - b - t * dy);
    if (dist < best) {
      best = dist;
      k = f;
    }
  }
  return k;
}
const sites = [...byId.values()],
  N = 1152,
  box = [
    [-123.1, -121.3],
    [36.55, 38.34],
  ],
  mid = (a, b, t) => a.map((x, i) => x + t * (b[i] - x));
function clip(a, b) {
  let l = 0,
    h = 1;
  for (let i = 0; i < 2; i++) {
    if (a[i] === b[i]) {
      if (a[i] < box[i][0] || a[i] > box[i][1]) return;
      continue;
    }
    let ts = box[i].map((x) => (x - a[i]) / (b[i] - a[i]));
    l = Math.max(l, Math.min(...ts));
    h = Math.min(h, Math.max(...ts));
  }
  if (l < h) return [l, h];
}
let results = [],
  lines = [];
for (const [id, features] of Object.entries(
  Object.groupBy(
    raw.filter((x) => !x.properties.RteSuffix),
    (x) => x.properties.Route + x.properties.Direction[0],
  ),
)) {
  let r = +id.slice(0, -1),
    d = id.at(-1),
    parts = [];
  for (let x of features
    .map((x) => ({ pm: x.properties.Odometer, xy: x.geometry.coordinates }))
    .sort((a, b) => a.pm - b.pm)) {
    let a = parts.at(-1)?.a.at(-1);
    if (
      !a ||
      x.pm - a.pm > 0.12 ||
      Math.hypot(87832 * (x.xy[0] - a.xy[0]), 111000 * (x.xy[1] - a.xy[1])) >
        320
    )
      parts.push({ a: [], xy: [] });
    parts.at(-1).a.push(x);
    parts.at(-1).xy.push(x.xy);
  }
  parts = parts.filter((p) => p.a.length > 1);
  let group = sites
    .filter((s) => s.route === r && s.dir === d)
    .map((s) => ({ ...s, m: snap(parts, s) }))
    .filter((s) => s.m !== null)
    .sort((a, b) => a.m - b.m);
  let row = {
    r,
    d,
    n: 0,
    active: 0,
    mi: 0,
    fw: 0,
    ok: 0,
    fok: 0,
    cap: 0,
    fcap: 0,
    best: 0,
    fbest: 0,
    interval: Array(N).fill(0),
    fast: Array(N).fill(0),
  };
  for (let { a } of parts) {
    let links = [];
    for (let i = 1; i < a.length; i++) {
      let p = a[i - 1],
        q = a[i],
        v = clip(p.xy, q.xy);
      if (!v || p.pm === q.pm) continue;
      let [s, t] = v,
        lo = p.pm + (q.pm - p.pm) * s,
        hi = p.pm + (q.pm - p.pm) * t;
      let k = cls(mid(p.xy, q.xy, (s + t) / 2), r);
      links.push({
        lo,
        hi,
        k,
        fast: k === 1 || k === 2,
        p: mid(p.xy, q.xy, s),
        q: mid(p.xy, q.xy, t),
        ok: 0,
        cap: 0,
        best: 0,
      });
    }
    if (!links.length) continue;
    let lo = links[0].lo,
      hi = links.at(-1).hi;
    let ss = group.filter((s) => s.m >= lo && s.m <= hi);
    if (study && ss.length) study.push({ id, lo, hi, ss, links });
    row.n += ss.length;
    row.active += ss.filter((s) => s.values.includes(2)).length;
    let cache = new Map();
    for (let i = -1; i < N; i++) {
      let blocked =
        firstDay === 17 && id === '4W' && i >= 969 && i < 1054 && lo < 24.1 && hi > 22.4;
      let pts = ss.filter((s) => i < 0 || s.values[i] >= 2).map((s) => s.m);
      let key2 = (blocked ? 'b' : 'a') + pts.join(',');
      if (!cache.has(key2))
        cache.set(
          key2,
          spans(
            lo,
            hi,
            pts,
            blocked ? [[Math.max(lo, 22.4), Math.min(hi, 24.1)]] : [],
          ),
        );
      let j = 0;
      for (let [a, b, k] of cache.get(key2)) {
        if (k === 'gap') continue;
        while (j < links.length && links[j].hi <= a) j++;
        for (let h = j; h < links.length && links[h].lo < b; h++) {
          let z = links[h],
            w = Math.max(0, Math.min(b, z.hi) - Math.max(a, z.lo));
          if (i < 0) {
            z.best += w;
            continue;
          }
          z.ok += w / N;
          if (k === 'cap') z.cap += w / N;
          row.interval[i] += w;
          if (z.fast) row.fast[i] += w;
        }
      }
    }
    for (let z of links) {
      const w = z.hi - z.lo;
      row.mi += w;
      row.ok += z.ok;
      row.cap += z.cap;
      row.best += z.best;
      if (z.fast) {
        row.fw += w;
        row.fok += z.ok;
        row.fcap += z.cap;
        row.fbest += z.best;
      }
      lines.push([r, d, z.k, ...z.p, ...z.q, z.ok / w, w]);
    }
  }
  if (row.mi > 0) results.push(row);
}
fs.writeFileSync('area.json', JSON.stringify({ results, lines }));
console.log(
  'stations',
  sites.length,
  'segments',
  lines.length,
  'routes',
  new Set(results.map((x) => x.r)).size,
);
const output = [
  'Route,Direction,Matched sites,Ever qualified,Total mi,Estimated mi,End extensions mi,All coverage %,Freeway and expressway mi,Freeway and expressway estimated mi,Freeway and expressway coverage %,All sites working mi,All sites working freeway and expressway mi',
];
for (const x of results.sort((a, b) => a.r - b.r || a.d.localeCompare(b.d))) {
  assert(
    x.ok <= x.best + 1e-6 && x.best <= x.mi + 1e-6 && x.fok <= x.fw + 1e-6,
  );
  assert(Math.abs(x.ok - x.interval.reduce((s, v) => s + v, 0) / N) < 1e-6);
  output.push(
    [
      x.r,
      x.d,
      x.n,
      x.active,
      ...[
        x.mi,
        x.ok,
        x.cap,
        (100 * x.ok) / x.mi,
        x.fw,
        x.fok,
        x.fw ? (100 * x.fok) / x.fw : null,
        x.best,
        x.fbest,
      ].map((v) => (v === null ? '' : v.toFixed(3))),
    ].join(','),
  );
}
fs.writeFileSync('area.csv', output.join('\n') + '\n');
if (process.argv.includes('--slowdowns')) {
  const { morning, mapSVG, regionalSample } = await import('./slowdown-map.mjs');
  const rows = morning(study);
  const sample = regionalSample(morning(study, true), firstDay);
  fs.writeFileSync('traffic-regional.json', JSON.stringify(sample)+'\n');
  fs.writeFileSync('slowdowns.svg', mapSVG(lines, rows, firstDay));
  console.table(rows.map(({id, sites, slow, isolated}) => ({id, sites, slow, isolated})));
}
if (process.argv.includes('--congestion')) {
  const { evaluate, example } = await import('./congestion.mjs');
  fs.writeFileSync('congestion.csv', evaluate(study, firstDay));
  fs.writeFileSync('congestion.svg', example(study, firstDay));
}
if (process.argv.includes('--trafficgo')) {
  assert.equal(firstDay,17);
  const {catalog}=await import('../../trafficgo/catalog.mjs');
  fs.writeFileSync('catalog.json',JSON.stringify(catalog(study)));
}
