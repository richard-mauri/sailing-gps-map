/* Public online discovery only. No persisted results, credentials or dynamic host. */
(function(root,factory){
  const api=factory();
  if(typeof module==="object"&&module.exports)module.exports=api;
  else root.GpsOnlineWaypoints=api;
})(globalThis,function(){
  "use strict";
  const PRODUCTION="https://weather.themauris.org";
  // Reserved for a separately approved, isolated same-origin local test harness.
  const LOOPBACK="http://127.0.0.1:8765";
  const PATH="/api/poi/";
  const MAX_BYTES=512*1024,LIMIT=200,DEBOUNCE=400,INTERVAL=500,TIMEOUT=4000;
  const KEYS=Object.freeze(["coffee","ev_charging","fuel","grocery","lodging","parking","restaurant","marina","boat_ramp","marine_fuel","pumpout"]);
  const owns=(v,k)=>Object.prototype.hasOwnProperty.call(v,k);
  const object=v=>v!==null&&typeof v==="object"&&!Array.isArray(v);
  const exact=(v,k)=>object(v)&&Object.keys(v).length===k.length&&k.every(x=>owns(v,x));
  const key=v=>typeof v==="string"&&/^[a-z][a-z0-9_]{0,63}$/.test(v);
  const text=(v,n)=>typeof v==="string"&&v.length<=n&&!/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/.test(v);
  const nonempty=(v,n)=>text(v,n)&&!!v.trim();
  const unique=a=>new Set(a).size===a.length;
  const failure=(code,retry=0)=>Object.assign(Error(code),{code,retry});
  function endpoint(origin){return origin===LOOPBACK?LOOPBACK:PRODUCTION;}
  const MAX_SPAN=.5,MAX_AREA=.125;
  function viewport(bounds){
    if(!bounds)return null;
    const raw=[bounds.west,bounds.south,bounds.east,bounds.north];
    if(!raw.every(Number.isFinite)||raw[0]<-180||raw[2]>180||raw[1]<-90||raw[3]>90||raw[0]>raw[2]||raw[1]>raw[3])return null;
    // Round outward so the request covers the visible chart. Validate the
    // actual transmitted values (including borderline rounding).
    const [w,s,e,n]=raw.map((v,i)=>Number((i<2?Math.floor(v*1e6):Math.ceil(v*1e6))/1e6));
    if(w< -180||e>180||s< -90||n>90||e-w>MAX_SPAN||n-s>MAX_SPAN||(e-w)*(n-s)>MAX_AREA)return null;
    return {west:w,south:s,east:e,north:n};
  }
  // Conservative same-center, same angular aspect-ratio target for guidance.
  // Actual Leaflet bounds and outward-rounded request remain authoritative.
  function suggestedViewport(b){
    if(!b||![b.west,b.south,b.east,b.north].every(Number.isFinite)||
      b.west< -180||b.east>180||b.south< -90||b.north>90)return null;
    const dx=b.east-b.west,dy=b.north-b.south;
    if(dx<=0||dy<=0)return null;
    if(viewport(b))return b;
    const factor=.98*Math.min(1,MAX_SPAN/dx,MAX_SPAN/dy,Math.sqrt(MAX_AREA/(dx*dy)));
    const x=(b.west+b.east)/2,y=(b.south+b.north)/2;
    const target={west:x-dx*factor/2,east:x+dx*factor/2,south:y-dy*factor/2,north:y+dy*factor/2};
    return viewport(target)?target:null;
  }
  // Adapted from SailingGo ALERTCalifornia screen-space connected components.
  // Stable input order; transitive neighbors form one numbered cluster.
  function cluster(items,threshold=40){
    const grid=new Map(),parent=items.map((_,i)=>i);
    function root(i){while(parent[i]!==i){parent[i]=parent[parent[i]];i=parent[i];}return i;}
    function join(a,b){const ra=root(a),rb=root(b);if(ra!==rb)parent[rb]=ra;}
    items.forEach((item,i)=>{
      const cx=Math.floor(item.x/threshold),cy=Math.floor(item.y/threshold);
      for(let dx=-1;dx<=1;dx++)for(let dy=-1;dy<=1;dy++){
        for(const j of grid.get((cx+dx)+":"+(cy+dy))||[]){
          const x=item.x-items[j].x,y=item.y-items[j].y;
          if(x*x+y*y<threshold*threshold)join(i,j);
        }
      }
      const key=cx+":"+cy;if(!grid.has(key))grid.set(key,[]);grid.get(key).push(i);
    });
    const groups=new Map();
    items.forEach((item,i)=>{const key=root(i);if(!groups.has(key))groups.set(key,[]);groups.get(key).push(item);});
    return [...groups.values()];
  }
  function query(bounds,categories){
    const box=viewport(bounds);
    if(!box||!Array.isArray(categories)||categories.length<1||categories.length>4||!unique(categories)||!categories.every(k=>KEYS.includes(k)))return null;
    const sorted=[...categories].sort();
    const p=new URLSearchParams();
    p.set("bbox",[box.west,box.south,box.east,box.north].map(x=>x.toFixed(6)).join(","));
    for(const k of sorted)p.append("category",k);
    p.set("limit",String(LIMIT));
    return {box,categories:sorted,query:p.toString()};
  }
  function sources(v){
    return Array.isArray(v)&&v.length<=32&&v.every(s=>exact(s,["name","release","license","attribution","url"])&&nonempty(s.name,120)&&nonempty(s.release,100)&&nonempty(s.license,100)&&text(s.attribution,500)&&text(s.url,1000));
  }
  function dataset(v){return nonempty(v,240)&&/^[A-Za-z0-9._-]+$/.test(v);}
  function status(v){
    if(!exact(v,["version","available","coverage","dataset_version","snapshot_at","registry_revision","category_counts","sources","attribution_url","notice"])||v.version!==1||typeof v.available!=="boolean"||!text(v.coverage,250)||typeof v.registry_revision!=="string"||!/^[a-z][a-z0-9_-]{0,63}$/.test(v.registry_revision)||!object(v.category_counts)||Object.keys(v.category_counts).length>32||!Object.entries(v.category_counts).every(([k,n])=>key(k)&&Number.isSafeInteger(n)&&n>=0&&n<=1000000)||!sources(v.sources)||v.attribution_url!==PATH+"attribution"||!text(v.notice,1000))throw failure("invalid");
    if(v.available?(!dataset(v.dataset_version)||!nonempty(v.snapshot_at,50)||!Number.isFinite(Date.parse(v.snapshot_at))||!v.sources.length):(v.dataset_version!==null||v.snapshot_at!==null))throw failure("invalid");
    return v;
  }
  function metadata(s,c){
    s=status(s);
    if(!exact(c,["version","registry_revision","dataset_version","categories","attribution_url"])||c.version!==1||c.registry_revision!==s.registry_revision||c.dataset_version!==s.dataset_version||c.attribution_url!==PATH+"attribution"||!object(c.categories)||Object.keys(c.categories).length>32)throw failure("invalid");
    for(const [k,v] of Object.entries(c.categories)){
      if(!key(k)||!exact(v,["label","icon","color","available","native_category"])||!nonempty(v.label,100)||!text(v.icon,50)||!text(v.color,50)||typeof v.available!=="boolean"||!key(v.native_category)||(!s.available&&v.available)||(v.available&&!(s.category_counts[k]>0)))throw failure("invalid");
      if(KEYS.includes(k)&&v.native_category!==k)throw failure("invalid");
    }
    if(!KEYS.every(k=>owns(c.categories,k)))throw failure("invalid");
    return {available:s.available,version:s.dataset_version,registry:s.registry_revision,keys:KEYS.filter(k=>c.categories[k].available),sources:s.sources};
  }
  function website(v){
    if(typeof v!=="string"||v.length>1024||!/^(?:https?|http):\/\//.test(v)||/[^\x21-\x7e]|[\\<>"]|%0[ad0]/i.test(v))return null;
    const authority=v.match(/^https?:\/\/([^/?#]+)/)?.[1];
    if(!authority||authority.length>253)return null;
    const parts=authority.toLowerCase().split(".");
    if(parts.length<2||!/[a-z]/.test(parts.at(-1))||parts.some(p=>!/^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/.test(p)))return null;
    if([".local",".localhost",".internal",".test",".invalid",".example",".onion",".lan",".home",".arpa"].some(s=>authority.toLowerCase().endsWith(s)))return null;
    try{const u=new URL(v);if(u.username||u.password||u.port||u.hostname!==authority.toLowerCase()||!["https:","http:"].includes(u.protocol))return null;}catch{return null;}
    return v;
  }
  function result(v,m,q,W){
    if(!exact(v,["version","dataset_version","registry_revision","categories","unavailable_categories","records","truncated","sources","attribution_url","notice"])||v.version!==1||v.dataset_version!==m.version||v.registry_revision!==m.registry||!Array.isArray(v.categories)||JSON.stringify(v.categories)!==JSON.stringify(q.categories)||!Array.isArray(v.unavailable_categories)||!unique(v.unavailable_categories)||!v.unavailable_categories.every(k=>q.categories.includes(k))||!Array.isArray(v.records)||v.records.length>LIMIT||typeof v.truncated!=="boolean"||!sources(v.sources)||JSON.stringify(v.sources)!==JSON.stringify(m.sources)||v.attribution_url!==PATH+"attribution"||!text(v.notice,1000))throw failure("invalid");
    let previous="";
    const records=v.records.map(r=>{
      if(!(exact(r,["provider_categories","waypoint"])||exact(r,["provider_categories","waypoint","website"]))||!Array.isArray(r.provider_categories)||r.provider_categories.length!==1)throw failure("invalid");
      const k=r.provider_categories[0],raw=r.waypoint;
      if(!q.categories.includes(k)||v.unavailable_categories.includes(k)||!object(raw)||raw.category!==k)throw failure("invalid");
      const w=W.fromProviderWaypoint(raw,k);
      if(!w||w.id<=previous||w.lon<q.box.west||w.lon>q.box.east||w.lat<q.box.south||w.lat>q.box.north)throw failure("invalid");
      previous=w.id;const link=website(r.website);return link?{...w,website:link}:w;
    });
    return {records,truncated:v.truncated,unavailable:v.unavailable_categories};
  }
  function getJSON(fetcher,base,path,signal){
    return publicJSON(fetcher,base+PATH+path,signal);
  }
  function conditions(fetcher,lat,lon,signal){
    const query=new URLSearchParams({lat:lat.toFixed(6),lon:lon.toFixed(6)});
    return publicJSON(fetcher,PRODUCTION+"/api/conditions?"+query,signal);
  }
  async function publicJSON(fetcher,url,signal){
    const response=await fetcher(url,{method:"GET",credentials:"omit",redirect:"error",referrerPolicy:"no-referrer",signal});
    if(response.status===429){
      const raw=response.headers.get("Retry-After")||"1";
      const seconds=/^\d+$/.test(raw)?Number(raw):NaN;
      const ms=Number.isFinite(seconds)?seconds*1000:Math.max(1000,Date.parse(raw)-Date.now()||1000);
      throw failure("limited",Math.max(1000,ms));
    }
    if(response.status!==200)throw failure(response.status===503?"unavailable":"network");
    if(!/^application\/json(?:\s*;|$)/i.test(response.headers.get("Content-Type")||""))throw failure("invalid");
    const length=response.headers.get("Content-Length");
    if(length!==null&&(!/^\d+$/.test(length)||Number(length)>MAX_BYTES))throw failure("invalid");
    if(!response.body||typeof response.body.getReader!=="function")throw failure("invalid");
    const reader=response.body.getReader(),decoder=new TextDecoder("utf-8",{fatal:true});
    let bytes=0,body="";
    try{
      for(;;){
        const {done,value}=await reader.read();
        if(done)break;
        if(signal.aborted)throw failure("cancelled");
        bytes+=value.byteLength;if(bytes>MAX_BYTES)throw failure("invalid");
        body+=decoder.decode(value,{stream:true});
      }
      body+=decoder.decode();
      return JSON.parse(body);
    }catch(e){
      // Do not wait indefinitely for cancellation of a damaged stream.
      reader.cancel().catch(()=>{});
      throw e.code?e:failure("invalid");
    }finally{reader.releaseLock();}
  }
  // All metadata and bbox work is serialized. A newer intent cancels the
  // current fetch and invalidates its result even if the transport ignores abort.
  function create({W,fetcher,origin,online=()=>true,now=Date.now,schedule=setTimeout,cancel=clearTimeout,changed=()=>{}}){
    const base=endpoint(origin);
    let meta=null,selected=[],records=[],enabled=false,code="off",truncated=false,unavailable=[];
    let generation=0,active=null,timer=null,wanted=null,lastStart=-Infinity,blockedUntil=0,box=null;
    // Exactly one validated response, never an accumulating collection.
    let cache=null,unloaded=null;
    const snapshot=()=>({meta,selected:[...selected],records:[...records],enabled,code,truncated,unavailable:[...unavailable],blockedUntil,loadedCount:cache?.records.length||0,unloaded});
    function notify(){changed(snapshot());}
    function clearView(){records=[];truncated=false;unavailable=[];}
    function clear(){cache=null;clearView();}
    function invalidate(){generation++;wanted=null;if(timer!==null){cancel(timer);timer=null;}if(active)active.abort();clearView();}
    function covers(q){
      if(!cache||cache.version!==meta?.version||cache.registry!==meta?.registry||
        JSON.stringify(cache.categories)!==JSON.stringify(q.categories))return false;
      if(cache.query===q.query)return true;
      if(cache.truncated||cache.unavailable.length)return false;
      const a=cache.box,b=q.box;
      return a.west<=b.west&&a.south<=b.south&&a.east>=b.east&&a.north>=b.north;
    }
    function applyCache(){
      // Filter against the actual viewport, not its outward-rounded request.
      records=cache.records.filter(w=>w.lon>=box.west&&w.lon<=box.east&&w.lat>=box.south&&w.lat<=box.north);
      truncated=cache.truncated;unavailable=cache.unavailable;
      code=unavailable.length?"partial":truncated?"truncated":records.length?"ready":"empty";
      notify();
    }
    function fail(e){
      clear();code=e?.code==="limited"?"limited":e?.code==="unavailable"?"unavailable":e?.code==="invalid"?"invalid":"network";
      if(code==="limited")blockedUntil=Math.max(blockedUntil,now()+e.retry);
      notify();
    }
    function enqueue(kind,delay=0){
      if(!online()){offline();return;}
      if(now()<blockedUntil){code="limited";notify();return;}
      wanted={kind,gen:generation,when:Math.max(now()+delay,lastStart+INTERVAL)};
      code="loading";notify();pump();
    }
    function pump(){
      if(active||!wanted||timer!==null)return;
      const wait=wanted.when-now();
      if(wait>0){timer=schedule(()=>{timer=null;pump();},wait);return;}
      const task=wanted;wanted=null;
      if(task.gen!==generation)return;
      const ctl=new AbortController();active=ctl;
      const timeout=schedule(()=>ctl.abort(),TIMEOUT);
      lastStart=now();
      (async()=>{
        try{
          if(task.kind==="meta"){
            const s=await getJSON(fetcher,base,"status",ctl.signal);
            if(ctl.signal.aborted||task.gen!==generation)return;
            // A disabled service still advertises its registry; no bbox.
            const c=await getJSON(fetcher,base,"categories",ctl.signal);
            const m=metadata(s,c);
            if(ctl.signal.aborted||task.gen!==generation)return;
            meta=m;selected=selected.filter(k=>m.keys.includes(k));
            code=m.available?"select":"unavailable";notify();
            if(enabled&&selected.length&&m.available)scheduleBox(0);
          }else{
            const q=query(box,selected);
            if(!q||!meta?.available)return;
            const v=await getJSON(fetcher,base,"bbox?"+q.query,ctl.signal);
            const out=result(v,meta,q,W);
            if(ctl.signal.aborted||task.gen!==generation)return;
            cache={...out,box:q.box,query:q.query,categories:q.categories,version:meta.version,registry:meta.registry};
            applyCache();
          }
        }catch(e){if(task.gen===generation)fail(e);}
        finally{
          cancel(timeout);
          if(task.gen===generation&&ctl.signal.aborted&&code==="loading")fail(failure("network"));
          active=null;pump();
        }
      })();
    }
    function refresh(){
      invalidate();clear();unloaded=null;meta=null;enqueue("meta");
    }
    // Reopening the existing picker is the explicit recovery action.
    function openBrowse(){
      if(!meta?.available||["network","invalid","limited","unavailable","retry","offline"].includes(code))refresh();
      else notify();
    }
    function scheduleBox(delay=DEBOUNCE){
      if(!enabled||!meta?.available||!selected.length)return;
      const q=query(box,selected);
      if(!q){invalidate();code="zoom";notify();return;}
      if(covers(q)){invalidate();applyCache();return;}
      invalidate();enqueue("bbox",delay);
    }
    function show(keys,bounds){
      if(!viewport(bounds)||!meta?.available||!Array.isArray(keys)||!unique(keys)||keys.length<1||keys.length>4||!keys.every(k=>meta.keys.includes(k)))return false;
      const next=[...keys].sort();
      if(JSON.stringify(next)!==JSON.stringify(selected))clear();
      selected=next;enabled=true;unloaded=null;box=bounds;scheduleBox(0);return true;
    }
    function moving(){
      if(!enabled)return;
      // Metadata may still be refreshing after deliberately reopening the picker.
      if(meta){invalidate();code="moving";notify();}
    }
    function moved(bounds){
      box=bounds;if(enabled&&meta)scheduleBox();
    }
    function stop(){const count=cache?.records.length||0;invalidate();clear();enabled=false;selected=[];meta=null;unloaded=count;code="off";notify();}
    function offline(){invalidate();clear();meta=null;code="offline";notify();}
    function reconnected(){if(enabled||code==="offline"){code="retry";notify();}}
    return {snapshot,refresh,openBrowse,show,moving,moved,stop,offline,reconnected,attribution:base+PATH+"attribution"};
  }
  return {PRODUCTION,LOOPBACK,KEYS,MAX_BYTES,LIMIT,viewport,suggestedViewport,cluster,query,metadata,result,getJSON,conditions,create,endpoint,website};
});
