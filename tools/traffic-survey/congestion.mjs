// Offline leave-one-location-out evaluation. Each alignment and direction
// is independent. Speeds are mph and distances are SHN odometer miles.
const day = 288;
const methods = ['linear', 'linear+1', 0.25, 0.5, 1, 1.5, 2, 3, 5, 10, 'pair2', 'pair3'];
export const markRadius = 0.25;
export const pairLimits = new Map([['pair2', 2], ['pair3', 3]]);
export function connects(left, right, limit) {
  return left?.color && right?.color && right.m - left.m <= limit;
}
export function baseline(speeds, heldDay) {
  const values = speeds.filter((v,i) => v !== null && Math.floor(i/day) !== heldDay);
  values.sort((a,b) => a-b);
  return values.length >= 144 ? values[Math.floor(.85 * values.length)] : null;
}

export function band(speed, base) {
  if (!(base > 0) || speed === null) return null;
  const ratio = speed / base;
  return ratio < .2 ? 3 : ratio < .4 ? 2 : ratio < .6 ? 1 : 0;
}

// Free-flow neighbors still limit congestion. Never cross a blocked stretch.
export function split(points, closed) {
  if (!closed) return [points];
  return [points.filter(p=>p.m < closed[0]), points.filter(p=>p.m > closed[1])];
}

export function predict(method, x, left, right) {
  const a = left ? x-left.m : Infinity;
  const b = right ? right.m-x : Infinity;
  if (pairLimits.has(method)) {
    // A normal station limits the mark even though it has no visible color.
    method = connects(left, right, pairLimits.get(method)) ? Infinity : markRadius;
  }
  if (method === 'linear' || method === 'linear+1') {
    if (left && right && right.m-left.m <= 3) {
      const t = a/(a+b);
      return band(left.speed + (right.speed-left.speed)*t,
        left.base + (right.base-left.base)*t);
    }
    method = method === 'linear' ? .25 : 1;
  }
  if (Math.min(a,b) > method) return null;
  if (Math.abs(a-b) < 1e-9) return Math.min(left.color,right.color);
  return a < b ? left.color : right.color;
}

export function segments(points, lo, hi, radius, closed, pairLimit = 0, retainSource = false) {
  const out = [];
  split(points, closed).forEach((part,side) => {
    const start = side ? Math.max(lo,closed[1]) : lo;
    const end = closed && !side ? Math.min(hi,closed[0]) : hi;
    part.forEach(({m,color},i) => {
      if (!color) return;
      const before = connects(part[i-1], part[i], pairLimit) ? Infinity : radius;
      const after = connects(part[i], part[i+1], pairLimit) ? Infinity : radius;
      const a = Math.max(start,m-before,i ? (m+part[i-1].m)/2 : start);
      const b = Math.min(end,m+after,i+1<part.length ? (m+part[i+1].m)/2 : end);
      if (b<=a) return;
      const prev = out.at(-1);
      if (retainSource) out.push({a,b,color,source:part[i]});
      else if (prev && prev.color===color && prev.b===a) prev.b=b;
      else out.push({a,b,color});
    });
  });
  return out;
}

function empty() {
  return {tests:0,slow:0,hit:0,falseAlarm:0,noNeighborSlow:0,exact:0,severe:0,
    severeFound:0,redCorrect:0,redShown:0};
}

export function score(c, actual, guess) {
  c.tests++;
  if (actual) {
    c.slow++;
    if (guess) c.hit++;
    if (guess === null) c.noNeighborSlow++;
    if (guess === actual) c.exact++;
    if (actual>=2) {
      c.severe++;
      if (guess) c.severeFound++;
      if (guess>=2) c.redCorrect++;
    }
  } else if (guess) c.falseAlarm++;
  if (guess>=2) c.redShown++;
}

export function evaluate(study, firstDay = 17) {
  const stats = new Map();
  const counters = group => {
    if (!stats.has(group)) stats.set(group, methods.map(empty));
    return stats.get(group);
  };
  const all = counters('All'), freeway = counters('Freeway'), other = counters('Other');
  const sites = new Set(), routes = new Set();
  for (const {id,ss,links} of study) {
    const route = counters(id);
    for (const s of ss) {
      s.base = [0,1,2,3].map(d=>baseline(s.speeds,d));
      s.fast = links.some(l=>l.fast && l.lo<=s.m && l.hi>=s.m);
    }
    for (let i=0;i<4*day;i++) {
      const closed = firstDay===17 && id==='4W' && i>=969 && i<1054 ? [22.4,24.1] : null;
      const points = [];
      for (const s of ss) {
        const speed=s.speeds[i], base=s.base[Math.floor(i/day)];
        const color=band(speed,base);
        if (color!==null) points.push({m:s.m,speed,base,color,s});
      }
      const daily=counters('Dec'+(firstDay+Math.floor(i/day)));
      for (const part of split(points,closed)) {
        for (let j=0;j<part.length;j++) {
          const {m,s,color}=part[j];
          if (!s.full[i]) continue;
          sites.add(s.id);
          routes.add(s.route);
          // Withhold every co-located detector to prevent a duplicate reading
          // from predicting itself. Use only contemporaneous other locations.
          let l=j-1,r=j+1;
          while (l>=0 && m-part[l].m<.001) l--;
          while (r<part.length && part[r].m-m<.001) r++;
          for (let k=0;k<methods.length;k++) {
            const guess=predict(methods[k],m,part[l],part[r]);
            score(all[k],color,guess);
            score((s.fast?freeway:other)[k],color,guess);
            score(route[k],color,guess);
            score(daily[k],color,guess);
          }
        }
      }
    }
  }
  console.log('Held-out sites', sites.size, 'routes',routes.size);
  const out = [['Group','Radius or linear',...Object.keys(empty()),'Precision %','Recall %','F1 %']];
  const pct=(x,y)=>y ? (100*x/y).toFixed(2) : '';
  for (const [name,counts] of stats) counts.forEach((c,i)=>{
    const shown=c.hit+c.falseAlarm;
    out.push([name,methods[i],...Object.values(c),pct(c.hit,shown),pct(c.hit,c.slow),
      pct(2*c.hit,c.slow+shown)]);
  });
  return out.map(row=>row.join(',')).join('\n')+'\n';
}

// A strip chart keeps actual distance and direction visible without map tiles.
export function example(study, firstDay = 17) {
  const color=['#ddd','#e67c00','#dc302d','#841529'];
  const label=(x,y,t,size=16)=>`<text x="${x}" y="${y}" font-size="${size}" fill="#18354a">${t}</text>`;
  const x=m=>Math.round(160+30*m);
  let svg='<svg xmlns="http://www.w3.org/2000/svg" width="1140" height="550" viewBox="0 0 1140 550" font-family="DejaVu Sans,sans-serif">'+
    '<title>Historical SR-4 congestion, three-mile pair model</title><rect width="1140" height="550" fill="#f6f8fa"/>'+
    label(35,44,'SR-4   /   Congestion only   ·   3-mile pair limit',30)+
    label(35,78,'December '+firstDay+', 2026 · Pacific time · Five-minute averages · Caltrans PeMS',18);
  for (let [i,hour] of [8,17].entries()) {
    const y=137+159*i;
    svg+=label(35,y,i?'5 PM':'8 AM',22);
    for (const [j,id] of ['4W','4E'].entries()) {
      const cy=y+34+j*47;
      svg+=label(35,cy+5,j?'Eastbound':'Westbound')+
        `<path d="M160 ${cy}H1090" stroke="#cdd7e0" stroke-width="5"/>`;
      for (const part of study.filter(p=>p.id===id && p.lo<31)) {
        const pts=part.ss.map(s=>({m:s.m,color:band(s.speeds[12*hour],baseline(s.speeds,0))}))
          .filter(p=>p.color!==null);
        for (const {a,b,color:k} of segments(pts,part.lo,Math.min(part.hi,31),markRadius,null,pairLimits.get('pair3')))
          svg+=`<path d="M${x(a)} ${cy}H${x(b)}" stroke="${color[k]}" stroke-width="14"/>`;
      }
    }
  }
  for (let m=0;m<=30;m+=5) svg+=label(x(m)-6,424,String(m));
  svg+=label(35,424,'SHN miles')+label(35,520,'Gray is the roadway. An uncolored section can mean normal speeds or insufficient data.',17);
  for (let [j,t] of ['40–<60%','20–<40%','Below 20%'].entries()) {
    const left=35+185*j;
    svg+=`<rect x="${left}" y="461" width="28" height="12" fill="${color[j+1]}"/>`+
      label(left+39,473,t.replace('<','&lt;'));
  }
  return svg+label(600,473,'Speed as a share of local free-flow speed')+'</svg>\n';
}
