import { analyzeHistory, collectableSnapshots, createSnapshot, MAX_SNAPSHOTS, planCompaction, planSync, sameData, type Snapshot } from './sync';
import { SyncDatabase, type PendingUpload } from './sync-db';
import type { SnapshotStore } from './sync-runner';

/**
 * Keep history under the provider limit by deleting only superseded branches that are
 * no longer ancestors of our current heads or base. Safe to call before an upload.
 */
/**
 * Delete snapshots already retired by a snapshot present in Drive. Best effort: a failure
 * leaves a valid (merely larger) history and is retried on the next synchronization.
 * Returns the history without the files whose deletion was confirmed.
 */
export async function collectRetired(remote:SnapshotStore, history:Snapshot[], baseId:string|null):Promise<Snapshot[]> {
  if(!remote.remove)return history;
  const removed=new Set<string>();
  try { for(const id of collectableSnapshots(history,[baseId])){ await remote.remove(id); removed.add(id); } }
  catch { /* Keep the remainder for a later run. */ }
  return removed.size?history.filter(s=>!removed.has(s.id)):history;
}

export type DurableUploadOutcome =
 | {type:'synced';action:'uploaded'|'downloaded'|'unchanged'}
 | {type:'local-edits-pending'}
 | {type:'no-pending'}
 | {type:'resolution-pending'}
 | {type:'remote-unconfirmed';pending:PendingUpload}
 | {type:'local-changed';pending?:PendingUpload}
 | {type:'conflict';heads:Snapshot[];reason:string;pending?:PendingUpload};

/**
 * Prepared upload path, not an app integration. Callers must exclusively coordinate
 * ALL sync operations; old in-flight runners can still write independently to Drive.
 * The account and remote must come from the same authenticated session.
 */
export async function syncDurably(db:SyncDatabase,account:string,remote:SnapshotStore,
  makeId:()=>string=()=>crypto.randomUUID(),signal?:AbortSignal):Promise<DurableUploadOutcome> {
  const profile=await db.read(signal);
  if(profile.accountId!==account)throw Error('Ce stockage est associé à un autre compte Google.');
  if(profile.pendingLocalResolution||profile.pendingRemoteResolution)return {type:'resolution-pending'};
  if(profile.pendingUpload)return recoverDurableUpload(db,account,remote,signal);
  // Finish any interrupted cleanup first; it never touches heads or this device's base.
  const history=await collectRetired(remote,await remote.list(),profile.baseId);
  const plan=planSync(profile.data,profile.baseId,history);
  if(plan.type==='conflict')return {type:'conflict',heads:plan.heads,reason:plan.reason};
  if(plan.type==='unchanged'){
    // An edit or another sync may have completed while the remote history loaded.
    const current=await db.read(signal);
    if(current.accountId!==account)throw Error('Ce stockage est associé à un autre compte Google.');
    if(current.pendingLocalResolution||current.pendingRemoteResolution)return {type:'resolution-pending'};
    if(current.pendingUpload)return recoverDurableUpload(db,account,remote,signal);
    if(current.revision!==profile.revision)return {type:'local-changed'};
    return {type:'synced',action:'unchanged'};
  }
  if(plan.type==='pull'){
    const ok=await db.forAccount(account,signal).commit(profile.revision,plan.snapshot.data,plan.snapshot.id);
    return ok?{type:'synced',action:'downloaded'}:{type:'local-changed'};
  }
  if(history.length>=MAX_SNAPSHOTS)throw Error('Historique Drive plein : aucune modification effectuée.');
  // On a linear tip, the new snapshot retires old ancestors; they are deleted only after it is confirmed.
  const pruned=remote.remove&&plan.parents.length===1?planCompaction(history,plan.parents[0]):[];
  const snapshot=createSnapshot(profile.data,plan.parents,makeId(),undefined,pruned);
  if(history.some(item=>item.id===snapshot.id))throw Error('Identifiant de sauvegarde déjà utilisé. Aucune écriture effectuée.');
  remote.checkCreate?.(snapshot);
  // Allocate before recording intent: no file exists yet, so a failed allocation is safe.
  const canRetry=!!(remote.allocateFileId&&remote.createWithFileId&&remote.fileMatches);
  const fileId=canRetry?await remote.allocateFileId!():undefined;
  const status=await db.beginUpload(account,profile.revision,snapshot,signal,fileId);
  if(status==='changed')return {type:'local-changed'};
  if(status==='pending'){const current=await db.read(signal);return (current.pendingLocalResolution||current.pendingRemoteResolution)?{type:'resolution-pending'}:recoverDurableUpload(db,account,remote,signal);}
  // The marker is durable before the request. Never blindly resend after interruption.
  if(signal?.aborted)throw Error('Session interrompue.');
  try {if(fileId!==undefined)await remote.createWithFileId!(snapshot,fileId);else await remote.create(snapshot);} catch { /* An error can still mean it was accepted. */ }
  const outcome=await recoverDurableUpload(db,account,remote,signal,false);
  if(pruned.length&&(outcome.type==='synced'||outcome.type==='local-edits-pending')){
    // Re-list: deletion relies on file ids from a listing made after the upload.
    try{await collectRetired(remote,await remote.list(),snapshot.id);}catch{/* Retried next time. */}
  }
  return outcome;
}

/** Legacy pending uploads remain blocked; fixed-ID uploads may be retried safely after a fresh read. */
export async function recoverDurableUpload(db:SyncDatabase,account:string,remote:SnapshotStore,
  signal?:AbortSignal,allowRetry=true):Promise<DurableUploadOutcome> {
  const profile=await db.read(signal);
  if(profile.accountId!==account)throw Error('Ce stockage est associé à un autre compte Google.');
  const pending=profile.pendingUpload;if(!pending)return {type:'no-pending'};
  let history:Snapshot[];
  try {history=await remote.list();} catch {return {type:'remote-unconfirmed',pending};}
  const graph=analyzeHistory(history),found=graph.byId.get(pending.snapshot.id),expected=pending.snapshot;
  if(!found){
    if(!allowRetry||!pending.fileId||!remote.createWithFileId||!remote.fileMatches||!remote.allocateFileId)
      return {type:'remote-unconfirmed',pending};
    // If another writer changed the graph, require an explicit conflict decision.
    const expectedHeads=pending.baseId?[pending.baseId]:[];
    if(graph.heads.length!==expectedHeads.length||graph.heads.some(h=>!expectedHeads.includes(h.id)))
      return {type:'conflict',heads:graph.heads,reason:'heads-changed',pending};
    if(history.length>=MAX_SNAPSHOTS)throw Error('Historique Drive plein : aucune modification effectuée.');
    remote.checkCreate?.(expected);
    const latest=await db.read(signal),current=latest.pendingUpload;
    if(latest.accountId!==account)throw Error('Ce stockage est associé à un autre compte Google.');
    if(!current||current.fileId!==pending.fileId||current.snapshot.id!==pending.snapshot.id||current.revision!==pending.revision||current.baseId!==pending.baseId)
      return {type:'local-changed'};
    if(signal?.aborted)throw Error('Session interrompue.');
    // Google guarantees that retrying the same generated file ID does not create
    // another file. Any error (including 409) still needs an exact read-back.
    try{await remote.createWithFileId(expected,pending.fileId);}catch{/* Outcome remains ambiguous. */}
    return recoverDurableUpload(db,account,remote,signal,false);
  }
  if(pending.fileId&&(!remote.fileMatches||!remote.fileMatches(expected.id,pending.fileId)))
    throw Error('La sauvegarde trouvée ne correspond pas au fichier Drive attendu.');
  if(found.createdAt!==expected.createdAt || found.parents.length!==expected.parents.length ||
    found.parents.some((parent,i)=>parent!==expected.parents[i]) || !sameData(found.data,expected.data) ||
    JSON.stringify(found.pruned??[])!==JSON.stringify(expected.pruned??[]))
    throw Error('La sauvegarde confirmée par Drive ne correspond pas à la copie envoyée.');
  // A confirmed immutable snapshot is a safe local base even if a concurrent
  // branch exists. This transaction never replaces local data; a conflict still
  // requires an explicit choice and is returned to the caller.
  const conflict=graph.heads.length!==1||graph.heads[0].id!==expected.id;
  const result=await db.confirmUpload(account,pending,signal);
  if(result==='stale')return {type:'local-changed',pending};
  if(conflict)return {type:'conflict',heads:graph.heads,reason:'concurrent-upload'};
  if(result==='local-edits')return {type:'local-edits-pending'};
  return {type:'synced',action:'uploaded'};
}

/**
 * Explicitly preserve an already-journaled local snapshot as its own immutable
 * branch when other remote heads appeared before an interrupted upload arrived.
 * This is NOT conflict resolution: callers must still present all heads and
 * require a fresh user choice. Never used automatically and never resends an
 * older journal entry without a provider's fixed-file-ID guarantee.
 */
export async function preservePendingBranch(db:SyncDatabase,account:string,remote:SnapshotStore,
  expectedPending:PendingUpload,signal?:AbortSignal):Promise<DurableUploadOutcome> {
  const profile=await db.read(signal);
  if(profile.accountId!==account)throw Error('Ce stockage est associé à un autre compte Google.');
  const pending=profile.pendingUpload;
  if(!pending)return {type:'no-pending'};
  const a=pending.snapshot,b=expectedPending.snapshot;
  if(pending.fileId!==expectedPending.fileId||pending.revision!==expectedPending.revision||pending.baseId!==expectedPending.baseId||
    a.id!==b.id||a.createdAt!==b.createdAt||a.parents.length!==b.parents.length||a.parents.some((id,i)=>id!==b.parents[i])||!sameData(a.data,b.data))
    return {type:'local-changed',pending};
  if(!pending.fileId||!remote.allocateFileId||!remote.createWithFileId||!remote.fileMatches)
    return {type:'remote-unconfirmed',pending};
  let history:Snapshot[];
  try{history=await remote.list();}catch{return {type:'remote-unconfirmed',pending};}
  const graph=analyzeHistory(history);
  // If it has already arrived, verify it and expose any concurrent heads.
  if(graph.byId.has(a.id))return recoverDurableUpload(db,account,remote,signal,false);
  // Never create an incomplete graph if its recorded ancestor has disappeared.
  if(pending.baseId&&!graph.byId.has(pending.baseId))
    return {type:'conflict',heads:graph.heads,reason:'missing-base',pending};
  if(history.length>=MAX_SNAPSHOTS)throw Error('Historique Drive plein : aucune modification effectuée.');
  remote.checkCreate?.(a);
  const latest=await db.read(signal),current=latest.pendingUpload;
  if(latest.accountId!==account)throw Error('Ce stockage est associé à un autre compte Google.');
  if(!current||current.fileId!==pending.fileId||current.snapshot.id!==a.id||current.revision!==pending.revision||current.baseId!==pending.baseId)
    return {type:'local-changed'};
  if(signal?.aborted)throw Error('Session interrompue.');
  try{await remote.createWithFileId(a,pending.fileId);}catch{/* 409 or network failure requires a read-back. */}
  return recoverDurableUpload(db,account,remote,signal,false);
}
