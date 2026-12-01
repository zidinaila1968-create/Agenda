/**
 * A cooperative, origin-scoped lock for one application session. This prevents two
 * participating tabs from editing simultaneously. Older versions and external
 * writers do not participate, so the storage conflict checks are still required.
 */
export type SessionLockResult =
  | {status:'acquired'; release:()=>void}
  | {status:'busy'}
  | {status:'unsupported'};
const LOCK_NAME='mes-conges-local-editor-v1';
type LockRequest = Pick<LockManager,'request'>;

export function acquireSessionLock(manager:LockRequest|undefined):Promise<SessionLockResult> {
  if(!manager || typeof manager.request!=='function')return Promise.resolve({status:'unsupported'});
  return new Promise(resolve=>{
    let settled=false;
    const finish=(result:SessionLockResult)=>{if(!settled){settled=true;resolve(result);}};
    try {
      const request=manager.request(LOCK_NAME,{mode:'exclusive',ifAvailable:true},lock=>{
        if(!lock){finish({status:'busy'});return;}
        let release!:()=>void;
        const held=new Promise<void>(done=>{release=done;});
        finish({status:'acquired',release});
        return held;
      });
      // Unsupported or blocked implementations must not masquerade as a held lock.
      Promise.resolve(request).catch(()=>finish({status:'unsupported'}));
    } catch {finish({status:'unsupported'});}
  });
}
