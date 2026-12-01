import { analyzeHistory, createSnapshot, MAX_SNAPSHOTS, planSync, sameData, type Snapshot } from './sync';
import type { Data } from './domain';

/** The caller must implement commits as atomic compare-and-set over data and base together. */
export interface LocalSyncStore {
  read(): Promise<{data:Data;baseId:string|null;revision:string}>;
  commit(expectedRevision:string, data:Data, baseId:string): Promise<boolean>;
}
export interface SnapshotStore { list():Promise<Snapshot[]>; create(snapshot:Snapshot):Promise<void> }
export type SyncOutcome =
 | {type:'synced';action:'uploaded'|'downloaded'|'unchanged'}
 | {type:'conflict';heads:Snapshot[];reason:string}
 | {type:'local-changed'}
 | {type:'remote-unconfirmed';snapshot:Snapshot};

function assertNewId(history:Snapshot[],snapshot:Snapshot) {
  if(history.some(s=>s.id===snapshot.id))throw Error('Identifiant de sauvegarde déjà utilisé. Aucune écriture effectuée.');
}
function verifySnapshot(graph:ReturnType<typeof analyzeHistory>,expected:Snapshot):boolean {
  const found=graph.byId.get(expected.id);
  if(!found)return false;
  if(found.createdAt!==expected.createdAt || found.parents.length!==expected.parents.length ||
      found.parents.some((p,i)=>p!==expected.parents[i]) || !sameData(found.data,expected.data))
    throw Error('La sauvegarde confirmée par Drive ne correspond pas à la copie envoyée.');
  return true;
}
function sameIds(a:string[],b:string[]){const left=[...a].sort(),right=[...b].sort();return left.length===right.length && left.every((id,i)=>id===right[i]);}

/**
 * Uploads are append-only. A failed or ambiguous upload never changes local metadata.
 * A competing upload remains another head, not a destructive last-writer-wins update.
 */
export async function syncOnce(localStore:LocalSyncStore,remote:SnapshotStore,makeId:()=>string=()=>crypto.randomUUID()):Promise<SyncOutcome> {
  const local=await localStore.read();
  const remoteHistory=await remote.list();
  const plan=planSync(local.data,local.baseId,remoteHistory);
  if(plan.type==='conflict')return {type:'conflict',heads:plan.heads,reason:plan.reason};
  if(plan.type==='unchanged')return {type:'synced',action:'unchanged'};
  if(plan.type==='pull'){
    const ok=await localStore.commit(local.revision,plan.snapshot.data,plan.snapshot.id);
    return ok?{type:'synced',action:'downloaded'}:{type:'local-changed'};
  }
  if(remoteHistory.length>=MAX_SNAPSHOTS)throw Error('Historique Drive plein : aucune modification effectuée.');
  const snapshot=createSnapshot(local.data,plan.parents,makeId());
  assertNewId(remoteHistory,snapshot);
  await remote.create(snapshot);
  let updated:Snapshot[];
  try { updated=await remote.list(); } catch { return {type:'remote-unconfirmed',snapshot}; }
  const graph=analyzeHistory(updated);
  if(!verifySnapshot(graph,snapshot))return {type:'remote-unconfirmed',snapshot};
  if(graph.heads.length!==1 || graph.heads[0].id!==snapshot.id)return {type:'conflict',heads:graph.heads,reason:'concurrent-upload'};
  const ok=await localStore.commit(local.revision,local.data,snapshot.id);
  return ok?{type:'synced',action:'uploaded'}:{type:'local-changed'};
}

/** Explicit conflict resolution retains every previous branch as an immutable parent. */
export async function resolveConflict(
  localStore:LocalSyncStore, remote:SnapshotStore,
  expectedRevision:string, expectedHeads:string[], selection:'local'|string,
  makeId:()=>string=()=>crypto.randomUUID(),
):Promise<SyncOutcome> {
  const local=await localStore.read();
  if(local.revision!==expectedRevision)return {type:'local-changed'};
  const history=await remote.list();const graph=analyzeHistory(history);
  const headIds=graph.heads.map(h=>h.id).sort();
  const expected=[...expectedHeads].sort();
  if(!headIds.length || headIds.length!==expected.length || headIds.some((id,i)=>id!==expected[i]))
    return {type:'conflict',heads:graph.heads,reason:'heads-changed'};
  const selected=selection==='local'?local.data:graph.heads.find(h=>h.id===selection)?.data;
  if(!selected)throw Error('La version sélectionnée est introuvable.');
  // Choosing a remote copy must first preserve the distinct local version. Otherwise
  // an explicit choice would still destroy local edits which have never reached Drive.
  const preserveLocal=selection!=='local' && !sameData(local.data,selected);
  if(history.length+(preserveLocal?2:1)>MAX_SNAPSHOTS)throw Error('Historique Drive plein : aucune modification effectuée.');
  let parents=headIds;
  let currentHistory=history;
  if(preserveLocal){
    const ancestor=local.baseId && graph.byId.has(local.baseId)?[local.baseId]:[];
    const safety=createSnapshot(local.data,ancestor,makeId());assertNewId(history,safety);
    await remote.create(safety);
    try {currentHistory=await remote.list();}catch{return {type:'remote-unconfirmed',snapshot:safety};}
    const verified=analyzeHistory(currentHistory);
    if(!verifySnapshot(verified,safety))return {type:'remote-unconfirmed',snapshot:safety};
    const expectedAfterSafety=[...headIds.filter(id=>!ancestor.includes(id)),safety.id];
    if(!sameIds(verified.heads.map(h=>h.id),expectedAfterSafety))
      return {type:'conflict',heads:verified.heads,reason:'concurrent-upload'};
    // An edit made while the safety copy was uploading must never be replaced.
    if((await localStore.read()).revision!==local.revision)return {type:'local-changed'};
    parents=verified.heads.map(h=>h.id).sort();
  }
  const snapshot=createSnapshot(selected,parents,makeId());assertNewId(currentHistory,snapshot);
  await remote.create(snapshot);
  let updated:Snapshot[];
  try {updated=await remote.list();}catch{return {type:'remote-unconfirmed',snapshot};}
  const after=analyzeHistory(updated);
  if(!verifySnapshot(after,snapshot))return {type:'remote-unconfirmed',snapshot};
  if(after.heads.length!==1||after.heads[0].id!==snapshot.id)return {type:'conflict',heads:after.heads,reason:'concurrent-upload'};
  const ok=await localStore.commit(local.revision,selected,snapshot.id);
  return ok?{type:'synced',action:selection==='local'?'uploaded':'downloaded'}:{type:'local-changed'};
}
