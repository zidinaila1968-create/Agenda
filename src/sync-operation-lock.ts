/**
 * Cooperative, origin-scoped exclusion for ALL participating sync operations.
 * The lock is held until the operation settles, including network read-back and
 * local confirmation. Fail closed if Web Locks is unavailable. This does not
 * coordinate old code, different origins, other devices, or direct Drive writes.
 */
const SYNC_LOCK_NAME='mes-conges-sync-operation-v1';

export async function withSyncOperationLock<T>(operation:()=>Promise<T>,signal?:AbortSignal):Promise<T>{
 let locks:LockManager|undefined;
 try{locks=globalThis.navigator?.locks;}catch{/* Access can be denied. */}
 if(!locks || typeof locks.request!=='function')throw Error('Synchronisation indisponible : verrou exclusif non pris en charge.');
 if(signal?.aborted)throw Error('Session interrompue.');
 return locks.request(SYNC_LOCK_NAME,{mode:'exclusive',ifAvailable:true},async lock=>{
  if(!lock)throw Error('Une synchronisation est déjà en cours dans une autre fenêtre.');
  if(signal?.aborted)throw Error('Session interrompue.');
  return operation();
 });
}
