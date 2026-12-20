import test from 'node:test';
import assert from 'node:assert/strict';
import { stations, archiveRow, classify, rolling, gap, fingerprints } from './survey.mjs';

const stamp = '12/17/2026 07:00:00';
const fixture = [stamp,'42','4','4','W','ML','.5','40','100','90','.02','0',...Array(40).fill('')];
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
