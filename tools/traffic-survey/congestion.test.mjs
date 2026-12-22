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

test('paired detectors extend only inward and split different shades at the midpoint',()=>{
  const a={m:1,color:1}, b={m:3.5,color:3};
  assert.equal(predict('pair2',2,a,b),null);
  assert.equal(predict('pair3',2,a,b),1);
  assert.equal(predict('pair3',2.5,a,b),3);
  assert.equal(predict('pair3',3.75,b),3);
  assert.equal(predict('pair3',3.76,b),null);
  assert.deepEqual(segments([a,b],0,5,.25,null,3),[
    {a:.75,b:2.25,color:1},{a:2.25,b:3.75,color:3}
  ]);
});

test('normal readings, closure boundaries and large gaps interrupt a slow pair',()=>{
  const a={m:1,color:2}, b={m:3,color:2}, clear={m:2,color:0};
  const marks=[{a:.75,b:1.25,color:2},{a:2.75,b:3.25,color:2}];
  assert.deepEqual(segments([a,b],0,4,.25,null,2),[{a:.75,b:3.25,color:2}]);
  assert.deepEqual(segments([a,clear,b],0,4,.25,null,2),marks);
  assert.deepEqual(segments([a,b],0,4,.25,[1.5,2.5],2),marks);
  assert.deepEqual(segments([a,b],0,4,.25,null,1.99),marks);
  assert.equal(predict('pair3',1.5,a,clear),null);
});

test('December 20 closure is specific to its date and direction',()=>{
  const speeds=Array(1152).fill(60),full=[];
  full[969]=1;
  const run=(id,start)=>evaluate([{id,ss:[{id:1,route:4,m:23,speeds,full}],links:[]}],start);
  assert.match(run('4W',17),/^All,pair3,0,/m);
  assert.match(run('4E',17),/^All,pair3,1,/m);
  assert.match(run('4W',10),/^Dec13,pair3,1,/m);
});

import { morning, pieces, mapSVG } from './slowdown-map.mjs';

test('morning map retains isolated slow readings and separates alignments',()=>{
  const site=(m,v)=>{
    const speeds=Array(1152).fill(60);
    speeds[96]=v;
    return {m,speeds};
  };
  const rows=morning([
    {id:'4E',lo:0,hi:8,links:[],ss:[site(1,10),site(3,10),site(4,60),site(5,30)]},
    {id:'4W',lo:0,hi:8,links:[],ss:[site(5,60),site(6,null)]}
  ]);
  assert.deepEqual(rows[0].ranges,[{a:.75,b:3.25,color:3},{a:4.75,b:5.25,color:1}]);
  assert.equal(rows[0].isolated,1);
  assert.equal(rows[1].sites,1);
  assert.deepEqual(rows[1].ranges,[]);
});

test('road cuts preserve bends and never join disjoint geometry',()=>{
  const links=[{lo:1,hi:2,p:[0,0],q:[2,2]},{lo:2,hi:3,p:[2,2],q:[4,0]},
    {lo:4,hi:5,p:[8,0],q:[10,2]}];
  assert.deepEqual(pieces(links,{a:1.5,b:4.5}),[[[1,1],[2,2]],[[2,2],[4,0]],[[8,0],[9,1]]]);
});

test('a westbound SR-4 mark is shown only in its regional and detail views',()=>{
  const links=[{lo:1,hi:2,p:[-122,38],q:[-121.99,38]}];
  const svg=mapSVG([], [{id:'4W',links,ranges:[{a:1,b:2,color:1}]}]);
  const [east,west]=svg.split('Westbound and southbound');
  assert.doesNotMatch(east,/stroke="#ed8500"/);
  assert.equal(west.match(/stroke="#ed8500"/g).length,2);
  assert.match(svg,/Historical PeMS/);
});

import {regionalSample} from './slowdown-map.mjs';
test('same-color pairs retain each measurement and reverse westbound geometry for the app',()=>{
  const site=(m,speed)=>{
    const speeds=Array(1152).fill(60);
    speeds[96]=speed;
    return {id:String(m),m,speeds};
  };
  const study=[{id:'4W',ss:[site(1,15),site(3,18)],lo:0,hi:4,
    links:[{lo:0,hi:4,p:[-122,38],q:[-121,38]}]}];
  const {lines}=regionalSample(morning(study,true),17);
  assert.deepEqual(lines.map(l=>l.speed),[18,15]);
  assert.deepEqual(lines[0].path.at(-1),lines[1].path[0]);
  assert.deepEqual(lines[0].path.at(-1),[38,-121.5]);
  assert.equal(morning(study)[0].ranges.length,1);
});
