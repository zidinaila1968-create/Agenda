import { IDBFactory, IDBObjectStore } from 'fake-indexeddb';
import { describe, expect, it, vi } from 'vitest';
import { emptyData } from './domain';
import { syncDurably, recoverDurableUpload, preservePendingBranch } from './durable-upload';
import { createSnapshot, type Snapshot } from './sync';
import { SyncDatabase } from './sync-db';
import { syncOnce, type SnapshotStore } from './sync-runner';

const id=(n:number)=>`00000000-0000-4000-8000-${String(n).padStart(12,'0')}`;
class Remote implements SnapshotStore {
 items:Snapshot[]=[];sent=0;
 async list(){return structuredClone(this.items);}
 async create(snapshot:Snapshot){this.sent++;this.items.push(structuredClone(snapshot));}
}
async function setup(){
 const factory=new IDBFactory(),db=await SyncDatabase.open('device',factory);
 await db.initialize(emptyData());await db.bind('account');return {factory,db,remote:new Remote()};
}
describe('journal durable des envois préparatoires',()=>{
 it('conserve une intention avant envoi et la récupère après fermeture sans renvoi',async()=>{
  const {factory,db,remote}=await setup();
  remote.create=async(snapshot)=>{remote.sent++;remote.items.push(structuredClone(snapshot));throw Error('réponse perdue');};
  const originalList=remote.list.bind(remote);let count=0;
  remote.list=async()=>{if(++count>1)throw Error('hors ligne');return originalList();};
  expect(await syncDurably(db,'account',remote,()=>id(1))).toMatchObject({type:'remote-unconfirmed'});
  expect((await db.read()).pendingUpload?.snapshot.id).toBe(id(1));db.close();
  const reopened=await SyncDatabase.open('device',factory);
  try{
   remote.list=originalList;
   expect(await recoverDurableUpload(reopened,'account',remote)).toEqual({type:'synced',action:'uploaded'});
   const p=await reopened.read();expect(p.baseId).toBe(id(1));expect(p.pendingUpload).toBeUndefined();expect(remote.sent).toBe(1);
  }finally{reopened.close();}
 });
 it('télécharge et vérifie une version distante sans écraser une édition locale',async()=>{
  const {db,remote}=await setup();
  try{
   expect(await syncDurably(db,'account',remote,()=>id(1))).toEqual({type:'synced',action:'uploaded'});
   expect(await syncDurably(db,'account',remote)).toEqual({type:'synced',action:'unchanged'});
   const data=emptyData();data.startDate='2025-01-01';remote.items.push(createSnapshot(data,[id(1)],id(2)));
   const listing=remote.list.bind(remote);
   remote.list=async()=>{const value=await listing(),profile=await db.read(),changed=structuredClone(profile.data);changed.startDate='2024-01-01';await db.saveData(profile.revision,changed);return value;};
   expect(await syncDurably(db,'account',remote)).toEqual({type:'local-changed'});
   const profile=await db.read();expect(profile.data.startDate).toBe('2024-01-01');expect(profile.baseId).toBe(id(1));
   remote.list=listing;
   expect(await syncDurably(db,'account',remote)).toMatchObject({type:'conflict',reason:'diverged'});
  }finally{db.close();}
 });
 it('télécharge une version distante quand la copie locale n’a pas changé',async()=>{
  const {db,remote}=await setup();
  try{
   await syncDurably(db,'account',remote,()=>id(1));const data=emptyData();data.startDate='2025-01-01';remote.items.push(createSnapshot(data,[id(1)],id(2)));
   expect(await syncDurably(db,'account',remote)).toEqual({type:'synced',action:'downloaded'});
   const p=await db.read();expect(p.data.startDate).toBe('2025-01-01');expect(p.baseId).toBe(id(2));
  }finally{db.close();}
 });
 it('ne suppose pas un échec après interruption avant envoi et ne renvoie rien',async()=>{
  const {factory,db,remote}=await setup();const p=await db.read();const snapshot=createSnapshot(p.data,[],id(1));
  expect(await db.beginUpload('account',p.revision,snapshot)).toBe('started');db.close();
  const reopened=await SyncDatabase.open('device',factory);
  try{
   expect(await syncDurably(reopened,'account',remote,()=>id(2))).toMatchObject({type:'remote-unconfirmed'});
   expect(remote.sent).toBe(0);expect((await reopened.read()).pendingUpload?.snapshot.id).toBe(id(1));
   await expect(syncOnce(reopened.forAccount('account'),remote)).rejects.toThrow(/Envoi en attente/);
  }finally{reopened.close();}
 });
 it('préserve une modification locale même après la confirmation du serveur',async()=>{
  const {db,remote}=await setup();
  try{
   remote.create=async(snapshot)=>{remote.sent++;remote.items.push(snapshot);const p=await db.read(),data=structuredClone(p.data);data.startDate='2024-01-01';expect(await db.saveData(p.revision,data)).toBe(true);};
   expect(await syncDurably(db,'account',remote,()=>id(1))).toEqual({type:'local-edits-pending'});
   const p=await db.read();expect(p.data.startDate).toBe('2024-01-01');expect(p.baseId).toBe(id(1));expect(p.pendingUpload).toBeUndefined();
   expect(await recoverDurableUpload(db,'account',remote)).toMatchObject({type:'no-pending'});expect(remote.sent).toBe(1);
   remote.create=async(snapshot)=>{remote.sent++;remote.items.push(snapshot);};
   expect(await syncDurably(db,'account',remote,()=>id(2))).toEqual({type:'synced',action:'uploaded'});
   expect(remote.items[1].parents).toEqual([id(1)]);expect(remote.items[1].data.startDate).toBe('2024-01-01');
  }finally{db.close();}
 });
 it('ne démarre qu’un seul envoi pour deux demandes concurrentes',async()=>{
  const {factory,db,remote}=await setup(),other=await SyncDatabase.open('device',factory);
  let release!:()=>void;const wait=new Promise<void>(r=>release=r);let started!:()=>void;const sending=new Promise<void>(r=>started=r);
  remote.create=async(snapshot)=>{remote.sent++;started();await wait;remote.items.push(snapshot);};
  try{
   const first=syncDurably(db,'account',remote,()=>id(1));await sending;
   expect(await syncDurably(other,'account',remote,()=>id(2))).toMatchObject({type:'remote-unconfirmed'});
   release();expect(await first).toEqual({type:'synced',action:'uploaded'});expect(remote.sent).toBe(1);
  }finally{release();db.close();other.close();}
 });
 it('confirme la base sans écrasement et signale les branches concurrentes',async()=>{
  const {db,remote}=await setup();
  try{
   remote.create=async(snapshot)=>{remote.sent++;remote.items.push(structuredClone(snapshot));remote.items.push(createSnapshot(emptyData(),[],id(2)));};
   expect(await syncDurably(db,'account',remote,()=>id(1))).toMatchObject({type:'conflict',reason:'concurrent-upload'});
   const p=await db.read();expect(p.baseId).toBe(id(1));expect(p.pendingUpload).toBeUndefined();expect(p.data.startDate).toBe('');
   expect(await syncDurably(db,'account',remote)).toMatchObject({type:'conflict',reason:'diverged'});
  }finally{db.close();}
 });
 it('ne confirme jamais un contenu distant modifié, même en cas de concurrence',async()=>{
  const {db,remote}=await setup();
  try{
   remote.create=async(snapshot)=>{remote.sent++;const altered=structuredClone(snapshot);altered.data.startDate='2025-01-01';remote.items.push(altered,createSnapshot(emptyData(),[],id(2)));};
   await expect(syncDurably(db,'account',remote,()=>id(1))).rejects.toThrow(/ne correspond pas/);
   const p=await db.read();expect(p.baseId).toBeNull();expect(p.pendingUpload?.snapshot.id).toBe(id(1));
  }finally{db.close();}
 });
 it('ne déclare pas la synchronisation inchangée si une édition arrive pendant la lecture distante',async()=>{
  const {db,remote}=await setup();
  try{
   await syncDurably(db,'account',remote,()=>id(1));const original=remote.list.bind(remote);
   remote.list=async()=>{const history=await original(),p=await db.read(),data=structuredClone(p.data);data.startDate='2024-01-01';await db.saveData(p.revision,data);return history;};
   expect(await syncDurably(db,'account',remote)).toEqual({type:'local-changed'});
   expect((await db.read()).data.startDate).toBe('2024-01-01');
  }finally{db.close();}
 });
 it('vérifie le compte, la révision et le contenu avant création de l’intention',async()=>{
  const {db,remote}=await setup();
  try{
   const p=await db.read(),snapshot=createSnapshot(p.data,[],id(1));
   await expect(db.beginUpload('other',p.revision,snapshot)).rejects.toThrow(/autre compte/);
   expect(await db.beginUpload('account','stale',snapshot)).toBe('changed');
   const other=emptyData();other.startDate='2024-01-01';
   await expect(db.beginUpload('account',p.revision,createSnapshot(other,[],id(2)))).rejects.toThrow(/incohérent/);
   expect((await db.read()).pendingUpload).toBeUndefined();expect(remote.sent).toBe(0);
  }finally{db.close();}
 });
 it('n’envoie rien si la session est interrompue pendant l’écriture du journal',async()=>{
  const {db,remote}=await setup(),controller=new AbortController();
  try{
   remote.list=async()=>{controller.abort();return [];};
   await expect(syncDurably(db,'account',remote,()=>id(1),controller.signal)).rejects.toThrow(/Session interrompue/);
   expect(remote.sent).toBe(0);expect((await db.read()).pendingUpload).toBeUndefined();
  }finally{db.close();}
 });
 it('ne crée pas de journal ni de requête si la limite Drive est atteinte',async()=>{
  const {db,remote}=await setup();
  try{
   const full:SnapshotStore={list:()=>remote.list(),create:(s)=>remote.create(s),checkCreate:()=>{throw Error('Historique plein');}};
   await expect(syncDurably(db,'account',full,()=>id(1))).rejects.toThrow(/Historique plein/);
   expect((await db.read()).pendingUpload).toBeUndefined();expect(remote.sent).toBe(0);
  }finally{db.close();}
 });
 it('ne contacte pas Drive si le journal ne peut pas être enregistré',async()=>{
  const {db,remote}=await setup();
  const failure=vi.spyOn(IDBObjectStore.prototype,'put').mockImplementationOnce(()=>{throw new DOMException('Stockage plein','QuotaExceededError');});
  try{
   await expect(syncDurably(db,'account',remote,()=>id(1))).rejects.toMatchObject({name:'QuotaExceededError'});
   expect(remote.sent).toBe(0);const p=await db.read();expect(p.pendingUpload).toBeUndefined();expect(p.baseId).toBeNull();
  }finally{failure.mockRestore();db.close();}
 });
 it('conserve le journal si la session expire juste après sa création',async()=>{
  const {db,remote}=await setup(),controller=new AbortController(),begin=db.beginUpload.bind(db);
  try{
   db.beginUpload=async(...args)=>{const result=await begin(...args);controller.abort();return result;};
   await expect(syncDurably(db,'account',remote,()=>id(1),controller.signal)).rejects.toThrow(/Session interrompue/);
   expect(remote.sent).toBe(0);expect((await db.read()).pendingUpload?.snapshot.id).toBe(id(1));
   expect(await recoverDurableUpload(db,'account',remote)).toMatchObject({type:'remote-unconfirmed'});
  }finally{db.close();}
 });
 it('refuse de confirmer un journal différent ou au nom d’un autre compte',async()=>{
  const {db}=await setup();
  try{
   const p=await db.read();await db.beginUpload('account',p.revision,createSnapshot(p.data,[],id(1)));
   const pending=(await db.read()).pendingUpload!;
   await expect(db.confirmUpload('other',pending)).rejects.toThrow(/autre compte/);
   const altered=structuredClone(pending);altered.snapshot.id=id(2);
   expect(await db.confirmUpload('account',altered)).toBe('stale');
   expect((await db.read()).pendingUpload?.snapshot.id).toBe(id(1));expect((await db.read()).baseId).toBeNull();
  }finally{db.close();}
 });
 it('interdit à une ancienne opération de modifier la base pendant un envoi en attente',async()=>{
  const {db}=await setup();
  try{
   const store=db.forAccount('account'),before=await store.read();
   expect(await db.beginUpload('account',before.revision,createSnapshot(before.data,[],id(1)))).toBe('started');
   await expect(store.commit(before.revision,before.data,id(2))).rejects.toThrow(/Envoi en attente/);
   expect((await db.read()).baseId).toBeNull();
  }finally{db.close();}
 });
});

class FixedIdRemote implements SnapshotStore {
 files=new Map<string,Snapshot>();sent=0;allocations=0;failBeforeWrite=false;hideOnce=false;
 async allocateFileId(){return `generated-${++this.allocations}`;}
 async list(){if(this.hideOnce){this.hideOnce=false;return [];}return structuredClone([...this.files.values()]);}
 fileMatches(snapshotId:string,fileId:string){return this.files.get(fileId)?.id===snapshotId;}
 async create(){throw Error('legacy create forbidden');}
 async createWithFileId(snapshot:Snapshot,fileId:string){
  this.sent++;if(this.failBeforeWrite)throw Error('hors ligne');
  if(this.files.has(fileId))throw Error('409 conflict');
  this.files.set(fileId,structuredClone(snapshot));
 }
}
describe('reprise avec identifiants Drive préalloués (simulés)',()=>{
 it('reprend après une interruption avant envoi et conserve le même identifiant',async()=>{
  const {factory,db}=await setup(),remote=new FixedIdRemote();
  try{
   remote.failBeforeWrite=true;
   expect(await syncDurably(db,'account',remote,()=>id(30))).toMatchObject({type:'remote-unconfirmed'});
   const pending=(await db.read()).pendingUpload!;expect(pending.fileId).toBe('generated-1');expect(remote.sent).toBe(1);db.close();
   const reopened=await SyncDatabase.open('device',factory);remote.failBeforeWrite=false;
   try{
    expect(await syncDurably(reopened,'account',remote,()=>id(31))).toEqual({type:'synced',action:'uploaded'});
    expect(remote.allocations).toBe(1);expect(remote.sent).toBe(2);expect(remote.files.size).toBe(1);
    expect(remote.files.get('generated-1')?.id).toBe(id(30));expect((await reopened.read()).baseId).toBe(id(30));
   }finally{reopened.close();}
  }finally{db.close();}
 });
 it('un 409 après une liste retardée ne crée pas de doublon et nécessite confirmation',async()=>{
  const {db}=await setup(),remote=new FixedIdRemote();
  try{
   const p=await db.read(),snapshot=createSnapshot(p.data,[],id(30));
   await db.beginUpload('account',p.revision,snapshot,undefined,'generated-1');remote.files.set('generated-1',snapshot);remote.hideOnce=true;
   expect(await recoverDurableUpload(db,'account',remote)).toEqual({type:'synced',action:'uploaded'});
   expect(remote.sent).toBe(1);expect(remote.files.size).toBe(1);expect((await db.read()).pendingUpload).toBeUndefined();
  }finally{db.close();}
 });
 it('préserve le journal si le même snapshot est retrouvé sous un autre fichier',async()=>{
  const {db}=await setup(),remote=new FixedIdRemote();
  try{
   const p=await db.read(),snapshot=createSnapshot(p.data,[],id(30));
   await db.beginUpload('account',p.revision,snapshot,undefined,'generated-1');remote.files.set('other',snapshot);
   await expect(recoverDurableUpload(db,'account',remote)).rejects.toThrow(/fichier Drive attendu/);
   expect((await db.read()).pendingUpload?.fileId).toBe('generated-1');expect((await db.read()).baseId).toBeNull();expect(remote.sent).toBe(0);
  }finally{db.close();}
 });
 it('bloque la reprise si des versions distantes ont changé',async()=>{
  const {db}=await setup(),remote=new FixedIdRemote();
  try{
   const p=await db.read(),snapshot=createSnapshot(p.data,[],id(30));
   await db.beginUpload('account',p.revision,snapshot,undefined,'generated-1');remote.files.set('other',createSnapshot(emptyData(),[],id(31)));
   expect(await recoverDurableUpload(db,'account',remote)).toMatchObject({type:'conflict',reason:'heads-changed'});
   expect(remote.sent).toBe(0);expect((await db.read()).pendingUpload?.fileId).toBe('generated-1');
  }finally{db.close();}
 });
 it('ne renvoie pas si le journal change pendant la lecture distante',async()=>{
  const {db}=await setup(),remote=new FixedIdRemote();
  try{
   const p=await db.read(),snapshot=createSnapshot(p.data,[],id(30));await db.beginUpload('account',p.revision,snapshot,undefined,'generated-1');
   remote.list=async()=>{const current=(await db.read()).pendingUpload!;expect(await db.confirmUpload('account',current)).toBe('confirmed');return [];};
   expect(await recoverDurableUpload(db,'account',remote)).toEqual({type:'local-changed'});expect(remote.sent).toBe(0);
  }finally{db.close();}
 });
});


describe('préservation explicite d’une branche en attente',()=>{
 it('préserve une branche locale après un changement distant et laisse le conflit à résoudre',async()=>{
  const {db}=await setup(),remote=new FixedIdRemote();
  try{
   const p=await db.read(),snapshot=createSnapshot(p.data,[],id(40));
   await db.beginUpload('account',p.revision,snapshot,undefined,'generated-1');
   const pending=(await db.read()).pendingUpload!;const different=emptyData();different.startDate='2025-01-01';
   remote.files.set('other',createSnapshot(different,[],id(41)));
   expect(await recoverDurableUpload(db,'account',remote)).toMatchObject({type:'conflict',reason:'heads-changed'});
   const result=await preservePendingBranch(db,'account',remote,pending);
   expect(result).toMatchObject({type:'conflict',reason:'concurrent-upload'});
   expect(remote.files.size).toBe(2);expect(remote.files.get('generated-1')?.id).toBe(id(40));
   const after=await db.read();expect(after.data.startDate).toBe('');expect(after.baseId).toBe(id(40));expect(after.pendingUpload).toBeUndefined();
  }finally{db.close();}
 });
 it('refuse une décision devenue périmée ou un autre compte',async()=>{
  const {db}=await setup(),remote=new FixedIdRemote();
  try{
   const p=await db.read(),snapshot=createSnapshot(p.data,[],id(40));await db.beginUpload('account',p.revision,snapshot,undefined,'generated-1');
   const pending=(await db.read()).pendingUpload!;const stale=structuredClone(pending);stale.snapshot.data.startDate='2024-01-01';
   expect(await preservePendingBranch(db,'account',remote,stale)).toMatchObject({type:'local-changed'});
   await expect(preservePendingBranch(db,'other',remote,pending)).rejects.toThrow(/autre compte/);
   expect(remote.sent).toBe(0);expect((await db.read()).pendingUpload).toBeDefined();
  }finally{db.close();}
 });
 it('ne crée jamais une branche dont le parent manque, et conserve le journal',async()=>{
  const {db}=await setup(),remote=new FixedIdRemote();
  try{
   const store=db.forAccount('account'),p=await store.read();await store.commit(p.revision,p.data,id(39));
   const current=await db.read(),snapshot=createSnapshot(current.data,[id(39)],id(40));
   await db.beginUpload('account',current.revision,snapshot,undefined,'generated-1');const pending=(await db.read()).pendingUpload!;
   expect(await preservePendingBranch(db,'account',remote,pending)).toMatchObject({type:'conflict',reason:'missing-base'});
   expect(remote.sent).toBe(0);expect((await db.read()).baseId).toBe(id(39));expect((await db.read()).pendingUpload).toBeDefined();
  }finally{db.close();}
 });
 it('conserve le journal si la réponse est perdue, puis vérifie sans dupliquer',async()=>{
  const {db}=await setup(),remote=new FixedIdRemote();
  try{
   const p=await db.read(),snapshot=createSnapshot(p.data,[],id(40));await db.beginUpload('account',p.revision,snapshot,undefined,'generated-1');
   const pending=(await db.read()).pendingUpload!,list=remote.list.bind(remote);let lists=0;
   remote.list=async()=>{if(++lists===2)throw Error('offline');return list();};
   expect(await preservePendingBranch(db,'account',remote,pending)).toMatchObject({type:'remote-unconfirmed'});
   expect((await db.read()).pendingUpload).toBeDefined();remote.list=list;
   expect(await preservePendingBranch(db,'account',remote,pending)).toEqual({type:'synced',action:'uploaded'});
   expect(remote.sent).toBe(1);expect(remote.files.size).toBe(1);
  }finally{db.close();}
 });
 it('ne réessaie pas un ancien envoi sans identifiant préalloué',async()=>{
  const {db}=await setup(),remote=new FixedIdRemote();
  try{
   const p=await db.read();await db.beginUpload('account',p.revision,createSnapshot(p.data,[],id(40)));
   const pending=(await db.read()).pendingUpload!;
   expect(await preservePendingBranch(db,'account',remote,pending)).toMatchObject({type:'remote-unconfirmed'});
   expect(remote.sent).toBe(0);expect((await db.read()).pendingUpload).toBeDefined();
  }finally{db.close();}
 });
});
