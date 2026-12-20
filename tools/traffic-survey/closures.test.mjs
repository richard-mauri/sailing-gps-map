import {test} from 'node:test';
import assert from 'node:assert/strict';
import {survey,speedRanges} from './closures.mjs';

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
    lanesClosed:'All',code1097:{isCode1097:'true'},code1098:{isCode1098:'false'},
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
    [{code1098:{isCode1098:'true'}},'ended']]) {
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
