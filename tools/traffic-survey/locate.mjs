// Local equirectangular metric at 38 N. Return the nearest point on a segment.
function delta(a,b) { return [(b[0]-a[0])*87832,(b[1]-a[1])*111000]; }
export function locate(point,road) {
  let best = {error:Infinity}, meters = 0;
  for (let i=1; i<road.length; ++i) {
    const [x,y] = delta(road[i-1],road[i]);
    const [u,v] = delta(road[i-1],point);
    const len = Math.hypot(x,y);
    if (!len) continue;
    const f = Math.max(0,Math.min(1,(u*x+v*y)/(len*len)));
    const error = Math.hypot(u-f*x,v-f*y);
    if (error < best.error) best = {error,meters:meters+f*len,index:i-1+f};
    meters += len;
  }
  return best;
}
