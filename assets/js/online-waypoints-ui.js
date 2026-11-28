/* Transient online waypoint chart layer and Info picker. */
(function(){
  "use strict";
  const W=globalThis.GpsWaypoints,P=globalThis.GpsOnlineWaypoints;
  const pane=map.createPane("onlineWaypointPane");
  pane.style.zIndex="590";
  const group=L.layerGroup().addTo(map);
  let picker=null,draft=[],lastMeta=null;
  const visibleRecords=new Set();
  const messages={off:"",loading:"Loading online waypoints…",select:"Select up to four categories.",unavailable:"Online waypoints are unavailable. Reopen Browse online waypoints later.",invalid:"Online waypoint response could not be verified. Reopen Browse online waypoints.",network:"Online waypoints could not be loaded. Reopen Browse online waypoints.",limited:"Too many requests. Wait briefly before reopening Browse online waypoints.",offline:"Offline — online waypoints unavailable.",retry:"Connection restored. Reopen Browse online waypoints.",zoom:"Zoom in to browse this area.",moving:"Waiting for the chart to settle…",empty:"No online waypoints in this area.",partial:"Some categories are unavailable.",truncated:"Results limited. Zoom in or select fewer categories.",ready:""};
  const node=(tag,text)=>{const n=document.createElement(tag);if(text!==undefined)n.textContent=text;return n;};
  const bounds=()=>{if(!map._loaded)return null;const b=map.getBounds();return {west:b.getWest(),south:b.getSouth(),east:b.getEast(),north:b.getNorth()};};
  const controller=P.create({W,fetcher:(...a)=>fetch(...a),origin:location.origin,online:()=>navigator.onLine!==false,changed:sync});
  const badge=L.control({position:"topleft"});
  let badgeNode=null,badgeStatus=null,badgeLink=null;
  badge.onAdd=()=>{
    badgeNode=node("div");badgeNode.className="online-waypoint-badge";badgeNode.hidden=true;
    badgeStatus=node("div");badgeStatus.setAttribute("role","status");
    badgeLink=node("button","Overture Maps · Foursquare · AllThePlaces");badgeLink.type="button";badgeLink.className="online-waypoint-credit";badgeLink.title="Open Source Credits";badgeLink.onclick=()=>showCredits();
    badgeNode.append(badgeStatus,badgeLink);
    L.DomEvent.disableClickPropagation(badgeNode);L.DomEvent.disableScrollPropagation(badgeNode);
    return badgeNode;
  };
  badge.addTo(map);
  function describe(s){
    const count=visibleRecords.size,total=s.records.length;
    const label=count===total?count+" online waypoint"+(count===1?"":"s"):count+" of "+total+" online waypoints shown";
    return s.code==="ready"?label:
      (s.code==="truncated"||s.code==="partial")?label+". "+messages[s.code]:messages[s.code]||"";
  }
  function inspect(w){
    // Inspection is read-only and centered. A map popup auto-pan would
    // invalidate the viewport and discard its own marker during movement.
    if(!visibleRecords.has(w)||!controller.snapshot().records.includes(w))return;
    const wrap=node("div");wrap.className="online-waypoint-detail";
    wrap.append(node("div",W.categories[w.category].label),
      node("div",w.lat.toFixed(6)+", "+w.lon.toFixed(6)));
    const url=P.website(w.website);
    if(url){const a=node("a",url);a.href=url;a.target="_blank";a.rel="noopener noreferrer";a.referrerPolicy="no-referrer";a.className="online-waypoint-website";wrap.append(a);}
    gpsDialog({titleText:w.name,html:wrap,confirmButtonText:"Close"});
  }
  function render(s){
    group.clearLayers();visibleRecords.clear();
    const filter=new Set(W.readFilter(localStorage));
    const loaded=W.read(localStorage);
    const ids=new Set(loaded.records.map(w=>w.id)),duplicates=new Set(loaded.records.map(W.duplicateKey));
    for(const w of s.records){
      if(!filter.has(w.category)||ids.has(w.id)||duplicates.has(W.duplicateKey(w)))continue;
      const c=W.categories[w.category];
      const icon=L.divIcon({className:"gps-waypoint-icon online-waypoint-icon",html:'<span style="background:'+c.color+'">'+c.icon+'</span>',iconSize:[26,26],iconAnchor:[13,13]});
      const marker=L.marker([w.lat,w.lon],{pane:"onlineWaypointPane",icon,title:w.name,alt:w.name,bubblingMouseEvents:false,rotation:0,rotateWithView:false});
      marker.on("click",()=>inspect(w));marker.addTo(group);visibleRecords.add(w);
    }
  }
  function drawPicker(s){
    if(!picker?.isConnected||!picker.open)return;
    const list=picker.querySelector("#online-waypoint-categories"),status=picker.querySelector("#online-waypoint-picker-status"),done=picker.querySelector("#online-waypoint-done");
    status.textContent=s.code==="select"||s.meta?.available?draft.length+" of 4 selected":describe(s);
    if(lastMeta!==s.meta||!list.children.length){
      lastMeta=s.meta;if(s.meta?.available)draft=draft.filter(k=>s.meta.keys.includes(k));
      list.replaceChildren();
      for(const k of [...P.KEYS].sort((a,b)=>W.categories[a].label.localeCompare(W.categories[b].label,"en"))){
        const c=W.categories[k],label=node("label"),input=node("input"),icon=node("span",c.icon),name=node("span",c.label+(s.meta&&!s.meta.keys.includes(k)?" — unavailable":""));
        input.type="checkbox";input.value=k;input.checked=draft.includes(k);
        icon.className="waypoint-category-icon";icon.style.backgroundColor=c.color;icon.setAttribute("aria-hidden","true");
        input.onchange=()=>{draft=input.checked?[...draft,k]:draft.filter(x=>x!==k);drawPicker(controller.snapshot());};
        label.append(input,icon,name);list.append(label);
      }
    }
    for(const input of list.querySelectorAll("input")){
      input.checked=draft.includes(input.value);
      input.disabled=!s.meta?.keys.includes(input.value)||(draft.length>=4&&!input.checked);
    }
    done.disabled=!s.meta?.available||draft.length===0||draft.length>4;
    if(s.meta?.available)status.textContent=draft.length+" of 4 selected";
  }
  const hasMarine=s=>location.origin===P.LOOPBACK&&s.meta?.sources?.some(v=>v.name==="California State Parks/DBW");
  function sync(s){
    render(s);
    if(badgeNode){badgeNode.hidden=!s.enabled;badgeStatus.textContent=describe(s);badgeLink.hidden=visibleRecords.size===0;badgeLink.textContent=hasMarine(s)?"Overture · Foursquare · AllThePlaces · © OpenStreetMap contributors · DBW":"Overture Maps · Foursquare · AllThePlaces";}
    const infoStatus=document.getElementById("online-waypoint-status"),stop=document.getElementById("online-waypoint-stop");
    if(infoStatus)infoStatus.textContent=s.enabled?describe(s):"";
    if(stop)stop.hidden=!s.enabled;
    drawPicker(s);
  }
  function bind(){
    const open=document.getElementById("online-waypoint-open");
    picker=document.getElementById("online-waypoint-dialog");if(!open||!picker)return;
    open.onclick=()=>{
      const s=controller.snapshot();draft=[...s.selected];lastMeta=null;
      picker.showModal();picker.querySelector("h2").focus();
      controller.openBrowse();
    };
    picker.querySelector("#online-waypoint-done").onclick=()=>{
      if(controller.show(draft,bounds()))picker.close();
    };
    picker.querySelector("#online-waypoint-cancel").onclick=()=>picker.close();
    picker.onclose=()=>{if(open.isConnected)open.focus();};
    picker.onkeydown=e=>e.stopPropagation();
    document.getElementById("online-waypoint-stop").onclick=()=>controller.stop();
    sync(controller.snapshot());
  }
  map.on("movestart zoomstart",()=>controller.moving());
  map.on("moveend zoomend",()=>controller.moved(bounds()));
  window.addEventListener("offline",()=>controller.offline());
  window.addEventListener("online",()=>controller.reconnected());
  window.addEventListener("gps-loaded-waypoints-changed",()=>sync(controller.snapshot()));
  globalThis.hasLocalMarinePOI=()=>!!hasMarine(controller.snapshot());
  globalThis.bindOnlineWaypointInfo=bind;
})();
