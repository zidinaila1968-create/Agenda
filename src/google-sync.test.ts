import { IDBFactory } from 'fake-indexeddb';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { emptyData } from './domain';
import { GoogleSession } from './google-auth';
import { preserveGooglePendingBranch, resolveGoogleLocalDurably, recoverGoogleLocalResolution, resolveGoogleRemoteDurably, recoverGoogleRemoteResolution, syncGoogleSession } from './google-sync';
import { SyncDatabase } from './sync-db';
import { createSnapshot, type Snapshot } from './sync';

const id=(n:number)=>`00000000-0000-4000-8000-${String(n).padStart(12,'0')}`;
class FakeDrive {
 files:{id:string;snapshot:Snapshot}[]=[];postCount=0;generated=0;listFails=false;loseResponse=false;failBeforeWrite=false;
 request:typeof fetch=async(input,init)=>{
  const url=new URL(typeof input==='string'?input:input instanceof URL?input.href:input.url);
  if(new Headers(init?.headers).get('Authorization')!=='Bearer test-token')return new Response('',{status:401});
  if(url.pathname==='/drive/v3/files/generateIds')return Response.json({ids:[`generated-${++this.generated}`],space:'appDataFolder'});
  if(url.pathname==='/upload/drive/v3/files'){
   this.postCount++;if(this.failBeforeWrite)throw Error('offline before write');const body=String(init?.body),parts=body.split('\r\n\r\n');
   const snapshot=JSON.parse(parts[2].split('\r\n--')[0]) as Snapshot;
   const id=JSON.parse(parts[1].split('\r\n--')[0]).id as string;
   if(this.files.some(f=>f.id===id))return new Response('',{status:409});
   this.files.push({id,snapshot});
   if(this.loseResponse)throw new TypeError('network lost');
   return Response.json({id});
  }
  if(url.pathname==='/drive/v3/files'){
   if(this.listFails)throw new TypeError('network lost');
   return Response.json({files:this.files.map(f=>({id:f.id,name:'mes-conges-snapshot-v1.json'}))});
  }
  const file=this.files.find(f=>url.pathname===`/drive/v3/files/${f.id}`);
  return file?Response.json(file.snapshot):new Response('',{status:404});
 };
}
function session(remote:FakeDrive,sub='google-sub'){
 return new GoogleSession({sub,email:'test@gmail.com'},'test-token',Date.now()+60_000,remote.request);
}
beforeEach(()=>{
 let held=false;
 vi.stubGlobal('navigator',{locks:{request:async (_name:string,_options:unknown,callback:(lock:object|null)=>Promise<unknown>)=>{
  if(held)return callback(null);held=true;try{return await callback({});}finally{held=false;}
 }}});
});
afterEach(()=>vi.unstubAllGlobals());
describe('adaptateur Google préparatoire (réseau simulé)',()=>{
 it('relie session, transport Drive et journal transactionnel sans enregistrer le jeton',async()=>{
  const factory=new IDBFactory(),db=await SyncDatabase.open('google',factory),remote=new FakeDrive(),auth=session(remote);
  try{
   await db.initialize(emptyData());await db.bind(auth.identity.sub);
   expect(await syncGoogleSession(db,auth,()=>id(1))).toEqual({type:'synced',action:'uploaded'});
   expect(remote.files).toHaveLength(1);expect((await db.read()).baseId).toBe(id(1));
   expect(JSON.stringify(await db.read())).not.toContain('test-token');
   expect(JSON.stringify(remote.files)).not.toContain('test-token');
  }finally{auth.disconnect();db.close();}
 });
 it('retrouve un envoi accepté avec réponse perdue après fermeture et reconnexion',async()=>{
  const factory=new IDBFactory(),db=await SyncDatabase.open('google',factory),remote=new FakeDrive(),first=session(remote);
  try{
   await db.initialize(emptyData());await db.bind(first.identity.sub);remote.loseResponse=true;
   const original=remote.request;remote.request=async(input,init)=>{
    const result=original(input,init);if(init?.method==='POST'){try{return await result;}finally{remote.listFails=true;}}return result;
   };
   // The request function is captured by the session, so reconnect with the instrumented transport.
   first.disconnect();const auth=session(remote);
   try{expect(await syncGoogleSession(db,auth,()=>id(1))).toMatchObject({type:'remote-unconfirmed'});}finally{auth.disconnect();}
   expect(remote.postCount).toBe(1);db.close();remote.listFails=false;
   const reopened=await SyncDatabase.open('google',factory),second=session(remote);
   try{
    expect(await syncGoogleSession(reopened,second,()=>id(2))).toEqual({type:'synced',action:'uploaded'});
    expect(remote.postCount).toBe(1);expect((await reopened.read()).baseId).toBe(id(1));
   }finally{second.disconnect();reopened.close();}
  }finally{first.disconnect();db.close();}
 });
 it('reprend après un échec avant envoi grâce au même identifiant Drive',async()=>{
  const factory=new IDBFactory(),db=await SyncDatabase.open('google-retry',factory),remote=new FakeDrive(),auth=session(remote);
  try{
   await db.initialize(emptyData());await db.bind(auth.identity.sub);remote.failBeforeWrite=true;
   expect(await syncGoogleSession(db,auth,()=>id(1))).toMatchObject({type:'remote-unconfirmed'});
   expect((await db.read()).pendingUpload?.fileId).toBe('generated-1');expect(remote.files).toHaveLength(0);
   auth.disconnect();db.close();const reopened=await SyncDatabase.open('google-retry',factory),second=session(remote);remote.failBeforeWrite=false;
   try{
    expect(await syncGoogleSession(reopened,second,()=>id(2))).toEqual({type:'synced',action:'uploaded'});
    expect(remote.generated).toBe(1);expect(remote.files).toHaveLength(1);expect(remote.files[0].id).toBe('generated-1');
   }finally{second.disconnect();reopened.close();}
  }finally{auth.disconnect();db.close();}
 });
 it('préserve explicitement un envoi en attente et signale la branche concurrente',async()=>{
  const db=await SyncDatabase.open('preserve',new IDBFactory()),remote=new FakeDrive(),auth=session(remote);
  try{
   await db.initialize(emptyData());await db.bind(auth.identity.sub);remote.failBeforeWrite=true;
   expect(await syncGoogleSession(db,auth,()=>id(1))).toMatchObject({type:'remote-unconfirmed'});
   const pending=(await db.read()).pendingUpload!,other=emptyData();other.startDate='2025-01-01';
   remote.files.push({id:'other',snapshot:createSnapshot(other,[],id(2))});remote.failBeforeWrite=false;
   expect(await syncGoogleSession(db,auth)).toMatchObject({type:'conflict',reason:'heads-changed'});
   expect(await preserveGooglePendingBranch(db,auth,pending)).toMatchObject({type:'conflict',reason:'concurrent-upload'});
   expect(remote.files).toHaveLength(2);expect((await db.read()).baseId).toBe(id(1));expect((await db.read()).data.startDate).toBe('');
  }finally{auth.disconnect();db.close();}
 });
 it('reprend une résolution locale journalisée après reconnexion sans perte de branches',async()=>{
  const factory=new IDBFactory(),db=await SyncDatabase.open('resolve',factory),remote=new FakeDrive(),first=session(remote);
  try{
   await db.initialize(emptyData());await db.bind(first.identity.sub);
   const firstRemote=emptyData();firstRemote.startDate='2025-01-01';remote.files.push({id:'other',snapshot:createSnapshot(firstRemote,[],id(1))});
   const p=await db.read(),heads=[remote.files[0].snapshot];remote.failBeforeWrite=true;
   expect(await resolveGoogleLocalDurably(db,first,p.revision,heads,()=>id(2))).toMatchObject({type:'remote-unconfirmed'});
   first.disconnect();db.close();remote.failBeforeWrite=false;
   const reopened=await SyncDatabase.open('resolve',factory),second=session(remote);
   try{
    expect(await recoverGoogleLocalResolution(reopened,second)).toEqual({type:'synced',action:'uploaded'});
    expect(remote.files).toHaveLength(2);expect(remote.files[1].snapshot.parents).toEqual([id(1)]);expect((await reopened.read()).baseId).toBe(id(2));
   }finally{second.disconnect();reopened.close();}
  }finally{first.disconnect();db.close();}
 });
 it('reprend une résolution distante après reconnexion en conservant la copie locale',async()=>{
  const factory=new IDBFactory(),db=await SyncDatabase.open('resolve-remote',factory),remote=new FakeDrive(),first=session(remote);
  try{
   const local=emptyData();local.startDate='2024-01-01';await db.initialize(local);await db.bind(first.identity.sub);
   const other=emptyData();other.startDate='2025-01-01';remote.files.push({id:'other',snapshot:createSnapshot(other,[],id(1))});
   const p=await db.read(),heads=[remote.files[0].snapshot];remote.failBeforeWrite=true;let n=2;
   expect(await resolveGoogleRemoteDurably(db,first,p.revision,heads,id(1),()=>id(n++))).toMatchObject({type:'remote-unconfirmed'});
   first.disconnect();db.close();remote.failBeforeWrite=false;const reopened=await SyncDatabase.open('resolve-remote',factory),second=session(remote);
   try{
    expect(await recoverGoogleRemoteResolution(reopened,second)).toEqual({type:'synced',action:'downloaded'});
    expect(remote.files).toHaveLength(3);expect(remote.files[1].snapshot.data.startDate).toBe('2024-01-01');expect((await reopened.read()).data.startDate).toBe('2025-01-01');
   }finally{second.disconnect();reopened.close();}
  }finally{first.disconnect();db.close();}
 });
 it('bloque tous les points d’entrée pendant une opération et ne contacte pas Drive',async()=>{
  const db=await SyncDatabase.open('exclusive',new IDBFactory()),remote=new FakeDrive(),auth=session(remote);
  try{
   await db.initialize(emptyData());await db.bind(auth.identity.sub);const p=await db.read();
   const snap=createSnapshot(p.data,[],id(1));let release!:()=>void,started!:()=>void;
   const waiting=new Promise<void>(resolve=>{release=resolve;}),ready=new Promise<void>(resolve=>{started=resolve;});
   const held=navigator.locks.request('mes-conges-sync-operation-v1',{mode:'exclusive',ifAvailable:true},async()=>{started();await waiting;});await ready;
   const pending={snapshot:snap,revision:p.revision,baseId:null,fileId:'file-1'};
   const calls=[()=>syncGoogleSession(db,auth),()=>preserveGooglePendingBranch(db,auth,pending),
    ()=>resolveGoogleLocalDurably(db,auth,p.revision,[snap]),()=>recoverGoogleLocalResolution(db,auth),
    ()=>resolveGoogleRemoteDurably(db,auth,p.revision,[snap],snap.id),()=>recoverGoogleRemoteResolution(db,auth)];
   try{for(const call of calls)await expect(call()).rejects.toThrow(/déjà en cours/);}
   finally{release();await held;}
   expect(remote.postCount).toBe(0);expect(remote.generated).toBe(0);expect(await db.read()).toEqual(p);
  }finally{auth.disconnect();db.close();}
 });
 it('refuse un autre compte ou une session déconnectée sans accès à Drive',async()=>{
  const db=await SyncDatabase.open('google',new IDBFactory()),remote=new FakeDrive(),auth=session(remote,'wrong');
  try{
   await db.initialize(emptyData());await db.bind('google-sub');
   await expect(syncGoogleSession(db,auth,()=>id(1))).rejects.toThrow(/autre compte/);expect(remote.postCount).toBe(0);
   auth.disconnect();await expect(Promise.resolve().then(()=>syncGoogleSession(db,auth))).rejects.toThrow(/interrompue/);
  }finally{auth.disconnect();db.close();}
 });
});
