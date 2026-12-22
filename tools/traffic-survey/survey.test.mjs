import test from 'node:test';
import assert from 'node:assert/strict';
import { stations, archiveRow, classify, rolling, gap, fingerprints, observedTenths } from './survey.mjs';

const stamp = '12/17/2026 07:00:00';
const fixture = [stamp,'42','4','4','W','ML','.5','40','100','90','.02','0',...Array.from({length:8},(_,i)=>
  i<4 ? ['10','22','.02','0','1'] : ['','','','','0']).flat()];
const snapshot = stamp + '\n42,90,.020,0,45,.6,0,,0,40,100\n';

test('read the documented archive and distinguish zero from missing and invalid', () => {
  const row = archiveRow(fixture.join(','));
  assert.equal(classify(row),'full');
  for (const [index,value,state] of [[11,'','missing'],[11,'-1','invalid'],[8,'50','partial'],
    [8,'0','imputed'],[8,'101','invalid'],[7,'0','invalid'],[11,'oops','invalid']]) {
    assert.equal(classify(row.with(index,value)),state);
  }
  assert.throws(() => archiveRow(row.slice(0,-1).join(',')));
});

test('reject unexpected rolling structure and duplicates', () => {
  for (const s of [stamp, snapshot.replace('07:00','07:02'),snapshot.replace(',90,',',x,'),
    snapshot.trim()+',',snapshot+snapshot.split('\n')[1]]) assert.throws(() => rolling(s));
});

test('separate fingerprints detect a changed speed or a missing station', () => {
  const live = fingerprints(rolling(snapshot).records);
  const daily = row => fingerprints(new Map([['42',row]]),true);
  assert.deepEqual(live,daily(fixture));
  assert.notEqual(live[4],daily(fixture.with(11,''))[4]);
  assert.notEqual(live[4],fingerprints(new Map())[4]);
  assert.equal(live[2],daily(fixture.with(11,'3'))[2]);
});

test('select only mainline stations in the pilot and measure internal gaps', () => {
  const xml = '<district id="4"><vds id="42" type="ML" freeway_id="4" freeway_dir="W" abs_pm="20" latitude="38" longitude="-122"/></district>';
  assert.equal(stations(xml).get('42').dir,'W');
  for (const s of ['OR','HV','FF']) assert.throws(() => stations(xml.replace('ML',s)));
  assert.throws(() => stations(xml.replace('"20"','"80"')));
  assert.equal(gap([{pm:3}]),null);
  assert.equal(gap([{pm:8},{pm:1},{pm:3}]),5);
});

import { gzipSync } from 'node:zlib';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { mkdtempSync, writeFileSync, readFileSync, rmSync } from 'node:fs';
import { survey } from './survey.mjs';

test('join a complete paired day and reject truncated archives', async t => {
  const dir = mkdtempSync(join(tmpdir(),'traffic-test-'));
  t.after(() => rmSync(dir,{recursive:true,force:true}));
  const out = join(dir,'points.geojson');
  writeFileSync(join(dir,'vds_config.xml'),'<pems>'+['4','10'].map(d =>
    '<district id="'+d+'"><vds id="'+d+'" type="ML" freeway_id="4" freeway_dir="W" abs_pm="20" latitude="38" longitude="-122"/></district>').join('')+'</pems>');
  for (const d of ['4','10']) {
    const rows = Array.from({length:288},(_,i) => {
      const time = new Date(i*300000).toISOString().slice(11,19);
      return fixture.with(0,'12/17/2026 '+time).with(1,d).with(2,d).join(',');
    });
    writeFileSync(join(dir,'d'+d.padStart(2,'0')+'_text_station_5min_2026_12_17.txt.gz'),
      gzipSync(rows.join('\n')));
  }
  await survey(dir,out);
  assert.deepEqual(JSON.parse(readFileSync(out)).features.map(f => f.properties.fullPercent),[100,100]);
  writeFileSync(join(dir,'d04_text_station_5min_2026_12_17.txt.gz'),gzipSync(fixture.join(',')));
  await assert.rejects(survey(dir,out+'2'),/complete non-DST day/);
});

import { verify } from './verify.mjs';

test('require both districts, all six captures and every candidate column', async t => {
  const dir = mkdtempSync(join(tmpdir(),'traffic-reference-'));
  t.after(()=>rmSync(dir,{recursive:true,force:true}));
  const refs = [], features = [], messages = [];
  const file = d=>join(dir,d+'.gz');
  for (const d of ['4','10']) {
    const id = d+'01';
    features.push({properties:{id,district:d,route:'4',dir:'W'}});
    const rows = Array.from({length:288},(_,i)=>{
      const time = new Date(i*300000).toISOString().slice(11,19);
      const date = '12/20/2026 '+time;
      if (['06:20:00','06:30:00','06:40:00'].includes(time)) {
        const source = rolling(snapshot.replace(stamp,date).replace('42,',id+','));
        refs.push({d,stamp:date,columns:fingerprints(source.records)});
      }
      return fixture.with(0,date).with(1,id).with(2,d).join(',');
    });
    writeFileSync(file(d),gzipSync(rows.join('\n')));
  }
  const check = (get=file,records=refs)=>verify(get,records,features,s=>messages.push(s));
  assert.equal(await check(),0);
  assert.equal(messages.filter(s=>s.includes('PASS')).length,6);
  assert.equal(await check(()=>null),2);
  assert.equal(await check(d=>d==='4'?file(d):null),2);
  await assert.rejects(check(file,refs.slice(1)),/six distinct/);
  await assert.rejects(check(file,[refs[1],...refs.slice(1)]),/six distinct/);
  refs[0].columns[4] = 'different';
  assert.equal(await check(),1);
  assert.ok(messages.includes('D4 12/20/2026 06:20:00 FAIL · stations 1/1 · differing columns 4'));
  assert.equal(await check(d=>d==='4'?file(d):null),1);
});

test('recover rolling percentages from populated lanes and cross-check rounded station totals',()=>{
  const three=fixture.slice(0,27).concat(['','','','','0'],fixture.slice(32));
  const two=three.with(8,'67').with(26,'0');
  assert.equal(observedTenths(two),66.7);
  assert.equal(observedTenths(two.with(8,'33').with(21,'0')),33.3);
  assert.equal(observedTenths(two.with(22,'0')),66.7);
  const daily=fingerprints(new Map([['42',two]]),true);
  const live=pct=>fingerprints(rolling(snapshot.replace(',100\n',','+pct+'\n')).records);
  assert.deepEqual(daily,live(66.7));
  assert.notEqual(daily[11],live(67)[11]);
  for (const row of [two.with(8,'66'),two.with(8,''),two.with(16,'2'),two.with(28,'1'),
    two.with(31,'1'),two.with(12,''),two.with(22,'1.5')]) {
    assert.throws(()=>observedTenths(row));
  }
});
