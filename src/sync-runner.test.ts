import { describe, expect, it } from 'vitest';
import { emptyData, type Data } from './domain';
import { createSnapshot, type Snapshot } from './sync';
import { reconcileLocalUpload, resolveConflict, syncOnce, type LocalSyncStore, type SnapshotStore } from './sync-runner';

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
  let n=4;const out=await resolveConflict(local,remote,String(local.revision),structuredClone(remote.items.filter(s=>[id(2),id(3)].includes(s.id))),id(2),()=>id(n++));
  expect(out).toEqual({type:'synced',action:'downloaded'});expect(local.data.startDate).toBe('2025-01-01');
  expect(remote.items).toHaveLength(5);expect(remote.items[3].data.startDate).toBe('2024-01-01');expect(remote.items[4].parents).toEqual([id(2),id(3),id(4)]);
 });
 it('refuse de résoudre si les données locales ou les têtes ont changé depuis la décision',async()=>{
  const local=new Local(),remote=new Remote();remote.items=[item(1)];
  const stale=String(local.revision);local.change();
  expect(await resolveConflict(local,remote,stale,[item(1)],'local',()=>id(2))).toEqual({type:'local-changed'});
  expect(await resolveConflict(local,remote,String(local.revision),[item(9)],'local',()=>id(2))).toMatchObject({type:'conflict',reason:'heads-changed'});
  expect(remote.items).toHaveLength(1);
 });
 it('ne remplace rien quand une résolution n’est pas confirmée par le serveur',async()=>{
  const local=new Local(),remote=new Remote();local.change();remote.items=[item(1,[],'2025-01-01')];remote.failAfterCreate=true;
  expect(await resolveConflict(local,remote,String(local.revision),structuredClone(remote.items.filter(s=>s.id===id(1))),id(1),()=>id(2))).toMatchObject({type:'remote-unconfirmed'});
  expect(local.data.startDate).toBe('2024-01-01');expect(local.baseId).toBeNull();
 });

 it('conserve la copie locale même en première synchronisation si on choisit la version distante',async()=>{
  const local=new Local(),remote=new Remote();local.change();remote.items=[item(1,[],'2025-01-01')];let n=2;
  expect(await resolveConflict(local,remote,String(local.revision),structuredClone(remote.items.filter(s=>s.id===id(1))),id(1),()=>id(n++))).toEqual({type:'synced',action:'downloaded'});
  expect(remote.items[1].data.startDate).toBe('2024-01-01');expect(remote.items[1].parents).toEqual([]);
  expect(remote.items[2].parents).toEqual([id(1),id(2)]);expect(local.data.startDate).toBe('2025-01-01');
 });
 it('ne poursuit pas la résolution si une nouvelle branche apparaît pendant la copie locale',async()=>{
  const local=new Local(),remote=new Remote();local.baseId=id(1);local.change();remote.items=[item(1),item(2,[1],'2025-01-01')];
  remote.afterCreate=()=>{remote.afterCreate=undefined;remote.items.push(item(4,[1],'2023-01-01'));};
  expect(await resolveConflict(local,remote,String(local.revision),structuredClone(remote.items.filter(s=>s.id===id(2))),id(2),()=>id(3))).toMatchObject({type:'conflict',reason:'concurrent-upload'});
  expect(local.data.startDate).toBe('2024-01-01');expect(local.baseId).toBe(id(1));expect(remote.items).toHaveLength(4);
 });
 it('ne poursuit pas si la copie locale a changé pendant sa sauvegarde de sécurité',async()=>{
  const local=new Local(),remote=new Remote();remote.items=[item(1,[],'2025-01-01')];
  remote.afterCreate=()=>local.change();
  expect(await resolveConflict(local,remote,String(local.revision),structuredClone(remote.items.filter(s=>s.id===id(1))),id(1),()=>id(2))).toEqual({type:'local-changed'});
  expect(local.data.startDate).toBe('2024-01-01');expect(remote.items).toHaveLength(2);
 });
 it('refuse un identifiant déjà utilisé avant envoi',async()=>{
  const local=new Local(),remote=new Remote();remote.items=[item(1),item(2,[1])];local.baseId=id(2);local.change();
  await expect(syncOnce(local,remote,()=>id(1))).rejects.toThrow(/déjà utilisé/);expect(remote.items).toHaveLength(2);
 });
 it('refuse une réponse Drive modifiée portant le même identifiant',async()=>{
  const local=new Local(),remote=new Remote();remote.afterCreate=()=>{remote.items[0].data.startDate='2020-01-01';};
  await expect(syncOnce(local,remote,()=>id(1))).rejects.toThrow(/ne correspond pas/);
  expect(local.baseId).toBeNull();expect(local.data.startDate).toBe('');
 });

});


describe('confirmation des envois incertains',()=>{
 it('garde la version envoyée lorsque la réponse est perdue après écriture, et la confirme sans renvoi',async()=>{
  const local=new Local(),remote=new Remote();
  remote.create=async(s)=>{remote.items.push(structuredClone(s));throw Error('réponse perdue');};
  const result=await syncOnce(local,remote,()=>id(10));expect(result.type).toBe('remote-unconfirmed');
  expect(local.baseId).toBeNull();expect(remote.items).toHaveLength(1);
  if(result.type!=='remote-unconfirmed'||result.operation!=='upload')throw Error('Expected unconfirmed upload');
  expect(await reconcileLocalUpload(local,remote,result)).toEqual({type:'synced',action:'uploaded'});
  expect(remote.items).toHaveLength(1);expect(local.baseId).toBe(id(10));
 });
 it('ne renvoie pas si le serveur ne montre pas encore la version attendue',async()=>{
  const local=new Local(),remote=new Remote(),snapshot=item(10);const pending={type:'remote-unconfirmed' as const,operation:'upload' as const,snapshot,revision:String(local.revision),baseId:null};
  expect(await reconcileLocalUpload(local,remote,pending)).toMatchObject({type:'remote-unconfirmed'});
  expect(remote.items).toHaveLength(0);expect(local.baseId).toBeNull();
 });
 it('ne remplace pas des modifications locales ultérieures même si le serveur confirme',async()=>{
  const local=new Local(),remote=new Remote(),snapshot=item(10);remote.items=[snapshot];const pending={type:'remote-unconfirmed' as const,operation:'upload' as const,snapshot,revision:String(local.revision),baseId:null};local.change();
  expect(await reconcileLocalUpload(local,remote,pending)).toEqual({type:'local-changed'});
  expect(local.data.startDate).toBe('2024-01-01');expect(local.baseId).toBeNull();
 });
 it('refuse une branche supplémentaire ou une version modifiée portant le même ID',async()=>{
  const local=new Local(),remote=new Remote(),snapshot=item(10);const pending={type:'remote-unconfirmed' as const,operation:'upload' as const,snapshot,revision:String(local.revision),baseId:null};remote.items=[snapshot,item(11)];
  expect(await reconcileLocalUpload(local,remote,pending)).toMatchObject({type:'conflict',reason:'concurrent-upload'});
  remote.items=[item(10,[],'2023-01-01')];
  await expect(reconcileLocalUpload(local,remote,pending)).rejects.toThrow(/ne correspond pas/);
  expect(local.baseId).toBeNull();
 });
 it('retourne la copie de sécurité incertaine sans continuer une résolution distante',async()=>{
  const local=new Local(),remote=new Remote();local.change();remote.items=[item(1,[],'2025-01-01')];
  remote.create=async(s)=>{remote.items.push(structuredClone(s));throw Error('réponse perdue');};
  const result=await resolveConflict(local,remote,String(local.revision),structuredClone(remote.items.filter(s=>s.id===id(1))),id(1),()=>id(2));
  expect(result).toMatchObject({type:'remote-unconfirmed',snapshot:{id:id(2)}});
  expect(remote.items).toHaveLength(2);expect(local.data.startDate).toBe('2024-01-01');expect(local.baseId).toBeNull();
 });
});


describe('reprise conservatrice',()=>{
 it('ne valide rien si la lecture échoue ou si une édition arrive pendant la confirmation',async()=>{
  const local=new Local(),remote=new Remote();remote.create=async(s)=>{remote.items.push(s);throw Error('réponse perdue');};
  const pending=await syncOnce(local,remote,()=>id(12));
  if(pending.type!=='remote-unconfirmed'||pending.operation!=='upload')throw Error('Expected upload');
  const list=remote.list.bind(remote);remote.list=async()=>{throw Error('hors ligne');};
  expect(await reconcileLocalUpload(local,remote,pending)).toEqual(pending);expect(local.baseId).toBeNull();
  remote.list=async()=>{const history=await list();local.change();return history;};
  expect(await reconcileLocalUpload(local,remote,pending)).toEqual({type:'local-changed'});
  expect(local.data.startDate).toBe('2024-01-01');expect(local.baseId).toBeNull();
 });
 it('refuse une confirmation automatique pour une copie de sécurité ou des parents incohérents',async()=>{
  const local=new Local(),remote=new Remote(),snapshot=item(12);
  const pending={type:'remote-unconfirmed' as const,operation:'upload' as const,snapshot,revision:'0',baseId:null};
  await expect(reconcileLocalUpload(local,remote,{...pending,operation:'safety'} as unknown as typeof pending)).rejects.toThrow(/automatiquement/);
  const bad={...pending,snapshot:item(12,[1])};
  await expect(reconcileLocalUpload(local,remote,bad)).rejects.toThrow(/incohérent/);
  expect(local.baseId).toBeNull();
 });
 it('ne modifie pas la copie locale si l’envoi final de résolution devient incertain',async()=>{
  const local=new Local(),remote=new Remote();local.change();remote.items=[item(1,[],'2025-01-01')];let count=0;
  remote.create=async(s)=>{remote.items.push(structuredClone(s));if(++count===2)throw Error('réponse perdue');};let n=2;
  const outcome=await resolveConflict(local,remote,String(local.revision),structuredClone(remote.items.filter(s=>s.id===id(1))),id(1),()=>id(n++));
  expect(outcome).toMatchObject({type:'remote-unconfirmed',operation:'resolution',snapshot:{id:id(3)}});
  expect(remote.items).toHaveLength(3);expect(local.data.startDate).toBe('2024-01-01');expect(local.baseId).toBeNull();
 });
});


describe('vérification des copies examinées avant résolution',()=>{
 it('ne résout pas si une tête garde le même identifiant mais son contenu a changé',async()=>{
  const local=new Local(),remote=new Remote();local.change();const shown=item(1,[],'2025-01-01');remote.items=[item(1,[],'2023-01-01')];
  await expect(resolveConflict(local,remote,String(local.revision),[shown],id(1),()=>id(2))).rejects.toThrow(/ne correspond pas/);
  expect(remote.items).toHaveLength(1);expect(local.data.startDate).toBe('2024-01-01');expect(local.baseId).toBeNull();
 });
 it('arrête après la copie de sécurité si une version examinée est modifiée',async()=>{
  const local=new Local(),remote=new Remote();local.change();remote.items=[item(1,[],'2025-01-01')];const shown=structuredClone(remote.items);
  remote.afterCreate=()=>{remote.items[0].data.startDate='2023-01-01';};
  await expect(resolveConflict(local,remote,String(local.revision),shown,id(1),()=>id(2))).rejects.toThrow(/ne correspond pas/);
  expect(remote.items).toHaveLength(2);expect(remote.items[1].data.startDate).toBe('2024-01-01');expect(local.data.startDate).toBe('2024-01-01');expect(local.baseId).toBeNull();
 });
 it('refuse le commit si une version examinée change après création de la résolution',async()=>{
  const local=new Local(),remote=new Remote();local.change();remote.items=[item(1,[],'2025-01-01')];const shown=structuredClone(remote.items);let count=0,n=2;
  remote.afterCreate=()=>{if(++count===2)remote.items[0].data.startDate='2023-01-01';};
  await expect(resolveConflict(local,remote,String(local.revision),shown,id(1),()=>id(n++))).rejects.toThrow(/ne correspond pas/);
  expect(remote.items).toHaveLength(3);expect(remote.items[1].data.startDate).toBe('2024-01-01');expect(local.data.startDate).toBe('2024-01-01');expect(local.baseId).toBeNull();
 });
 it('rejette des copies examinées en double avant toute écriture',async()=>{
  const local=new Local(),remote=new Remote();remote.items=[item(1)];
  await expect(resolveConflict(local,remote,String(local.revision),[item(1),item(1)],'local')).rejects.toThrow(/double/);
  expect(remote.items).toHaveLength(1);expect(local.baseId).toBeNull();
 });
});
