// Regional traffic. Traffic is independent of the routing and GPS clients.
(function () {
  "use strict";
  const bands = [
    [.4,"#f58616","Slow"], [.2,"#e23332","Heavy"], [0,"#921335","Severe"]
  ];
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
    const {d} = nearest(p.xy,q);
    return {dir:p.dir,d,route:p.route,label:p.label,speed:p.speed.toFixed(1),end:p.end,
      baseline:p.baseline.toFixed(1),source:"Station "+p.station+" · Estimated extent"};
  }
  const endpoint = "https://traffic.themauris.org/api/traffic/regional";
  const period = 300000, delayAge = 3*period, speedAge = 9*period, closureAge = 3*period;
  function noticeText(rows) {
    if (!rows) return "Checking traffic…";
    if (!rows.length) return "Traffic unavailable";
    if (rows.some(r=>r.delayed)) return "Traffic delayed";
    return rows.length<districts.length ? "Partial traffic data" : "";
  }
  const districts = ["3","4","5","10"];
  function districtData(data,now,latest) {
    if (!Array.isArray(data?.districts) || !Array.isArray(data.unavailable)) throw Error();
    const ids = [...data.unavailable,...data.districts.map(d=>d.district)];
    if (ids.length!==districts.length || !districts.every(d=>ids.includes(d))) throw Error();
    const valid = [];
    for (const row of data.districts) {
      const {district,stations,barriers,lines=[]} = row;
      const end = Date.parse(row.end), reported = Date.parse(row.reported);
      const expires = Math.min(end+speedAge,reported+closureAge);
      const prior = latest.get(district);
      if (!Number.isFinite(expires) || end%period || end>now || reported>now || expires<=now ||
          !Number.isInteger(stations) || stations<=0 || !Number.isInteger(barriers) || barriers<0 ||
          !Array.isArray(lines) || (prior && (end<prior.end || reported<prior.reported))) continue;
      try {
        const paths = lines.length ? regionalLines({start:row.end,lines}) : [];
        valid.push({district,end,reported,expires,delayed:now>=end+delayAge,lines:paths.map(p=>({...p,end,district}))});
        latest.set(district,{end,reported});
      } catch { /* Discard only the district with malformed geometry. */ }
    }
    return valid;
  }

  function monitor(show,host=window,now=Date.now) {
    let current,expiry,stopped=false,rows=[];
    const latest = new Map();
    function paint() {
      if (stopped) return;
      host.clearTimeout(expiry);
      const time=now();
      rows=rows.filter(r=>r.end<=time && r.reported<=time && time<r.expires);
      if (rows.length) {
        let next=Infinity;
        for (const row of rows) {
          row.delayed=time>=row.end+delayAge;
          next=Math.min(next,row.expires,row.delayed ? Infinity : row.end+delayAge);
        }
        expiry=host.setTimeout(paint,next-time);
      }
      show(rows.flatMap(r=>r.lines),rows);
    }
    async function refresh() {
      if (stopped) return;
      current?.abort();
      const controller=current=new AbortController();
      const timeout=host.setTimeout(()=>controller.abort(),20000);
      try {
        const response=await host.fetch(endpoint,{
          mode:"cors",credentials:"omit",cache:"no-store",referrerPolicy:"no-referrer",
          signal:controller.signal,redirect:"error"
        });
        if (!response.ok) throw Error();
        const body=await response.json();
        if (controller!==current || stopped) return;
        rows=controller.signal.aborted ? [] : districtData(body,now(),latest);
      } catch {
        if (controller!==current || stopped) return;
        rows=[];
      } finally {
        host.clearTimeout(timeout);
      }
      paint();
    }
    function resume() {
      if (!host.document.hidden) {
        paint();
        refresh();
      }
    }
    host.addEventListener("online",refresh);
    host.addEventListener("pageshow",resume);
    host.document.addEventListener("visibilitychange",resume);
    const timer=host.setInterval(refresh,period);
    refresh();
    return ()=>{
      stopped=true;
      current?.abort();
      current=null;
      host.clearTimeout(expiry);
      host.clearInterval(timer);
      host.removeEventListener("online",refresh);
      host.removeEventListener("pageshow",resume);
      host.document.removeEventListener("visibilitychange",resume);
    };
  }
  if (typeof module !== "undefined" && module.exports) {
    module.exports = {noticeText,regionalLines,districtData,monitor,layerEvents,projectPath,offset,nearest,inspectLine,projectLines};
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
      <button class="gps-dialog-button regional-view">View region</button>
      <div class="traffic-key">${bands.map(([,color,label]) =>
        '<span><i style="background:'+color+'"></i>'+label+'</span>').join("")}
        </div>
      <p>Napa to Monterey and east to Tracy. Only slowdowns are colored. Blank roads may lack data. Tap a line for details.</p>
    </section>
    <div class="traffic-details" hidden></div>
    <footer><a href="https://pems.dot.ca.gov/" target="_blank" rel="noopener noreferrer">Caltrans PeMS</a>
      · State Highway Network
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
  let lines=[], summaries=null, stop, drawn=[], zooming=false;
  function clock(ms) {
    return new Date(ms).toLocaleTimeString("en-US",{
      timeZone:"America/Los_Angeles",hour:"numeric",minute:"2-digit"
    });
  }
  const badge = document.createElement("button");
  badge.type="button";
  badge.className="traffic-notice";
  badge.setAttribute("aria-live","polite");
  badge.setAttribute("aria-haspopup","dialog");
  badge.onclick=()=>launch.click();
  L.DomEvent.disableClickPropagation(badge);
  const notice=L.control({position:"bottomright"});
  notice.onAdd=()=>badge;
  function describe() {
    const message=toggle.checked ? noticeText(summaries) : "";
    badge.hidden=!message;
    badge.textContent=message;
    if (!toggle.checked) status.textContent="Show recent slowdowns · Updates every 5 minutes";
    else if (!summaries) status.textContent="Checking traffic…";
    else if (!summaries.length) status.textContent="Traffic unavailable · Retrying automatically";
    else {
      const ends=summaries.map(d=>d.end);
      const oldest=Math.min(...ends), newest=Math.max(...ends);
      const missing=districts.filter(d=>!summaries.some(r=>r.district===d));
      status.textContent=(summaries.some(r=>r.delayed)?"Delayed · ":"")+"Speeds through "+clock(oldest)+(newest===oldest?"":" – "+clock(newest))+" PT"+
        (missing.length?" · Unavailable: "+missing.map(d=>"D"+d).join(", "):"")+
        (lines.length?"":" · No reported slowdowns");
    }
  }
  function inspect(event) {
    if (dialog.open || !active() || !toggle.checked) return;
    const q = map.mouseEventToLayerPoint(event);
    const near = drawn.map(p=>inspectLine(p,q)).filter(p=>p.d<=22)
      .sort((a,b)=>a.d-b.d);
    if (!near.length) return;
    const seen = new Set();
    details.replaceChildren();
    for (const p of near) {
      if (p.route!==near[0].route || seen.has(p.dir)) continue;
      seen.add(p.dir);
      const article = document.createElement("article");
      const title = document.createElement("strong"), value = document.createElement("p");
      const direction = ({E:"Eastbound",W:"Westbound",N:"Northbound",S:"Southbound"})[p.dir];
      title.textContent = direction+" · "+p.speed+" mph · "+p.label;
      value.textContent = (Date.now()>=p.end+delayAge?"Delayed · ":"")+clock(p.end)+" PT · "+p.source+" · Estimated free flow "+p.baseline+" mph";
      article.append(title,value);
      details.append(article);
    }
    settings.hidden = true;
    details.hidden = false;
    const route = near[0].route;
    const prefix = [5,80,205,280,580,680,780,880,980].includes(route) ? "I-" : route===101 ? "US " : "SR-";
    find("h2").textContent = prefix+route+" traffic";
    describe();
    dialog.showModal();
  }
  function draw() {
    const fragment = document.createDocumentFragment();
    const bounds = map.getBounds().pad(.3);
    const shift = Math.min(4,Math.max(0,16-map.getZoom()));
    drawn = [];
    for (const p of projectLines(map,lines,shift)) {
      if (!bounds.intersects(L.latLngBounds(p.path))) continue;
      const xy = p.xy;
      const path = L.SVG.create("path");
      path.setAttribute("d","M"+xy.map(v=>v.x+","+v.y).join("L"));
      path.setAttribute("stroke",p.color);
      const hit = path.cloneNode();
      hit.setAttribute("class","traffic-hit");
      hit.onclick = path.onclick = inspect;
      fragment.append(path,hit);
      drawn.push(p);
    }
    svg.replaceChildren(fragment);
  }
  const Traffic = L.Layer.extend({
    getAttribution() { return '<a href="https://pems.dot.ca.gov/" target="_blank" rel="noopener noreferrer">PeMS · Recent</a>'; },
    onAdd() {
      notice.addTo(map);
      map.getPane("overlayPane").prepend(svg);
      draw();
    },
    onRemove() { notice.remove(); svg.remove(); svg.replaceChildren(); drawn = []; },
    getEvents() { return layerEvents(svg, draw); }
  });
  const layer = new Traffic();
  map.on("zoomstart",()=>{ zooming=true; });
  map.on("moveend",()=>{ zooming=false; });
  function setVisible(on) {
    toggle.checked = on;
    launch.setAttribute("aria-pressed",String(on));
    describe();
    if (on) {
      layer.addTo(map);
      if (!stop) {
        stop = monitor((next,rows)=>{
          if (!active() || !toggle.checked) return;
          lines=next;
          summaries=rows;
          if (!details.hidden) {
            find("h2").textContent="Traffic";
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
      lines=[]; summaries=null;
      layer.remove();
    }
  }
  function sync() {
    launch.hidden = !active();
    if (!launch.hidden) return;
    if (dialog.open) dialog.close();
    if (toggle.checked) setVisible(false);
  }
  launch.onclick = () => {
    if (!active() || dialog.open) return;
    find("h2").textContent = "Traffic";
    settings.hidden = false;
    details.hidden = true;
    describe();
    dialog.showModal();
  };
  toggle.onchange = () => {
    setVisible(toggle.checked && active());
    dialog.close();
  };
  function view(region) {
    if (!active()) return;
    setVisible(true);
    dialog.close();
    const extent =
      region ? [[36.55,-123.10],[38.34,-121.30]] : [[37.96,-122.04],[38.04,-121.75]];
    inspectStreetView(() => map.fitBounds(L.latLngBounds(extent),
      {animate:false,maxZoom:14,padding:[38,58]}));
  }
  fit.onclick = () => view(false);
  find(".regional-view").onclick = () => view(true);
  dialog.onkeydown = event => event.stopPropagation();
  find("header button").onclick = () => dialog.close();
  map.on("layeradd layerremove baselayerchange",sync);
  sync();
})();
