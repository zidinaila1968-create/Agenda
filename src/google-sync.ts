import { recoverRemoteResolution, resolveRemoteDurably, type RemoteResolutionOutcome } from './durable-remote-resolution';
import { recoverLocalResolution, resolveLocalDurably, type LocalResolutionOutcome } from './durable-resolution';
import type { Snapshot } from './sync';
import { withSyncOperationLock } from './sync-operation-lock';
import { preservePendingBranch, syncDurably, type DurableUploadOutcome } from './durable-upload';
import { GoogleSession } from './google-auth';
import { SyncDatabase, type PendingUpload } from './sync-db';

/**
 * Prepared adapter only: the profile must already be explicitly bound to this
 * identity. It never asks for authorization, binds accounts, or activates sync.
 * All participating entry points use the same cooperative origin-scoped lock.
 * Callers must exclude old runners and all direct low-level synchronization paths.
 */
export function syncGoogleSession(db:SyncDatabase,session:GoogleSession,
  makeId:()=>string=()=>crypto.randomUUID()):Promise<DurableUploadOutcome> {
  return withSyncOperationLock(()=>syncDurably(db,session.identity.sub,session.drive(),makeId,session.signal),session.signal);
}

/** Explicit user decision only: preserve the pending snapshot as a branch, not a merge. */
export function preserveGooglePendingBranch(db:SyncDatabase,session:GoogleSession,pending:PendingUpload):Promise<DurableUploadOutcome> {
  return withSyncOperationLock(()=>preservePendingBranch(db,session.identity.sub,session.drive(),pending,session.signal),session.signal);
}

/** Explicit local-choice resolution. */
export function resolveGoogleLocalDurably(db:SyncDatabase,session:GoogleSession,revision:string,heads:Snapshot[],
 makeId:()=>string=()=>crypto.randomUUID()):Promise<LocalResolutionOutcome>{
 return withSyncOperationLock(()=>resolveLocalDurably(db,session.identity.sub,session.drive(),revision,heads,makeId,session.signal),session.signal);
}
export function recoverGoogleLocalResolution(db:SyncDatabase,session:GoogleSession):Promise<LocalResolutionOutcome>{
 return withSyncOperationLock(()=>recoverLocalResolution(db,session.identity.sub,session.drive(),session.signal),session.signal);
}

/** Explicit remote choice, preserving local data before replacing it. */
export function resolveGoogleRemoteDurably(db:SyncDatabase,session:GoogleSession,revision:string,heads:Snapshot[],selection:string,
 makeId:()=>string=()=>crypto.randomUUID()):Promise<RemoteResolutionOutcome>{
 return withSyncOperationLock(()=>resolveRemoteDurably(db,session.identity.sub,session.drive(),revision,heads,selection,makeId,session.signal),session.signal);
}
export function recoverGoogleRemoteResolution(db:SyncDatabase,session:GoogleSession):Promise<RemoteResolutionOutcome>{
 return withSyncOperationLock(()=>recoverRemoteResolution(db,session.identity.sub,session.drive(),session.signal),session.signal);
}
