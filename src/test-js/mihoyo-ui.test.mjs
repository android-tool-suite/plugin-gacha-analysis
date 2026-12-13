import {test} from 'node:test';
import assert from 'node:assert/strict';
import {appFixture} from './helpers/app-fixture.mjs';

test('role authentication error offers only local CN Genshin records and never fetches links automatically', async()=>{
  const f=appFixture();await f.app.load();
  const {state}=f.app;
  state.mihoyoCookie='fixture';
  state.directory.hk4e=state.datasets.hk4e.accounts=[{uid:'123456789'},{uid:'523456789'},{uid:'623456789'},{uid:'123456788',region:'os_asia'}];
  f.context.mihoyo={loadRoles:async()=>{throw Object.assign(Error('fixture'),{retcode:-100});}};
  await f.app.loadMihoyoRoles('fixture');
  assert.equal(state.mihoyoLocal,true);
  assert.equal(state.mihoyoRolesLoaded,false);
  assert.deepEqual(Array.from(state.mihoyoRoles,r=>r.region),['cn_gf01','cn_qd01']);
  assert.equal(state.link,null);
});

test('QR PNG export uses a plain filename and cleans up temporary bytes on save and cancellation',async()=>{
  const f=appFixture();await f.app.load();
  f.app.state.mihoyoQr={loginUrl:'fixture-private',expiresAt:Date.now()+60000};
  const calls=[];
  f.context.qrcode=()=>({addData(){},make(){},getModuleCount:()=>25,renderTo2dContext(){}});
  f.context.document.createElement=()=>({
    getContext:()=>({fillRect(){},translate(){}}),
    toBlob:cb=>cb(new Blob(['fixture']))
  });
  f.context.ats.writeBlob=async()=>{};
  for(const saved of [true,false]){
    f.context.ats.call=async(method,payload)=>{calls.push({method,payload});return {saved,cancelled:!saved};};
    await f.app.saveMihoyoQr();
    assert.equal(calls.at(-2).method,'file.export.save');
    assert.equal(calls.at(-2).payload.mimeType,'image/png');
    assert.equal(calls.at(-2).payload.destination,'gallery');
    assert.equal(calls.at(-1).method,'storage.blob.delete');
    assert.doesNotMatch(JSON.stringify(calls),/fixture-private/);
  }
});

test('automatic role fallback is quiet on entry and reuses updated local records until manual refresh',async()=>{
  const f=appFixture();await f.app.load();
  const {state}=f.app;
  f.values['mihoyo-session']={session:'fixture'};
  state.directory.hk4e=state.datasets.hk4e.accounts=[{uid:'123456789'}];
  let calls=0;
  f.context.mihoyo={loadRoles:async()=>{calls++;throw Object.assign(Error('web role failure'),{retcode:-100});}};
  f.app.openView('acquire');state.acquireSource='mihoyo';
  const enter=async()=>{f.app.requestMihoyoSource();await new Promise(resolve=>setTimeout(resolve,0));};
  await enter();
  assert.equal(calls,1);
  assert.equal(state.mihoyoLocal,true);
  state.directory.hk4e=state.datasets.hk4e.accounts=[{uid:'123456780'}];
  await enter();
  assert.equal(calls,1);
  assert.equal(state.mihoyoRoles[0].uid,'123456780');
  assert.ok(!f.notices.includes('web role failure'));
  await f.app.loadMihoyoRoles('fixture',true);
  assert.equal(calls,2);
  assert.equal(f.notices.at(-1),'web role failure');
  state.directory.hk4e=state.datasets.hk4e.accounts=[];
  await enter();
  assert.equal(calls,3);
  assert.equal(state.mihoyoLocal,false);
  assert.equal(f.notices.filter(v=>v==='web role failure').length,2);
});
