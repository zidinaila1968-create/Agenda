import { IDBFactory, IDBObjectStore } from 'fake-indexeddb';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { emptyData } from './domain';
import { resolveLocalDurably, recoverLocalResolution } from './durable-resolution';
import { syncDurably } from './durable-upload';
import { createSnapshot, type Snapshot } from './sync';
import { SyncDatabase } from './sync-db';
import type { SnapshotStore } from './sync-runner';

const id=(n:number)=>`00000000-0000-4000-8000-${String(n).padStart(12,'0')}`;
const item=(n:number,parents:number[]=[],date='')=>{const data=emptyData();data.startDate=date;return createSnapshot(data,parents.map(id),id(n),'2026-01-01T00:00:00.000Z');};
class Cloud implements SnapshotStore {
 files=new Map<string,Snapshot>();ids=0;sent=0;failBefore=false;loseAfter=false;failList=false;afterWrite?:()=>Promise<void>;
 async list(){if(this.failList)throw Error('offline');return structuredClone([...this.files.values()]);}
 async create(){throw Error('legacy write forbidden');}
 async allocateFileId(){return `allocated-${++this.ids}`;}
 async createWithFileId(s:Snapshot,fileId:string){this.sent++;if(this.failBefore)throw Error('offline');if(this.files.has(fileId))throw Error('409');this.files.set(fileId,structuredClone(s));await this.afterWrite?.();if(this.loseAfter)throw Error('response lost');}
 fileMatches(snapshotId:string,fileId:string){return this.files.get(fileId)?.id===snapshotId;}
}
async function setup(){
 const factory=new IDBFactory(),db=await SyncDatabase.open('d',factory),remote=new Cloud();
 const data=emptyData();data.startDate='2024-01-01';await db.initialize(data);await db.bind('account');
 remote.files.set('a',item(1,[],'2025-01-01'));remote.files.set('b',item(2,[],'2023-01-01'));
 return {factory,db,remote};
}
afterEach(()=>vi.restoreAllMocks());
describe('résolution locale durable préparatoire',()=>{
 it('préserve toutes les branches après un choix local explicite',async()=>{
  const {db,remote}=await setup();try{
   const p=await db.read(),reviewed=await remote.list();
   expect(await resolveLocalDurably(db,'account',remote,p.revision,reviewed,()=>id(3))).toEqual({type:'synced',action:'uploaded'});
   const after=await db.read();expect(after.data.startDate).toBe('2024-01-01');expect(after.baseId).toBe(id(3));expect(after.pendingLocalResolution).toBeUndefined();
   expect(remote.files.size).toBe(3);expect(remote.files.get('allocated-1')?.parents).toEqual([id(1),id(2)]);
  }finally{db.close();}
 });
 it('reprend après fermeture en utilisant le même identifiant si l’envoi n’a pas eu lieu',async()=>{
  const {factory,db,remote}=await setup();try{
   const p=await db.read();remote.failBefore=true;
   expect(await resolveLocalDurably(db,'account',remote,p.revision,await remote.list(),()=>id(3))).toMatchObject({type:'remote-unconfirmed'});
   expect((await db.read()).pendingLocalResolution?.fileId).toBe('allocated-1');db.close();remote.failBefore=false;
   const reopened=await SyncDatabase.open('d',factory);try{
    expect(await recoverLocalResolution(reopened,'account',remote)).toEqual({type:'synced',action:'uploaded'});
    expect(remote.sent).toBe(2);expect(remote.ids).toBe(1);expect(remote.files.size).toBe(3);expect((await reopened.read()).baseId).toBe(id(3));
   }finally{reopened.close();}
  }finally{db.close();}
 });
 it('récupère une réponse perdue sans réécrire la résolution',async()=>{
  const {db,remote}=await setup();try{
   const p=await db.read();remote.loseAfter=true;remote.afterWrite=async()=>{remote.failList=true;};
   expect(await resolveLocalDurably(db,'account',remote,p.revision,await remote.list(),()=>id(3))).toMatchObject({type:'remote-unconfirmed'});
   remote.failList=false;expect(await recoverLocalResolution(db,'account',remote)).toEqual({type:'synced',action:'uploaded'});
   expect(remote.sent).toBe(1);expect(remote.files.size).toBe(3);
  }finally{db.close();}
 });
 it('ne remplace pas des modifications locales faites pendant l’envoi',async()=>{
  const {db,remote}=await setup();try{
   const p=await db.read();remote.afterWrite=async()=>{const now=await db.read(),data=structuredClone(now.data);data.startDate='2022-01-01';expect(await db.saveData(now.revision,data)).toBe(true);};
   expect(await resolveLocalDurably(db,'account',remote,p.revision,await remote.list(),()=>id(3))).toEqual({type:'local-edits-pending'});
   const now=await db.read();expect(now.data.startDate).toBe('2022-01-01');expect(now.baseId).toBe(id(3));expect(remote.files.get('allocated-1')?.data.startDate).toBe('2024-01-01');
  }finally{db.close();}
 });
 it('signale une branche concurrente sans la supprimer',async()=>{
  const {db,remote}=await setup();try{
   const p=await db.read();remote.afterWrite=async()=>{remote.files.set('rival',item(4,[1],'2020-01-01'));};
   expect(await resolveLocalDurably(db,'account',remote,p.revision,await remote.list(),()=>id(3))).toMatchObject({type:'conflict',reason:'concurrent-upload'});
   expect(remote.files.size).toBe(4);expect((await db.read()).data.startDate).toBe('2024-01-01');expect((await db.read()).baseId).toBe(id(3));
  }finally{db.close();}
 });
 it('bloque la reprise si les têtes ou copies examinées changent',async()=>{
  const {db,remote}=await setup();try{
   const p=await db.read(),shown=await remote.list();remote.failBefore=true;
   await resolveLocalDurably(db,'account',remote,p.revision,shown,()=>id(3));remote.failBefore=false;
   remote.files.set('rival',item(4,[1],'2020-01-01'));
   expect(await recoverLocalResolution(db,'account',remote)).toMatchObject({type:'conflict',reason:'heads-changed'});expect(remote.sent).toBe(1);
   remote.files.delete('rival');remote.files.set('a',item(1,[],'2021-01-01'));
   await expect(recoverLocalResolution(db,'account',remote)).rejects.toThrow(/copie examinée/);expect(remote.sent).toBe(1);expect((await db.read()).pendingLocalResolution).toBeDefined();
  }finally{db.close();}
 });
 it('refuse les copies modifiées ou une révision périmée avant toute écriture',async()=>{
  const {db,remote}=await setup();try{
   const p=await db.read(),shown=await remote.list();remote.files.set('a',item(1,[],'2021-01-01'));
   await expect(resolveLocalDurably(db,'account',remote,p.revision,shown,()=>id(3))).rejects.toThrow(/copie examinée/);
   expect(await resolveLocalDurably(db,'account',remote,'stale',await remote.list(),()=>id(3))).toEqual({type:'local-changed'});
   expect(remote.sent).toBe(0);expect((await db.read()).pendingLocalResolution).toBeUndefined();
  }finally{db.close();}
 });
 it('ne synchronise pas autrement pendant une résolution en attente',async()=>{
  const {db,remote}=await setup();try{
   const p=await db.read(),store=db.forAccount('account');remote.failBefore=true;
   await resolveLocalDurably(db,'account',remote,p.revision,await remote.list(),()=>id(3));
   expect(await syncDurably(db,'account',remote)).toEqual({type:'resolution-pending'});
   await expect(store.commit(p.revision,p.data,id(1))).rejects.toThrow(/Envoi en attente/);
   await expect(store.read()).rejects.toThrow(/Envoi en attente/);
  }finally{db.close();}
 });
 it('ne confirme pas une résolution dont le fichier distant ou le contenu diffère',async()=>{
  const {db,remote}=await setup();try{
   const p=await db.read(),shown=await remote.list();remote.failBefore=true;
   await resolveLocalDurably(db,'account',remote,p.revision,shown,()=>id(3));remote.failBefore=false;
   const pending=(await db.read()).pendingLocalResolution!;const altered=structuredClone(pending.snapshot);altered.data.startDate='2020-01-01';remote.files.set(pending.fileId,altered);
   await expect(recoverLocalResolution(db,'account',remote)).rejects.toThrow(/ne correspond pas/);
   remote.files.delete(pending.fileId);remote.files.set('wrong-file',pending.snapshot);
   await expect(recoverLocalResolution(db,'account',remote)).rejects.toThrow(/ne correspond pas/);
   expect((await db.read()).baseId).toBeNull();expect((await db.read()).pendingLocalResolution).toBeDefined();expect((await db.read()).data.startDate).toBe('2024-01-01');
  }finally{db.close();}
 });
 it('ne démarre pas après une déconnexion pendant la lecture distante',async()=>{
  const {db,remote}=await setup(),controller=new AbortController();try{
   const p=await db.read(),shown=await remote.list(),list=remote.list.bind(remote);
   remote.list=async()=>{const result=await list();controller.abort();return result;};
   await expect(resolveLocalDurably(db,'account',remote,p.revision,shown,()=>id(3),controller.signal)).rejects.toThrow(/Session interrompue/);
   expect(remote.sent).toBe(0);expect((await db.read()).pendingLocalResolution).toBeUndefined();
  }finally{db.close();}
 });
 it('ne contacte pas Drive si la transaction de journalisation échoue',async()=>{
  const {db,remote}=await setup();try{
   const p=await db.read(),reviewed=await remote.list();vi.spyOn(IDBObjectStore.prototype,'put').mockImplementationOnce(()=>{throw new DOMException('Storage full','QuotaExceededError');});
   await expect(resolveLocalDurably(db,'account',remote,p.revision,reviewed,()=>id(3))).rejects.toMatchObject({name:'QuotaExceededError'});
   expect(remote.sent).toBe(0);expect((await db.read()).pendingLocalResolution).toBeUndefined();
  }finally{db.close();}
 });
 it('refuse un compte différent et un fournisseur sans identifiants fixes',async()=>{
  const {db,remote}=await setup();try{
   const p=await db.read(),shown=await remote.list();await expect(resolveLocalDurably(db,'wrong',remote,p.revision,shown)).rejects.toThrow(/autre compte/);
   await expect(resolveLocalDurably(db,'account',{list:()=>remote.list(),create:()=>remote.create()},p.revision,shown)).rejects.toThrow(/préalloués/);
   expect(remote.sent).toBe(0);
  }finally{db.close();}
 });
});
