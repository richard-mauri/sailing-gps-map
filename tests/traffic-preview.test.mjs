import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync,readdirSync,rmSync} from 'node:fs';
import {dirname,join} from 'node:path';
import {pathToFileURL} from 'node:url';
import {stage} from '../tools/traffic-preview/stage.mjs';

const read=path=>readFileSync(path,'utf8');
function preview(t) {
  const file=stage();
  const root=dirname(dirname(file));
  t.after(()=>rmSync(root,{recursive:true,force:true}));
  return {config:JSON.parse(read(file)),worker:dirname(file),assets:join(root,'public')};
}

test('isolated test Worker starts disabled with only its own Corridor binding',async t=>{
  const {config,worker,assets}=preview(t);
  assert.equal(config.name,'sailing-gps-traffic-test');
  assert.equal(config.workers_dev,false);
  assert.equal(config.preview_urls,false);
  assert.ok(!config.routes && !config.route);
  assert.deepEqual(config.vars,{TRAFFIC_ENABLED:'false'});
  assert.deepEqual(config.durable_objects.bindings,[{name:'TRAFFIC_STATE',class_name:'Corridor'}]);
  assert.equal(join(worker,config.assets.directory),assets);
  assert.deepEqual(config.assets.run_worker_first,['/api/*']);
  assert.equal(config.assets.not_found_handling,'none');
  const {serve}=await import(pathToFileURL(join(worker,'traffic.mjs')));
  const response=await serve(new Request('https://test.invalid/api/traffic/sr4'),config.vars);
  assert.equal(response.status,404);
});

test('test map uses only public assets and changes the browser gate only in the copy',t=>{
  const {assets}=preview(t);
  const files=readdirSync(assets,{recursive:true,withFileTypes:true})
    .filter(item=>item.isFile()).map(item=>join(item.parentPath,item.name).slice(assets.length+1));
  assert.deepEqual(files.sort(),['_headers','index.html','map.js','assets/css/app.css',
    'assets/js/street-map.js','assets/js/traffic.js','assets/js/traffic-roads.json',
    'assets/vendor/leaflet-1.9.4/leaflet.js','assets/vendor/leaflet-1.9.4/leaflet.css'].sort());
  const html=read(join(assets,'index.html'));
  for (const [,file] of html.matchAll(/(?:href|src)="([^"]+)"/g)) assert.ok(files.includes(file),file);
  assert.match(html,/id="map-control-panel"/);
  const original=read(new URL('../tools/traffic-preview/reference.js',import.meta.url));
  assert.match(original,/const live = false;/);
  assert.equal(read(join(assets,'assets/js/traffic.js')),original.replace('const live = false;','const live = true;'));
  const headers=read(join(assets,'_headers'));
  assert.match(headers,/geolocation=\(\)/);
  assert.match(headers,/connect-src 'self';/);
  assert.match(headers,/worker-src 'none'/);
});
