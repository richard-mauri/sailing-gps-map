const {test} = require("node:test");
const assert = require("node:assert/strict");
const {segments,classify,offset,distance} = require("../assets/js/traffic.js");
const {roads} = require("../assets/js/traffic-roads.json");
const archive = require("../assets/js/traffic-archive.json");

test("SR-4 mainlines run in opposite directions and each reading follows its own road", () => {
  const result = segments(roads,archive.stations);
  for (const dir of ["E","W"]) {
    const side = result.filter(p=>p.dir===dir);
    assert.equal(side.length,dir==="E"?20:19);
    assert.ok(side.some(s=>s.path.length>4));
    side.forEach((s,i) => {
      assert.ok(s.start < s.meters && s.stop > s.meters);
      assert.ok(!i || s.start >= side[i-1].stop);
      assert.equal(s.path[0][1]<s.path.at(-1)[1],dir==="E");
    });
  }
  assert.ok(result.some(s=>s.label==="Heavy"));
  assert.ok(result.some(s=>s.label==="Free flowing"));
});

test("bands respect threshold boundaries, measured zero and missing quality",()=>{
  const sample = {observed:50,baseline:100,speed:0};
  for (const [speed,label] of [[0,"Severe"],[20,"Heavy"],[40,"Slow"],[60,"Moderate"],[80,"Free flowing"]])
    assert.equal(classify({...sample,speed}).label,label);
  for (const fields of [{speed:null},{observed:49},{observed:101},{baseline:0},{speed:NaN}])
    assert.equal(classify({...sample,...fields}),null);
});

test("large gaps remain bare and nearby segments meet without overlap",()=>{
  const site = {dir:"E",speed:30,observed:100,baseline:65};
  const [a,b,c] = segments(roads,[4000,1000,2000].map(meters=>({...site,meters})));
  assert.equal(a.stop,b.start);
  assert.ok(c.start-b.stop>1100);
});

test("display offsets separate opposite traffic and identify the nearest stroke",()=>{
  const points = [{x:0,y:0},{x:20,y:0}];
  const east = offset(points,4), west = offset(points.reverse(),4);
  assert.equal(distance(east,{x:5,y:4}),0);
  assert.equal(distance(west,{x:5,y:4}),8);
  assert.equal(distance(east,{x:23,y:8}),5);
});
test("clear lines and tap targets at zoom start, redraw once after settling, preserve pans", () => {
  const {layerEvents} = require("../assets/js/traffic.js");
  let children = ["path","hit"], draws = 0;
  const events = layerEvents({replaceChildren(...nodes) { children = nodes; }}, () => {
    draws++;
    children = ["path","hit"];
  });
  const fire = name => events[name]?.();
  for (const sequence of [["zoom","zoomend","moveend","viewreset"], ["zoom","zoom","moveend"]]) {
    draws = 0;
    fire("zoomstart");
    assert.deepEqual(children,[]);
    let settled = false;
    for (const event of sequence) {
      if (event === "moveend") settled = true;
      fire(event);
      assert.deepEqual(children, settled ? ["path","hit"] : []);
    }
    assert.equal(draws,1);
    assert.deepEqual(children,["path","hit"]);
  }
  fire("movestart");
  fire("move");
  assert.deepEqual(children,["path","hit"]);
  fire("moveend");
  assert.equal(draws,2);
});

test("closely spaced road vertices preserve a stable right-of-travel offset",()=>{
  const {projectPath} = require("../assets/js/traffic.js");
  const map = {
    getPixelOrigin:()=>({x:300,y:20}),
    project:([lat,lon])=>({subtract:o=>({x:lon-o.x,y:lat-o.y})})
  };
  const points = projectPath(map,[[20,300],[20,300.125],[20,300.25],[20,301]]);
  assert.deepEqual(offset(points,4).map(p=>p.y),[4,4,4,4]);
  assert.equal(points[1].x,.125);
});
