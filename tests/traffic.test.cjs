const {test} = require("node:test");
const assert = require("node:assert/strict");
const {reading,select,nearby} = require("../assets/js/traffic.js");
const archive = require("../assets/js/traffic-archive.json");

test("historical sample is complete, directional and quality-filtered", () => {
  assert.deepEqual(archive.hours,["08:00","12:00","17:00"]);
  assert.equal(new Set(archive.sites.map(s=>s.id)).size,371);
  for (let slot = 0; slot < 3; slot++) {
    const full = select(archive,slot,[true,false,false],"");
    assert.equal(full.length,160);
    assert.ok(full.every(p=>p.percent === 100 && p.route !== "160"));
    assert.equal(select(archive,slot,[false,true,false],"").length,60);
    assert.equal(select(archive,slot,[false,false,true],"").length,151);
    assert.equal(select(archive,slot,[true,true,true],"").length,371);
    assert.equal(select(archive,slot,[true,false,false],"E").filter(s=>s.route==="4").length,14);
    assert.equal(select(archive,slot,[true,false,false],"W").filter(s=>s.route==="4").length,15);
  }
  assert.notDeepEqual(select(archive,0,[true],"W"),select(archive,2,[true],"W"));
});

test("zero mph survives, invalid and missing readings stay hidden", () => {
  for (const value of [null,[],[null,100],[1,101],[-1,80],[12,NaN],[Infinity,0]]) {
    assert.equal(reading(value),null);
  }
  assert.equal(reading([0,100]).mph,0);
  assert.equal(reading([0,0]).quality,2);
  assert.notEqual(reading([29.9,100]).color,reading([30,100]).color);
  assert.notEqual(reading([49.9,100]).color,reading([50,100]).color);
  assert.equal(select(archive,3,[true,true,true],"").length,0);
});

test("inspection includes overlapping directions, nearest first", () => {
  const points = [22,5,0,0,21].map(x=>({x,pos:{distanceTo:y=>Math.abs(x-y)}}));
  assert.deepEqual(nearby(points,0).map(p=>p.x),[0,0,5,21]);
});

test("clear dots and tap targets at zoom start, redraw once after settling, preserve pans", () => {
  const {pointEvents} = require("../assets/js/traffic.js");
  let children = ["path","hit"], draws = 0;
  const events = pointEvents({replaceChildren(...nodes) { children = nodes; }}, () => {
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
