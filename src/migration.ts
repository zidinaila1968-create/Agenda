import { readStoredData, STORAGE_KEY } from './storage';
import { SyncDatabase, type Profile } from './sync-db';

export type MigrationResult =
 | {status:'ready';profile:Profile}
 | {status:'legacy-invalid';raw:string}
 | {status:'legacy-unavailable'}
 | {status:'legacy-changed';profile:Profile;legacyRaw:string|null}
 | {status:'baseline-missing';profile:Profile};

/**
 * Stage a copy only; this function does not switch the active app to IndexedDB.
 * Checking localStorage is not atomic with IndexedDB: older versions may still write
 * at any time. Callers must re-check on every transition, preserve both versions,
 * and block activation until a safe migration protocol is completed.
 */
export async function stageLegacyMigration(db:SyncDatabase,getStorage:()=>Pick<Storage,'getItem'>):Promise<MigrationResult> {
  const legacy=readStoredData(()=>({getItem:key=>getStorage().getItem(key),setItem:()=>{throw Error('Lecture seule');}}));
  if(legacy.status==='invalid')return {status:'legacy-invalid',raw:legacy.raw};
  if(legacy.status==='unavailable')return {status:'legacy-unavailable'};
  const profile=await db.initializeFromLegacy(legacy.data,legacy.raw);
  if(profile.legacyRaw===undefined)return {status:'baseline-missing',profile};
  let current:string|null;
  try{current=getStorage().getItem(STORAGE_KEY);}catch{return {status:'legacy-unavailable'};}
  if(current!==profile.legacyRaw)return {status:'legacy-changed',profile,legacyRaw:current};
  return {status:'ready',profile};
}
