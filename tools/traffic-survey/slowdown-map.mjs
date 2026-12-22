import { baseline, band, connects, markRadius, pairLimits, segments } from './congestion.mjs';

const limit = pairLimits.get('pair3');
const inks = ['#bccbd3','#ed8500','#df3329','#891337'];

// The Thursday morning archive has no known closure mask. Keep each alignment
// independent. The reference days exclude this entire Thursday.
export function morning(study, retainSource = false) {
  return study.map(({id,ss,lo,hi,links})=>{
    const points=ss.map(s=>{
      const speed=s.speeds[96], base=baseline(s.speeds,0);
      return {m:s.m,color:band(speed,base),speed,base,id:s.id};
    })
      .filter(p=>p.color!==null);
    const slow=points.filter(p=>p.color);
    const isolated=points.filter((p,i)=>p.color &&
      !connects(points[i-1],p,limit) && !connects(p,points[i+1],limit));
    return {id,links,sites:points.length,slow:slow.length,isolated:isolated.length,
      ranges:segments(points,lo,hi,markRadius,null,limit,retainSource)};
  });
}

// Clip by road mileage before projecting the actual bends onto the page.
export function pieces(links,{a,b}) {
  const result=[];
  for(const {lo,hi,p,q} of links) {
    const start=Math.max(a,lo), end=Math.min(b,hi);
    if(end<=start) continue;
    const at=m=>p.map((v,k)=>v+(q[k]-v)*(m-lo)/(hi-lo));
    result.push([at(start),at(end)]);
  }
  return result;
}

function roads(lines,rows,dirs,detail) {
  const project=([x,y])=>detail ?
    [Math.round((x+122.105)*1640), Math.round((38.045-y)*2075)] :
    [Math.round((x+123.10)*335), Math.round((38.34-y)*425)];
  const paths=inks.map(()=>[]);
  function add(k,p,q) {
    const a=project(p),b=project(q),list=paths[k];
    if(String(a)===String(b)) return;
    const path=list.at(-1);
    if(!path || String(path.at(-1))!==String(a)) return list.push([a,b]);
    const c=path.at(-2);
    if((b[0]-a[0])*(a[1]-c[1])===(b[1]-a[1])*(a[0]-c[0])) path.pop();
    path.push(b);
  }
  for(const [r,d,,x,y,u,v] of lines)
    if(dirs.includes(d) && (!detail || r===4)) add(0,[x,y],[u,v]);
  for(const {id,links,ranges} of rows) {
    if(!dirs.includes(id.at(-1)) || (detail && id.slice(0,-1)!=='4')) continue;
    for(const range of ranges)
      for(const [a,b] of pieces(links,range)) add(range.color,a,b);
  }
  return paths.map((list,k)=>list.length ?
    '<path fill="none" stroke="'+inks[k]+'" stroke-width="'+(k?(detail?9:4.5):(detail?4:1.7))+
    '" stroke-linejoin="round" d="'+list.map(path=>'M'+path.join(' ')).join('')+'"/>' : '').join('');
}

export function mapSVG(lines,rows,firstDay=17) {
  const text=(x,y,s,size=16,weight=400,fill='#15394a')=>
    `<text x="${x}" y="${y}" font-size="${size}" font-weight="${weight}" fill="${fill}">${s}</text>`;
  let out='<svg xmlns="http://www.w3.org/2000/svg" width="1320" height="1180" viewBox="0 0 1320 1180" font-family="DejaVu Sans,sans-serif">'+
    '<title>Historical PeMS slowdowns by direction, December '+firstDay+', 2026 at 8 AM Pacific</title>'+
    '<defs><clipPath id="detail"><rect width="581" height="102"/></clipPath></defs><rect width="1320" height="1180" fill="#ecf2f5"/>'+
    text(30,48,'Bay Area morning slowdowns',34,700)+
    text(32,82,'HISTORICAL    /    December '+firstDay+', 2026    ·    8 AM Pacific    ·    Five-minute averages',17)+
    text(842,31,'Speed relative to local free flow',16,700);
  ['40–&lt;60%','20–&lt;40%','Below 20%'].forEach((s,i)=>{
    const x=842+i*148;
    out+='<rect x="'+x+'" y="56" width="30" height="10" fill="'+inks[i+1]+'"/>'+text(x+39,67,s,16);
  });
  for(const [i,dirs] of ['EN','WS'].entries()){
    out+='<g transform="translate('+(25+645*i)+' 108)"><rect width="625" height="986" rx="12" fill="white"/>'+
      text(22,38,i?'Westbound and southbound':'Eastbound and northbound',23,700)+
      '<g transform="translate(12 56)">'+roads(lines,rows,dirs,false);
    for(const [x,y,label] of [[212,22,'Napa'],[42,243,'San Francisco'],[293,216,'Oakland'],[445,129,'Antioch'],
      [534,274,'Tracy'],[436,440,'San Jose'],[152,573,'Santa Cruz'],[227,735,'Monterey'],[196,118,'Vallejo']])
      out+=text(x,y,label,15,600);
    out+='</g><path d="M22 829H603" stroke="#dae4ea"/>'+
      text(22,860,'SR-4   /   '+(i?'Westbound':'Eastbound'),19,700)+
      '<g transform="translate(22 869)" clip-path="url(#detail)">'+roads(lines,rows,dirs,true)+
      text(1,98,'Concord',14)+text(266,20,'Pittsburg',14)+text(510,33,'Antioch',14)+'</g></g>';
  }
  return out+text(30,1132,'Gray roads may have normal speeds or insufficient data. Colored lines are estimates between or near slow detectors.',17,600)+
    text(30,1161,'Caltrans PeMS and State Highway Network    ·    North up    ·    Numbered mainlines only    ·    No live road status',15)+'</svg>\n';
}

// Export only colored geometry, with one measured speed per station.
// Odometers increase east or north except on westbound I-580 in this sample.
export function regionalSample(rows, firstDay) {
  const lines=[];
  const latLng=([x,y])=>[+y.toFixed(6),+x.toFixed(6)];
  for (const {id,links,ranges} of rows) {
    const route=Number(id.slice(0,-1)), dir=id.at(-1);
    const reverse=route===580 ? dir==='E' : 'WS'.includes(dir);
    for (const range of reverse ? [...ranges].reverse() : ranges) {
      const {speed,base,id:station}=range.source;
      const parts=pieces(links,range);
      if (reverse) parts.reverse();
      let path;
      for (const part of parts) {
        const [a,b]=(reverse ? part.reverse() : part).map(latLng);
        if (String(a)===String(b)) continue;
        if (!path || String(path.at(-1))!==String(a)) {
          path=[a];
          lines.push({route,dir,station,speed,baseline:base,path});
        }
        path.push(b);
      }
    }
  }
  return {start:'2026-12-'+firstDay+'T08:00:00-08:00',lines};
}
