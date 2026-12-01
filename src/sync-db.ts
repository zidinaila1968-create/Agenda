import { validateBackup, type Data } from './domain';
import type { LocalSyncStore } from './sync-runner';

export type Profile = {key:'profile';data:Data;baseId:string|null;accountId:string|null;revision:string;legacyRaw?:string|null};
const PROFILE='profile';
const revision=()=>crypto.randomUUID();
function checkRecord(value:unknown):Profile {
  if(!value||typeof value!=='object')throw Error('Données locales de synchronisation illisibles.');
  const v=value as Partial<Profile>;
  if(v.key!==PROFILE || typeof v.revision!=='string' || !v.revision ||
    !(v.baseId===null||typeof v.baseId==='string') || !(v.accountId===null||typeof v.accountId==='string') || !(v.legacyRaw===undefined||v.legacyRaw===null||typeof v.legacyRaw==='string'))throw Error('Données locales de synchronisation illisibles.');
  return {key:PROFILE,data:validateBackup(v.data),baseId:v.baseId,accountId:v.accountId,revision:v.revision,...(v.legacyRaw===undefined?{}:{legacyRaw:v.legacyRaw})};
}
function accountValid(account:string){return typeof account==='string' && account.length>0 && account.length<=256;}

/** Future app adapter: every writer must use these transactions; localStorage writers cannot be mixed with it. */
export class SyncDatabase {
  constructor(private db:IDBDatabase) {}
  static open(name='mes-conges-sync-v1',factory:IDBFactory=indexedDB):Promise<SyncDatabase>{
    return new Promise((resolve,reject)=>{
      const req=factory.open(name,1);
      req.onupgradeneeded=()=>{if(!req.result.objectStoreNames.contains('profile'))req.result.createObjectStore('profile',{keyPath:'key'});};
      req.onsuccess=()=>resolve(new SyncDatabase(req.result));
      req.onerror=()=>reject(req.error??Error('Stockage indisponible.'));
      req.onblocked=()=>reject(Error('Fermez les autres onglets avant de continuer.'));
    });
  }
  close(){this.db.close();}
  private transaction<T>(mode:IDBTransactionMode, action:(store:IDBObjectStore, done:(value:T)=>void, fail:(error:unknown)=>void)=>void):Promise<T>{
    return new Promise((resolve,reject)=>{
      const tx=this.db.transaction('profile',mode);let result:T;let hasResult=false;let failure:unknown;
      tx.oncomplete=()=>hasResult?resolve(result):reject(Error('Transaction incomplète.'));
      tx.onabort=()=>reject(failure??tx.error??Error('Transaction interrompue.'));
      tx.onerror=()=>{failure??=tx.error;};
      const fail=(error:unknown)=>{failure=error;tx.abort();};
      try{action(tx.objectStore('profile'),value=>{result=value;hasResult=true;},fail);}catch(e){fail(e);}
    });
  }
  /** Copies validated legacy data only if no profile exists; never erases the source. */
  initialize(data:Data):Promise<Profile>{
    const safe=validateBackup(data);
    return this.transaction('readwrite',(store,done,fail)=>{
      const get=store.get(PROFILE);get.onsuccess=()=>{try{
        if(get.result!==undefined){done(checkRecord(get.result));return;}
        const p:Profile={key:PROFILE,data:safe,baseId:null,accountId:null,revision:revision()};store.add(p);done(p);
      }catch(e){fail(e);}};
    });
  }
  /** Stages a legacy copy and its exact baseline atomically, without touching localStorage. */
  initializeFromLegacy(data:Data,legacyRaw:string|null):Promise<Profile>{
    const safe=validateBackup(data);
    return this.transaction('readwrite',(store,done,fail)=>{
      const get=store.get(PROFILE);get.onsuccess=()=>{try{
        if(get.result!==undefined){done(checkRecord(get.result));return;}
        const p:Profile={key:PROFILE,data:safe,baseId:null,accountId:null,revision:revision(),legacyRaw};store.add(p);done(p);
      }catch(e){fail(e);}};
    });
  }
  /** One-way account association: switching accounts requires a separate, explicit migration. */
  bind(accountId:string):Promise<void>{
    if(!accountValid(accountId))return Promise.reject(Error('Compte Google invalide.'));
    return this.transaction('readwrite',(store,done,fail)=>{
      const get=store.get(PROFILE);get.onsuccess=()=>{try{
        const p=checkRecord(get.result);if(p.accountId&&p.accountId!==accountId)throw Error('Ce stockage est associé à un autre compte Google.');
        if(p.accountId===null){p.accountId=accountId;p.revision=revision();store.put(p);}done(undefined);
      }catch(e){fail(e);}};
    });
  }
  async read():Promise<Profile>{
    return this.transaction('readonly',(store,done,fail)=>{const get=store.get(PROFILE);get.onsuccess=()=>{try{done(checkRecord(get.result));}catch(e){fail(e);}};});
  }
  /** Local edits participate in the same compare-and-set transaction as sync. */
  async saveData(expectedRevision:string,data:Data):Promise<boolean>{return this.commit(expectedRevision,data,undefined,undefined);}
  forAccount(accountId:string):LocalSyncStore {
    if(!accountValid(accountId))throw Error('Compte Google invalide.');
    return {
      read:async()=>{const p=await this.read();if(p.accountId!==accountId)throw Error('Ce stockage est associé à un autre compte Google.');return {data:p.data,baseId:p.baseId,revision:p.revision};},
      commit:(expected,data,base)=>this.commit(expected,data,base,accountId),
    };
  }
  private commit(expected:string,data:Data,base:string|undefined,accountId:string|undefined):Promise<boolean>{
    const safe=validateBackup(data);
    return this.transaction('readwrite',(store,done,fail)=>{
      const get=store.get(PROFILE);get.onsuccess=()=>{try{
        const p=checkRecord(get.result);
        if(accountId!==undefined && p.accountId!==accountId)throw Error('Ce stockage est associé à un autre compte Google.');
        if(p.revision!==expected){done(false);return;}
        p.data=safe;if(base!==undefined)p.baseId=base;p.revision=revision();store.put(p);done(true);
      }catch(e){fail(e);}};
    });
  }
}
