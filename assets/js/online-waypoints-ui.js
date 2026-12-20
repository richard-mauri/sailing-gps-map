/* Transient online waypoint chart layer and Info picker. */
(function(){
  "use strict";
  const W=globalThis.GpsWaypoints,P=globalThis.GpsOnlineWaypoints;
  const pane=map.createPane("onlineWaypointPane");
  pane.style.zIndex="590";
  const group=L.layerGroup().addTo(map);
  let picker=null,draft=[],lastMeta=null;
  const visibleRecords=new Set();
  const messages={off:"",loading:"Loading online waypoints…",select:"Select up to four categories.",unavailable:"Online waypoints are unavailable. Reopen Browse online waypoints later.",invalid:"Online waypoint response could not be verified. Reopen Browse online waypoints.",network:"Online waypoints could not be loaded. Reopen Browse online waypoints.",limited:"Too many requests. Wait briefly before reopening Browse online waypoints.",offline:"Offline — online waypoints unavailable.",retry:"Connection restored. Reopen Browse online waypoints.",zoom:"Zoom in to load online waypoints.",moving:"Waiting for the chart to settle…",empty:"No matching online waypoints in this area.",partial:"Some categories are unavailable.",truncated:"Results limited. Zoom in or select fewer categories.",ready:""};
  const node=(tag,text)=>{const n=document.createElement(tag);if(text!==undefined)n.textContent=text;return n;};
  const bounds=()=>chartViewportBounds(map);
  const controller=P.create({W,fetcher:(...a)=>fetch(...a),origin:location.origin,online:()=>navigator.onLine!==false,changed:sync});
  let activeCredit="";
  const creditText=marine=>'<button type="button" class="map-archive-credit" title="Open Source Credits">Overture Maps · Foursquare · AllThePlaces'+(marine?' · © OpenStreetMap contributors · DBW':'')+'</button>';
  function updateCredit(s){
    const next=visibleRecords.size?creditText(hasMarine(s)):"";
    if(next===activeCredit)return;
    if(activeCredit)controls.attributionCtrl.removeAttribution(activeCredit);
    activeCredit=next;
    if(next)controls.attributionCtrl.addAttribution(next);
  }
  function waypointCount(n){return n+" online waypoint"+(n===1?"":"s");}
  function describe(s){
    const count=visibleRecords.size,total=s.loadedCount;
    if(s.code==="off")return s.unloaded==null?"":waypointCount(s.unloaded)+" unloaded.";
    if(!s.enabled)return messages[s.code]||"";
    const label=waypointCount(total)+" loaded\n"+count+" shown on chart";
    return s.code==="ready"?label:label+"\n"+(messages[s.code]||"");
  }
  function inspect(w){
    // Inspection is read-only and centered. A map popup auto-pan would
    // invalidate the viewport and discard its own marker during movement.
    if(!visibleRecords.has(w)||!controller.snapshot().records.includes(w))return;
    gpsDialog(waypointInspectionOptions(w,W.categories[w.category].label,{
      readOnly:true,website:P.website(w.website)
    }));
  }
  function openClusterList(members){
    const current=members.filter(w=>visibleRecords.has(w)&&controller.snapshot().records.includes(w));
    if(!current.length)return;
    if(current.length===1){inspect(current[0]);return;}
    const list=node("div");list.className="online-waypoint-cluster-list";
    let chosen=null;
    for(const w of [...current].sort((a,b)=>a.name.localeCompare(b.name,"en")||a.id.localeCompare(b.id))){
      const button=node("button",w.name+" — "+W.categories[w.category].label);
      button.type="button";button.className="gps-dialog-button";
      button.onclick=()=>{chosen=w;Swal.close();};
      list.append(button);
    }
    Promise.resolve(gpsDialog({title:current.length+" online waypoints",html:list,showConfirmButton:false,showCancelButton:true,cancelButtonText:"Close"})).then(()=>{if(chosen)inspect(chosen);});
  }
  function render(s){
    group.clearLayers();visibleRecords.clear();
    const filter=new Set(W.readFilter(localStorage));
    const loaded=W.read(localStorage);
    const ids=new Set(loaded.records.map(w=>w.id)),duplicates=new Set(loaded.records.map(W.duplicateKey));
    const items=[];
    for(const w of s.records){
      if(!filter.has(w.category)||ids.has(w.id)||duplicates.has(W.duplicateKey(w)))continue;
      const p=map.latLngToContainerPoint([w.lat,w.lon]);
      items.push({w,x:p.x,y:p.y});visibleRecords.add(w);
    }
    for(const members of P.cluster(items)){
      if(members.length===1){
        const w=members[0].w,c=W.categories[w.category];
        const icon=L.divIcon({className:"gps-waypoint-icon online-waypoint-icon",html:'<span style="background:'+c.color+'">'+c.icon+'</span>',iconSize:[26,26],iconAnchor:[13,13]});
        const marker=L.marker([w.lat,w.lon],{pane:"onlineWaypointPane",icon,title:w.name,alt:w.name,bubblingMouseEvents:false,rotation:0,rotateWithView:false});
        marker.on("click",()=>inspect(w));marker.addTo(group);
        continue;
      }
      const records=members.map(item=>item.w);
      const lat=records.reduce((n,w)=>n+w.lat,0)/records.length,lon=records.reduce((n,w)=>n+w.lon,0)/records.length;
      const label=records.length+" online waypoints";
      const icon=L.divIcon({className:"online-waypoint-cluster-icon",html:'<span>'+records.length+'</span>',iconSize:[38,38],iconAnchor:[19,19]});
      const marker=L.marker([lat,lon],{pane:"onlineWaypointPane",icon,title:label,alt:label,bubblingMouseEvents:false,rotation:0,rotateWithView:false});
      marker.on("click",()=>{
        if(!records.every(w=>visibleRecords.has(w)&&controller.snapshot().records.includes(w)))return;
        const box=L.latLngBounds(records.map(w=>[w.lat,w.lon]));
        const before=map.getZoom(),max=map.getMaxZoom();
        // Same list fallback as the SailingGo camera layer; exact co-location
        // cannot be resolved by zooming, even for a large group.
        if(records.length<=3||before>=max-1||box.getNorthEast().distanceTo(box.getSouthWest())<=5){openClusterList(records);return;}
        const target=Math.min(max,Math.max(before+1,map.getBoundsZoom(box.pad(.35))));
        if(!Number.isFinite(target)||target<=before){openClusterList(records);return;}
        map.setView([lat,lon],target);
      });
      marker.addTo(group);
    }
    updateCredit(s);
  }
  function drawPicker(s){
    if(!picker?.isConnected||!picker.open)return;
    const list=picker.querySelector("#online-waypoint-categories"),status=picker.querySelector("#online-waypoint-picker-status"),done=picker.querySelector("#online-waypoint-done");
    const current=bounds(),eligible=!!P.viewport(current);
    const guidance=picker.querySelector("#online-waypoint-viewport");
    const range=formatChartViewportRange(current),target=eligible?"":formatChartViewportRange(P.suggestedViewport(current),true);
    guidance.textContent=(range?"Current view: "+range+"\n":"")+(eligible?
      "Load retrieves waypoints in this view.":target?
      "Close the selector and zoom in to about "+target+" or smaller to load online waypoints.":
      "Close the selector, move to the desired area and zoom in to load online waypoints.");
    guidance.dataset.state=eligible?"ready":"zoom";
    status.textContent=s.meta?.available?draft.length+" of 4 selected":describe(s);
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
    done.disabled=!eligible||!s.meta?.available||draft.length===0||draft.length>4||navigator.onLine===false;
    if(s.meta?.available)status.textContent=draft.length+" of 4 selected";
  }
  const hasMarine=s=>s.meta?.sources?.some(v=>v.name==="California State Parks/DBW");
  function sync(s){
    render(s);
    const infoStatus=document.getElementById("online-waypoint-status"),stop=document.getElementById("online-waypoint-stop");
    if(infoStatus){infoStatus.textContent=describe(s);infoStatus.hidden=!s.enabled&&s.unloaded==null;infoStatus.dataset.state=s.code;}
    if(stop){stop.hidden=!s.enabled;stop.textContent="Unload "+waypointCount(s.loadedCount);}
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
      drawPicker(controller.snapshot());
      if(!picker.querySelector("#online-waypoint-done").disabled&&controller.show(draft,bounds()))picker.close();
    };
    picker.querySelector("#online-waypoint-cancel").onclick=()=>picker.close();
    picker.onclose=()=>{if(open.isConnected)open.focus();};
    picker.onkeydown=e=>e.stopPropagation();
    document.getElementById("online-waypoint-stop").onclick=()=>controller.stop();
    sync(controller.snapshot());
  }
  map.on("movestart zoomstart",()=>{if(!map.streetInspection)controller.moving();});
  map.on("moveend zoomend resize",()=>{if(map.streetInspection){sync(controller.snapshot());return;}controller.moved(bounds());drawPicker(controller.snapshot());});
  map.on("rotate",()=>drawPicker(controller.snapshot()));
  window.addEventListener("offline",()=>controller.offline());
  window.addEventListener("online",()=>controller.reconnected());
  window.addEventListener("gps-loaded-waypoints-changed",()=>sync(controller.snapshot()));
  globalThis.hasMarinePOI=()=>!!hasMarine(controller.snapshot());
  globalThis.bindOnlineWaypointInfo=bind;
})();
