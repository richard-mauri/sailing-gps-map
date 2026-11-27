/* Map and Info UI for the offline waypoint store. */
(function () {
  "use strict";
  const W = globalThis.GpsWaypoints;
  let state = W.read(localStorage);
  let filter = W.readFilter(localStorage);
  let moving = null;
  const group = L.layerGroup().addTo(map);
  const refresh = () => {
    group.clearLayers();
    for (const w of state.records) {
      if (moving?.id===w.id) continue;
      if (!filter.includes(w.category)) continue;
      const category = W.categories[w.category];
      const icon = L.divIcon({className: "gps-waypoint-icon",
        html: '<span style="background:' + category.color + '">' + category.icon + '</span>',
        iconSize: [34, 34], iconAnchor: [17, 17]});
      const marker = L.marker([w.lat, w.lon], {icon, title: w.name, alt: w.name,
        bubblingMouseEvents: false, rotation: 0, rotateWithView: false});
      marker.on("click", () => inspect(w.id));
      marker.addTo(group);
    }
    window.dispatchEvent(new Event("gps-loaded-waypoints-changed"));
  };
  const report = text => gpsDialog({icon: "warning", title: "Waypoints", text});
  function reload() { state = W.read(localStorage); filter = W.readFilter(localStorage); refresh(); }
  function apply(result) {
    if (!result.ok) { report(result.error); return false; }
    state = {ok: true, records: result.records}; refresh(); return true;
  }
  function setFilter(value) {
    const result = W.saveFilter(localStorage, value);
    if (!result.ok) return false;
    filter = result.filter; refresh(); return true;
  }

  function onlineAdapter(){
    return {type:"waypoints",label:"waypoint",plural:"Saved waypoints",section:"waypoints",limit:W.LIMIT,read:()=>W.read(localStorage),
      serialize:W.toJson, parse:W.parseJson, equal:W.equal,
      conflict:(a,b)=>a.id===b.id||W.duplicateKey(a)===W.duplicateKey(b)||navigationNameKey(a.name)===navigationNameKey(b.name),
      import(record,before){if(!navigationOnlineLocalStatus(this,record).canImport)return false;const result=W.merge(localStorage,before,[record]);return result.ok&&result.imported===1&&apply(result);},
      remove(record,before){const match=navigationOnlineLocalStatus(this,record,before).match;return !!match&&apply(W.remove(localStorage,before,match.id));}
    };
  }

  async function edit(position, id) {
    reload();
    if (!state.ok) return report(state.error);
    const before = state;
    const existing = id ? before.records.find(w => w.id === id) : null;
    if (id && !existing) return report("Waypoint no longer exists");
    if (!id && before.records.length >= W.LIMIT) return report("Waypoint collection is full");
    const lat = existing ? existing.lat : position.lat;
    const lon = existing ? existing.lon : position.lon;
    if (!W.coordinate(lat, lon)) return report("Invalid waypoint position");
    let visibilityFailed = false;
    const result = await gpsDialog({
      title: existing ? "Edit waypoint" : "Add waypoint",
      html: '<div class="waypoint-editor"><p id="wp-coordinates"></p>' + (existing ? '<label for="wp-lat">Latitude (decimal degrees)</label><input id="wp-lat" type="number" step="any" min="-90" max="90" inputmode="decimal"><label for="wp-lon">Longitude (decimal degrees)</label><input id="wp-lon" type="number" step="any" min="-180" max="180" inputmode="decimal">' : '') +
        '<label for="wp-name">Name</label><input id="wp-name" maxlength="80" class="swal2-input">' +
        '<label for="wp-category">Category</label><select id="wp-category"></select>' +
        '<label for="wp-notes">Notes (optional)</label><textarea id="wp-notes" maxlength="1000"></textarea><label class="save-view-online"><input type="checkbox" id="wp-save-online"> ' + (existing ? 'Save also' : 'Save also') + '</label></div>',
      showCancelButton: true, showCloseButton: true, confirmButtonText: "Load",
      didOpen: () => {
        const popup = Swal.getPopup();
        configureSaveAlso(popup.querySelector("#wp-save-online"));
        popup.querySelector("#wp-coordinates").textContent = lat.toFixed(6) + ", " + lon.toFixed(6);
        if(existing){popup.querySelector("#wp-lat").value=String(lat);popup.querySelector("#wp-lon").value=String(lon);}
        const nameInput = popup.querySelector("#wp-name");
        nameInput.value = existing?.name || "";
        nameInput.readOnly = !!existing;
        if(existing) nameInput.title = "Waypoint names cannot be changed";
        const syncSave = () => { Swal.getConfirmButton().disabled = !(existing?.name ?? nameInput.value).trim(); };
        nameInput.addEventListener("input", syncSave);
        syncSave();
        popup.querySelector("#wp-notes").value = existing?.notes || "";
        const select = popup.querySelector("#wp-category");
        for (const [key, cat] of Object.entries(W.categories).sort(([,a],[,b])=>a.label.localeCompare(b.label,"en"))) select.add(new Option(cat.icon + "  " + cat.label, key));
        select.value = existing?.category || "general";
      },
      preConfirm: () => {
        const popup = Swal.getPopup();
        const category = popup.querySelector("#wp-category").value;
        const latText=existing?popup.querySelector("#wp-lat").value.trim():String(lat),lonText=existing?popup.querySelector("#wp-lon").value.trim():String(lon);
        const newLat=Number(latText),newLon=Number(lonText);
        if(!latText||!lonText||!W.coordinate(newLat,newLon)){Swal.showValidationMessage("Enter valid latitude (−90 to 90) and longitude (−180 to 180)");return false;}
        const fields = {lat:newLat, lon:newLon, category, name: existing ? existing.name : popup.querySelector("#wp-name").value.trim(),
          notes: popup.querySelector("#wp-notes").value};
        const record = W.create(fields, existing?.id, existing?.created);
        if (!record) { Swal.showValidationMessage("Enter a valid name and notes"); return false; }
        const saved = W.save(localStorage, before, record, !!existing);
        if (!saved.ok) { Swal.showValidationMessage(saved.error); return false; }
        state = {ok: true, records: saved.records};
        if (!existing) {
          const visibility = W.revealNewCategory(localStorage, record.category);
          filter = visibility.filter; visibilityFailed = !visibility.ok;
        }
        refresh(); return {record,online:canUseSavedRecords() && popup.querySelector("#wp-save-online").checked};
      }
    });
    if (result.isConfirmed && visibilityFailed) await report("Waypoint loaded, but its category visibility could not be retained. Change visibility in Info.");
    if(result.isConfirmed && result.value?.online)await saveNavigationOnline(onlineAdapter(),result.value.record,true);
    return result.isConfirmed;
  }
  // Inspect does not write remotely. Check the current copy without opening a
  // second modal; the explicit Save action rechecks before any write.
  async function checkWaypointSavedCopy(w,current) {
    const online=globalThis.NavigationLibrary;
    const records=await online.listRecords("waypoints");
    if(!current())return null;
    const named=records.filter(r=>navigationNameKey(r.name)===navigationNameKey(w.name));
    if(named.length>1)return {label:"Multiple saved records use this name.",action:null};
    if(records.some(r=>r.waypointId===w.id && navigationNameKey(r.name)!==navigationNameKey(w.name)))
      return {label:"Another saved waypoint uses this identity.",action:null};
    if(named.length===1){
      const saved=W.parseJson(await online.getRecord("waypoints",named[0]));
      if(!current())return null;
      return W.equal(w,saved)?{label:"Saved copy matches this waypoint.",action:null,saved:true}:
        {label:"A different saved copy exists.",action:"replace"};
    }
    return {label:"Not saved online.",action:"save"};
  }
  async function configureInspectionSave(popup,w) {
    const button=popup.querySelector("#wp-save"),status=popup.querySelector("#wp-save-status");
    const current=()=>Swal.getPopup()===popup;
    const online=globalThis.NavigationLibrary;
    button.disabled=true;
    if(!canUseSavedRecords()){
      status.textContent=online?.hasToken()?"Saved records are busy. Reopen to check.":"Set an access token in Settings to save.";
      return;
    }
    status.textContent="Checking saved copy…";
    try{
      const result=await checkWaypointSavedCopy(w,current);
      if(!result||!current())return;
      status.textContent=result.label;
      if(result.saved)button.textContent="Already saved";
      else if(result.action==="replace")button.textContent="Update saved copy";
      if(!result.action)return;
      button.disabled=!canUseSavedRecords();
      button.onclick=()=>{
        if(!current()||!canUseSavedRecords())return;
        Swal.close();
        saveNavigationOnline(onlineAdapter(),w,false,true);
      };
    }catch(_){
      if(current())status.textContent="Could not check saved copy. Reopen to retry.";
    }
  }

  async function inspect(id) {
    if(moving)return;
    reload();
    if (!state.ok) return report(state.error);
    const before = state;
    const w = before.records.find(item => item.id === id);
    if (!w) return report("Waypoint no longer exists");
    const result = await gpsDialog({
      titleText: w.name,
      html: '<div class="waypoint-editor"><p id="wp-detail"></p><p id="wp-created"></p><p id="wp-description"></p>' +
        '<button type="button" class="gps-dialog-button" id="wp-move">Move</button>' +
        '<button type="button" class="gps-dialog-button" id="wp-save" disabled>Save</button><p id="wp-save-status" role="status" aria-live="polite"></p></div>',
      showCancelButton: true, showDenyButton: true, showCloseButton: true,
      confirmButtonText: "Edit", denyButtonText: "Remove", cancelButtonText: "Close",
      didOpen: () => {
        const popup = Swal.getPopup();
        popup.querySelector("#wp-detail").textContent = W.categories[w.category].label + " · " + w.lat.toFixed(6) + ", " + w.lon.toFixed(6);
        popup.querySelector("#wp-created").textContent = "Created: " + w.created;
        popup.querySelector("#wp-description").textContent = w.notes;
        popup.querySelector("#wp-move").onclick = () => {Swal.close();moveWaypoint(w.id);};
        configureInspectionSave(popup,w);
      }
    });
    if (result.isConfirmed) return edit(null, id);
    if (result.isDenied) {
      await deleteLocalWithOnline(onlineAdapter(),w,before,{title:"Remove loaded waypoint?",text:w.name});
    }
  }

  async function saveWaypointMove(before,w,position,saveOnline=false){
    if(!W.coordinate(position.lat,position.lon))return report("Invalid waypoint position");
    const record=W.create({...w,lat:position.lat,lon:position.lon},w.id,w.created);
    if(!record)return report("Invalid waypoint position");
    const saved=W.save(localStorage,before,record,true);
    if(!saved.ok){reload();await report(saved.error);return false;}
    apply(saved);
    if(saveOnline)await saveNavigationOnline(onlineAdapter(),record,true);
    return true;
  }
  function moveWaypoint(id){
    if(moving)return;
    reload();if(!state.ok)return report(state.error);
    const before=state,w=before.records.find(r=>r.id===id);
    if(!w)return report("Waypoint no longer exists");
    Swal.close();cancelHold();
    gpsFollowSuspended=true;updateGpsBullseye();
    const category=W.categories[w.category];
    const icon=L.divIcon({className:"gps-waypoint-icon gps-waypoint-moving",html:'<span style="background:'+category.color+'">'+category.icon+'</span>',iconSize:[42,42],iconAnchor:[21,21]});
    const marker=L.marker([w.lat,w.lon],{icon,draggable:true,autoPan:true,bubblingMouseEvents:false,rotation:0,rotateWithView:false,zIndexOffset:1000}).addTo(map);
    const panel=document.createElement("div");panel.className="waypoint-move-panel";
    panel.setAttribute("role","group");panel.setAttribute("aria-label","Move waypoint");
    const title=document.createElement("strong");title.textContent="Move waypoint — "+w.name;
    const instruction=document.createElement("span");instruction.textContent="Drag waypoint to new position";
    const coords=document.createElement("span");coords.className="waypoint-move-coordinates";coords.setAttribute("aria-live","polite");
    const onlineLabel=document.createElement("label");onlineLabel.className="waypoint-move-online";
    const online=document.createElement("input");online.type="checkbox";configureSaveAlso(online);
    onlineLabel.append(online,document.createTextNode("Save also"));
    const buttons=document.createElement("div");
    const save=document.createElement("button"),cancel=document.createElement("button");save.type=cancel.type="button";save.textContent="Load";cancel.textContent="Cancel";
    buttons.append(save,cancel);panel.append(title,instruction,coords,onlineLabel,buttons);
    L.DomEvent.disableClickPropagation(panel);L.DomEvent.disableScrollPropagation(panel);
    const position=()=>{const p=map.wrapLatLng(marker.getLatLng());return {lat:p.lat,lon:p.lng};};
    const update=()=>{const p=position();coords.textContent=p.lat.toFixed(6)+", "+p.lon.toFixed(6);save.disabled=!W.coordinate(p.lat,p.lon);};
    const cleanup=()=>{if(moving?.id!==id)return;moving=null;map.removeLayer(marker);panel.remove();document.removeEventListener("keydown",escape);reload();};
    const escape=event=>{if(event.key==="Escape"){event.preventDefault();cleanup();}};
    moving={id,cleanup};refresh();
    marker.on("drag dragend",update);update();
    map.getContainer().appendChild(panel);document.addEventListener("keydown",escape);
    cancel.onclick=cleanup;
    save.onclick=async()=>{if(moving?.id!==id)return;const p=position();if(!W.coordinate(p.lat,p.lon))return;const saveOnline=canUseSavedRecords() && online.checked;cleanup();await saveWaypointMove(before,w,p,saveOnline);};
    map.panTo([w.lat,w.lon],{animate:false});
  }

  function bindInfo() {
    reload();
    const select = document.getElementById("waypoint-select");
    const visibility = document.getElementById("waypoint-filter");
    const action = document.getElementById("waypoint-action");
    const status = document.getElementById("waypoint-status");
    const section = document.getElementById("info-section-waypoints");
    const summary = document.getElementById("waypoint-filter-summary");
    const visibilityStatus = document.getElementById("waypoint-visibility-status");
    const picker = document.getElementById("waypoint-filter-dialog");
    const pickerOpen = document.getElementById("waypoint-filter-open");
    const pickerDone = document.getElementById("waypoint-filter-done");
    const pickerSearch = document.getElementById("waypoint-filter-search");
    const pickerCount = document.getElementById("waypoint-filter-count");
    const pickerToggleAll = document.getElementById("waypoint-filter-toggle-all");
    const pickerEmpty = document.getElementById("waypoint-filter-empty");
    const pickerTitle = document.getElementById("waypoint-filter-title");
    const savedStatus = document.getElementById("waypoint-save-status");
    const saveOption = Array.from(action.options).find(o=>o.value==="export-online");
    let generation=0, checking=false;
    const stillHere=()=>document.getElementById("waypoint-select")===select;
    const selected=()=>state.records.find(w=>w.id===select.value);
    const requestSavedStatus=()=>{
      generation++;
      saveOption.disabled=true;saveOption.textContent="Save";
      const w=selected();
      if(!stillHere()||!section.open){savedStatus.textContent="";return;}
      if(!w){savedStatus.textContent="";return;}
      if(!globalThis.NavigationLibrary?.hasToken()){savedStatus.textContent="Set an access token to check saved status.";return;}
      savedStatus.textContent="Checking saved copy…";
      if(!checking)checkSelected();
    };
    async function checkSelected(){
      const version=generation,w=selected();
      const current=()=>stillHere()&&section.open&&generation===version&&select.value===w?.id;
      if(!w||!current())return;
      if(!canUseSavedRecords()){savedStatus.textContent="Saved records are busy. Reopen to check.";return;}
      checking=true;
      try{
        const pendingCheck=checkWaypointSavedCopy(w,current);
        refreshSavedRecordControls(false);
        const result=await pendingCheck;
        if(!result||!current())return;
        savedStatus.textContent=result.label;
        saveOption.textContent=result.saved?"Already saved":result.action==="replace"?"Update saved copy":"Save";
        saveOption.disabled=!result.action||!canUseSavedRecords();
      }catch(_){
        if(current())savedStatus.textContent="Could not check saved copy. Reopen to retry.";
      }finally{
        checking=false;
        // The transport has released its pending flag. Restore ALL online controls
        // without requesting another status check (which would loop indefinitely).
        refreshSavedRecordControls(false);
        if(stillHere()&&section.open&&generation!==version&&selected()&&globalThis.NavigationLibrary?.hasToken())checkSelected();
      }
    }
    globalThis.refreshWaypointInfoSavedStatus=()=>{if(stillHere())requestSavedStatus();};
    section.ontoggle=requestSavedStatus;
    select.onchange=requestSavedStatus;
    const autoShow = document.getElementById("waypoint-auto-show");
    if (autoShow) {
      autoShow.checked = W.autoShowEnabled(localStorage);
      autoShow.onchange = () => {
        if (!W.saveAutoShow(localStorage, autoShow.checked)) {
          autoShow.checked = W.autoShowEnabled(localStorage);
          report("Could not save automatic waypoint visibility preference");
        }
      };
    }
    const update = () => {
      const chosen = select.value;
      select.replaceChildren();
      for (const w of state.records) select.add(new Option(w.name + " — " + W.categories[w.category].label, w.id));
      if (state.records.some(w => w.id === chosen)) select.value = chosen;
      select.disabled = !state.ok || !state.records.length;
      for (const option of action.options) {
        option.disabled = !state.ok || (["inspect", "move", "export-online"].includes(option.value) && !state.records.length) || (option.value==="export-online");
      }
      status.textContent = state.ok ? state.records.length + (state.records.length===1?" Loaded waypoint":" Loaded waypoints") : state.error;
    };
    visibility.replaceChildren();
    const boxes = Object.entries(W.categories).sort(([,a],[,b])=>a.label.localeCompare(b.label,"en")).map(([key,cat]) => {
      const label = document.createElement("label");
      const input = document.createElement("input");
      input.type = "checkbox"; input.value = key; input.checked = filter.includes(key);
      const icon = document.createElement("span");
      icon.className = "waypoint-category-icon";
      icon.setAttribute("aria-hidden","true");
      icon.style.backgroundColor = cat.color;
      icon.textContent = cat.icon;
      const name = document.createElement("span");
      name.textContent = cat.label;
      label.append(input,icon,name); visibility.append(label);
      return {input,label,searchText:cat.label.toLowerCase()};
    });
    const syncVisibility = () => {
      for (const {input} of boxes) input.checked = filter.includes(input.value);
      summary.textContent = filter.length + " of " + boxes.length;
      pickerCount.textContent = filter.length + " of " + boxes.length + " selected";
      pickerToggleAll.textContent = filter.length === boxes.length ? "Deselect all" : "Select all";
    };
    const searchCategories = () => {
      const query = pickerSearch.value.trim().toLowerCase();
      let matches=0;
      for (const row of boxes) {
        row.label.hidden = !row.searchText.includes(query);
        if(!row.label.hidden)matches++;
      }
      pickerEmpty.hidden=matches!==0;
      visibility.scrollTop=0;
    };
    pickerSearch.hidden=boxes.length<8;
    pickerSearch.oninput=searchCategories;
    pickerOpen.onclick=()=>{
      filter=W.readFilter(localStorage);
      syncVisibility();
      pickerSearch.value="";
      visibilityStatus.textContent="";
      searchCategories();
      picker.showModal();
      pickerTitle.focus();
    };
    pickerDone.onclick=()=>picker.close();
    picker.onclose=()=>pickerOpen.focus();
    picker.onkeydown=event=>event.stopPropagation();
    syncVisibility();
    const applyVisibility = next => {
      if (!setFilter(next)) {
        filter = W.readFilter(localStorage); refresh();
        visibilityStatus.textContent = "Could not save visibility preference";
      } else visibilityStatus.textContent = "";
      syncVisibility();
    };
    pickerToggleAll.onclick = () => {
      const current = W.readFilter(localStorage);
      applyVisibility(current.length === boxes.length ? [] : boxes.map(({input})=>input.value));
    };
    for (const {input:box} of boxes) box.onchange = () => {
      const current = W.readFilter(localStorage);
      applyVisibility(box.checked ? [...current,box.value] : current.filter(k => k !== box.value));
    };
    action.onchange = () => {
      const value = action.value; action.value = "";
      if (value === "mark") {
        const position = W.currentPosition(gpsLocateActive, gpsLastFix, gpsLastFixAt, Date.now(), GPS_FIX_STALE_MS);
        if (!position) { status.textContent = "A current valid GPS fix is required"; return; }
        edit(position);
      } else if (value === "inspect") inspect(select.value);
      else if(value==="move") moveWaypoint(select.value);
      else if(value==="export-online" && !saveOption.disabled && canUseSavedRecords()){const r=W.read(localStorage).records.find(w=>w.id===select.value);if(r)saveNavigationOnline(onlineAdapter(),r,false,true);}
    };
    document.getElementById("waypoint-online-manage").onclick=()=>{if(canUseSavedRecords())manageNavigationOnline(onlineAdapter());};
    update();
    requestSavedStatus();
  }
  // Leaflet contextmenu is used only for mouse input. Touch holds are tracked
  // separately and cancelled on motion, multiple fingers, zoom or drag.
  const container = map.getContainer();
  const isChart = target => target && !target.closest(".leaflet-control, .map-control-drawer, .leaflet-marker-icon, .leaflet-interactive, .leaflet-popup");
  let hold = null, timer = null, touchUntil = 0;
  function cancelHold() { clearTimeout(timer); timer = null; hold = null; }
  container.addEventListener("touchstart", event => {
    touchUntil = Date.now() + 1200;
    cancelHold();
    if (moving || event.touches.length !== 1 || !isChart(event.target) || Swal.isVisible()) return;
    const t = event.touches[0];
    hold = {x: t.clientX, y: t.clientY, id: t.identifier};
    timer = setTimeout(() => {
      if (!hold || Swal.isVisible()) return;
      const point = map.mouseEventToContainerPoint({clientX: hold.x, clientY: hold.y});
      const latlng = map.containerPointToLatLng(point);
      cancelHold(); touchUntil = Date.now() + 1200;
      edit({lat: latlng.lat, lon: map.wrapLatLng(latlng).lng});
    }, 650);
  }, {passive: true});
  container.addEventListener("touchmove", event => {
    if (!hold) return;
    const t = event.touches[0];
    if (event.touches.length !== 1 || t.identifier !== hold.id ||
        Math.hypot(t.clientX - hold.x, t.clientY - hold.y) > 9) cancelHold();
  }, {passive: true});
  for (const event of ["touchend", "touchcancel"]) container.addEventListener(event, () => {
    touchUntil = Date.now() + 1200; cancelHold();
  }, {passive: true});
  map.on("dragstart zoomstart movestart", cancelHold);
  map.on("contextmenu", event => {
    if (moving || Date.now() < touchUntil || Swal.isVisible() || !isChart(event.originalEvent?.target)) return;
    if (event.originalEvent?.button !== 2) return;
    edit({lat: event.latlng.lat, lon: map.wrapLatLng(event.latlng).lng});
  });
  window.addEventListener("storage", event => {
    if (event.key === W.KEY || event.key === W.FILTER_KEY) reload();
  });
  globalThis.bindWaypointInfo = bindInfo;
  globalThis.refreshLoadedWaypoints = reload;
  refresh();
})();
