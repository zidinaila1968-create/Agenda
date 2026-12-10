import { analyzeHistory, createSnapshot, MAX_SNAPSHOTS, parseSnapshot, planSync, sameData, type Snapshot, jsonClone } from './sync';
import type { Data } from './domain';

/** The caller must implement commits as atomic compare-and-set over data and base together. */
export interface LocalSyncStore {
  read(): Promise<{data:Data;baseId:string|null;revision:string}>;
  commit(expectedRevision:string, data:Data, baseId:string): Promise<boolean>;
}
 export interface SnapshotStore {
 list():Promise<Snapshot[]>;
 create(snapshot:Snapshot):Promise<void>;
 checkCreate?(snapshot:Snapshot):void;
 /** Only a store offering all three operations can safely retry a fixed-ID upload. */
 allocateFileId?():Promise<string>;
 createWithFileId?(snapshot:Snapshot,fileId:string):Promise<void>;
 fileMatches?(snapshotId:string,fileId:string):boolean;
 /** Optional cleanup: prune immutable old snapshots once history approaches the limit. */
 remove?(id:string):Promise<void>;
}
export type SyncOutcome =
 | {type:'synced';action:'uploaded'|'downloaded'|'unchanged'}
 | {type:'conflict';heads:Snapshot[];reason:string}
 | {type:'local-changed'}
 | UnconfirmedUpload
 | {type:'remote-unconfirmed';operation:'resolution'|'safety';snapshot:Snapshot};

/** A retry token is only valid for the account/store used by the original call. */
export type UnconfirmedUpload = {type:'remote-unconfirmed';operation:'upload';snapshot:Snapshot;revision:string;baseId:string|null};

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
  assertNewId(remoteHistory,snapshot);remote.checkCreate?.(snapshot);
  const uncertain:UnconfirmedUpload={type:'remote-unconfirmed',operation:'upload',snapshot,revision:local.revision,baseId:local.baseId};
  try {await remote.create(snapshot);} catch {return uncertain;}
  let updated:Snapshot[];
  try { updated=await remote.list(); } catch { return uncertain; }
  const graph=analyzeHistory(updated);
  if(!verifySnapshot(graph,snapshot))return uncertain;
  if(graph.heads.length!==1 || graph.heads[0].id!==snapshot.id)return {type:'conflict',heads:graph.heads,reason:'concurrent-upload'};
  const ok=await localStore.commit(local.revision,local.data,snapshot.id);
  return ok?{type:'synced',action:'uploaded'}:{type:'local-changed'};
}

/**
 * Reconcile a normal local upload with an ambiguous response. Never sends it again:
 * Drive may have accepted the request even if the response was lost. The caller must
 * retain the exact snapshot and revision; this does not recover after process death.
 * Do not use for conflict-resolution safety copies or for a remote selection.
 */
export async function reconcileLocalUpload(
  localStore:LocalSyncStore, remote:SnapshotStore, pending:UnconfirmedUpload,
):Promise<SyncOutcome> {
  if(pending.type!=='remote-unconfirmed'||pending.operation!=='upload')throw Error('Cet envoi ne peut pas être confirmé automatiquement.');
  const local=await localStore.read();
  if(local.revision!==pending.revision || local.baseId!==pending.baseId || !sameData(local.data,pending.snapshot.data))return {type:'local-changed'};
  const expected=createSnapshot(pending.snapshot.data,pending.snapshot.parents,pending.snapshot.id,pending.snapshot.createdAt);
  if(!sameIds(expected.parents,pending.baseId?[pending.baseId]:[]))throw Error('Envoi en attente incohérent.');
  let history:Snapshot[];
  try {history=await remote.list();} catch {return pending;}
  const graph=analyzeHistory(history);
  if(!verifySnapshot(graph,expected))return pending;
  if(graph.heads.length!==1 || graph.heads[0].id!==expected.id)
    return {type:'conflict',heads:graph.heads,reason:'concurrent-upload'};
  const ok=await localStore.commit(local.revision,local.data,expected.id);
  return ok?{type:'synced',action:'uploaded'}:{type:'local-changed'};
}

/** Explicit conflict resolution retains every previous branch as an immutable parent. */
export async function resolveConflict(
  localStore:LocalSyncStore, remote:SnapshotStore,
  expectedRevision:string, expectedHeads:Snapshot[], selection:'local'|string,
  makeId:()=>string=()=>crypto.randomUUID(),
):Promise<SyncOutcome> {
  // Capture exactly what the user reviewed, not only mutable remote identifiers.
  const reviewed=jsonClone(expectedHeads).map(parseSnapshot);
  if(new Set(reviewed.map(h=>h.id)).size!==reviewed.length)throw Error('Copies de conflit en double.');
  const local=await localStore.read();
  if(local.revision!==expectedRevision)return {type:'local-changed'};
  const history=await remote.list();const graph=analyzeHistory(history);
  const headIds=graph.heads.map(h=>h.id).sort();
  const expected=reviewed.map(h=>h.id).sort();
  if(!headIds.length || headIds.length!==expected.length || headIds.some((id,i)=>id!==expected[i]))
    return {type:'conflict',heads:graph.heads,reason:'heads-changed'};
  for(const head of reviewed)if(!verifySnapshot(graph,head))throw Error('Une copie examinée est introuvable.');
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
    const safety=createSnapshot(local.data,ancestor,makeId());assertNewId(history,safety);remote.checkCreate?.(safety);
    try {await remote.create(safety);} catch {return {type:'remote-unconfirmed',operation:'safety',snapshot:safety};}
    try {currentHistory=await remote.list();}catch{return {type:'remote-unconfirmed',operation:'safety',snapshot:safety};}
    const verified=analyzeHistory(currentHistory);
    if(!verifySnapshot(verified,safety))return {type:'remote-unconfirmed',operation:'safety',snapshot:safety};
    for(const head of reviewed)if(!verifySnapshot(verified,head))throw Error('Une copie examinée est introuvable.');
    const expectedAfterSafety=[...headIds.filter(id=>!ancestor.includes(id)),safety.id];
    if(!sameIds(verified.heads.map(h=>h.id),expectedAfterSafety))
      return {type:'conflict',heads:verified.heads,reason:'concurrent-upload'};
    // An edit made while the safety copy was uploading must never be replaced.
    if((await localStore.read()).revision!==local.revision)return {type:'local-changed'};
    parents=verified.heads.map(h=>h.id).sort();
  }
  const snapshot=createSnapshot(selected,parents,makeId());assertNewId(currentHistory,snapshot);remote.checkCreate?.(snapshot);
  try {await remote.create(snapshot);} catch {return {type:'remote-unconfirmed',operation:'resolution',snapshot};}
  let updated:Snapshot[];
  try {updated=await remote.list();}catch{return {type:'remote-unconfirmed',operation:'resolution',snapshot};}
  const after=analyzeHistory(updated);
  if(!verifySnapshot(after,snapshot))return {type:'remote-unconfirmed',operation:'resolution',snapshot};
  for(const head of reviewed)if(!verifySnapshot(after,head))throw Error('Une copie examinée est introuvable.');
  if(after.heads.length!==1||after.heads[0].id!==snapshot.id)return {type:'conflict',heads:after.heads,reason:'concurrent-upload'};
  const ok=await localStore.commit(local.revision,selected,snapshot.id);
  return ok?{type:'synced',action:selection==='local'?'uploaded':'downloaded'}:{type:'local-changed'};
}
