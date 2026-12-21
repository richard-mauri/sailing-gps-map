import test from 'node:test';
import assert from 'node:assert/strict';
import {baseline,band,predict,segments,evaluate} from './congestion.mjs';

test('baseline excludes held day, missing samples and insufficient history',()=>{
  const speeds=[...Array(288).fill(120),...Array(144).fill(60),null];
  assert.equal(baseline(speeds,0),60);
  assert.equal(baseline(speeds.slice(0,-2),0),null);
  assert.equal(baseline(speeds,1),120);
});

test('zero is dark red, 60% clears, invalid observations are unknown',()=>{
  assert.deepEqual([0,10,20,30,40,null].map(s=>band(s,50)),[3,2,1,0,0,null]);
  assert.equal(band(0,0),null);
});

test('normal readings delimit orange segments and same colors merge',()=>{
  const pts=[{m:1,color:1},{m:2,color:1},{m:3,color:0},{m:6,color:2}];
  assert.deepEqual(segments(pts,0,8,1,null),[{a:0,b:2.5,color:1},{a:5,b:7,color:2}]);
  assert.deepEqual(segments(pts,0,8,2,[1.5,4.5]),[{a:0,b:1.5,color:1},{a:4.5,b:8,color:2}]);
  assert.deepEqual(segments([],0,8,1,null),[]);
});

test('nearest, original and longer end extensions have distinct boundaries',()=>{
  const a={m:0,base:60,speed:0,color:3}, b={m:2,base:60,speed:60,color:0};
  assert.equal(predict(1,1,a,b),0);
  assert.equal(predict('linear',1,a,b),1);
  assert.equal(predict('linear',.5,a),null);
  assert.equal(predict('linear+1',.5,a),3);
  assert.equal(predict(1,1.01,a),null);
  assert.equal(predict(1,1),null);
});

test('withhold colocated sites, score fully observed targets and count unsupported misses',()=>{
  const site=(id,m,full)=>({id,m,route:4,full:[full],
    speeds:[0,...Array(287).fill(null),...Array(144).fill(60)]});
  const input=[{id:'4E',ss:[site(1,1,1),site(2,1,1),site(3,3,0)],links:[]}];
  const csv=evaluate(input).split('\n');
  assert.match(csv.find(l=>l.startsWith('All,1,')),/^All,1,2,2,0,0,2,/);
  assert.match(csv.find(l=>l.startsWith('All,2,')),/^All,2,2,2,2,0,0,/);
});
