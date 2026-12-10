import { analyzeHistory, createSnapshot, MAX_SNAPSHOTS, parseSnapshot, sameData, type Snapshot, jsonClone } from './sync';
import { SyncDatabase, type PendingLocalResolution } from './sync-db';
import type { SnapshotStore } from './sync-runner';

export type LocalResolutionOutcome =
 | {type:'synced';action:'uploaded'}
 | {type:'local-edits-pending'}
 | {type:'local-changed'}
 | {type:'no-pending'}
 | {type:'operation-pending'}
 | {type:'remote-unconfirmed';pending:PendingLocalResolution}
 | {type:'conflict';heads:Snapshot[];reason:string;pending?:PendingLocalResolution};

function sameSnapshot(a:Snapshot,b:Snapshot){
 return a.id===b.id&&a.createdAt===b.createdAt&&a.parents.length===b.parents.length&&a.parents.every((p,i)=>p===b.parents[i])&&sameData(a.data,b.data);
}
function sameIds(a:string[],b:string[]){const x=[...a].sort(),y=[...b].sort();return x.length===y.length&&x.every((v,i)=>v===y[i]);}
function validateReviewed(graph:ReturnType<typeof analyzeHistory>,reviewed:Snapshot[]){
 for(const expected of reviewed){const actual=graph.byId.get(expected.id);if(!actual||!sameSnapshot(actual,expected))throw Error('Une copie examinée a changé ou est introuvable.');}
}
function fixedIds(remote:SnapshotStore){return !!(remote.allocateFileId&&remote.createWithFileId&&remote.fileMatches);}

/**
 * Experimental only: journals a user-selected LOCAL resolution before upload.
 * Remote choice uses a separate journaled path. All sync operations must be
 * exclusively coordinated by the caller, and remote must belong to account.
 */
export async function resolveLocalDurably(db:SyncDatabase,account:string,remote:SnapshotStore,
 expectedRevision:string,reviewedHeads:Snapshot[],makeId:()=>string=()=>crypto.randomUUID(),signal?:AbortSignal):Promise<LocalResolutionOutcome>{
 const reviewed=jsonClone(reviewedHeads).map(parseSnapshot);
 if(!reviewed.length||new Set(reviewed.map(h=>h.id)).size!==reviewed.length)throw Error('Copies examinées invalides.');
 if(!fixedIds(remote))throw Error('La résolution durable exige des identifiants Drive préalloués.');
 const profile=await db.read(signal);
 if(profile.accountId!==account)throw Error('Ce stockage est associé à un autre compte Google.');
 if(profile.pendingUpload||profile.pendingLocalResolution||profile.pendingRemoteResolution)return {type:'operation-pending'};
 if(profile.revision!==expectedRevision)return {type:'local-changed'};
 const history=await remote.list(),graph=analyzeHistory(history);
 if(!sameIds(graph.heads.map(h=>h.id),reviewed.map(h=>h.id)))return {type:'conflict',heads:graph.heads,reason:'heads-changed'};
 validateReviewed(graph,reviewed);
 if(history.length>=MAX_SNAPSHOTS)throw Error('Historique Drive plein : aucune modification effectuée.');
 const snapshot=createSnapshot(profile.data,reviewed.map(h=>h.id).sort(),makeId());
 if(graph.byId.has(snapshot.id))throw Error('Identifiant de sauvegarde déjà utilisé. Aucune écriture effectuée.');
 remote.checkCreate?.(snapshot);
 const fileId=await remote.allocateFileId!();
 const pending:PendingLocalResolution={snapshot,fileId,revision:profile.revision,baseId:profile.baseId,reviewed};
 const status=await db.beginLocalResolution(account,pending,signal);
 if(status==='changed')return {type:'local-changed'};
 if(status==='pending')return {type:'operation-pending'};
 if(signal?.aborted)throw Error('Session interrompue.');
 try{await remote.createWithFileId!(snapshot,fileId);}catch{/* Always verify before committing. */}
 return recoverLocalResolution(db,account,remote,signal,false);
}

/** After a restart, retries use the original file ID only if reviewed heads remain unchanged. */
export async function recoverLocalResolution(db:SyncDatabase,account:string,remote:SnapshotStore,
 signal?:AbortSignal,allowRetry=true):Promise<LocalResolutionOutcome>{
 const profile=await db.read(signal);
 if(profile.accountId!==account)throw Error('Ce stockage est associé à un autre compte Google.');
 const pending=profile.pendingLocalResolution;if(!pending)return {type:'no-pending'};
 if(!fixedIds(remote))return {type:'remote-unconfirmed',pending};
 let history:Snapshot[];try{history=await remote.list();}catch{return {type:'remote-unconfirmed',pending};}
 const graph=analyzeHistory(history);validateReviewed(graph,pending.reviewed);
 const found=graph.byId.get(pending.snapshot.id);
 if(!found){
  if(!allowRetry)return {type:'remote-unconfirmed',pending};
  if(!sameIds(graph.heads.map(h=>h.id),pending.reviewed.map(h=>h.id)))return {type:'conflict',heads:graph.heads,reason:'heads-changed',pending};
  if(history.length>=MAX_SNAPSHOTS)throw Error('Historique Drive plein : aucune modification effectuée.');
  remote.checkCreate?.(pending.snapshot);
  const latest=await db.read(signal);
  if(latest.accountId!==account)throw Error('Ce stockage est associé à un autre compte Google.');
  const current=latest.pendingLocalResolution;
  if(!current||current.fileId!==pending.fileId||current.revision!==pending.revision||current.baseId!==pending.baseId||!sameSnapshot(current.snapshot,pending.snapshot)||current.reviewed.length!==pending.reviewed.length||current.reviewed.some((head,i)=>!sameSnapshot(head,pending.reviewed[i])))return {type:'local-changed'};
  if(signal?.aborted)throw Error('Session interrompue.');
  try{await remote.createWithFileId!(pending.snapshot,pending.fileId);}catch{/* Includes 409; verify with a fresh read. */}
  return recoverLocalResolution(db,account,remote,signal,false);
 }
 if(!remote.fileMatches!(pending.snapshot.id,pending.fileId)||!sameSnapshot(found,pending.snapshot))throw Error('La résolution trouvée ne correspond pas à la copie envoyée.');
 const conflict=graph.heads.length!==1||graph.heads[0].id!==pending.snapshot.id;
 const result=await db.confirmLocalResolution(account,pending,signal);
 if(result==='stale')return {type:'local-changed'};
 if(conflict)return {type:'conflict',heads:graph.heads,reason:'concurrent-upload'};
 return result==='local-edits'?{type:'local-edits-pending'}:{type:'synced',action:'uploaded'};
}
