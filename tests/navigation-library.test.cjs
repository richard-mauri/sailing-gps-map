'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const api=require('../assets/js/navigation-library.js');
const fs=require('node:fs'),path=require('node:path');
const token='a'.repeat(64);
const payload=JSON.stringify({format:'sailing-gps-map-saved-views',version:1,views:[{name:'Test',lat:0,lng:0,zoom:14}]});
const record={id:'12345678-1234-4234-8234-123456789abc',type:'views',name:'Test',checksum:'a'.repeat(64)};
test('session credential and exact trusted request; signout',async()=>{
  api.signOut();assert.equal(api.hasToken(),false);
  let calls=0;
  const fetcher=async(url,opts)=>{calls++;assert.equal(url,api.ORIGIN+'/navigation/v1/views');assert.equal(opts.headers.Authorization,'Bearer '+token);assert.equal(opts.body,payload);assert.equal(opts.redirect,'error');assert.equal(opts.credentials,'omit');assert.equal(opts.cache,'no-store');return new Response(JSON.stringify(record),{status:201});};
  await assert.rejects(api.exportRecord('views',payload,fetcher),/token/);
  assert.equal(api.setToken('bad'),false);assert.equal(api.setToken(token),true);
  assert.deepEqual(await api.exportRecord('views',payload,fetcher),record);
  assert.equal(calls,1);assert.equal(api.signOut(),true);assert.equal(api.hasToken(),false);
});
test('invalid credentials clear session; network error does not retry',async()=>{
  api.setToken(token);
  await assert.rejects(api.exportRecord('views',payload,async()=>new Response('',{status:401})),/rejected/);
  assert.equal(api.hasToken(),false);
  api.setToken(token);let calls=0;
  await assert.rejects(api.exportRecord('views',payload,async()=>{calls++;throw Error('private');}),/may have succeeded/);
  assert.equal(calls,1);assert.equal(api.isPending(),false);
  api.signOut();
});
test('concurrent writes and credential changes prevented; only views enabled',async()=>{
  api.setToken(token);let release;
  const first=api.exportRecord('views',payload,()=>new Promise(r=>{release=r;}));
  assert.equal(api.isPending(),true);assert.equal(api.signOut(),false);assert.equal(api.setToken('b'.repeat(64)),false);
  await assert.rejects(api.exportRecord('views',payload),/already/);
  await assert.rejects(api.exportRecord('tracks',payload),/Unsupported/);
  release(new Response(JSON.stringify(record),{status:201}));await first;api.signOut();
});
test('new script is loaded before app and cached; controls present',()=>{
  const read=p=>fs.readFileSync(path.join(__dirname,'..',p),'utf8');
  const html=read('index.html');assert.ok(html.indexOf('navigation-library.js')<html.indexOf('assets/js/app.js'));
  assert.match(read('service-worker.js'),/assets\/js\/navigation-library\.js/);
  const app=read('assets/js/app.js');for(const id of ['online-token-set','online-token-clear','info-views-online-export'])assert.ok(app.includes('id="'+id+'"'));
  assert.match(app,/views:\[selected\]/);
});
