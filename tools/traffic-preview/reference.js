// Frozen, development-only SR-4 Worker and historical regression fixture. Excluded from Pages.
// Regional slowdown sample. Traffic is independent of the routing and GPS clients.
(function () {
  "use strict";
  const bands = [
    [.8,"#00855e","Free flowing"], [.6,"#f6ca22","Moderate"],
    [.4,"#f58616","Slow"], [.2,"#e23332","Heavy"], [0,"#921335","Severe"]
  ];
  function classify({speed,observed,baseline}) {
    if (![speed,observed,baseline].every(Number.isFinite) || speed < 0 || speed > 120 ||
        baseline <= 0 || baseline > 120 || observed < 50 || observed > 100) return null;
    return band({speed,baseline});
  }
  function band({speed,baseline}) {
    const [,color,label] = bands.find(([limit]) => speed/baseline >= limit);
    return {color,label};
  }
  function regionalLines(sample) {
    if (!Number.isFinite(Date.parse(sample?.start)) || !sample.lines?.length) throw Error();
    return sample.lines.map(({route,dir,station,speed,baseline,path})=>{
      if (!Number.isInteger(route) || route<=0 || !/^[EWNS]$/.test(dir) ||
          !/^\d+$/.test(station) || !Number.isFinite(speed) || speed<0 ||
          !Number.isFinite(baseline) || baseline<=0 || baseline>120 || speed/baseline>=.6 ||
          !Array.isArray(path) || path.length<2 || !path.every(ll=>Array.isArray(ll) &&
            ll.length===2 && ll.every(Number.isFinite) && Math.abs(ll[0])<=90 && Math.abs(ll[1])<=180)) throw Error();
      return {route,dir,station,speed,baseline,path,start:path[0].join(),stop:path.at(-1).join(),
        ...band({speed,baseline})};
    });
  }
  function measure(road) {
    let meters = 0;
    return road.map(([lon,lat],i) => {
      if (i) meters += Math.hypot((lon-road[i-1][0])*87832,(lat-road[i-1][1])*111000);
      return {lon,lat,meters};
    });
  }
  function position(road,m) {
    const i = road.findIndex(p=>p.meters >= m);
    if (i === 0) return road[0];
    const a = road[i-1], b = road[i], t = (m-a.meters)/(b.meters-a.meters);
    return {lat:a.lat+t*(b.lat-a.lat),lon:a.lon+t*(b.lon-a.lon)};
  }
  const mile = 1609.344;
  function interpolate(a,b,m) {
    if (m <= a.meters || a === b) return a;
    if (m >= b.meters) return b;
    const t = (m-a.meters)/(b.meters-a.meters);
    return {speed:a.speed+t*(b.speed-a.speed),baseline:a.baseline+t*(b.baseline-a.baseline)};
  }
  // Historical D4 LCS T4TA, projected on the same SR-4 geometry as the detectors.
  const sampleClosure = Object.freeze({
    state:"closed",dir:"W",start:12220.714242408798,stop:14273.004944103583,
    from:"Loveridge Road",to:"Railroad Avenue",place:"Pittsburg",
    reason:"Collision · CHP investigation",since:"2026-12-20T08:49:44-08:00"
  });
  function segments(roads,stations,events=[]) {
    const result = [];
    for (const dir of ["E","W"]) {
      const road = measure(roads[dir]);
      const end = road.at(-1).meters;
      const blocks = events.filter(e=>(e.state==="closed" || e.state==="unknown") && e.dir===dir)
        .sort((a,b)=>a.start-b.start);
      const sorted = stations.filter(p => p.dir === dir && classify(p) &&
        !blocks.some(e=>p.meters>=e.start && p.meters<=e.stop) &&
        Number.isFinite(p.meters) && p.meters >= 0 && p.meters <= end)
        .sort((a,b)=>a.meters-b.meters || b.observed-a.observed);
      const points = sorted.filter((p,i)=>!i || p.meters !== sorted[i-1].meters);
      function add(a,b,start,stop,closure) {
        if (stop <= start) return;
        const vertices = [position(road,start), ...road.filter(v=>v.meters>start && v.meters<stop),
          position(road,stop)];
        const path = vertices.map(v=>[v.lat,v.lon]);
        const meters = [start,...vertices.slice(1,-1).map(v=>v.meters),stop];
        if (closure) {
          result.push({dir,closure,path,meters,start,stop});
          return;
        }
        const sample = interpolate(a,b,(start+stop)/2);
        result.push({dir,a,b,path,meters,start,stop,...band(sample)});
      }
      for (const block of blocks) if (block.state==="closed") add(null,null,block.start,block.stop,block);
      points.forEach((a,i) => {
        const prev = points[i-1], b = points[i+1];
        // A barrier also cuts off detector influence on either side of the closure.
        const left = blocks.reduce((m,e)=>e.stop<a.meters ? Math.max(m,e.stop) : m,0);
        const right = blocks.find(e=>e.start>a.meters)?.start ?? end;
        if (!prev || prev.meters<left || a.meters-prev.meters > 3*mile)
          add(a,a,Math.max(left,a.meters-mile/4),a.meters);
        if (!b || b.meters>right || b.meters-a.meters > 3*mile) {
          add(a,a,a.meters,Math.min(right,a.meters+mile/4));
          return;
        }
        // Both speed and free flow vary linearly along this carriageway.
        // Split exactly where speed - threshold * free flow changes sign.
        const cuts = [a.meters,b.meters];
        for (const [limit] of bands) {
          const left = a.speed-limit*a.baseline, right = b.speed-limit*b.baseline;
          if (left*right < 0) cuts.push(a.meters+(b.meters-a.meters)*left/(left-right));
        }
        cuts.sort((x,y)=>x-y);
        for (let j=1;j<cuts.length;j++) add(a,b,cuts[j-1],cuts[j]);
      });
    }
    return result.sort((a,b)=>a.dir.localeCompare(b.dir) || a.start-b.start);
  }
  function layerEvents(svg,draw) {
    return {zoomstart:()=>svg.replaceChildren(),moveend:draw};
  }
  // Offset to the right of travel while divided lanes are too close to resolve.
  // Leaflet's latLngToLayerPoint rounds each vertex. Preserve subpixel
  // coordinates until SVG painting so close vertices retain their direction.
  function projectPath(map,path) {
    const origin = map.getPixelOrigin();
    return path.map(ll => map.project(ll).subtract(origin));
  }
  function offset(points,pixels) {
    return points.map((point,i) => {
      const a = points[i-1] || point, b = points[i+1] || point;
      const dx = b.x-a.x, dy = b.y-a.y, length = Math.hypot(dx,dy) || 1;
      return {x:point.x-pixels*dy/length,y:point.y+pixels*dx/length};
    });
  }
  // Project each continuous run once so both sides of every color boundary
  // use exactly the same screen coordinate, including on a bend.
  function projectLines(map,lines,shift) {
    const result = [];
    for (let i=0;i<lines.length;) {
      const path = [...lines[i].path];
      let j = i+1;
      while (j<lines.length && lines[j].route===lines[i].route && lines[j].dir===lines[i].dir && lines[j].start===lines[j-1].stop) {
        path.push(...lines[j].path.slice(1));
        j++;
      }
      const xy = offset(projectPath(map,path),shift);
      let start = 0;
      for (;i<j;i++) {
        const p = lines[i];
        result.push({...p,xy:xy.slice(start,start+p.path.length)});
        start += p.path.length-1;
      }
    }
    return result;
  }
  function nearest(points,q) {
    let best = {d:Infinity};
    for (let i=1; i<points.length; i++) {
      const a = points[i-1], b = points[i], dx = b.x-a.x, dy = b.y-a.y;
      const t = Math.min(1,Math.max(0,((q.x-a.x)*dx+(q.y-a.y)*dy)/(dx*dx+dy*dy || 1)));
      const d = Math.hypot(q.x-a.x-t*dx,q.y-a.y-t*dy);
      if (d < best.d) best = {d,i,t};
    }
    return best;
  }
  function inspectLine(p,q) {
    const {d,i,t} = nearest(p.xy,q);
    if (p.route) return {dir:p.dir,d,route:p.route,label:p.label,speed:p.speed.toFixed(1),
      baseline:p.baseline.toFixed(1),source:"Station "+p.station+" · Estimated extent"};
    if (p.closure) return {dir:p.dir,d,closure:p.closure};
    const m = p.meters[i-1]+t*(p.meters[i]-p.meters[i-1]);
    const value = interpolate(p.a,p.b,m);
    const source = value.id ? "Station "+value.id+" · "+value.observed+"% observed"+
      (value.observed < 100 ? " (partly estimated)" : "") :
      "Estimated between stations "+p.a.id+" and "+p.b.id+
      " · "+p.a.observed+"% and "+p.b.observed+"% observed";
    return {dir:p.dir,d,source,speed:value.speed.toFixed(1),baseline:value.baseline.toFixed(1),
      label:band(value).label};
  }
  // Source-controlled cutover only after archive validation and Worker approval.
  const live = false;
  const maxAge = 15*60000;
  function monitor(roads,show,host=window,now=Date.now) {
    let current,expiry,interval,latest=0,publication=0,stopped=false,snapshot;
    function clear() {
      snapshot=null;
      host.clearTimeout(expiry);
      show([],null);
    }
    function paint() {
      host.clearTimeout(expiry);
      const {reported,barriers,end,stations} = snapshot;
      const time=now();
      if (time>=reported+maxAge || time<reported) return clear();
      const speeds=end && time<end+maxAge && time>=end;
      const next=segments(roads,speeds?stations:[],barriers);
      const until=speeds ? Math.min(end,reported) : reported;
      expiry=host.setTimeout(expire,until+maxAge-time);
      show(next,speeds && stations.length?end:null,reported,barriers.some(b=>b.state==="unknown"));
    }
    function expire() {
      if (snapshot && (now()>=snapshot.reported+maxAge ||
          (snapshot.end && now()>=snapshot.end+maxAge))) paint();
    }
    async function refresh() {
      if (stopped) return;
      expire();
      current?.abort();
      const controller = current = new AbortController();
      const timeout = host.setTimeout(()=>controller.abort(),20000);
      try {
        const response = await host.fetch("/api/traffic/sr4",{
          signal:controller.signal,cache:"no-store",credentials:"omit",referrerPolicy:"no-referrer",
          mode:"same-origin",redirect:"error"
        });
        if (controller.signal.aborted || controller!==current) return;
        if (!response.ok) return clear();
        const data = await response.json();
        if (controller.signal.aborted || controller!==current) return;
        const {reported,barriers,end,stations}=data;
        if (!Number.isSafeInteger(reported) || reported<publication || reported>now() ||
            now()-reported>=maxAge || !Array.isArray(stations) || !Array.isArray(barriers) ||
            barriers.some(b=>!["E","W"].includes(b.dir) || !["unknown","closed"].includes(b.state) ||
              !Number.isFinite(b.start) || !Number.isFinite(b.stop) || b.start<0 || b.start>=b.stop ||
              b.stop>measure(roads[b.dir]).at(-1).meters)) return clear();
        publication=reported;
        if (!Number.isSafeInteger(end) || end%300000 || end<latest || end>now() ||
            now()-end>=maxAge) data.end=null;
        else latest=end;
        snapshot=data;
        paint();
      } catch {
        if (controller===current) clear();
      } finally {
        host.clearTimeout(timeout);
      }
    }
    host.addEventListener("online",refresh);
    host.addEventListener("pageshow",refresh);
    host.document.addEventListener("visibilitychange",expire);
    interval = host.setInterval(refresh,300000);
    refresh();
    return () => {
      stopped = true;
      current?.abort();
      current = null;
      host.clearTimeout(expiry);
      host.clearInterval(interval);
      host.removeEventListener("online",refresh);
      host.removeEventListener("pageshow",refresh);
      host.document.removeEventListener("visibilitychange",expire);
    };
  }
  if (typeof module !== "undefined" && module.exports) {
    module.exports = {regionalLines,sampleClosure,monitor,classify,segments,layerEvents,projectPath,offset,nearest,inspectLine,projectLines};
    return;
  }
  const panel = document.getElementById("map-control-panel");
  const launch = document.createElement("button");
  launch.type = "button";
  launch.className = "traffic-toggle";
  launch.title = "Traffic";
  launch.setAttribute("aria-label", launch.title);
  launch.setAttribute("aria-haspopup", "dialog");
  launch.innerHTML = '<svg width="28" height="28" viewBox="0 0 28 28" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round" aria-hidden="true"><path d="M4 19v-6l3-7h14l3 7v6H4Zm0-6h20M6 19v4m16-4v4M7 16h3m8 0h3"/></svg>';
  panel.insertBefore(launch, panel.querySelector(".gps-instrument-toggle"));
  const dialog = document.createElement("dialog");
  dialog.className = "gps-suite-dialog street-search traffic-dialog";
  dialog.setAttribute("aria-labelledby","traffic-heading");
  dialog.innerHTML = `
    <header><h2 id="traffic-heading">Traffic</h2>
      <button class="gps-dialog-button" aria-label="Close traffic">×</button></header>
    <p class="traffic-status" role="status"></p>
    <section class="traffic-settings">
      <label><input type="checkbox">Show Traffic</label>
      <button class="gps-dialog-button">View SR-4</button>
      ${live ? "" : '<button class="gps-dialog-button regional-view">View region</button>'}
      <div class="traffic-key">${(live ? bands : bands.slice(2)).map(([,color,label]) =>
        '<span><i style="background:'+color+'"></i>'+label+'</span>').join("")}
        ${live ? '<span><i class="closure-key"></i>Road closed</span>' : ''}</div>
      <p>${live ? "Antioch to Concord" : "Napa to Monterey and east to Tracy. Only slowdowns are colored. Blank roads may lack data."} Tap a line for details.</p>
    </section>
    <div class="traffic-details" hidden></div>
    <footer><a href="https://pems.dot.ca.gov/" target="_blank" rel="noopener noreferrer">Caltrans PeMS</a>
      ${live ? '· <a href="https://cwwp2.dot.ca.gov/lane-closure.html" target="_blank" rel="noopener noreferrer">Caltrans LCS</a>' : '· State Highway Network'}
      · Five-minute averages · Route and ETA unchanged</footer>`;
  document.body.append(dialog);
  const find = selector => dialog.querySelector(selector);
  const toggle = find("input"), fit = find("section button"), status = find(".traffic-status");
  const details = find(".traffic-details"), settings = find("section");
  const active = () => !!streetMap?.active();
  const svg = L.SVG.create("svg");
  svg.setAttribute("class","traffic-lines leaflet-zoom-hide");
  svg.setAttribute("aria-hidden","true");
  L.DomEvent.disableClickPropagation(svg);
  let request, lines, stamp, reportTime, uncertain, geometry, stop, drawn = [], zooming = false;
  function describe() {
    if (live) {
      const time = new Date(stamp).toLocaleTimeString("en-US",{
        timeZone:"America/Los_Angeles",hour:"numeric",minute:"2-digit"});
      status.textContent = !toggle.checked ? "Show Traffic to check SR-4 speeds." :
        !reportTime ? "Traffic unavailable · Retrying automatically" :
        (stamp ? "Speeds through "+time+" PT · "+Math.floor((Date.now()-stamp)/60000)+" min ago" :
          "Speeds unavailable")+" · Closure report "+Math.floor((Date.now()-reportTime)/60000)+
          " min ago"+(uncertain ? " · Unconfirmed sections hidden" : "");
      return;
    }
    const time = new Date(stamp).toLocaleString("en-US",{timeZone:"America/Los_Angeles",
      month:"short",day:"numeric",year:"numeric",hour:"numeric",minute:"2-digit"});
    status.textContent = "Historical sample · "+time+" PT";
  }
  function inspect(event,selected) {
    if (dialog.open || !active()) return;
    const q = map.mouseEventToLayerPoint(event);
    const near = drawn.map(p=>inspectLine(p,q)).filter(p=>p.d<=22)
      .sort((a,b)=>Number(!!b.closure)-Number(!!a.closure) || a.d-b.d);
    if (near.length && near[0].route) {
      const route = near[0].route;
      for (let i=near.length-1;i>0;i--) if (near[i].route!==route) near.splice(i,1);
    }
    if (selected) near.unshift({dir:selected.dir,closure:selected});
    if (!near.length) return;
    const seen = new Set();
    details.replaceChildren();
    for (const p of near) {
      if (seen.has(p.dir)) continue;
      seen.add(p.dir);
      const article = document.createElement("article");
      const title = document.createElement("strong"), value = document.createElement("p");
      const direction = ({E:"Eastbound",W:"Westbound",N:"Northbound",S:"Southbound"})[p.dir];
      if (p.closure) {
        const c = p.closure;
        const since = new Date(c.since).toLocaleString("en-US",{timeZone:"America/Los_Angeles",
          month:"short",day:"numeric",year:"numeric",hour:"numeric",minute:"2-digit"});
        title.textContent = direction+" · All lanes closed";
        value.textContent = c.from+" to "+c.to+(c.place?", "+c.place:"")+" · "+c.reason+" · Confirmed "+since+" PT";
      } else {
        title.textContent = direction+" · "+p.speed+" mph · "+p.label;
        value.textContent = p.source+" · Estimated free flow "+p.baseline+" mph";
      }
      article.append(title,value);
      details.append(article);
    }
    settings.hidden = true;
    details.hidden = false;
    const route = near[0].route || 4;
    const prefix = [5,80,205,280,580,680,880].includes(route) ? "I-" : route===101 ? "US " : "SR-";
    find("h2").textContent = prefix+route+" traffic";
    describe();
    dialog.showModal();
  }
  function closureSign(p) {
    const m = (p.start+p.stop)/2;
    const i = p.meters.findIndex(v=>v>=m);
    const t = (m-p.meters[i-1])/(p.meters[i]-p.meters[i-1]);
    const a = p.xy[i-1], b = p.xy[i];
    const sign = L.SVG.create("g");
    sign.setAttribute("class","closure-sign");
    sign.setAttribute("transform","translate("+(a.x+t*(b.x-a.x))+" "+(a.y+t*(b.y-a.y))+")");
    sign.innerHTML = '<circle r="22" fill="transparent"/><circle r="13" fill="#15171c"/>'+
      '<circle r="11" fill="#d71925" stroke="white" stroke-width="2"/>'+
      '<rect x="-7" y="-2" width="14" height="4" rx="1" fill="white"/>';
    sign.onclick = event=>inspect(event,p.closure);
    return sign;
  }
  function draw() {
    const fragment = document.createDocumentFragment();
    const signs = [];
    const bounds = map.getBounds().pad(.3);
    const shift = Math.min(4,Math.max(0,16-map.getZoom()));
    drawn = [];
    for (const p of projectLines(map,lines,shift)) {
      if (!bounds.intersects(L.latLngBounds(p.path))) continue;
      const xy = p.xy;
      const path = L.SVG.create("path");
      path.setAttribute("d","M"+xy.map(v=>v.x+","+v.y).join("L"));
      if (p.closure) {
        const base = path.cloneNode();
        base.setAttribute("class","closure-base");
        path.setAttribute("class","closure-stripes");
        fragment.append(base);
        signs.push(closureSign(p));
      } else path.setAttribute("stroke",p.color);
      const hit = path.cloneNode();
      hit.setAttribute("class","traffic-hit");
      hit.onclick = path.onclick = event=>inspect(event,p.closure);
      fragment.append(path,hit);
      drawn.push(p);
    }
    for (const sign of signs) fragment.append(sign);
    svg.replaceChildren(fragment);
  }
  const Traffic = L.Layer.extend({
    getAttribution() { return '<a href="https://pems.dot.ca.gov/" target="_blank" rel="noopener noreferrer">PeMS · '+(live ? 'Recent' : 'Historical demo')+'</a>'; },
    onAdd() {
      map.getPane("overlayPane").prepend(svg);
      draw();
    },
    onRemove() { svg.remove(); svg.replaceChildren(); drawn = []; },
    getEvents() { return layerEvents(svg, draw); }
  });
  const layer = new Traffic();
  if (live) {
    map.on("zoomstart",()=>{ zooming = true; });
    map.on("moveend",()=>{ zooming = false; });
  }
  function cancel() { request?.abort(); request = null; }
  function setVisible(on) {
    toggle.checked = on;
    launch.setAttribute("aria-pressed",String(on));
    if (on) {
      layer.addTo(map);
      if (live && !stop) {
        status.textContent = "Checking SR-4 speeds…";
        stop = monitor(geometry,(next,end,reported,unknown)=>{
          if (!active() || !toggle.checked) return;
          lines = next;
          stamp = end;
          reportTime = reported;
          uncertain = unknown;
          if (!details.hidden) {
            details.replaceChildren();
            details.hidden = true;
            settings.hidden = false;
          }
          describe();
          if (!zooming) draw();
        });
      }
    } else {
      stop?.();
      stop = null;
      if (live) { lines = []; stamp = null; reportTime = null; }
      layer.remove();
    }
  }
  function sync() {
    launch.hidden = !active();
    if (!launch.hidden) return;
    cancel();
    if (dialog.open) dialog.close();
    if (toggle.checked) setVisible(false);
  }
  async function resource(name,signal) {
    const response = await fetch("assets/js/traffic-"+name+".json",{signal});
    if (!response.ok) throw Error();
    return response.json();
  }
  launch.onclick = async () => {
    if (!active() || dialog.open) return;
    find("h2").textContent = "Traffic";
    settings.hidden = true;
    details.hidden = true;
    dialog.showModal();
    if (!lines) {
      status.textContent = live ? "Loading SR-4…" : "Loading regional sample…";
      const controller = request = new AbortController();
      try {
        const sample = await resource(live ? "roads" : "regional",controller.signal);
        if (controller !== request || !active() || !dialog.open) return;
        if (live) {
          geometry = sample.roads;
          lines = [];
        } else {
          lines = regionalLines(sample);
          stamp = sample.start;
        }
      } catch {
        if (controller === request) status.textContent = "Traffic unavailable. Close and reopen to retry.";
        return;
      }
    }
    settings.hidden = false;
    describe();
  };
  toggle.onchange = () => {
    setVisible(toggle.checked && active());
    dialog.close();
  };
  function view(region) {
    if (!active()) return;
    setVisible(true);
    dialog.close();
    const extent = live ? Object.values(geometry).flat().map(([x,y])=>[y,x]) :
      region ? [[36.55,-123.10],[38.34,-121.30]] : [[37.96,-122.04],[38.04,-121.75]];
    inspectStreetView(() => map.fitBounds(L.latLngBounds(extent),
      {animate:false,maxZoom:14,padding:[38,58]}));
  }
  fit.onclick = () => view(false);
  if (!live) find(".regional-view").onclick = () => view(true);
  dialog.onclose = cancel;
  dialog.onkeydown = event => event.stopPropagation();
  find("header button").onclick = () => dialog.close();
  map.on("layeradd layerremove baselayerchange",sync);
  sync();
})();
