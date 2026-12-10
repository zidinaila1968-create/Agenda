import { analyzeHistory, createSnapshot, MAX_SNAPSHOTS, parseSnapshot, sameData, type Snapshot, jsonClone } from './sync';
import { SyncDatabase, type PendingRemoteResolution } from './sync-db';
import type { SnapshotStore } from './sync-runner';

export type RemoteResolutionOutcome =
 | {type:'synced';action:'downloaded'}
 | {type:'local-edits-pending'}
 | {type:'local-changed'}
 | {type:'no-pending'}
 | {type:'operation-pending'}
 | {type:'remote-unconfirmed';pending:PendingRemoteResolution}
 | {type:'conflict';heads:Snapshot[];reason:string;pending?:PendingRemoteResolution};
function sameSnapshot(a:Snapshot,b:Snapshot){return a.id===b.id&&a.createdAt===b.createdAt&&a.parents.length===b.parents.length&&a.parents.every((id,i)=>id===b.parents[i])&&sameData(a.data,b.data);}
function sameIds(a:string[],b:string[]){const x=[...a].sort(),y=[...b].sort();return x.length===y.length&&x.every((v,i)=>v===y[i]);}
function fixedIds(remote:SnapshotStore){return !!(remote.allocateFileId&&remote.createWithFileId&&remote.fileMatches);}
function verifyReviewed(graph:ReturnType<typeof analyzeHistory>,heads:Snapshot[]){
 for(const h of heads){const found=graph.byId.get(h.id);if(!found||!sameSnapshot(found,h))throw Error('Une copie examinée a changé ou est introuvable.');}
}
/**
 * Experimental remote choice: the complete decision, safety copy and two fixed
 * file IDs are journaled together. Callers must coordinate all sync operations.
 * This is not yet integrated with the app or tested against Google.
 */
export async function resolveRemoteDurably(db:SyncDatabase,account:string,remote:SnapshotStore,
 expectedRevision:string,reviewedHeads:Snapshot[],selection:string,makeId:()=>string=()=>crypto.randomUUID(),signal?:AbortSignal):Promise<RemoteResolutionOutcome>{
 const reviewed=jsonClone(reviewedHeads).map(parseSnapshot),headIds=reviewed.map(h=>h.id);
 if(!reviewed.length||new Set(headIds).size!==headIds.length)throw Error('Copies examinées invalides.');
 const selected=reviewed.find(h=>h.id===selection);if(!selected)throw Error('La copie sélectionnée est introuvable.');
 if(!fixedIds(remote))throw Error('La résolution durable exige des identifiants Drive préalloués.');
 const p=await db.read(signal);if(p.accountId!==account)throw Error('Ce stockage est associé à un autre compte Google.');
 if(p.pendingUpload||p.pendingLocalResolution||p.pendingRemoteResolution)return {type:'operation-pending'};
 if(p.revision!==expectedRevision)return {type:'local-changed'};
 const history=await remote.list(),graph=analyzeHistory(history);
 if(!sameIds(graph.heads.map(h=>h.id),headIds))return {type:'conflict',heads:graph.heads,reason:'heads-changed'};
 verifyReviewed(graph,reviewed);
 const needsSafety=!sameData(p.data,selected.data);
 if(history.length+(needsSafety?2:1)>MAX_SNAPSHOTS)throw Error('Historique Drive plein : aucune modification effectuée.');
 let safety:PendingRemoteResolution['safety'];let parents=[...headIds];
 if(needsSafety){
  const ancestor=p.baseId&&graph.byId.has(p.baseId)?[p.baseId]:[];
  const snapshot=createSnapshot(p.data,ancestor,makeId());if(graph.byId.has(snapshot.id))throw Error('Identifiant de sauvegarde déjà utilisé.');
  remote.checkCreate?.(snapshot);const fileId=await remote.allocateFileId!();safety={snapshot,fileId};
  parents=[...headIds.filter(id=>!ancestor.includes(id)),snapshot.id];
 }
 const snapshot=createSnapshot(selected.data,parents.sort(),makeId());
 if(graph.byId.has(snapshot.id)||safety?.snapshot.id===snapshot.id)throw Error('Identifiant de sauvegarde déjà utilisé.');
 remote.checkCreate?.(snapshot);const fileId=await remote.allocateFileId!();
 const pending:PendingRemoteResolution={revision:p.revision,baseId:p.baseId,reviewed,selection,localData:p.data,resolution:{snapshot,fileId},...(safety?{safety}:{})};
 const status=await db.beginRemoteResolution(account,pending,signal);
 if(status==='changed')return {type:'local-changed'};if(status==='pending')return {type:'operation-pending'};
 return recoverRemoteResolution(db,account,remote,signal);
}

/** Each stage may be retried once per invocation using its original fixed ID. */
export async function recoverRemoteResolution(db:SyncDatabase,account:string,remote:SnapshotStore,
 signal?:AbortSignal,allowSafety=true,allowFinal=true):Promise<RemoteResolutionOutcome>{
 const p=await db.read(signal);if(p.accountId!==account)throw Error('Ce stockage est associé à un autre compte Google.');
 const pending=p.pendingRemoteResolution;if(!pending)return {type:'no-pending'};
 if(!fixedIds(remote))return {type:'remote-unconfirmed',pending};
 let history:Snapshot[];try{history=await remote.list();}catch{return {type:'remote-unconfirmed',pending};}
 const graph=analyzeHistory(history);verifyReviewed(graph,pending.reviewed);
 const safety=pending.safety,final=pending.resolution;
 const originalHeads=pending.reviewed.map(h=>h.id);
 if(safety){
  const found=graph.byId.get(safety.snapshot.id);
  if(!found){
   if(!allowSafety)return {type:'remote-unconfirmed',pending};
   if(!sameIds(graph.heads.map(h=>h.id),originalHeads))return {type:'conflict',heads:graph.heads,reason:'heads-changed',pending};
   if(history.length+2>MAX_SNAPSHOTS)throw Error('Historique Drive plein : aucune modification effectuée.');
   remote.checkCreate?.(safety.snapshot);
   const current=await db.read(signal);if(current.accountId!==account)throw Error('Ce stockage est associé à un autre compte Google.');
   if(JSON.stringify(current.pendingRemoteResolution)!==JSON.stringify(pending))return {type:'local-changed'};
   if(signal?.aborted)throw Error('Session interrompue.');
   try{await remote.createWithFileId!(safety.snapshot,safety.fileId);}catch{/* Confirm by reading back. */}
   return recoverRemoteResolution(db,account,remote,signal,false,allowFinal);
  }
  if(!remote.fileMatches!(safety.snapshot.id,safety.fileId)||!sameSnapshot(found,safety.snapshot))throw Error('La copie de sécurité ne correspond pas à la copie envoyée.');
 }
 const found=graph.byId.get(final.snapshot.id);
 if(!found){
  if(!allowFinal)return {type:'remote-unconfirmed',pending};
  const expected=safety?[...originalHeads.filter(id=>!safety.snapshot.parents.includes(id)),safety.snapshot.id]:originalHeads;
  if(!sameIds(graph.heads.map(h=>h.id),expected))return {type:'conflict',heads:graph.heads,reason:'heads-changed',pending};
  if(history.length>=MAX_SNAPSHOTS)throw Error('Historique Drive plein : aucune modification effectuée.');
  remote.checkCreate?.(final.snapshot);
  const current=await db.read(signal);if(current.accountId!==account)throw Error('Ce stockage est associé à un autre compte Google.');
  if(JSON.stringify(current.pendingRemoteResolution)!==JSON.stringify(pending))return {type:'local-changed'};
  if(signal?.aborted)throw Error('Session interrompue.');
  try{await remote.createWithFileId!(final.snapshot,final.fileId);}catch{/* Confirm by reading back. */}
  return recoverRemoteResolution(db,account,remote,signal,false,false);
 }
 if(!remote.fileMatches!(final.snapshot.id,final.fileId)||!sameSnapshot(found,final.snapshot))throw Error('La résolution ne correspond pas à la copie envoyée.');
 const conflict=graph.heads.length!==1||graph.heads[0].id!==final.snapshot.id;
 const result=await db.confirmRemoteResolution(account,pending,!conflict,signal);
 if(result==='stale')return {type:'local-changed'};
 if(conflict)return {type:'conflict',heads:graph.heads,reason:'concurrent-upload'};
 return result==='local-edits'?{type:'local-edits-pending'}:{type:'synced',action:'downloaded'};
}
