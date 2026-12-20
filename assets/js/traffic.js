// Historical detector inspection only. No routing, GPS or live traffic requests.
(function () {
  "use strict";
  const qualities = ["Fully observed", "Partly estimated", "Fully estimated"];
  const colors = ["#bf183b", "#ed8b00", "#008264"];
  function reading(value) {
    if (!Array.isArray(value) || value.length !== 2) return null;
    const [mph, percent] = value;
    if (!Number.isFinite(mph) || mph < 0 || mph > 120 ||
        !Number.isFinite(percent) || percent < 0 || percent > 100) return null;
    return {mph, percent, quality: percent === 100 ? 0 : percent === 0 ? 2 : 1,
      color: colors[mph < 30 ? 0 : mph < 50 ? 1 : 2]};
  }
  function select(data, slot, allowed, direction) {
    const points = [];
    for (const site of data.sites) {
      const sample = reading(site.readings[slot]);
      if (!sample || !allowed[sample.quality] || (direction && site.dir !== direction)) continue;
      points.push({...site, ...sample});
    }
    return points;
  }
  function nearby(points, target) {
    return points.filter(p => p.pos.distanceTo(target) <= 21)
      .sort((a,b) => a.pos.distanceTo(target) - b.pos.distanceTo(target));
  }
  // Pinch zoom starts before Leaflet applies its animation CSS. Remove both
  // paths and hit areas immediately. Leaflet ends pans and zooms with moveend,
  // including a pinch that settles back at its original scale.
  function pointEvents(svg, draw) {
    return {zoomstart: () => svg.replaceChildren(), moveend: draw};
  }
  if (typeof module !== "undefined" && module.exports) {
    module.exports = {reading, select, nearby, pointEvents};
    return;
  }

  const panel = document.getElementById("map-control-panel");
  const launch = document.createElement("button");
  launch.type = "button";
  launch.className = "traffic-toggle";
  launch.title = "Archived traffic";
  launch.setAttribute("aria-label", launch.title);
  launch.setAttribute("aria-haspopup", "dialog");
  launch.innerHTML = '<svg width="28" height="28" viewBox="0 0 28 28" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round" aria-hidden="true"><path d="M4 19v-6l3-7h14l3 7v6H4Zm0-6h20M6 19v4m16-4v4M7 16h3m8 0h3"/></svg>';
  panel.insertBefore(launch, panel.querySelector(".gps-instrument-toggle"));

  const dialog = document.createElement("dialog");
  dialog.className = "gps-suite-dialog street-search traffic-dialog";
  dialog.setAttribute("aria-labelledby","traffic-heading");
  dialog.innerHTML = `
    <header><h2 id="traffic-heading">Archived traffic</h2>
      <button class="gps-dialog-button" aria-label="Close traffic">×</button></header>
    <p class="traffic-status" role="status"></p>
    <div class="traffic-details" hidden></div>
    <section hidden>
      <div class="traffic-fields">
        <label>Time (PT)<select aria-label="Archive time"></select></label>
        <label>Direction<select aria-label="Traffic direction">
          <option value="">All directions</option><option value="E">Eastbound</option>
          <option value="W">Westbound</option><option value="N">Northbound</option>
          <option value="S">Southbound</option></select></label>
      </div>
      <div class="traffic-quality"></div>
      <div class="traffic-key">${["Under 30","30–49","50+ mph"].map((label,i) =>
        '<span><i style="background:'+colors[i]+'"></i>'+label+'</span>').join("")}</div>
      <p class="traffic-count" role="status"></p>
      <div class="traffic-actions"><button class="gps-dialog-button">Show points</button>
        <button class="gps-dialog-button" hidden>Hide traffic</button></div>
    </section>
    <footer><a href="https://pems.dot.ca.gov/" target="_blank" rel="noopener noreferrer">Caltrans PeMS</a> · Five-minute averages. Route and ETA are unchanged.</footer>`;
  document.body.append(dialog);
  const find = selector => dialog.querySelector(selector);
  const [clock, direction] = dialog.querySelectorAll("select");
  const [show, hide] = dialog.querySelectorAll(".traffic-actions button");
  const details = find(".traffic-details");
  const status = find(".traffic-status");
  const glyphs = ["●","◆","▲"];
  find(".traffic-quality").innerHTML = qualities.map((title,i) =>
    '<label><input type="checkbox"><span aria-hidden="true">'+glyphs[i]+'</span>'+title+'<small></small></label>').join("");
  const checks = [...dialog.querySelectorAll("input")];
  let data, request, visible = [], settings;
  const active = () => !!streetMap?.active();
  const label = slot => data.date+" · "+data.hours[slot]+" PT";
  const badge = document.querySelector(".map-source-badge");
  const svg = L.SVG.create("svg");
  svg.setAttribute("class","traffic-points leaflet-zoom-hide");
  svg.setAttribute("aria-hidden","true");
  L.DomEvent.disableClickPropagation(svg);

  // One layer below route paths. Leaflet rotates the parent overlay pane.
  function draw() {
    const fragment = document.createDocumentFragment();
    for (const p of visible) {
      p.pos = map.latLngToLayerPoint([p.point[1],p.point[0]]);
      const dot = L.SVG.create("path");
      dot.setAttribute("d",["M-7 0a7 7 0 1 0 14 0a7 7 0 1 0 -14 0",
        "M0 -9L9 0L0 9L-9 0Z","M0 -9L9 7L-9 7Z"][p.quality]);
      dot.setAttribute("transform","translate("+p.pos.x+" "+p.pos.y+")");
      dot.setAttribute("fill",p.color);
      const hit = L.SVG.create("circle");
      hit.setAttribute("r","13");
      hit.setAttribute("cx",p.pos.x);
      hit.setAttribute("cy",p.pos.y);
      hit.setAttribute("fill","transparent");
      hit.onclick = dot.onclick = () => open(nearby(visible,p.pos));
      fragment.append(dot,hit);
    }
    svg.replaceChildren(fragment);
  }
  const Points = L.Layer.extend({
    onAdd() {
      map.getPane("overlayPane").prepend(svg);
      draw();
    },
    onRemove() { svg.remove(); svg.replaceChildren(); },
    getEvents() { return pointEvents(svg, draw); }
  });
  const layer = new Points();
  const options = () => [clock.selectedIndex, checks.map(box => box.checked), direction.value];
  function preview() {
    const [slot,allowed,dir] = options();
    const candidates = select(data,slot,[true,true,true],dir);
    checks.forEach((box,i) => {
      box.parentNode.querySelector("small").textContent = candidates.filter(p => p.quality === i).length;
    });
    const points = candidates.filter(p => allowed[p.quality]);
    const bounds = map.getBounds();
    const count = points.filter(p => bounds.contains([p.point[1],p.point[0]])).length;
    find(".traffic-count").textContent = count+" in view · "+points.length+" selected across six corridors";
    show.disabled = !points.length;
    return points;
  }
  function configure() {
    const [slot,allowed,dir] = settings || [2,[true,false,false],""];
    clock.selectedIndex = slot;
    direction.value = dir;
    checks.forEach((box,i) => { box.checked = allowed[i]; });
    status.textContent = data.date+" · Historical data only";
    hide.hidden = !settings;
    show.textContent = settings ? "Apply" : "Show points";
    find("section").hidden = false;
    preview();
  }
  async function open(group = []) {
    if (!active() || dialog.open) return;
    details.hidden = !group.length;
    details.replaceChildren();
    find("section").hidden = !!group.length || !data;
    dialog.showModal();
    dialog.scrollTop = 0;
    if (group.length) {
      status.textContent = label(settings[0])+" · "+group.length+" nearby";
      for (const p of group) {
        const item = document.createElement("article");
        const title = document.createElement("strong");
        title.textContent = (+p.route < 200 ? "SR-" : "I-")+p.route+" "+p.dir+" · "+p.mph+" mph";
        const info = document.createElement("p");
        info.textContent = qualities[p.quality]+" · "+p.percent+"% observed · #"+p.id;
        item.append(title,info);
        details.append(item);
      }
      return;
    }
    if (data) return configure();
    status.textContent = "Loading archived readings…";
    const controller = request = new AbortController();
    try {
      const response = await fetch("assets/js/traffic-archive.json",{signal:controller.signal});
      if (!response.ok) throw Error();
      const archive = await response.json();
      if (controller !== request || !active() || !dialog.open) return;
      if (archive.hours?.length !== 3 || !archive.sites?.length) throw Error();
      clock.replaceChildren(...archive.hours.map(hour => new Option(hour,hour)));
      data = archive;
      configure();
    } catch {
      if (controller === request) {
        data = null;
        status.textContent = "Archive unavailable. Close and reopen to retry.";
      }
    }
  }
  function clear() {
    settings = null;
    visible = [];
    delete badge.dataset.archive;
    launch.setAttribute("aria-pressed","false");
    layer.remove();
  }
  function cancel() { request?.abort(); request = null; }
  function sync() {
    launch.hidden = !active();
    if (!launch.hidden) return;
    cancel();
    if (dialog.open) dialog.close();
    if (settings) clear();
  }
  dialog.onclose = cancel;
  dialog.onchange = preview;
  dialog.onkeydown = event => event.stopPropagation();
  find("header button").onclick = () => dialog.close();
  show.onclick = () => {
    if (!active() || !data) return;
    visible = preview();
    settings = options();
    if (map.hasLayer(layer)) draw();
    else layer.addTo(map);
    badge.dataset.archive = "Archive · "+label(settings[0]);
    launch.setAttribute("aria-pressed","true");
    dialog.close();
  };
  hide.onclick = () => { clear(); dialog.close(); };
  launch.onclick = () => open();
  map.on("layeradd layerremove baselayerchange",sync);
  sync();
})();
