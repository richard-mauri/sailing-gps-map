import {test} from 'node:test';
import assert from 'node:assert/strict';
import {survey,speedRanges,followClosure,compareSnapshot} from './closures.mjs';

// Minimal reconstruction of the D4 report. All speeds are synthetic.
const asOf = Date.parse('2026-12-20T13:48:17-08:00');
function fixture() {
  return {index:'test',recordTimestamp:{recordEpoch:'1797802981'},location:{
    travelFlowDirection:'West',
    begin:{beginDistrict:'4',beginRoute:'SR-4',beginLocationName:'Loveridge Rd',
      beginLongitude:'-121.867030',beginLatitude:'38.011947'},
    end:{endDistrict:'4',endRoute:'SR-4',endLocationName:'Railroad Ave',
      endLongitude:'-121.889449',endLatitude:'38.017150'}
  },closure:{facility:'Mainline',typeOfClosure:'Full',typeOfWork:'CHP Investigation',
    lanesClosed:'All',code1097:{isCode1097:'true',code1097Timestamp:{code1097Epoch:'1797785384'}},code1098:{isCode1098:'false'},
    code1022:{isCode1022:'false'}}};
}
const read = (lcs,time=asOf)=>survey({data:[{lcs}]},time);
const stations = ['E','W'].flatMap(dir=>[12000,13000,14500].map(meters=>
  ({dir,meters,id:dir+meters,baseline:65,speed:65,observed:100})));

test('Loveridge to Railroad closes only westbound and blocks green estimates and caps',()=>{
  const events = read(fixture());
  const [{start,stop,state,endpointErrors}] = events;
  assert.equal(state,'closed');
  assert.deepEqual([Math.round(start),Math.round(stop)],[12221,14273]);
  assert.ok(endpointErrors.every(x=>x<4));
  const before = speedRanges(stations,[]);
  const during = speedRanges(stations,events);
  const east = ranges=>ranges.filter(r=>r.dir==='E');
  assert.deepEqual(east(during),east(before));
  assert.ok(before.some(r=>r.dir==='W' && r.start<13000 && r.stop>=13000 && r.label==='Free flowing'));
  const west = during.filter(r=>r.dir==='W');
  assert.ok(west.some(r=>r.stop===start) && west.some(r=>r.start===stop));
  assert.ok(west.every(r=>(r.stop<=start || r.start>=stop) && r.a===r.b && r.a!=='W13000'));
  assert.deepEqual(speedRanges(stations,[...events,...events]),during);
  assert.deepEqual(speedRanges([],events),[]);
});
test('planned, partial, ramp, cancelled and ended closures do not close a mainline',()=>{
  for (const [change,state] of [
    [{code1097:{isCode1097:'false'}},'unconfirmed'],[{facility:'Off Ramp'},'advisory'],
    [{typeOfClosure:'Lane'},'advisory'],[{code1022:{isCode1022:'true'}},'cancelled'],
    [{code1098:{isCode1098:'true',code1098Timestamp:{code1098Epoch:'1797802800'}}},'ended']]) {
    const r=fixture();
    Object.assign(r.closure,change);
    const events=read(r);
    assert.equal(events[0].state,state);
    assert.deepEqual(speedRanges(stations,events),speedRanges(stations,[]));
  }
});
test('ambiguous, stale, malformed and misplaced reports require review',()=>{
  assert.throws(()=>survey({data:[]},asOf));
  const cases=[read(fixture(),1797802981000+900000),read(fixture(),1797802980999)];
  for (const change of [r=>delete r.closure.code1098,r=>r.location.travelFlowDirection='Both',
    r=>r.location.end.endRoute='SR-24',r=>r.location.begin.beginLongitude='-121.5',
    r=>r.location.end.endLatitude='',r=>r.closure.lanesClosed='1']) {
    const r=fixture();
    change(r);
    cases.push(read(r));
  }
  for (const events of cases) assert.throws(()=>speedRanges(stations,events),/Review/);
});

const [prior] = read(fixture());
const endedAt = asOf+60000;
const later = asOf+300000;
function update() {
  const r = fixture();
  r.recordTimestamp.recordEpoch = String(later/1000);
  r.closure.code1098 = {isCode1098:'true',code1098Timestamp:{code1098Epoch:String(endedAt/1000)}};
  return r;
}

test('loss, expiry, conflicting reports and cancellation cannot clear a previous closure',()=>{
  const ended = read(update(),later);
  const cases = [[],read(fixture(),later+900000),[prior,...ended],read(update(),later+900000)];
  for (const change of [
    r=>r.index='different',r=>r.location.travelFlowDirection='East',
    r=>r.location.end.endLocationName='Other exit',r=>r.closure.code1022.isCode1022='true',
    r=>delete r.closure.code1098.code1098Timestamp,
    r=>r.closure.code1098.code1098Timestamp.code1098Epoch=String(later/1000+1),
    r=>r.closure.code1098.code1098Timestamp.code1098Epoch=String(prior.reported/1000-1)
  ]) {
    const r=update();
    change(r);
    cases.push(read(r,later));
  }
  for (const rows of cases) {
    const result=followClosure(prior,rows);
    assert.equal(result.state,'unknown');
    assert.deepEqual(speedRanges(stations,[result.barrier]),speedRanges(stations,[prior]));
  }
});

test('explicit matching end releases only its own barrier and supplies no speed readings',()=>{
  assert.equal(followClosure(prior,[prior]).state,'closed');
  const result=followClosure(prior,read(update(),later));
  assert.deepEqual(result,{state:'ended',ended:endedAt});
  assert.deepEqual(speedRanges([],[]),[]);
  assert.deepEqual(speedRanges(stations.map(s=>({...s,observed:0})),[]),[]);
  const other={...prior,index:'other'};
  assert.deepEqual(speedRanges(stations,[other]),speedRanges(stations,[prior]));
});

test('comparison verifies start identity, mainline class, extent and end time',()=>{
  const feed=lcs=>({data:[{lcs}]});
  assert.equal(compareSnapshot(prior,feed(update()),later).ended,endedAt);
  for (const change of [
    r=>r.closure.code1097.code1097Timestamp.code1097Epoch='1797785385',
    r=>r.closure.code1097.isCode1097='false',
    r=>r.closure.facility='Off Ramp',
    r=>r.location.end.endLongitude='-121.889400',
    r=>r.recordTimestamp.recordEpoch='1.797803e9',
    r=>r.closure.code1098.code1098Timestamp.code1098Epoch='1797803377.5'
  ]) {
    const r=update();
    change(r);
    const comparison=compareSnapshot(prior,feed(r),later);
    assert.equal(comparison.state,'unknown');
    assert.equal(comparison.ended,null);
  }
});

test('saved D4 reference matches historical road projection and excludes other reports',async()=>{
  const {readFileSync}=await import('node:fs');
  const saved=JSON.parse(readFileSync(new URL('closure-reference.json',import.meta.url)));
  const r=fixture();
  r.index=saved.index;
  r.recordTimestamp.recordEpoch=String(saved.reported/1000);
  const feed={data:[{lcs:r}]};
  assert.equal(compareSnapshot(saved,feed,saved.reported).state,'closed');
  const [record]=survey(feed,saved.reported);
  assert.ok(Math.abs(record.start-saved.start)<0.001 && Math.abs(record.stop-saved.stop)<0.001);
  r.index='different';
  assert.equal(compareSnapshot(saved,feed,saved.reported).state,'unknown');
});

test('December 21 D4 end report matches the saved December 20 westbound closure',async()=>{
  const {readFileSync}=await import('node:fs');
  const saved=JSON.parse(readFileSync(new URL('closure-reference.json',import.meta.url)));
  // Reconstruct only the fields consumed by the comparison from the 05:08 PT report.
  const r=fixture();
  r.index='T4TA-0001-2026-12-20-08:45:00';
  r.recordTimestamp.recordEpoch='1797858481';
  r.closure.code1098={isCode1098:'true',code1098Timestamp:{code1098Epoch:'1797810495'}};
  const result=compareSnapshot(saved,{data:[{lcs:r}]},Date.parse('2026-12-21T05:17:22-08:00'));
  assert.equal(result.state,'ended');
  assert.equal(result.ended,Date.parse('2026-12-20T15:48:15-08:00'));
});
