// Static, north-up small multiples. Coverage, never traffic conditions.
export function mapSVG(rows) {
  const xy=([lon,lat])=>[Math.round((lon+122.55)*420+20),Math.round((38.55-lat)*532+30)];
  const text=(x,y,str,size=14,fill='#17344a')=>
    `<text x="${x}" y="${y}" font-size="${size}" fill="${fill}">${str}</text>`;
  let out='<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1220 920" width="1220" height="920" font-family="DejaVu Sans,sans-serif">'+
    '<title>Estimated speed coverage at 4 PM Pacific on December 18, 2026</title>'+
    '<rect width="1220" height="920" fill="#f2f6f7"/>'+
    text(30,42,'Where PeMS could support a traffic overlay',29)+
    text(30,72,'December 18, 2026 · 4 PM Pacific    /    Coverage only. Colors do not show speed or road status.',17);
  const colors={gap:'#ba5b34',cap:'#8071b9',between:'#087e82'};
  const labels=[[15,409,"San Francisco"],[26,583,"San Mateo"],[242,710,"San Jose"],
    [172,418,"Oakland"],[253,294,"Concord"],[372,314,"Antioch"],[476,337,"Stockton"],
    [341,529,"Livermore"],[497,473,"Tracy"],[189,119,"Fairfield"],[96,227,"Vallejo"],
    [297,362,"4"],[441,399,"4"],[387,286,"160"],[183,400,"24"],[193,253,"80"],
    [273,460,"680"],[191,558,"880"],[85,599,"101"],[311,473,"580"],[443,445,"205"]];
  for(const [i,dirs] of ['EN','WS'].entries()) {
    out+='<g transform="translate('+(20+i*598)+' 102)"><rect width="582" height="752" rx="14" fill="white"/>'+
      text(20,33,i?'Westbound and southbound':'Eastbound and northbound',20);
    let dots='';
    for(const {r,d,parts,ranges,observed,group} of rows.filter(row=>dirs.includes(row.d))) {
      const lines={gap:'',between:'',cap:''};
      for(const {a} of parts) {
        for(let j=1;j<a.length;j++) {
          const {pm:b,xy:q}=a[j],{pm:c,xy:p}=a[j-1];
          const at=t=>xy(p.map((v,k)=>v+(q[k]-v)*(t-c)/(b-c))).join(',');
          for(const [start,end,key] of ranges) {
            const u=Math.max(c,start),v=Math.min(b,end);
            if(v<=u) continue;
            const left=at(u),right=at(v);
            if(left===right) continue;
            if(!lines[key].endsWith(' '+left)) lines[key]+='M'+left;
            lines[key]+=' '+right;
          }
        }
      }
      out+='<g><title>'+r+d+'</title>';
      for(const [k,path] of Object.entries(lines)) if(path)
        out+='<path d="'+path+'" stroke="'+colors[k]+'" stroke-width="4.5" fill="none" stroke-linejoin="round"/>';
      out+='</g>';
      for(const s of group) if(observed.includes(s.m)) dots+='M'+xy([s.x,s.y]).join(',')+'h.1';
    }
    out+='<path d="'+dots+'" stroke="#082f49" stroke-width="3" stroke-linecap="round"/>';
    for(const label of labels) out+=text(...label);
    out+='</g>';
  }
  for(const [x,color,label] of [[30,'#082f49','Detector'],[213,colors.between,'Interpolated'],[440,colors.cap,'End extension'],[680,colors.gap,'No estimate']])
    out+='<rect x="'+x+'" y="874" width="21" height="12" fill="'+color+'"/>'+text(x+30,886,label,16);
  return out+text(30,910,'Caltrans PeMS and State Highway Network · Selected mainlines only · Historical feasibility study',13)+'</svg>\n';
}
