import test from 'node:test';
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {mkdtempSync,readFileSync,rmSync,writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {gzipSync} from 'node:zlib';

test('first-run TrafficGo catalog from four districts without network or cached data',t=>{
  const dir=mkdtempSync(join(tmpdir(),'traffic catalog '));
  t.after(()=>rmSync(dir,{recursive:true,force:true}));
  const write=(name,data)=>writeFileSync(join(dir,name),data);
  const channels=[[3,80,'E'],[4,4,'W'],[5,101,'N'],[10,580,'E']];
  const points=[],classes=[];
  let xml='';
  for(const [district,route,dir] of channels){
    const lat=37+district/10;
    const road=[-122.002,-122,-121.998].map(lon=>[lon,lat]);
    for(const [i,coordinates] of road.entries()){
      points.push({id:points.length,geometry:{coordinates},
        properties:{Route:route,Direction:dir,Odometer:i/10}});
    }
    classes.push({id:classes.length,geometry:{type:'LineString',coordinates:road},
      properties:{RouteID:'SHS_'+String(route).padStart(3,'0')+'._P',F_System:1}});
    xml+='<district id="'+district+'"><vds type="ML" id="'+district+'" longitude="-122" latitude="'+lat+
      '" freeway_id="'+route+'" freeway_dir="'+dir+'"/></district>';
    for(let day=17;day<=20;day++){
      const rows=Array.from({length:288},(_,i)=>{
        const clock=new Date(i*300000).toISOString().slice(11,19);
        const stamp='12/'+day+'/2026 '+clock;
        // High speeds with zero observation quality must not affect the baseline.
        return [stamp,district,district,route,dir,'ML','.5',40,i<144?100:0,80,'.03',
          i<144?60:110,...Array(40).fill('')].join(',');
      });
      write('d'+String(district).padStart(2,'0')+'_text_station_5min_2026_12_'+day+'.txt.gz',
        gzipSync(rows.join('\n')+'\n'));
    }
  }
  write('vds_config.xml','<root>'+xml+'</root>');
  for(const [prefix,features] of [['p',points],['c',classes]]){
    write(prefix+'-count.json',JSON.stringify({count:features.length}));
    write(prefix+'0.json',JSON.stringify({features}));
  }
  execFileSync(process.execPath,[fileURLToPath(new URL('area.mjs',import.meta.url)),dir,'--trafficgo']);
  const catalog=JSON.parse(readFileSync(join(dir,'catalog.json'),'utf8'));
  assert.equal(catalog.roads.length,channels.length);
  for(const [district,route,dir] of channels){
    const road=catalog.roads.find(r=>r.route===route && r.dir===dir);
    assert.equal(road.reverse,dir==='W' || route===580);
    assert.deepEqual(road.sites,[{id:String(district),district:String(district),m:0.1,base:60}]);
    assert.equal(road.edges.length,2);
  }
});
