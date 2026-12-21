// Verify the captured rolling records without relying on today's changing
// station inventory, rolling directory or a new capture from another date.
import {execFile} from 'node:child_process';
import {mkdtempSync,readFileSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {pathToFileURL} from 'node:url';
import {promisify} from 'node:util';
import {archive,fingerprints} from './survey.mjs';

const run = promisify(execFile);
const read = name => JSON.parse(readFileSync(new URL(name,import.meta.url)));
const columns = Object.keys(fingerprints(new Map()));
const date = '12/20/2026';
const times = ['06:20:00','06:30:00','06:40:00'];

async function download(district,folder) {
  const code = 'd'+district.padStart(2,'0');
  const name = code+'_text_station_5min_2026_12_20.txt.gz';
  const file = join(folder,name);
  const url = 'https://pems.dot.ca.gov/feeds/clhouse/'+code+'/2026/12/text/station_5min/'+name;
  const {stdout} = await run('curl',['--silent','--show-error','--location','--proto','=https',
    '--max-time','180','--retry','2','--output',file,'--write-out','%{http_code}',url]);
  if (stdout === '404') return null;
  if (stdout !== '200') throw Error(code+' archive HTTP '+stdout);
  return file;
}

export async function verify(getFile, references, features, log=console.log) {
  const snapshots = new Map(references.map(r=>[r.d+r.stamp,{...r,daily:new Map()}]));
  if (references.length !== 6 || snapshots.size !== 6) throw Error('Expected six distinct captures');
  let pending = false, failed = false;
  for (const d of ['4','10']) {
    const refs = times.map(time=>snapshots.get(d+date+' '+time));
    if (refs.some(r=>!r || columns.some(k=>!r.columns[k]))) throw Error('Incomplete D'+d+' reference');
    const sites = new Map(features.map(f=>f.properties).filter(p=>p.district===d)
      .map(p=>[p.id,{...p,samples:new Map()}]));
    if (!sites.size) throw Error('Missing pilot stations for D'+d);
    const file = await getFile(d);
    if (!file) {
      pending = true;
      log('D'+d+' '+date+' pending (HTTP 404)');
      continue;
    }
    await archive(file,d,date,sites,new Set(),snapshots);
    for (const {stamp,daily,columns:expected} of refs) {
      const actual = fingerprints(daily,true);
      const different = columns.filter(k=>actual[k]!==expected[k]);
      const count = daily.size+'/'+sites.size;
      if (daily.size !== sites.size || different.length) {
        failed = true;
        log('D'+d+' '+stamp+' FAIL · stations '+count+' · differing columns '+different.join(','));
      } else log('D'+d+' '+stamp+' PASS · stations '+count+' · columns '+columns.join(',')+' (11 from lane flags)');
    }
  }
  return failed ? 1 : pending ? 2 : 0;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const folder = mkdtempSync(join(tmpdir(),'pems-verify-'));
  try {
    process.exitCode = await verify(d=>download(d,folder),read('reference.json'),read('pilot.geojson').features);
    console.log(['All 30 field comparisons matched.','Comparison failed.','Waiting for matching daily archives.'][process.exitCode]);
  } finally {
    rmSync(folder,{recursive:true,force:true});
  }
}
