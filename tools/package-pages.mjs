// Run from the checkout root. Only the explicitly reviewed static files ship.
import {copyFileSync, lstatSync, mkdirSync, readFileSync, readdirSync, rmSync} from 'node:fs';
import {dirname, join, posix} from 'node:path';
import assert from 'node:assert/strict';
const read = name => readFileSync(name,'utf8');
const list=read('pages-files.txt').trim().split(/\r?\n/);
const allowed=new Set(list);
assert.equal(list.length,allowed.size);
for(const name of list){
  assert(/^(?:index\.html|guide\.html|manifest\.json|service-worker\.js|assets\/[a-z0-9_./-]+\.(?:css|js|png|svg|ttf|woff|js\.map)|assets\/js\/traffic-regional\.json)$/i.test(name),name);
  const parts=name.split('/');
  for(let i=1;i<=parts.length;i++){
    assert(!['','..','.'].includes(parts[i-1]),name);
    const item=lstatSync(parts.slice(0,i).join('/'));
    assert(i===parts.length ? item.isFile() : item.isDirectory(),name);
  }
}
const check=name=>assert(allowed.has(name.replace(/^\//,'')), 'Missing Pages dependency '+name);
for(const name of ['index.html','guide.html','manifest.json','service-worker.js','assets/js/traffic-regional.json']) check(name);
for(const file of ['index.html','guide.html'])
  for(const [,url] of read(file).matchAll(/(?:src|href)="([^"]+)"/g))
    if(!/^(?:https?:|#|mailto:)/.test(url)) check(url.split(/[?#]/)[0]);
for(const {src} of JSON.parse(read('manifest.json')).icons) check(src);
for(const [,url] of read('service-worker.js').matchAll(/(?:url:\s*|importScripts\()'([^']+)'/g)) check(url);
for(const file of list.filter(f=>f.endsWith('.css')))
  for(const [,url] of read(file).matchAll(/url\(['"]?([^'")]+)['"]?\)/g))
    if(!/^(?:data:|#|https?:)/.test(url)) check(posix.join(dirname(file),url.split(/[?#]/)[0]));
for(const name of ['core','precaching','routing','strategies']) check('assets/vendor/workbox-7.4.0/workbox-'+name+'.prod.js');
const output='dist';
const current=lstatSync(output,{throwIfNoEntry:false});
if(current){
  assert(current.isDirectory(),'Refusing non-directory dist');
  rmSync(output,{recursive:true});
}
for(const file of list){
  const dest=join(output,file);
  mkdirSync(dirname(dest),{recursive:true});
  copyFileSync(file,dest);
}
const built=readdirSync(output,{recursive:true}).filter(f=>!lstatSync(join(output,f)).isDirectory());
assert.deepEqual(built.sort(),list.sort());
console.log('Pages package verified:',built.length,'files');
