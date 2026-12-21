import test from 'node:test';
import assert from 'node:assert/strict';
import {spans,metrics,roadParts,snap,limits,liveCheck} from './region.mjs';

test('both directions include uncovered ends and even completely empty roads',()=>{
  assert.equal(Object.keys(limits).length,10);
  assert.equal(Object.values(limits).reduce((n,[a,b])=>n+2*(b-a),0),822);
  assert.deepEqual(metrics(spans(0,6,[])),{cap:0,between:0,usable:0,longest:6});
  assert.deepEqual(metrics(spans(0,6,[0,0,3,6])),{cap:0,between:6,usable:6,longest:0});
  assert.deepEqual(metrics(spans(0,6,[1,5])),{cap:1,between:0,usable:1,longest:3.5});
});

test('a closure or broken alignment stops interpolation and clips end extensions',()=>{
  const ranges=spans(0,3,[0,1,1.5,2,3],[[1.125,1.875]]);
  assert.deepEqual(metrics(ranges),{between:2,cap:.25,longest:.75,usable:2.25});
  assert.equal(metrics(spans(0,2,[0,2],[[1,1]])).usable,.5);
  assert.throws(()=>spans(0,3,[],[[2,3],[1,2]]));
});

test('match only the selected mainline and reject distant points and missing geometry',()=>{
  const point=(pm,x,d='EB',suffix='')=>({properties:{Route:4,RteSuffix:suffix,Direction:d,Odometer:pm},
    geometry:{coordinates:[x,38]}});
  const data=[point(.2,-121.996),point(0,-122),point(.1,-121.998),
    point(.1,-121,'WB'),point(.1,-121,'EB','S')];
  const parts=roadParts(data,'4','E',0,.2);
  assert.equal(parts.length,1);
  assert.equal(snap(parts,{x:-121.998,y:38}),.1);
  assert.equal(snap(parts,{x:-121.998,y:38.001}),null);
  assert.throws(()=>roadParts(data,'4','W',0,.2));
  assert.equal(roadParts([point(0,-122),point(.1,-121.998),point(.1,-121),
    point(.2,-120.998)],'4','E',0,.2).length,2);
});

test('paired feeds accept measured zero but reject stale, missing and imputed readings',()=>{
  const rows=[{lo:0,hi:3,group:[{id:'1',district:'4',m:0},{id:'2',district:'10',m:3}]}];
  const input='12/21/2026 06:30:00\n1,0,0,0,0,0,0,0,0,10,50\n';
  const second=input.replace('1,0','2,0');
  assert.equal(liveCheck(rows,input,second,899),3);
  assert.equal(liveCheck(rows,input,second,900),0);
  assert.equal(liveCheck(rows,input,second.replace(',50',',0'),0),.25);
  assert.equal(liveCheck(rows,input,input,0),.25);
  assert.throws(()=>liveCheck(rows,input,second.replace('06:30','06:35'),1));
});
