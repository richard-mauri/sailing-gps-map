/* Issue #64: recording-scoped observations and bounded local history validation. No direct storage or network. */
(function(root){
  "use strict";
  const HEARTBEAT=5000, EXEC_GAP=15000, GPS_GAP=60000, MAX_EVENTS=2000;
  function createSession({wall=()=>Date.now(),mono=()=>globalThis.performance?.now?.()??Date.now(),
    schedule=(fn,ms)=>setInterval(fn,ms),cancel=id=>clearInterval(id),changed=()=>{}}={}){
    let active=false,timer=null,events=[],revision=0,serial=0,omitted=0,started,lastBeat,lastRaw,
      rawInterrupted=false,executionSinceRaw=false,badAccuracy=null,degraded=false,
      rejection=null,rejectionReported=false,wake=null,visibility=null;
    const time=()=>({at:wall(),m:mono()});
    const elapsed=(a,b)=>Math.max(0,b.m-a.m);
    const lastObservation=()=>lastRaw?{lastObservationAt:lastRaw.at,accuracy:lastRaw.accuracy}:{};
    function publish(){revision++;try{changed();}catch(_){}}
    function emit(kind,severity,message,extra={},now=time()){
      const prev=events[events.length-1];
      if(kind==="geolocation-error"&&prev?.kind===kind&&prev.code===extra.code&&prev.message===message&&
        now.at>=prev.lastAt&&now.at-prev.lastAt<=30000){
        prev.count++;prev.lastAt=now.at;publish();return;
      }
      if(events.length===MAX_EVENTS){events.shift();omitted++;}
      events.push({id:++serial,at:now.at,lastAt:now.at,kind,severity,message,count:1,...extra});publish();
    }
    function checkRaw(now,recovery=false){
      const gap=elapsed(lastRaw||started,now);
      if(gap<=GPS_GAP&&!rawInterrupted)return;
      const overlap=executionSinceRaw||elapsed(lastBeat,now)>EXEC_GAP||
        Math.abs(now.at-lastBeat.at-elapsed(lastBeat,now))>EXEC_GAP;
      if(!rawInterrupted){
        rawInterrupted=true;
        emit("gps-gap","warning",overlap?"Location callbacks interrupted; execution gap may overlap":
          "Location callbacks interrupted (no execution gap observed)",{durationMs:gap,...lastObservation()},now);
      }
      if(recovery){
        emit("gps-recovery","info","Location callbacks resumed",{durationMs:gap,...lastObservation()},now);
        rawInterrupted=false;
      }
    }
    function tick(){
      if(!active)return;
      const now=time(),gap=elapsed(lastBeat,now),wallGap=now.at-lastBeat.at;
      if(gap>EXEC_GAP){
        executionSinceRaw=true;
        emit("execution-gap","warning","JavaScript timer gap detected on resumption; suspension or throttling possible",
          {durationMs:gap,...lastObservation()},now);
      }else if(Math.abs(wallGap-gap)>EXEC_GAP){
        executionSinceRaw=true;
        emit("timing-anomaly","warning","Wall clock and elapsed timer differ; clock adjustment or suspension possible",
          {durationMs:Math.max(0,wallGap),...lastObservation()},now);
      }
      lastBeat=now;checkRaw(now);
    }
    function start(){
      if(active)return;
      events=[];serial=0;omitted=0;lastRaw=null;rawInterrupted=false;executionSinceRaw=false;
      badAccuracy=null;degraded=false;rejection=null;rejectionReported=false;wake=null;visibility=null;
      started=lastBeat=time();active=true;
      try{timer=schedule(tick,HEARTBEAT);}catch(_){active=false;return;}
      emit("recording-start","info","Recording started",{},started);
    }
    function stop(reason="Recording stopped"){
      if(!active)return;
      try{tick();emit("recording-stop","info",reason);}
      finally{active=false;if(timer!==null){cancel(timer);timer=null;}}
    }
    function raw(event){
      if(!active)return;
      const now=time();checkRaw(now,true);
      if(lastRaw&&elapsed(lastRaw,now)>GPS_GAP){
        // A silent gap cannot prove that degraded accuracy or rejection continued.
        if(!degraded)badAccuracy=null;
        if(!rejectionReported)rejection=null;
      }
      const accuracy=Number.isFinite(event?.accuracy)?event.accuracy:null;
      lastRaw={...now,accuracy};executionSinceRaw=false;
      if(accuracy!==null&&accuracy>30){
        if(!badAccuracy)badAccuracy=now;
        if(!degraded&&elapsed(badAccuracy,now)>=15000){
          degraded=true;emit("accuracy-degraded","warning","Reported horizontal accuracy degraded",
            {durationMs:elapsed(badAccuracy,now),accuracy},now);
        }
      }else if(degraded&&accuracy!==null&&accuracy>=0&&accuracy<=30){
        emit("accuracy-recovery","info","Reported horizontal accuracy recovered",
          {durationMs:elapsed(badAccuracy,now),accuracy},now);degraded=false;badAccuracy=null;
      }else if(!degraded)badAccuracy=null;
    }
    function filter(reason){
      if(!active)return;
      const now=time();
      if(!reason){
        if(rejectionReported)emit("filter-recovery","info","Abnormal track-point rejection ended",
          {durationMs:elapsed(rejection,now),...lastObservation()},now);
        rejection=null;rejectionReported=false;return;
      }
      if(!rejection)rejection=now;
      if(!rejectionReported&&elapsed(rejection,now)>=60000){
        rejectionReported=true;emit("filter-anomaly","warning","Abnormal point rejection: "+reason,
          {durationMs:elapsed(rejection,now),...lastObservation()},now);
      }
    }
    function error(e){
      if(!active)return;
      emit("geolocation-error","error",String(e?.message||"Location error").slice(0,500),
        {code:Number.isFinite(e?.code)?e.code:null,...lastObservation()});
    }
    function transition(kind,value){
      if(!active)return;
      if(kind==="wake-lock"){if(value===wake)return;wake=value;}
      else if(kind==="visibility"){if(value===visibility)return;visibility=value;}
      emit(kind,kind==="wake-lock"&&["released","unavailable","suspended","unsupported"].includes(value)?"warning":"info",
        ({"wake-lock":"Screen wake lock",visibility:"Page visibility",pocket:"Pocket Mode"})[kind]+": "+value);
    }
    return {start,stop,tick,raw,filter,error,transition,
      snapshot:()=>({revision,omitted,events:events.map(e=>({...e}))}),active:()=>active};
  }
  const clock=date=>date.toLocaleTimeString("en-GB",{hour:"2-digit",minute:"2-digit",second:"2-digit",hour12:false});
  const duration=ms=>{const s=Math.max(0,Math.round(ms/1000));return s>=60?Math.floor(s/60)+"m "+s%60+"s":s+"s";};
  // Reusable text-only view, updated only on history change.
  function createHistory(container){
    let lastRevision=null;
    return history=>{
      if(!container||lastRevision===history.revision)return;
      const doc=container.ownerDocument,top=container.scrollTop,
        anchor=top>2?Array.from(container.children).find(el=>el.dataset.eventId&&el.offsetTop+el.offsetHeight>top):null,
        anchorId=anchor?.dataset.eventId,offset=anchor?anchor.offsetTop-top:0;
      const fragment=doc.createDocumentFragment(),events=history.events.slice().reverse();
      if(!events.length){const p=doc.createElement("p");p.textContent="No diagnostic events.";fragment.append(p);}
      const day=new Date(events[0]?.at??0).toDateString(),multiDay=events.some(e=>new Date(e.at).toDateString()!==day);
      for(const event of events){
        const row=doc.createElement("div");row.className="tracking-diagnostic-row severity-"+event.severity;row.dataset.eventId=String(event.id);
        const stamp=doc.createElement("time"),date=new Date(event.at);stamp.dateTime=date.toISOString();
        stamp.textContent=(multiDay?date.toLocaleDateString(undefined,{month:"short",day:"numeric",year:"numeric"})+" ":"")+clock(date);
        const detail=doc.createElement("span");
        let message=({error:"Error",warning:"Warning",info:"Info"})[event.severity]+": "+event.message;
        if(event.code!=null)message+=" (code "+event.code+")";
        if(event.durationMs!=null)message+=" · "+duration(event.durationMs);
        if(event.accuracy!=null)message+=" · accuracy "+Math.round(event.accuracy)+" m";
        if(event.lastObservationAt!=null)message+=" · previous callback "+clock(new Date(event.lastObservationAt));
        if(event.count>1)message+=" · ×"+event.count+" (last "+clock(new Date(event.lastAt))+")";
        detail.textContent=message;row.append(stamp,detail);fragment.append(row);
      }
      if(history.omitted){const p=doc.createElement("p");p.textContent=history.omitted+" earlier events omitted (history limit).";fragment.append(p);}
      container.replaceChildren(fragment);lastRevision=history.revision;
      if(anchorId){const next=Array.from(container.children).find(el=>el.dataset.eventId===anchorId);container.scrollTop=next?next.offsetTop-offset:top;}
      else container.scrollTop=0;
    };
  }
  // Local optional data is independent of track validity. Validate before rendering.
  const MAX_LOCAL_BYTES=262144, MAX_DATE=8640000000000000;
  const kinds=new Set(["recording-start","recording-stop","execution-gap","timing-anomaly","gps-gap","gps-recovery",
    "accuracy-degraded","accuracy-recovery","filter-anomaly","filter-recovery","geolocation-error","wake-lock","visibility","pocket"]);
  const integer=(n,min,max=Number.MAX_SAFE_INTEGER)=>Number.isSafeInteger(n)&&n>=min&&n<=max;
  const date=n=>integer(n,0,MAX_DATE);
  const bytes=o=>new TextEncoder().encode(JSON.stringify(o)).length;
  const optional=(e,k,valid)=>!Object.hasOwn(e,k)||e[k]===null||valid(e[k]);
  function validateLocal(history){
    try{
      if(!history||history.version!==1||!integer(history.omitted,0)||!Array.isArray(history.events)||
         history.events.length>MAX_EVENTS)return null;
      let lastId=0;
      const events=[];
      for(const e of history.events){
        if(!e||!integer(e.id,1)||e.id<=lastId||!date(e.at)||!date(e.lastAt)||e.lastAt<e.at||
           !integer(e.count,1)||!kinds.has(e.kind)||!["info","warning","error"].includes(e.severity)||
           typeof e.message!=="string"||e.message.length>500||
           !optional(e,"durationMs",v=>Number.isFinite(v)&&v>=0&&v<=MAX_DATE)||
           !optional(e,"lastObservationAt",date)||!optional(e,"accuracy",Number.isFinite)||
           !optional(e,"code",Number.isFinite))return null;
        const clean={id:e.id,at:e.at,lastAt:e.lastAt,kind:e.kind,severity:e.severity,message:e.message,count:e.count};
        for(const k of ["durationMs","lastObservationAt","accuracy","code"])if(Object.hasOwn(e,k))clean[k]=e[k];
        events.push(clean);lastId=e.id;
      }
      const clean={version:1,omitted:history.omitted,events};
      return bytes(clean)<=MAX_LOCAL_BYTES?clean:null;
    }catch(_){return null;}
  }
  function toLocal(snapshot){
    if(!snapshot||!Array.isArray(snapshot.events))return null;
    // Keep the newest events under the byte cap without silently dropping older history.
    let lo=0,hi=snapshot.events.length;
    const make=skip=>({version:1,omitted:snapshot.omitted+skip,events:snapshot.events.slice(skip)});
    while(lo<hi){const mid=Math.floor((lo+hi)/2);if(bytes(make(mid))<=MAX_LOCAL_BYTES)hi=mid;else lo=mid+1;}
    return validateLocal(make(lo));
  }
  function summary(history){
    if(!history)return "Tracking diagnostics unavailable";
    const count=history.events.reduce((n,e)=>n+e.count,0);
    const significant=history.events.filter(e=>["error","warning"].includes(e.severity)).reduce((n,e)=>n+e.count,0);
    return count+" diagnostic event"+(count===1?"":"s")+" · "+significant+" warning/error"+(significant===1?"":"s")+
      (history.omitted?" · "+history.omitted+" older entries omitted":"");
  }
  let render=null,observer=null;
  const session=createSession({changed:()=>{
    const snapshot=session.snapshot();
    if(observer)try{observer(snapshot);}catch(_){}
    if(render)try{render(snapshot);}catch(_){}
  }});
  function setObserver(fn){observer=typeof fn==="function"?fn:null;}
  function notify(method,...args){try{session[method](...args);}catch(_){}}
  function attach(container){try{render=createHistory(container);render(session.snapshot());}catch(_){render=null;}}
  function detach(){render=null;}
  const api={createSession,createHistory,notify,attach,detach,snapshot:session.snapshot,setObserver,validateLocal,toLocal,summary};
  if(typeof module!=="undefined"&&module.exports)module.exports=api;else root.TrackingDiagnostics=api;
})(globalThis);
