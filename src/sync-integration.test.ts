import { IDBFactory } from 'fake-indexeddb';
import { describe, expect, it } from 'vitest';
import { emptyData } from './domain';
import { SyncDatabase } from './sync-db';
import { reconcileLocalUpload, resolveConflict, syncOnce, type SnapshotStore } from './sync-runner';
import type { Snapshot } from './sync';

const id=(n:number)=>`00000000-0000-4000-8000-${String(n).padStart(12,'0')}`;
class Cloud implements SnapshotStore {
  snapshots:Snapshot[]=[];
  async list(){return structuredClone(this.snapshots);}
  async create(s:Snapshot){this.snapshots.push(structuredClone(s));}
}
describe('synchronisation de deux appareils simulés',()=>{
 it('préserve les deux historiques après modifications concurrentes et résolution explicite',async()=>{
  const cloud=new Cloud();const a=await SyncDatabase.open('a',new IDBFactory()),b=await SyncDatabase.open('b',new IDBFactory());
  try{
   const initial=emptyData();initial.startDate='2025-01-01';await a.initialize(initial);await a.bind('account');await b.initialize(emptyData());await b.bind('account');
   expect(await syncOnce(a.forAccount('account'),cloud,()=>id(1))).toEqual({type:'synced',action:'uploaded'});
   const initialConflict=await syncOnce(b.forAccount('account'),cloud);expect(initialConflict.type).toBe('conflict');
   const bstate=await b.read();let initId=2;expect(await resolveConflict(b.forAccount('account'),cloud,bstate.revision,structuredClone(cloud.snapshots.filter(s=>s.id===id(1))),id(1),()=>id(initId++))).toEqual({type:'synced',action:'downloaded'});
   expect((await b.read()).data.startDate).toBe('2025-01-01');expect(await syncOnce(a.forAccount('account'),cloud)).toEqual({type:'synced',action:'downloaded'});
   const pa=await a.read(),pb=await b.read(),da=structuredClone(pa.data),db=structuredClone(pb.data);da.startDate='2024-01-01';db.startDate='2023-01-01';
   expect(await a.saveData(pa.revision,da)).toBe(true);expect(await b.saveData(pb.revision,db)).toBe(true);
   expect(await syncOnce(a.forAccount('account'),cloud,()=>id(4))).toEqual({type:'synced',action:'uploaded'});
   expect(await syncOnce(b.forAccount('account'),cloud)).toMatchObject({type:'conflict',reason:'diverged'});
   expect((await b.read()).data.startDate).toBe('2023-01-01');
   const before=await b.read();expect(await resolveConflict(b.forAccount('account'),cloud,before.revision,structuredClone(cloud.snapshots.filter(s=>s.id===id(4))),'local',()=>id(5))).toEqual({type:'synced',action:'uploaded'});
   expect(cloud.snapshots).toHaveLength(5);expect(cloud.snapshots[1].data.startDate).toBe('');expect(cloud.snapshots[3].data.startDate).toBe('2024-01-01');expect(cloud.snapshots[4].data.startDate).toBe('2023-01-01');
  }finally{a.close();b.close();}
 });
});


describe('confirmation simulée avec stockage transactionnel',()=>{
 it('confirme un envoi accepté malgré une réponse perdue sans dupliquer ni écraser',async()=>{
  const db=await SyncDatabase.open('retry',new IDBFactory()),cloud=new Cloud();
  try {
   await db.initialize(emptyData());await db.bind('account');const store=db.forAccount('account');
   cloud.create=async(s)=>{cloud.snapshots.push(structuredClone(s));throw Error('connexion perdue');};
   const result=await syncOnce(store,cloud,()=>id(20));
   if(result.type!=='remote-unconfirmed'||result.operation!=='upload')throw Error('Expected unconfirmed upload');
   expect((await db.read()).baseId).toBeNull();
   expect(await reconcileLocalUpload(store,cloud,result)).toEqual({type:'synced',action:'uploaded'});
   expect((await db.read()).baseId).toBe(id(20));expect(cloud.snapshots).toHaveLength(1);
   await expect(reconcileLocalUpload(db.forAccount('other'),cloud,result)).rejects.toThrow(/autre compte/);
  }finally{db.close();}
 });
});
