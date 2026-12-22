import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';

const app = readFileSync(new URL('../assets/js/traffic.js',import.meta.url),'utf8');
const endpoint = 'https://traffic.themauris.org/api/traffic/regional';
for (const [button,extent] of [
  ['Show Traffic',null],
  ['section button',[[37.96,-122.04],[38.04,-121.75]]],
  ['.regional-view',[[36.55,-123.10],[38.34,-121.30]]]
]) {
  test(button+' polls only on Street Map and clears on map switch',async t=>{
    let active=true, launch, signal, notice, fitted=null;
    const nodes={},events={},paths=[];
    const element=()=>({
      setAttribute(){},replaceChildren(){},remove(){},prepend(){},
      querySelector(key){return nodes[key]??=element();},
      insertBefore(control){launch=control;},
      showModal(){this.open=true;},close(){this.open=false;}
    });
    const document={createDocumentFragment:element,getElementById:element,createElement:element,
      body:{append(){}},addEventListener(){},removeEventListener(){}};
    const map={on(key,fn){events[key]=fn;},getPane:element,fitBounds(bounds){fitted=bounds;},
      getBounds:()=>({pad:()=>({intersects:()=>false})}),getZoom:()=>15};
    const L={control:()=>({addTo(){notice=this.onAdd();},remove(){notice=null;}}),
      SVG:{create:element},DomEvent:{disableClickPropagation(){}},latLngBounds:bounds=>bounds,
      Layer:{extend:methods=>class {addTo(){methods.onAdd();} remove(){methods.onRemove();}}}};
    const host={document,map,L,AbortController,streetMap:{active:()=>active},inspectStreetView:fn=>fn(),
      setTimeout,clearTimeout,setInterval:(fn,ms)=>setInterval(fn,ms).unref(),clearInterval,
      addEventListener(){},removeEventListener(){},fetch:async(path,opts)=>{
        paths.push(path);
        signal=opts.signal;
        return new Response(null,{status:503});
      }};
    host.window=host;
    vm.runInNewContext(app,host);
    const switchAway=()=>{active=false;events['layeradd layerremove baselayerchange']();};
    t.after(switchAway);
    launch.onclick();
    assert.deepEqual(paths,[]);
    if (extent) nodes[button].onclick();
    else {
      nodes.input.checked=true;
      nodes.input.onchange();
    }
    await new Promise(resolve=>setImmediate(resolve));
    assert.deepEqual(structuredClone(fitted),extent);
    assert.deepEqual(paths,[endpoint]);
    assert.equal(notice.textContent,"Traffic unavailable");
    switchAway();
    assert.equal(nodes.input.checked,false);
    assert.equal(notice,null);
    assert.ok(signal.aborted);
    launch.onclick();
    assert.deepEqual(paths,[endpoint]);
  });
}
