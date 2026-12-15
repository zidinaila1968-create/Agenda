import { IDBFactory, IDBObjectStore } from 'fake-indexeddb';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { emptyData } from './domain';
import { resolveRemoteDurably, recoverRemoteResolution } from './durable-remote-resolution';
import { syncDurably } from './durable-upload';
import { createSnapshot, type Snapshot } from './sync';
import { SyncDatabase } from './sync-db';
import type { SnapshotStore } from './sync-runner';
const id=(n:number)=>`00000000-0000-4000-8000-${String(n).padStart(12,'0')}`;
const item=(n:number,parents:number[]=[],start='')=>{const data=emptyData();data.startDate=start;return createSnapshot(data,parents.map(id),id(n),'2026-01-01T00:00:00.000Z');};
class Cloud implements SnapshotStore {
 files=new Map<string,Snapshot>();allocations=0;sent=0;failAt=0;afterWrite?:()=>Promise<void>;offline=false;
 async list(){if(this.offline)throw Error('offline');return structuredClone([...this.files.values()]);}
 async create(){throw Error('legacy write forbidden');}
 async allocateFileId(){return `file-${++this.allocations}`;}
 async createWithFileId(s:Snapshot,file:string){this.sent++;if(this.sent===this.failAt)throw Error('offline');if(this.files.has(file))throw Error('409');this.files.set(file,structuredClone(s));await this.afterWrite?.();}
 fileMatches(snapshotId:string,file:string){return this.files.get(file)?.id===snapshotId;}
}
async function setup(){
 const factory=new IDBFactory(),db=await SyncDatabase.open('remote',factory),remote=new Cloud();
 const local=emptyData();local.startDate='2024-01-01';await db.initialize(local);await db.bind('account');
 remote.files.set('a',item(1,[],'2025-01-01'));remote.files.set('b',item(2,[],'2023-01-01'));
 return {factory,db,remote};
}
const seq=()=>{let n=3;return ()=>id(n++);};
afterEach(()=>vi.restoreAllMocks());
describe('résolution distante durable préparatoire',()=>{
 it('confirme une copie locale de sécurité avant de remplacer les données',async()=>{
  const {db,remote}=await setup();try{
   const p=await db.read(),heads=await remote.list();
   expect(await resolveRemoteDurably(db,'account',remote,p.revision,heads,id(1),seq())).toEqual({type:'synced',action:'downloaded'});
   const after=await db.read();expect(after.data.startDate).toBe('2025-01-01');expect(after.baseId).toBe(id(4));expect(after.pendingRemoteResolution).toBeUndefined();
   expect(remote.files.size).toBe(4);expect(remote.files.get('file-1')?.data.startDate).toBe('2024-01-01');
   expect(remote.files.get('file-2')?.parents).toEqual([id(1),id(2),id(3)]);
  }finally{db.close();}
 });
 it('reprend après une interruption avant la copie de sécurité, sans changer les identifiants',async()=>{
  const {db,factory,remote}=await setup();try{
   const p=await db.read(),heads=await remote.list();remote.failAt=1;
   expect(await resolveRemoteDurably(db,'account',remote,p.revision,heads,id(1),seq())).toMatchObject({type:'remote-unconfirmed'});
   expect((await db.read()).data.startDate).toBe('2024-01-01');expect(remote.files.size).toBe(2);db.close();
   const next=await SyncDatabase.open('remote',factory);try{
    expect(await recoverRemoteResolution(next,'account',remote)).toEqual({type:'synced',action:'downloaded'});
    expect(remote.allocations).toBe(2);expect(remote.files.size).toBe(4);expect((await next.read()).data.startDate).toBe('2025-01-01');
   }finally{next.close();}
  }finally{db.close();}
 });
 it('reprend après échec du fichier final tout en conservant la copie de sécurité',async()=>{
  const {db,factory,remote}=await setup();try{
   const p=await db.read();remote.failAt=2;
   expect(await resolveRemoteDurably(db,'account',remote,p.revision,await remote.list(),id(1),seq())).toMatchObject({type:'remote-unconfirmed'});
   expect(remote.files.size).toBe(3);expect((await db.read()).data.startDate).toBe('2024-01-01');db.close();
   const next=await SyncDatabase.open('remote',factory);try{
    expect(await recoverRemoteResolution(next,'account',remote)).toEqual({type:'synced',action:'downloaded'});
    expect(remote.files.size).toBe(4);expect(remote.allocations).toBe(2);expect(remote.sent).toBe(3);
   }finally{next.close();}
  }finally{db.close();}
 });
 it('préserve les modifications locales faites pendant l’envoi',async()=>{
  const {db,remote}=await setup();try{
   const p=await db.read();remote.afterWrite=async()=>{if(remote.sent!==1)return;const state=await db.read(),data=structuredClone(state.data);data.startDate='2022-01-01';expect(await db.saveData(state.revision,data)).toBe(true);};
   expect(await resolveRemoteDurably(db,'account',remote,p.revision,await remote.list(),id(1),seq())).toEqual({type:'local-edits-pending'});
   const after=await db.read();expect(after.data.startDate).toBe('2022-01-01');expect(after.baseId).toBe(id(4));expect(remote.files.get('file-1')?.data.startDate).toBe('2024-01-01');
  }finally{db.close();}
 });
 it('ne remplace pas les données locales si une branche apparaît pendant la copie de sécurité',async()=>{
  const {db,remote}=await setup();try{
   const p=await db.read();remote.afterWrite=async()=>{if(remote.sent===1)remote.files.set('rival',item(9,[1],'2020-01-01'));};
   expect(await resolveRemoteDurably(db,'account',remote,p.revision,await remote.list(),id(1),seq())).toMatchObject({type:'conflict',reason:'heads-changed'});
   const after=await db.read();expect(after.data.startDate).toBe('2024-01-01');expect(after.baseId).toBeNull();expect(after.pendingRemoteResolution).toBeDefined();expect(remote.sent).toBe(1);
   expect(await syncDurably(db,'account',remote)).toEqual({type:'resolution-pending'});
  }finally{db.close();}
 });
 it('préserve les données locales si une branche apparaît pendant le fichier final',async()=>{
  const {db,remote}=await setup();try{
   const p=await db.read();remote.afterWrite=async()=>{if(remote.sent===2)remote.files.set('rival',item(9,[1],'2020-01-01'));};
   expect(await resolveRemoteDurably(db,'account',remote,p.revision,await remote.list(),id(1),seq())).toMatchObject({type:'conflict',reason:'concurrent-upload'});
   const after=await db.read();expect(after.data.startDate).toBe('2024-01-01');expect(after.baseId).toBe(id(4));expect(remote.files.size).toBe(5);
  }finally{db.close();}
 });
 it('ne remplace rien si le contenu de la copie de sécurité a été modifié',async()=>{
  const {db,remote}=await setup();try{
   const p=await db.read();remote.afterWrite=async()=>{if(remote.sent===1)remote.files.get('file-1')!.data.startDate='2020-01-01';};
   await expect(resolveRemoteDurably(db,'account',remote,p.revision,await remote.list(),id(1),seq())).rejects.toThrow(/copie de sécurité/);
   const after=await db.read();expect(after.data.startDate).toBe('2024-01-01');expect(after.baseId).toBeNull();expect(after.pendingRemoteResolution).toBeDefined();expect(remote.sent).toBe(1);
  }finally{db.close();}
 });
 it('ne remplace rien si le fichier final ne correspond pas à la résolution envoyée',async()=>{
  const {db,remote}=await setup();try{
   const p=await db.read();remote.afterWrite=async()=>{if(remote.sent===2)remote.files.get('file-2')!.data.startDate='2020-01-01';};
   await expect(resolveRemoteDurably(db,'account',remote,p.revision,await remote.list(),id(1),seq())).rejects.toThrow(/résolution ne correspond pas/);
   expect((await db.read()).data.startDate).toBe('2024-01-01');expect((await db.read()).baseId).toBeNull();expect((await db.read()).pendingRemoteResolution).toBeDefined();
  }finally{db.close();}
 });
 it('bloque les autres opérations pendant une résolution distante non confirmée',async()=>{
  const {db,remote}=await setup();try{
   const p=await db.read(),store=db.forAccount('account');remote.failAt=1;
   await resolveRemoteDurably(db,'account',remote,p.revision,await remote.list(),id(1),seq());
   await expect(store.read()).rejects.toThrow(/Envoi en attente/);
   await expect(store.commit(p.revision,p.data,id(1))).rejects.toThrow(/Envoi en attente/);
   expect(await syncDurably(db,'account',remote)).toEqual({type:'resolution-pending'});
  }finally{db.close();}
 });
 it('préserve le journal et la copie locale quand la session est interrompue',async()=>{
  const {db,remote}=await setup(),controller=new AbortController();try{
   const p=await db.read(),heads=await remote.list();remote.afterWrite=async()=>{if(remote.sent===1)controller.abort();};
   await expect(resolveRemoteDurably(db,'account',remote,p.revision,heads,id(1),seq(),controller.signal)).rejects.toThrow(/Session interrompue/);
   const after=await db.read();expect(after.data.startDate).toBe('2024-01-01');expect(after.baseId).toBeNull();expect(after.pendingRemoteResolution).toBeDefined();expect(remote.files.size).toBe(3);
   expect(await recoverRemoteResolution(db,'account',remote)).toEqual({type:'synced',action:'downloaded'});
  }finally{db.close();}
 });
 it('refuse un autre compte et des fournisseurs sans identifiant fixe',async()=>{
  const {db,remote}=await setup();try{
   const p=await db.read(),heads=await remote.list();await expect(resolveRemoteDurably(db,'other',remote,p.revision,heads,id(1),seq())).rejects.toThrow(/autre compte/);
   await expect(resolveRemoteDurably(db,'account',{list:()=>remote.list(),create:()=>remote.create()},p.revision,heads,id(1),seq())).rejects.toThrow(/préalloués/);
   expect(remote.sent).toBe(0);
  }finally{db.close();}
 });
 it('refuse les copies examinées modifiées ou une ancienne révision avant tout envoi',async()=>{
  const {db,remote}=await setup();try{
   const p=await db.read(),shown=await remote.list();remote.files.set('a',item(1,[],'2021-01-01'));
   await expect(resolveRemoteDurably(db,'account',remote,p.revision,shown,id(1),seq())).rejects.toThrow(/copie examinée/);
   expect(await resolveRemoteDurably(db,'account',remote,'stale',await remote.list(),id(1),seq())).toEqual({type:'local-changed'});
   expect(remote.sent).toBe(0);expect((await db.read()).pendingRemoteResolution).toBeUndefined();
  }finally{db.close();}
 });
 it('ne contacte pas Drive si la transaction de journalisation échoue',async()=>{
  const {db,remote}=await setup();try{
   const p=await db.read(),heads=await remote.list();vi.spyOn(IDBObjectStore.prototype,'put').mockImplementationOnce(()=>{throw new DOMException('Storage full','QuotaExceededError');});
   await expect(resolveRemoteDurably(db,'account',remote,p.revision,heads,id(1),seq())).rejects.toMatchObject({name:'QuotaExceededError'});
   expect(remote.sent).toBe(0);expect((await db.read()).data.startDate).toBe('2024-01-01');
  }finally{db.close();}
 });
 it('n’ajoute pas de copie de sécurité quand les données sont identiques',async()=>{
  const {db,remote}=await setup();try{
   const p=await db.read();remote.files.set('a',item(1,[],'2024-01-01'));
   expect(await resolveRemoteDurably(db,'account',remote,p.revision,await remote.list(),id(1),seq())).toEqual({type:'synced',action:'downloaded'});
   expect(remote.sent).toBe(1);expect(remote.allocations).toBe(1);expect((await db.read()).data.startDate).toBe('2024-01-01');
  }finally{db.close();}
 });
});
