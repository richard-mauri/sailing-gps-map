/* Transient online waypoint chart layer and Info picker. */
(function(){
  "use strict";
  const W=globalThis.GpsWaypoints,P=globalThis.GpsOnlineWaypoints;
  const pane=map.createPane("onlineWaypointPane");
  pane.style.zIndex="590";
  const group=L.layerGroup().addTo(map);
  let picker=null,draft=[],lastMeta=null;
  const messages={off:"",loading:"Loading online waypoints…",select:"Select up to four categories.",unavailable:"Online waypoints are unavailable.",invalid:"Online waypoint response could not be verified.",network:"Online waypoints could not be loaded.",limited:"Too many requests. Wait briefly, then retry.",offline:"Offline — online waypoints unavailable.",retry:"Connection restored. Retry to browse.",zoom:"Zoom in to browse this area.",moving:"Waiting for the chart to settle…",empty:"No online waypoints in this area.",partial:"Some categories are unavailable.",truncated:"Results limited. Zoom in or select fewer categories.",ready:""};
  const node=(tag,text)=>{const n=document.createElement(tag);if(text!==undefined)n.textContent=text;return n;};
  const bounds=()=>{if(!map._loaded)return null;const b=map.getBounds();return {west:b.getWest(),south:b.getSouth(),east:b.getEast(),north:b.getNorth()};};
  const controller=P.create({W,fetcher:(...a)=>fetch(...a),origin:location.origin,online:()=>navigator.onLine!==false,changed:sync});
  const badge=L.control({position:"topleft"});
  let badgeNode=null,badgeStatus=null,badgeLink=null;
  badge.onAdd=()=>{
    badgeNode=node("div");badgeNode.className="online-waypoint-badge";badgeNode.hidden=true;
    badgeStatus=node("div");badgeStatus.setAttribute("role","status");
    badgeLink=node("a","Data sources & licenses");badgeLink.href=controller.attribution;badgeLink.target="_blank";badgeLink.rel="noopener noreferrer";
    badgeNode.append(badgeStatus,badgeLink);
    L.DomEvent.disableClickPropagation(badgeNode);L.DomEvent.disableScrollPropagation(badgeNode);
    return badgeNode;
  };
  badge.addTo(map);
  function describe(s){
    const count=s.records.length;
    return s.code==="ready"?count+" online waypoint"+(count===1?"":"s"):
      (s.code==="truncated"||s.code==="partial")?count+" shown. "+messages[s.code]:messages[s.code]||"";
  }
  function inspect(w,marker){
    const wrap=node("div");wrap.className="online-waypoint-detail";
    wrap.append(node("strong",w.name),node("div",W.categories[w.category].label),node("div",w.lat.toFixed(6)+", "+w.lon.toFixed(6)),node("p",w.notes),node("p","Location, access and hours are unverified. Not for navigation."));
    const a=node("a","Data sources & licenses");a.href=controller.attribution;a.target="_blank";a.rel="noopener noreferrer";wrap.append(a);
    const button=node("button","Load waypoint");button.type="button";button.className="gps-dialog-button";
    const status=node("div");status.setAttribute("role","status");
    const before=W.read(localStorage);
    if(!before.ok||before.records.some(x=>x.id===w.id||W.duplicateKey(x)===W.duplicateKey(w))){button.disabled=true;status.textContent=before.ok?"Already loaded":before.error;}
    button.onclick=()=>{
      // Stale popup or viewport must never import a superseded result.
      if(!controller.snapshot().records.includes(w)){status.textContent="Waypoint is no longer in the current results.";button.disabled=true;return;}
      const outcome=P.loadOne(W,localStorage,w);
      if(!outcome.ok){status.textContent=outcome.error;return;}
      marker.closePopup();globalThis.refreshLoadedWaypoints?.();
      if(outcome.visibilityFailed)gpsDialog({icon:"warning",title:"Online waypoints",text:"Waypoint loaded, but category visibility could not be saved."});
    };
    wrap.append(button,status);
    marker.bindPopup(wrap,{autoPan:false,maxWidth:260}).openPopup();
  }
  function render(s){
    group.clearLayers();
    const loaded=W.read(localStorage);
    const ids=new Set(loaded.records.map(w=>w.id)),duplicates=new Set(loaded.records.map(W.duplicateKey));
    for(const w of s.records){
      if(ids.has(w.id)||duplicates.has(W.duplicateKey(w)))continue;
      const c=W.categories[w.category];
      const icon=L.divIcon({className:"gps-waypoint-icon online-waypoint-icon",html:'<span style="background:'+c.color+'">'+c.icon+'</span>',iconSize:[26,26],iconAnchor:[13,13]});
      const marker=L.marker([w.lat,w.lon],{pane:"onlineWaypointPane",icon,title:w.name,alt:w.name,bubblingMouseEvents:false,rotation:0,rotateWithView:false});
      marker.on("click",()=>inspect(w,marker));marker.addTo(group);
    }
  }
  function drawPicker(s){
    if(!picker?.isConnected||!picker.open)return;
    const list=picker.querySelector("#online-waypoint-categories"),status=picker.querySelector("#online-waypoint-picker-status"),done=picker.querySelector("#online-waypoint-done"),retry=picker.querySelector("#online-waypoint-picker-retry");
    status.textContent=s.code==="select"||s.meta?.available?draft.length+" of 4 selected":describe(s);
    retry.hidden=s.code==="loading"||!!s.meta?.available;
    if(lastMeta!==s.meta||!list.children.length){
      lastMeta=s.meta;draft=draft.filter(k=>s.meta?.keys.includes(k));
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
  function sync(s){
    render(s);
    if(badgeNode){badgeNode.hidden=!s.enabled;badgeStatus.textContent=describe(s);badgeLink.hidden=!s.meta?.available;}
    const infoStatus=document.getElementById("online-waypoint-status"),stop=document.getElementById("online-waypoint-stop"),retry=document.getElementById("online-waypoint-retry");
    if(infoStatus)infoStatus.textContent=s.enabled?describe(s):"";
    if(stop)stop.hidden=!s.enabled;
    if(retry)retry.hidden=!s.enabled||!["network","invalid","limited","unavailable","retry","offline"].includes(s.code);
    drawPicker(s);
  }
  function bind(){
    const open=document.getElementById("online-waypoint-open");
    picker=document.getElementById("online-waypoint-dialog");if(!open||!picker)return;
    open.onclick=()=>{
      const s=controller.snapshot();draft=[...s.selected];lastMeta=null;
      picker.showModal();picker.querySelector("h2").focus();
      if(!s.meta||!s.meta.available)controller.refresh();else drawPicker(s);
    };
    picker.querySelector("#online-waypoint-done").onclick=()=>{
      if(controller.show(draft,bounds()))picker.close();
    };
    picker.querySelector("#online-waypoint-cancel").onclick=()=>picker.close();
    picker.querySelector("#online-waypoint-picker-retry").onclick=()=>controller.refresh();
    picker.onclose=()=>{if(open.isConnected)open.focus();};
    picker.onkeydown=e=>e.stopPropagation();
    document.getElementById("online-waypoint-stop").onclick=()=>controller.stop();
    document.getElementById("online-waypoint-retry").onclick=()=>controller.refresh();
    sync(controller.snapshot());
  }
  map.on("movestart zoomstart",()=>controller.moving());
  map.on("moveend zoomend",()=>controller.moved(bounds()));
  window.addEventListener("offline",()=>controller.offline());
  window.addEventListener("online",()=>controller.reconnected());
  window.addEventListener("gps-loaded-waypoints-changed",()=>render(controller.snapshot()));
  globalThis.bindOnlineWaypointInfo=bind;
})();
