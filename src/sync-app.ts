import type { GoogleSession } from './google-auth';
import type { Data } from './domain';
import type { StorageState } from './storage';
import { SyncDatabase } from './sync-db';
import { emptyData } from './domain';
import { DurableUploadOutcome, syncDurably } from './durable-upload';
import {
  preserveGooglePendingBranch,
  recoverGoogleLocalResolution,
  recoverGoogleRemoteResolution,
  resolveGoogleLocalDurably,
  resolveGoogleRemoteDurably,
  syncGoogleSession,
} from './google-sync';
import type { Snapshot } from './sync';

/** Open the device-side transactional store that backs future synchronization. */
export async function openSyncDatabase(factory: IDBFactory = indexedDB): Promise<SyncDatabase> {
  return SyncDatabase.open('mes-conges-sync-v1', factory);
}

export type MigrationResult = 'migrated' | 'migrated-empty';

/**
 * One-way, safe copy of the on-device localStorage data into the transactional
 * sync profile. Never deletes or alters the source; the profile keeps its own
 * copy and the original localStorage remains the application's source of truth.
 */
export async function migrateLocalStorageToSync(
  db: SyncDatabase,
  getLocal: () => StorageState,
  getRaw: () => string | null,
): Promise<MigrationResult> {
  const state = getLocal();
  if (state.status === 'ready') await db.initializeFromLegacy(state.data, getRaw());
  else await db.initialize(emptyData());
  return state.status === 'ready' ? 'migrated' : 'migrated-empty';
}

/**
 * Mirror the on-screen data into the sync profile under the same compare-and-set
 * guard, then run the prepared durable upload. A conflicting change fails fast so
 * the user re-reads before retrying; it never silently drops local edits.
 */
export async function runSync(
  db: SyncDatabase,
  session: GoogleSession,
  localData: Data,
  makeId: () => string = () => crypto.randomUUID(),
): Promise<DurableUploadOutcome> {
  let before = await db.read();
  if (before.accountId !== session.identity.sub) {
    if (before.accountId) throw new Error('Ce stockage est associé à un autre compte Google.');
    await db.bind(session.identity.sub);
    // Binding writes the profile, so re-read to compare-and-set against the new revision.
    before = await db.read();
  }
  // Account ownership was checked above; saveData keeps the current base snapshot.
  const ok = await db.saveData(before.revision, localData);
  if (!ok) throw new Error('Données modifiées pendant la synchronisation : relancez.');
  return syncGoogleSession(db, session, makeId);
}

/** Recover a journaled upload or resolution after a lost response or restart. */
export function recover(db: SyncDatabase, session: GoogleSession, makeId: () => string = () => crypto.randomUUID()): Promise<DurableUploadOutcome> {
  // syncDurably already recovers any pending upload before starting a new one.
  return syncDurably(db, session.identity.sub, session.drive(), makeId, session.signal);
}

export function preservePending(db: SyncDatabase, session: GoogleSession, pending: Parameters<typeof preserveGooglePendingBranch>[2]) {
  return preserveGooglePendingBranch(db, session, pending);
}
export function resolveLocal(
  db: SyncDatabase,
  session: GoogleSession,
  revision: string,
  heads: Snapshot[],
  makeId: () => string = () => crypto.randomUUID(),
) {
  return resolveGoogleLocalDurably(db, session, revision, heads, makeId);
}
export function resolveRemote(
  db: SyncDatabase,
  session: GoogleSession,
  revision: string,
  heads: Snapshot[],
  selection: string,
  makeId: () => string = () => crypto.randomUUID(),
) {
  return resolveGoogleRemoteDurably(db, session, revision, heads, selection, makeId);
}
export function resumeLocalResolution(db: SyncDatabase, session: GoogleSession) {
  return recoverGoogleLocalResolution(db, session);
}
export function resumeRemoteResolution(db: SyncDatabase, session: GoogleSession) {
  return recoverGoogleRemoteResolution(db, session);
}
export function abandonPending(db: SyncDatabase, session: GoogleSession, expectedRevision: string) {
  return db.discardPending(session.identity.sub, expectedRevision, session.signal);
}
