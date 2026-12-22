import {deepStrictEqual} from 'node:assert';
// Construct a disposable same-origin traffic preview outside the Pages checkout.
// No deploy, account lookup, route, production binding or live feed activation.
import {copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {dirname, join} from 'node:path';
import {fileURLToPath,pathToFileURL} from 'node:url';

const root=fileURLToPath(new URL('../../',import.meta.url));
const source=file=>readFileSync(join(root,file),'utf8');
const workerFiles=['worker/traffic-entry.mjs','worker/traffic.mjs','worker/closures.mjs',
  'worker/pems-rolling.mjs','worker/sr4-sites.json','tools/traffic-survey/locate.mjs',
  'assets/js/traffic-roads.json'];
const publicFiles=['assets/vendor/leaflet-1.9.4/leaflet.js','assets/vendor/leaflet-1.9.4/leaflet.css',
  'assets/css/app.css','assets/js/street-map.js','assets/js/traffic-roads.json'];

export function stage() {
  const config=JSON.parse(source('worker/wrangler.traffic.jsonc'));
  const traffic=source('tools/traffic-preview/reference.js');
  if (traffic.split('const live = false;').length!==2) throw Error('Check browser activation gate');
  if (config.vars.TRAFFIC_ENABLED!=='false' || config.workers_dev!==false ||
      config.preview_urls!==false || config.routes || config.route || config.assets)
    throw Error('Expected a disabled, unrouted Worker');
  deepStrictEqual(Object.keys(config).sort(),['compatibility_date','durable_objects','main',
    'migrations','name','preview_urls','vars','workers_dev']);
  deepStrictEqual(config.main,'traffic-entry.mjs');
  deepStrictEqual(config.vars,{TRAFFIC_ENABLED:'false'});
  deepStrictEqual(config.durable_objects,{bindings:[{name:'TRAFFIC_STATE',class_name:'Corridor'}]});
  deepStrictEqual(config.migrations,[{tag:'v1',new_sqlite_classes:['Corridor']}]);
  config.name='sailing-gps-traffic-test';
  config.assets={directory:'../public',run_worker_first:['/api/*'],not_found_handling:'none'};
  const dir=mkdtempSync(join(tmpdir(),'gps-traffic-'));
  function copy(file,dest) {
    const path=join(dir,dest);
    mkdirSync(dirname(path),{recursive:true});
    copyFileSync(join(root,file),path);
  }
  try {
    for (const file of workerFiles) copy(file,file);
    for (const file of publicFiles) copy(file,'public/'+file);
    copy('tools/traffic-preview/map.html.in','public/index.html');
    copy('tools/traffic-preview/map.js','public/map.js');
    copy('tools/traffic-preview/headers.in','public/_headers');
    // Only this isolated copy uses the API. The disabled endpoint returns 404.
    writeFileSync(join(dir,'public/assets/js/traffic.js'),
      traffic.replace('const live = false;','const live = true;'));
    const path=join(dir,'worker/wrangler.traffic.jsonc');
    writeFileSync(path,JSON.stringify(config,null,2)+'\n');
    return path;
  } catch (err) {
    rmSync(dir,{recursive:true,force:true});
    throw err;
  }
}
if (process.argv[1] && import.meta.url===pathToFileURL(process.argv[1]).href) console.log(stage());
