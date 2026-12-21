import {mapSVG} from "./regional-map.mjs";
// Offline regional screen. Keep the complete public inputs outside Pages.
import {createReadStream, readFileSync, writeFileSync} from 'node:fs';
import {join} from 'node:path';
import {pathToFileURL} from 'node:url';
import {pipeline} from 'node:stream/promises';
import {createGunzip} from 'node:zlib';
import {createInterface} from 'node:readline';
import {stations,archiveRow,classify} from './survey.mjs';
import {check,rolling} from '../../worker/pems-rolling.mjs';
import {locate} from './locate.mjs';

export const limits={4:[0,64],24:[0,13.6],160:[0,6],242:[0,3.5],80:[0,69.5],
  880:[0,45.2],680:[0,70],580:[0,75.7],205:[0,13.5],101:[380,430]};
const closureSlot=i=>i>=3*288+105 && i<3*288+190;
const days=[17,18,19,20], slots=288, total=days.length*slots;
const directions=r=>['4','24','80','205','580'].includes(r)?'EW':'NS';

export async function load(dir) {
  // Use coordinates for matching. PeMS absolute postmiles and SHN odometers differ.
  const sites=stations(readFileSync(join(dir,'vds_config.xml'),'utf8'),
    Object.fromEntries(Object.keys(limits).map(k=>[k,[0,600]])));
  for(const s of sites.values()) s.values=new Uint8Array(total);
  for(const day of days) for(const d of ['4','10']) {
    const name='d'+d.padStart(2,'0')+'_text_station_5min_2026_12_'+day+'.txt.gz';
    const stamps=new Set();
    await pipeline(createReadStream(join(dir,name)),createGunzip(),async input=>{
      for await(const line of createInterface({input,crlfDelay:Infinity})) {
        const row=archiveRow(line);
        const [stamp,id,district,route,dir,type]=row;
        check(district===d && stamp.startsWith('12/'+day+'/2026 '),'Wrong district or date');
        stamps.add(stamp);
        const s=sites.get(id);
        if(!s) continue;
        const i=days.indexOf(day)*slots+Number(stamp.slice(11,13))*12+Number(stamp.slice(14,16))/5;
        check(s.district===district && s.route===route && s.dir===dir && type==='ML' && !s.values[i],
          'Station mismatch or duplicate '+id);
        const quality=classify(row);
        s.values[i]=quality==='full'?3:quality==='partial' && +row[8]>=50?2:1;
      }
    });
    check(stamps.size===slots,'Incomplete day '+name);
  }
  return [...sites.values()];
}

export function roadParts(features,r,d,lo,hi) {
  const points=features.filter(({properties:p})=>p.Route===+r && !p.RteSuffix &&
    p.Direction===d+'B' && p.Odometer>=lo-.2 && p.Odometer<=hi+.2)
    .map(f=>({pm:f.properties.Odometer,xy:f.geometry.coordinates}))
    .sort((a,b)=>a.pm-b.pm);
  check(points.length && points[0].pm<=lo && points.at(-1).pm>=hi,'Missing endpoints '+r+d);
  const parts=[];
  for(const p of points) {
    const a=parts.at(-1)?.at(-1);
    if(!a || Math.hypot(87832*(p.xy[0]-a.xy[0]),111000*(p.xy[1]-a.xy[1]))>320)
      parts.push([]);
    else check(p.pm-a.pm<.12,'Missing geometry '+r+d);
    parts.at(-1).push(p);
  }
  return parts.filter(a=>a.length>1).map(a=>({a,xy:a.map(p=>p.xy)}));
}

export function snap(parts,s) {
  let error=75, pm=null;
  for(const {a,xy} of parts) {
    const hit=locate([s.x,s.y],xy);
    if(hit.error>error || hit.index===0 || hit.index===xy.length-1) continue;
    const i=Math.floor(hit.index);
    pm=a[i].pm+(a[i+1].pm-a[i].pm)*(hit.index-i);
    error=hit.error;
  }
  return pm;
}

// Linear referencing in SHN miles. Points have zero length. Distinguish
// two-ended interpolation from the one-ended quarter-mile extensions.
export function spans(lo,hi,points,blocks=[]) {
  const out=[];
  const add=(a,b,k)=>{if(b>a) out.push([a,b,k]);};
  function free(a,b) {
    const p=points.filter(x=>x>=a && x<=b && !blocks.some(([u,v])=>x>=u && x<=v));
    let prev=a;
    for(let i=0;i<p.length;i++) {
      const x=p[i];
      if(i && x-prev<=3) add(prev,x,'between');
      else {
        const left=i?prev+.25:prev, right=Math.max(left,x-.25);
        add(prev,left,'cap');
        add(left,right,'gap');
        add(right,x,'cap');
      }
      prev=x;
    }
    const end=p.length?Math.min(prev+.25,b):prev;
    add(prev,end,'cap');
    add(end,b,'gap');
  }
  let start=lo;
  for(const [a,b] of blocks) {
    check(a>=start && b>=a && b<=hi,'Unordered barrier');
    free(start,a);
    add(a,b,'gap');
    start=b;
  }
  free(start,hi);
  return out;
}

export function metrics(ranges) {
  let gap=0, longest=0, cap=0, between=0;
  for(const [a,b,k] of ranges) {
    if(k==='gap') {gap+=b-a; longest=Math.max(gap,longest);}
    else {
      gap=0;
      if(k==='cap') cap+=b-a;
      else between+=b-a;
    }
  }
  return {between,cap,longest,usable:between+cap};
}

export function assess(dir,sites) {
  const rows=[];
  for(const [r,[lo,hi]] of Object.entries(limits)) {
    const data=JSON.parse(readFileSync(join(dir,'shn'+r+'.json')));
    check(!data.exceededTransferLimit && !data.properties?.exceededTransferLimit,'Partial SHN file');
    for(const d of directions(r)) {
      const parts=roadParts(data.features,r,d,lo,hi);
      const barriers=parts.slice(1).map(({a},i)=>[parts[i].a.at(-1).pm,a[0].pm]);
      const group=sites.filter(s=>s.route===r && s.dir===d)
        .map(s=>({...s,m:snap(parts,s)})).filter(s=>s.m!==null && s.m>=lo && s.m<=hi)
        .sort((a,b)=>a.m-b.m);
      const positions=group.map(s=>s.m);
      const ceiling=metrics(spans(lo,hi,positions,barriers)).usable;
      const intervals=[];
      for(let i=0;i<total;i++) {
        const points=group.filter(s=>s.values[i]>=2).map(s=>s.m);
        // Conservative bounds for the known Dec 20 westbound T4TA closure.
        const blocks=r==='4' && d==='W' && closureSlot(i) ?
          [...barriers,[22.4,24.1]].sort((a,b)=>a[0]-b[0]):barriers;
        const ranges=spans(lo,hi,points,blocks);
        intervals.push({...metrics(ranges),count:points.length});
      }
      const ref=16*12+slots;
      const observed=group.filter(s=>s.values[ref]>=2).map(s=>s.m);
      rows.push({r,d,lo,hi,parts,group,barriers,ceiling,intervals,observed,
        ranges:spans(lo,hi,observed,barriers)});
    }
  }
  return rows;
}

const sum=xs=>xs.reduce((a,b)=>a+b,0);
const mean=xs=>sum(xs)/xs.length;
const fixed=x=>x.toFixed(2);
export function report(rows) {
  const out=['Road,From,To,Sites,Mean points,Between mi,Cap mi,Missing mi,Worst gap mi,Mean %,Min %,Max %,All sites %'];
  for(const {r,d,lo,hi,group,ceiling,intervals:v} of rows) {
    const pct=v.map(x=>100*x.usable/(hi-lo));
    out.push([r+d,lo,hi,group.length,...[mean(v.map(x=>x.count)),mean(v.map(x=>x.between)),
      mean(v.map(x=>x.cap)),hi-lo-mean(v.map(x=>x.usable)),Math.max(...v.map(x=>x.longest)),
      mean(pct),Math.min(...pct),Math.max(...pct),100*ceiling/(hi-lo)].map(fixed)].join(','));
  }
  const miles=sum(rows.map(x=>x.hi-x.lo));
  const usable=Array.from({length:total},(_,i)=>sum(rows.map(x=>x.intervals[i].usable)));
  const percent=v=>fixed(100*v/miles);
  out.push('Miles '+fixed(miles)+' sites '+sum(rows.map(x=>x.group.length))+
    ' between '+fixed(sum(rows.map(x=>mean(x.intervals.map(y=>y.between)))))+
    ' caps '+fixed(sum(rows.map(x=>mean(x.intervals.map(y=>y.cap)))))+
    ' usable '+fixed(mean(usable))+' missing '+fixed(miles-mean(usable))+
    ' all sites % '+percent(sum(rows.map(x=>x.ceiling))));
  for(const [label,keep] of Object.entries({
    all:()=>true,weekdayPeak:(h,i)=>i<576 && ((h>=7&&h<9)||(h>=16&&h<18)),
    weekdayOther:(h,i)=>i<576 && !(h>=7&&h<9) && !(h>=16&&h<18),
    weekend:(h,i)=>i>=576,...Object.fromEntries(days.map((n,j)=>['Dec '+n,(_,i)=>Math.floor(i/slots)===j]))
  })) {
    const subset=usable.filter((_,i)=>keep(i%slots/12,i));
    out.push([label,subset.length,...[mean(subset),Math.min(...subset),Math.max(...subset)].map(percent)].join(' '));
  }
  return out.join('\n')+'\n';
}

export function localCheck(rows) {
  const results=[];
  for(const {d,group} of rows.filter(x=>x.r==='4')) {
    for(const [lo,hi] of [[15,31],[31,64]]) {
      const miles=Array.from({length:total},(_,i)=>{
        const points=group.filter(s=>s.values[i]>=2).map(s=>s.m);
        const blocks=d==='W' && lo===15 && closureSlot(i)?[[22.4,24.1]]:[];
        return metrics(spans(lo,hi,points,blocks)).usable;
      });
      results.push('SR-4 '+d+' '+lo+'–'+hi+' '+fixed(100*mean(miles)/(hi-lo))+'%');
    }
  }
  return results.join('\n');
}

// Dec 21 rolling sensitivity only. No assertion of real-world delivery uptime.
export function liveCheck(rows,d4,d10,ageSeconds) {
  const a=rolling(d4),b=rolling(d10);
  check(a.stamp===b.stamp && ageSeconds>=0,'Unpaired or future readings');
  if(ageSeconds>=900) return 0;
  return sum(rows.map(({group,lo,hi,barriers})=>{
    const points=group.filter(s=>{
      const x=(s.district==='4'?a:b).records.get(s.id);
      return x && x[3]!=='' && +x[3]>=0 && +x[3]<=120 && Number.isSafeInteger(+x[9]) &&
        +x[9]>0 && +x[10]>=50 && +x[10]<=100;
    }).map(s=>s.m);
    return metrics(spans(lo,hi,points,barriers)).usable;
  }));
}

if(process.argv[1] && import.meta.url===pathToFileURL(process.argv[1]).href) {
  const dir=process.argv[2];
  const rows=assess(dir,await load(dir));
  console.log(report(rows));
  console.log(localCheck(rows));
  writeFileSync(join(dir,'regional.svg'),mapSVG(rows));
}
