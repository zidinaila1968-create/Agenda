import { describe, expect, it } from 'vitest';
import { emptyData, type Data } from './domain';
import { createSnapshot, type Snapshot } from './sync';
import { resolveConflict, syncOnce, type LocalSyncStore, type SnapshotStore } from './sync-runner';

const id=(n:number)=>`00000000-0000-4000-8000-${String(n).padStart(12,'0')}`;
const item=(n:number,parents:number[]=[],start='')=>{const d=emptyData();d.startDate=start;return createSnapshot(d,parents.map(id),id(n),'2026-01-01T00:00:00.000Z');};
class Local implements LocalSyncStore {
 data=emptyData();baseId:string|null=null;revision=0;
 async read(){return {data:structuredClone(this.data),baseId:this.baseId,revision:String(this.revision)};}
 async commit(revision:string,data:Data,baseId:string){if(revision!==String(this.revision))return false;this.data=structuredClone(data);this.baseId=baseId;this.revision++;return true;}
 change(){this.data.startDate='2024-01-01';this.revision++;}
}
class Remote implements SnapshotStore {
 items:Snapshot[]=[];afterCreate?:()=>void;calls=0;failAfterCreate=false;
 async list(){this.calls++;if(this.failAfterCreate&&this.calls>1)throw Error('offline');return structuredClone(this.items);}
 async create(s:Snapshot){this.items.push(structuredClone(s));this.afterCreate?.();}
}
describe('orchestration de synchronisation',()=>{
 it('crée puis confirme la première sauvegarde',async()=>{
  const local=new Local(), remote=new Remote();expect(await syncOnce(local,remote,()=>id(1))).toEqual({type:'synced',action:'uploaded'});
  expect(local.baseId).toBe(id(1));expect(remote.items).toHaveLength(1);
 });
 it('ne remplace pas des données locales modifiées pendant un téléchargement',async()=>{
  const local=new Local();local.baseId=id(1);const remote=new Remote();remote.items=[item(1),item(2,[1],'2025-01-01')];
  const original=remote.list.bind(remote);remote.list=async()=>{const value=await original();local.change();return value;};
  expect(await syncOnce(local,remote)).toEqual({type:'local-changed'});expect(local.data.startDate).toBe('2024-01-01');expect(local.baseId).toBe(id(1));
 });
 it('ne marque pas une copie comme synchronisée lorsque le serveur ne confirme pas',async()=>{
  const local=new Local(),remote=new Remote();remote.failAfterCreate=true;
  expect(await syncOnce(local,remote,()=>id(1))).toMatchObject({type:'remote-unconfirmed'});
  expect(local.baseId).toBeNull();expect(remote.items).toHaveLength(1);
 });
 it('conserve les écritures concurrentes et signale le conflit',async()=>{
  const local=new Local(),remote=new Remote();local.baseId=id(1);remote.items=[item(1)];local.change();
  remote.afterCreate=()=>remote.items.push(item(3,[1],'2025-01-01'));
  expect(await syncOnce(local,remote,()=>id(2))).toMatchObject({type:'conflict',reason:'concurrent-upload'});
  expect(remote.items).toHaveLength(3);expect(local.baseId).toBe(id(1));expect(local.data.startDate).toBe('2024-01-01');
 });
 it('préserve les nouvelles modifications locales pendant un upload',async()=>{
  const local=new Local(),remote=new Remote();remote.afterCreate=()=>local.change();
  expect(await syncOnce(local,remote,()=>id(1))).toEqual({type:'local-changed'});
  expect(local.baseId).toBeNull();expect(local.data.startDate).toBe('2024-01-01');expect(remote.items).toHaveLength(1);
 });
 it('résout explicitement un conflit sans détruire ses branches',async()=>{
  const local=new Local(),remote=new Remote();local.change();remote.items=[item(1),item(2,[1],'2025-01-01'),item(3,[1],'2023-01-01')];
  const out=await resolveConflict(local,remote,String(local.revision),[id(2),id(3)],id(2),()=>id(4));
  expect(out).toEqual({type:'synced',action:'downloaded'});expect(local.data.startDate).toBe('2025-01-01');
  expect(remote.items).toHaveLength(4);expect(remote.items[3].parents).toEqual([id(2),id(3)]);
 });
 it('refuse de résoudre si les données locales ou les têtes ont changé depuis la décision',async()=>{
  const local=new Local(),remote=new Remote();remote.items=[item(1)];
  const stale=String(local.revision);local.change();
  expect(await resolveConflict(local,remote,stale,[id(1)],'local',()=>id(2))).toEqual({type:'local-changed'});
  expect(await resolveConflict(local,remote,String(local.revision),[id(9)],'local',()=>id(2))).toMatchObject({type:'conflict',reason:'heads-changed'});
  expect(remote.items).toHaveLength(1);
 });
 it('ne remplace rien quand une résolution n’est pas confirmée par le serveur',async()=>{
  const local=new Local(),remote=new Remote();local.change();remote.items=[item(1,[],'2025-01-01')];remote.failAfterCreate=true;
  expect(await resolveConflict(local,remote,String(local.revision),[id(1)],id(1),()=>id(2))).toMatchObject({type:'remote-unconfirmed'});
  expect(local.data.startDate).toBe('2024-01-01');expect(local.baseId).toBeNull();
 });

});
