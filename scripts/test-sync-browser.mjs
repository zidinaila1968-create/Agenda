// Real Chromium/IndexedDB integration; Drive and identities remain simulated.
import { chromium } from 'playwright-core';
import { createServer } from 'vite';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import assert from 'node:assert/strict';

const dir=await mkdtemp(join(tmpdir(),'mes-conges-sync-browser-'));
const secondDir=await mkdtemp(join(tmpdir(),'mes-conges-sync-retry-'));
const thirdDir=await mkdtemp(join(tmpdir(),'mes-conges-sync-conflict-'));
const fourthDir=await mkdtemp(join(tmpdir(),'mes-conges-sync-resolve-'));
const fifthDir=await mkdtemp(join(tmpdir(),'mes-conges-sync-remote-resolve-'));
const vite=await createServer({configFile:false,server:{host:'127.0.0.1',port:0},logLevel:'error',plugins:[{
 name:'sync-browser-test-page',configureServer(server){server.middlewares.use((req,res,next)=>{
  if(req.url==='/__sync_test__'){res.setHeader('content-type','text/html');res.end('<!doctype html><html><head><meta charset="utf-8"></head><body><script type="module" src="/scripts/sync-browser-fixture.ts"></script></body></html>');return;}
  next();
 });}
}]});
let context;
try{
 await vite.listen();const port=vite.httpServer.address().port,url=`http://127.0.0.1:${port}/__sync_test__`;
 const launch=(directory=dir)=>chromium.launchPersistentContext(directory,{executablePath:process.env.CHROME_PATH||'/usr/bin/google-chrome',headless:true,args:['--no-sandbox']});
 async function pageFor(ctx){const page=await ctx.newPage();await page.goto(url);await page.waitForFunction(()=>!!window.syncBrowserTest);await page.evaluate(()=>window.syncBrowserTest.open());return page;}
 context=await launch();let page=await pageFor(context);
 // Hold the same real Web Lock in a different tab; no adapter may reach Drive.
 const other=await pageFor(context);
 await page.evaluate(async()=>{
  let started;const ready=new Promise(resolve=>{started=resolve;});
  window.syncLockDone=navigator.locks.request('mes-conges-sync-operation-v1',async()=>{
   started();await new Promise(resolve=>{window.releaseSyncLock=resolve;});
  });
  await ready;
 });
 const blocked=await other.evaluate(async()=>{try{await window.syncBrowserTest.resume();return 'unexpected success';}catch(e){return e.message;}});
 assert.match(blocked,/déjà en cours/);
 const blockedState=await other.evaluate(()=>window.syncBrowserTest.state());
 assert.equal(blockedState.files.length,0);assert.equal(blockedState.requests,0);assert.equal(blockedState.profile.pendingUpload,undefined);
 await page.evaluate(async()=>{window.releaseSyncLock();await window.syncLockDone;});
 // The browser must release a lock when its owning tab disappears unexpectedly.
 await other.evaluate(async()=>{
  let started;const ready=new Promise(resolve=>{started=resolve;});
  navigator.locks.request('mes-conges-sync-operation-v1',async()=>{started();await new Promise(()=>{});});
  await ready;
 });
 await other.close();
 assert.equal(await page.evaluate(()=>navigator.locks.request('mes-conges-sync-operation-v1',()=>true)),true);
 let outcome=await page.evaluate(()=>window.syncBrowserTest.sendWithLostResponse());
 assert.equal(outcome.type,'remote-unconfirmed');
 let state=await page.evaluate(()=>window.syncBrowserTest.state());
 assert.equal(state.profile.baseId,null);assert.ok(state.profile.pendingUpload);assert.equal(state.files.length,1);assert.equal(state.requests,1);
 await context.close();context=undefined;
 // New browser process, same on-disk profile: the write-ahead marker must survive.
 context=await launch();page=await pageFor(context);
 outcome=await page.evaluate(()=>window.syncBrowserTest.resume());
 assert.deepEqual(outcome,{type:'synced',action:'uploaded'});
 state=await page.evaluate(()=>window.syncBrowserTest.state());
 assert.equal(state.profile.baseId,'00000000-0000-4000-8000-000000000001');assert.equal(state.profile.pendingUpload,undefined);assert.equal(state.files.length,1);assert.equal(state.requests,0);
 outcome=await page.evaluate(()=>window.syncBrowserTest.editAndSend());
 assert.deepEqual(outcome,{type:'synced',action:'uploaded'});
 state=await page.evaluate(()=>window.syncBrowserTest.state());assert.equal(state.files.length,2);assert.deepEqual(state.files[1].snapshot.parents,[state.files[0].snapshot.id]);assert.equal(state.files[1].snapshot.data.startDate,'2024-01-01');
 const writes=await page.evaluate(()=>window.syncBrowserTest.concurrentEdits());assert.equal(writes.filter(Boolean).length,1);
 state=await page.evaluate(()=>window.syncBrowserTest.state());assert(['2023-01-01','2022-01-01'].includes(state.profile.data.startDate));
 const localDate=state.profile.data.startDate;outcome=await page.evaluate(()=>window.syncBrowserTest.competingUpload());
 assert.equal(outcome.type,'conflict');state=await page.evaluate(()=>window.syncBrowserTest.state());assert.equal(state.profile.data.startDate,localDate);assert.equal(state.profile.baseId,'00000000-0000-4000-8000-000000000003');assert.equal(state.profile.pendingUpload,undefined);assert.equal(state.files.length,4);
 await context.close();context=undefined;
 context=await launch(secondDir);page=await pageFor(context);
 outcome=await page.evaluate(()=>window.syncBrowserTest.sendWithFailureBeforeWrite());assert.equal(outcome.type,'remote-unconfirmed');
 state=await page.evaluate(()=>window.syncBrowserTest.state());assert.equal(state.files.length,0);const expectedFileId=state.profile.pendingUpload.fileId;assert.ok(expectedFileId);
 await context.close();context=undefined;context=await launch(secondDir);page=await pageFor(context);
 outcome=await page.evaluate(()=>window.syncBrowserTest.resume());assert.deepEqual(outcome,{type:'synced',action:'uploaded'});
 state=await page.evaluate(()=>window.syncBrowserTest.state());assert.equal(state.files.length,1);assert.equal(state.files[0].id,expectedFileId);assert.equal(state.profile.pendingUpload,undefined);
 await context.close();context=undefined;context=await launch(thirdDir);page=await pageFor(context);
 outcome=await page.evaluate(()=>window.syncBrowserTest.sendWithFailureBeforeWrite());assert.equal(outcome.type,'remote-unconfirmed');
 await context.close();context=undefined;context=await launch(thirdDir);page=await pageFor(context);
 await page.evaluate(()=>window.syncBrowserTest.addConcurrentHead());
 outcome=await page.evaluate(()=>window.syncBrowserTest.resume());assert.equal(outcome.type,'conflict');assert.equal(outcome.reason,'heads-changed');
 outcome=await page.evaluate(()=>window.syncBrowserTest.preservePending());assert.equal(outcome.type,'conflict');assert.equal(outcome.reason,'concurrent-upload');
 state=await page.evaluate(()=>window.syncBrowserTest.state());assert.equal(state.files.length,2);assert.equal(state.profile.pendingUpload,undefined);assert.equal(state.profile.data.startDate,'');
 await context.close();context=undefined;context=await launch(fourthDir);page=await pageFor(context);
 await page.evaluate(()=>window.syncBrowserTest.addConcurrentHead());outcome=await page.evaluate(()=>window.syncBrowserTest.resolveLocalWithFailure());assert.equal(outcome.type,'remote-unconfirmed');
 state=await page.evaluate(()=>window.syncBrowserTest.state());const resolutionFile=state.profile.pendingLocalResolution.fileId;assert.ok(resolutionFile);
 await context.close();context=undefined;context=await launch(fourthDir);page=await pageFor(context);
 outcome=await page.evaluate(()=>window.syncBrowserTest.recoverLocalResolution());assert.deepEqual(outcome,{type:'synced',action:'uploaded'});
 state=await page.evaluate(()=>window.syncBrowserTest.state());assert.equal(state.files.length,2);assert.equal(state.files[1].id,resolutionFile);assert.equal(state.profile.baseId,'00000000-0000-4000-8000-000000000001');assert.equal(state.profile.pendingLocalResolution,undefined);
 await context.close();context=undefined;context=await launch(fifthDir);page=await pageFor(context);
 await page.evaluate(()=>window.syncBrowserTest.addConcurrentHead());outcome=await page.evaluate(()=>window.syncBrowserTest.resolveRemoteWithFailure());assert.equal(outcome.type,'remote-unconfirmed');
 state=await page.evaluate(()=>window.syncBrowserTest.state());const safetyFile=state.profile.pendingRemoteResolution.safety.fileId,finalFile=state.profile.pendingRemoteResolution.resolution.fileId;assert.equal(state.profile.data.startDate,'');
 await context.close();context=undefined;context=await launch(fifthDir);page=await pageFor(context);
 outcome=await page.evaluate(()=>window.syncBrowserTest.recoverRemoteResolution());assert.deepEqual(outcome,{type:'synced',action:'downloaded'});
 state=await page.evaluate(()=>window.syncBrowserTest.state());assert.equal(state.files.length,3);assert.equal(state.files[1].id,safetyFile);assert.equal(state.files[1].snapshot.data.startDate,'');assert.equal(state.files[2].id,finalFile);assert.equal(state.profile.data.startDate,'2025-01-01');assert.equal(state.profile.pendingRemoteResolution,undefined);
 console.log('PASS: real Chromium Web Locks across tabs, IndexedDB persistence, fixed-ID retries and local/remote conflict recovery (mock Drive).');
}finally{if(context)await context.close();await vite.close();await rm(dir,{recursive:true,force:true});await rm(secondDir,{recursive:true,force:true});await rm(thirdDir,{recursive:true,force:true});await rm(fourthDir,{recursive:true,force:true});await rm(fifthDir,{recursive:true,force:true});}
