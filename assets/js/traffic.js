// SR-4 visual pilot. Traffic is independent of the routing and GPS clients.
(function () {
  "use strict";
  const bands = [
    [.8,"#00855e","Free flowing"], [.6,"#f6ca22","Moderate"],
    [.4,"#f58616","Slow"], [.2,"#e23332","Heavy"], [0,"#921335","Severe"]
  ];
  function classify({speed,observed,baseline}) {
    if (![speed,observed,baseline].every(Number.isFinite) || speed < 0 || speed > 120 ||
        baseline <= 0 || baseline > 120 || observed < 50 || observed > 100) return null;
    const [,color,label] = bands.find(([limit]) => speed/baseline >= limit);
    return {color,label};
  }
  // Match the local metric used to snap the PeMS stations in snapshot.mjs.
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
  // Share the midpoint for nearby readings. Stop after a quarter mile at
  // coverage edges or where the next same-direction sensor is over a mile away.
  function reach(gap) { return gap <= 1609.344 ? gap/2 : 402.336; }
  function segments(roads,stations) {
    const result = [];
    for (const dir of ["E","W"]) {
      const road = measure(roads[dir]);
      const end = road.at(-1).meters;
      const points = stations.filter(p => p.dir === dir && classify(p) &&
        Number.isFinite(p.meters) && p.meters >= 0 && p.meters <= end).sort((a,b)=>a.meters-b.meters);
      points.forEach((p,i) => {
        const start = Math.max(0,p.meters-reach(p.meters-points[i-1]?.meters));
        const stop = Math.min(end,p.meters+reach(points[i+1]?.meters-p.meters));
        const path = [position(road,start), ...road.filter(v=>v.meters>start && v.meters<stop),
          position(road,stop)].map(v=>[v.lat,v.lon]);
        result.push({...p,...classify(p),path,start,stop});
      });
    }
    return result;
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
  function distance(points,q) {
    let best = Infinity;
    for (let i=1; i<points.length; i++) {
      const a = points[i-1], b = points[i], dx = b.x-a.x, dy = b.y-a.y;
      const t = Math.min(1,Math.max(0,((q.x-a.x)*dx+(q.y-a.y)*dy)/(dx*dx+dy*dy || 1)));
      best = Math.min(best,Math.hypot(q.x-a.x-t*dx,q.y-a.y-t*dy));
    }
    return best;
  }
  if (typeof module !== "undefined" && module.exports) {
    module.exports = {classify,segments,layerEvents,projectPath,offset,distance};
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
      <div class="traffic-key">${bands.map(([,color,label]) =>
        '<span><i style="background:'+color+'"></i>'+label+'</span>').join("")}</div>
      <p>Antioch to Concord · Gaps indicate insufficient data. Tap a line to inspect both directions where available.</p>
    </section>
    <div class="traffic-details" hidden></div>
    <footer><a href="https://pems.dot.ca.gov/" target="_blank" rel="noopener noreferrer">Caltrans PeMS</a>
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
  let request, lines, stamp, drawn = [];
  function describe() {
    const hours = Math.floor((Date.now()-Date.parse(stamp))/3600000);
    const age = hours >= 48 ? Math.floor(hours/24)+" days old" : hours+" hours old";
    const time = new Date(stamp).toLocaleString("en-US",{timeZone:"America/Los_Angeles",
      month:"short",day:"numeric",year:"numeric",hour:"numeric",minute:"2-digit"});
    status.textContent = "Sample only · "+time+" PT · "+age;
  }
  function inspect(event) {
    if (dialog.open || !active()) return;
    const q = map.mouseEventToLayerPoint(event);
    const near = drawn.map(p=>({...p,d:distance(p.xy,q)})).filter(p=>p.d<=22).sort((a,b)=>a.d-b.d);
    if (!near.length) return;
    const seen = new Set();
    details.replaceChildren();
    for (const p of near) {
      if (seen.has(p.dir)) continue;
      seen.add(p.dir);
      const article = document.createElement("article");
      const title = document.createElement("strong"), value = document.createElement("p");
      title.textContent = (p.dir === "E" ? "Eastbound" : "Westbound")+" · "+p.speed+" mph · "+p.label;
      value.textContent = "Estimated free flow "+p.baseline+" mph · "+p.observed+"% observed"+
        (p.observed < 100 ? " (partly estimated)" : "")+" · Station "+p.id;
      article.append(title,value);
      details.append(article);
    }
    settings.hidden = true;
    details.hidden = false;
    find("h2").textContent = "SR-4 traffic";
    describe();
    dialog.showModal();
  }
  function draw() {
    const fragment = document.createDocumentFragment();
    const bounds = map.getBounds().pad(.3);
    const shift = Math.min(4,Math.max(0,16-map.getZoom()));
    drawn = [];
    for (const p of lines) {
      if (!bounds.intersects(L.latLngBounds(p.path))) continue;
      const xy = offset(projectPath(map,p.path),shift);
      const path = L.SVG.create("path");
      path.setAttribute("d","M"+xy.map(v=>v.x+","+v.y).join("L"));
      path.setAttribute("stroke",p.color);
      const hit = path.cloneNode();
      hit.setAttribute("class","traffic-hit");
      hit.onclick = path.onclick = inspect;
      fragment.append(path,hit);
      drawn.push({...p,xy});
    }
    svg.replaceChildren(fragment);
  }
  const Traffic = L.Layer.extend({
    getAttribution() { return '<a href="https://pems.dot.ca.gov/" target="_blank" rel="noopener noreferrer">PeMS · Sample</a>'; },
    onAdd() {
      map.getPane("overlayPane").prepend(svg);
      draw();
    },
    onRemove() { svg.remove(); svg.replaceChildren(); drawn = []; },
    getEvents() { return layerEvents(svg, draw); }
  });
  const layer = new Traffic();
  function cancel() { request?.abort(); request = null; }
  function setVisible(on) {
    toggle.checked = on;
    launch.setAttribute("aria-pressed",String(on));
    if (on) layer.addTo(map);
    else layer.remove();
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
      status.textContent = "Loading SR-4 sample…";
      const controller = request = new AbortController();
      try {
        const [{roads},sample] = await Promise.all(["roads","archive"].map(n=>resource(n,controller.signal)));
        if (controller !== request || !active() || !dialog.open) return;
        const result = segments(roads,sample.stations);
        if (!result.length || !Number.isFinite(Date.parse(sample.start))) throw Error();
        lines = result;
        stamp = sample.start;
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
  fit.onclick = () => {
    if (!active()) return;
    setVisible(true);
    dialog.close();
    inspectStreetView(() => map.fitBounds(L.latLngBounds(lines.flatMap(p=>p.path)),
      {animate:false,maxZoom:14,padding:[38,58]}));
  };
  dialog.onclose = cancel;
  dialog.onkeydown = event => event.stopPropagation();
  find("header button").onclick = () => dialog.close();
  map.on("layeradd layerremove baselayerchange",sync);
  sync();
})();
