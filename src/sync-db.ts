import { validateBackup, type Data } from './domain';
import type { LocalSyncStore } from './sync-runner';
import { parseSnapshot, sameData, type Snapshot } from './sync';

export type PendingUpload = {snapshot:Snapshot;revision:string;baseId:string|null;fileId?:string};
export type PendingLocalResolution = {snapshot:Snapshot;fileId:string;revision:string;baseId:string|null;reviewed:Snapshot[]};
export type PendingRemoteResolution = {revision:string;baseId:string|null;reviewed:Snapshot[];selection:string;localData:Data;resolution:{snapshot:Snapshot;fileId:string};safety?:{snapshot:Snapshot;fileId:string}};
export type Profile = {key:'profile';data:Data;baseId:string|null;accountId:string|null;revision:string;legacyRaw?:string|null;pendingUpload?:PendingUpload;pendingLocalResolution?:PendingLocalResolution;pendingRemoteResolution?:PendingRemoteResolution};
function validFileId(id:unknown):id is string {return typeof id==='string' && !!id && id.length<=1024 && !/[\u0000-\u0020\u007f]/.test(id);}
function sameIds(a:string[],b:string[]){const x=[...a].sort(),y=[...b].sort();return x.length===y.length&&x.every((v,i)=>v===y[i]);}
function parsePendingResolution(value:unknown):PendingLocalResolution {
  if(!value||typeof value!=='object')throw Error('Résolution en attente illisible.');
  const p=value as PendingLocalResolution;
  if(!validFileId(p.fileId)||typeof p.revision!=='string'||!p.revision||!(p.baseId===null||typeof p.baseId==='string')||!Array.isArray(p.reviewed)||p.reviewed.length===0||p.reviewed.length>500)throw Error('Résolution en attente illisible.');
  const snapshot=parseSnapshot(p.snapshot),reviewed=p.reviewed.map(parseSnapshot),ids=reviewed.map(h=>h.id);
  if(new Set(ids).size!==ids.length||ids.includes(snapshot.id)||!sameIds(snapshot.parents,ids))throw Error('Résolution en attente incohérente.');
  return {snapshot,fileId:p.fileId,revision:p.revision,baseId:p.baseId,reviewed};
}
function sameSnapshot(a:Snapshot,b:Snapshot){return a.id===b.id&&a.createdAt===b.createdAt&&a.parents.length===b.parents.length&&a.parents.every((id,i)=>id===b.parents[i])&&sameData(a.data,b.data);}
function sameResolution(a:PendingLocalResolution,b:PendingLocalResolution){
 return a.fileId===b.fileId&&a.revision===b.revision&&a.baseId===b.baseId&&sameSnapshot(a.snapshot,b.snapshot)&&a.reviewed.length===b.reviewed.length&&a.reviewed.every((x,i)=>sameSnapshot(x,b.reviewed[i]));
}
function parseRemoteResolution(value:unknown):PendingRemoteResolution {
 if(!value||typeof value!=='object')throw Error('Résolution distante illisible.');
 const p=value as PendingRemoteResolution;
 if(typeof p.revision!=='string'||!p.revision||!(p.baseId===null||typeof p.baseId==='string')||!Array.isArray(p.reviewed)||!p.reviewed.length||p.reviewed.length>500||typeof p.selection!=='string'||!p.resolution||!validFileId(p.resolution.fileId))throw Error('Résolution distante illisible.');
 const reviewed=p.reviewed.map(parseSnapshot),heads=reviewed.map(h=>h.id),localData=validateBackup(p.localData),resolution={snapshot:parseSnapshot(p.resolution.snapshot),fileId:p.resolution.fileId};
 const selected=reviewed.find(h=>h.id===p.selection);
 if(!selected||new Set(heads).size!==heads.length||!sameData(selected.data,resolution.snapshot.data)||heads.includes(resolution.snapshot.id))throw Error('Résolution distante incohérente.');
 let safety:PendingRemoteResolution['safety'];
 if(p.safety!==undefined){
  if(!p.safety||!validFileId(p.safety.fileId)||p.safety.fileId===resolution.fileId)throw Error('Copie de sécurité invalide.');
  safety={snapshot:parseSnapshot(p.safety.snapshot),fileId:p.safety.fileId};
  if(!sameData(safety.snapshot.data,localData)||heads.includes(safety.snapshot.id)||safety.snapshot.id===resolution.snapshot.id||
   !(sameIds(safety.snapshot.parents,[])||(p.baseId!==null&&sameIds(safety.snapshot.parents,[p.baseId]))))throw Error('Copie de sécurité incohérente.');
 }
 if(!sameData(localData,selected.data)&&!safety)throw Error('Copie de sécurité manquante.');
 const remaining=safety?[...heads.filter(id=>!safety!.snapshot.parents.includes(id)),safety.snapshot.id]:heads;
 if(!sameIds(resolution.snapshot.parents,remaining))throw Error('Résolution distante incohérente.');
 return {revision:p.revision,baseId:p.baseId,reviewed,selection:p.selection,localData,resolution,...(safety?{safety}:{})};
}
function sameRemoteResolution(a:PendingRemoteResolution,b:PendingRemoteResolution){
 return a.revision===b.revision&&a.baseId===b.baseId&&a.selection===b.selection&&sameData(a.localData,b.localData)&&a.resolution.fileId===b.resolution.fileId&&sameSnapshot(a.resolution.snapshot,b.resolution.snapshot)&&a.reviewed.length===b.reviewed.length&&a.reviewed.every((head,i)=>sameSnapshot(head,b.reviewed[i]))&&
 ((!a.safety&&!b.safety)||!!(a.safety&&b.safety&&a.safety.fileId===b.safety.fileId&&sameSnapshot(a.safety.snapshot,b.safety.snapshot)));
}
const PROFILE='profile';
const revision=()=>crypto.randomUUID();
function checkRecord(value:unknown):Profile {
  if(!value||typeof value!=='object')throw Error('Données locales de synchronisation illisibles.');
  const v=value as Partial<Profile>;
  if(v.key!==PROFILE || typeof v.revision!=='string' || !v.revision ||
    !(v.baseId===null||typeof v.baseId==='string') || !(v.accountId===null||typeof v.accountId==='string') || !(v.legacyRaw===undefined||v.legacyRaw===null||typeof v.legacyRaw==='string'))throw Error('Données locales de synchronisation illisibles.');
  let pendingUpload:PendingUpload|undefined;
  if(v.pendingUpload!==undefined){
    const p=v.pendingUpload;
    if(!p||typeof p!=='object'||typeof p.revision!=='string'||!p.revision||!(p.baseId===null||typeof p.baseId==='string')||!v.accountId)throw Error('Envoi en attente illisible.');
    if(p.fileId!==undefined && (typeof p.fileId!=='string'||!p.fileId||p.fileId.length>1024||/[\u0000-\u0020\u007f]/.test(p.fileId)))throw Error('Envoi en attente illisible.');
    const snapshot=parseSnapshot(p.snapshot);
    if(snapshot.parents.length!==(p.baseId===null?0:1)||(p.baseId!==null&&snapshot.parents[0]!==p.baseId))throw Error('Envoi en attente incohérent.');
    pendingUpload={snapshot,revision:p.revision,baseId:p.baseId,...(p.fileId===undefined?{}:{fileId:p.fileId})};
  }
  const pendingLocalResolution=v.pendingLocalResolution===undefined?undefined:parsePendingResolution(v.pendingLocalResolution);
  const pendingRemoteResolution=v.pendingRemoteResolution===undefined?undefined:parseRemoteResolution(v.pendingRemoteResolution);
  if((pendingLocalResolution||pendingRemoteResolution)&&(!v.accountId||Number(!!pendingUpload)+Number(!!pendingLocalResolution)+Number(!!pendingRemoteResolution)>1))throw Error('Résolution en attente incohérente.');
  return {key:PROFILE,data:validateBackup(v.data),baseId:v.baseId,accountId:v.accountId,revision:v.revision,...(v.legacyRaw===undefined?{}:{legacyRaw:v.legacyRaw}),...(pendingUpload?{pendingUpload}:{}),...(pendingLocalResolution?{pendingLocalResolution}:{}),...(pendingRemoteResolution?{pendingRemoteResolution}:{})};
}
function accountValid(account:string){return typeof account==='string' && account.length>0 && account.length<=256;}

/** Future app adapter: every writer must use these transactions; localStorage writers cannot be mixed with it. */
export class SyncDatabase {
  constructor(private db:IDBDatabase) {}
  static open(name='mes-conges-sync-v1',factory:IDBFactory=indexedDB):Promise<SyncDatabase>{
    return new Promise((resolve,reject)=>{
      const req=factory.open(name,1);let abandoned=false;
      req.onupgradeneeded=()=>{
        // A blocked request cannot be cancelled, but a later upgrade can be aborted.
        if(abandoned){req.transaction?.abort();return;}
        if(!req.result.objectStoreNames.contains('profile'))req.result.createObjectStore('profile',{keyPath:'key'});
      };
      req.onsuccess=()=>{if(abandoned){req.result.close();return;}resolve(new SyncDatabase(req.result));};
      req.onerror=()=>reject(req.error??Error('Stockage indisponible.'));
      req.onblocked=()=>{abandoned=true;reject(Error('Fermez les autres onglets avant de continuer.'));};
    });
  }
  close(){this.db.close();}
  private transaction<T>(mode:IDBTransactionMode, action:(store:IDBObjectStore, done:(value:T)=>void, fail:(error:unknown)=>void)=>void, signal?:AbortSignal):Promise<T>{
    return new Promise((resolve,reject)=>{
      const cancelled=()=>Error('Session interrompue : aucune transaction locale en cours n’a été validée.');
      if(signal?.aborted){reject(cancelled());return;}
      let tx:IDBTransaction;
      try{tx=this.db.transaction('profile',mode);}catch(error){reject(error);return;}
      let result:T;let hasResult=false;let failure:unknown;
      const cleanup=()=>signal?.removeEventListener('abort',abort);
      const abort=()=>{failure=cancelled();try{tx.abort();}catch{/* The transaction may already have completed. */}};
      tx.oncomplete=()=>{cleanup();hasResult?resolve(result):reject(Error('Transaction incomplète.'));};
      tx.onabort=()=>{cleanup();reject(failure??tx.error??Error('Transaction interrompue.'));};
      tx.onerror=()=>{failure??=tx.error;};
      signal?.addEventListener('abort',abort,{once:true});
      if(signal?.aborted){abort();return;}
      const fail=(error:unknown)=>{failure=error;try{tx.abort();}catch{/* Already aborting. */}};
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
  bind(accountId:string,signal?:AbortSignal):Promise<void>{
    if(!accountValid(accountId))return Promise.reject(Error('Compte Google invalide.'));
    return this.transaction('readwrite',(store,done,fail)=>{
      const get=store.get(PROFILE);get.onsuccess=()=>{try{
        const p=checkRecord(get.result);if(p.accountId&&p.accountId!==accountId)throw Error('Ce stockage est associé à un autre compte Google.');
        if(p.accountId===null){p.accountId=accountId;p.revision=revision();store.put(p);}done(undefined);
      }catch(e){fail(e);}};
    },signal);
  }
  async read(signal?:AbortSignal):Promise<Profile>{
    return this.transaction('readonly',(store,done,fail)=>{const get=store.get(PROFILE);get.onsuccess=()=>{try{done(checkRecord(get.result));}catch(e){fail(e);}};},signal);
  }
  /** User-initiated abandonment of an interrupted operation. Compare-and-set on the
   *  expected revision: if another edit or sync changed the profile, nothing is cleared.
   *  Never deletes local data; only drops the durable pending intent. */
  discardPending(accountId:string,expectedRevision:string,signal?:AbortSignal):Promise<boolean>{
    if(!accountValid(accountId))return Promise.reject(Error('Compte Google invalide.'));
    return this.transaction('readwrite',(store,done,fail)=>{
      const get=store.get(PROFILE);get.onsuccess=()=>{try{
        const p=checkRecord(get.result);
        if(p.accountId!==accountId)throw Error('Ce stockage est associé à un autre compte Google.');
        if(!p.pendingUpload&&!p.pendingLocalResolution&&!p.pendingRemoteResolution){done(false);return;}
        if(p.revision!==expectedRevision){done(false);return;}
        delete p.pendingUpload;delete p.pendingLocalResolution;delete p.pendingRemoteResolution;
        p.revision=revision();store.put(p);done(true);
      }catch(e){fail(e);}};
    },signal);
  }
  /** Local edits participate in the same compare-and-set transaction as sync. */
  async saveData(expectedRevision:string,data:Data):Promise<boolean>{return this.commit(expectedRevision,data,undefined,undefined);}
  forAccount(accountId:string,signal?:AbortSignal):LocalSyncStore {
    if(!accountValid(accountId))throw Error('Compte Google invalide.');
    return {
      read:async()=>{const p=await this.read(signal);if(signal?.aborted)throw Error('Session interrompue.');if(p.accountId!==accountId)throw Error('Ce stockage est associé à un autre compte Google.');if(p.pendingUpload||p.pendingLocalResolution||p.pendingRemoteResolution)throw Error('Envoi en attente : confirmation nécessaire avant une nouvelle synchronisation.');return {data:p.data,baseId:p.baseId,revision:p.revision};},
      commit:(expected,data,base)=>this.commit(expected,data,base,accountId,signal),
    };
  }
  /** Persist the exact intent before network I/O. Edits remain possible and retain it. */
  beginUpload(accountId:string,expectedRevision:string,value:Snapshot,signal?:AbortSignal,fileId?:string):Promise<'started'|'changed'|'pending'> {
    if(!accountValid(accountId))return Promise.reject(Error('Compte Google invalide.'));
    const snapshot=parseSnapshot(value);
    if(fileId!==undefined && (typeof fileId!=='string'||!fileId||fileId.length>1024||/[\u0000-\u0020\u007f]/.test(fileId)))return Promise.reject(Error('Identifiant Drive invalide.'));
    return this.transaction('readwrite',(store,done,fail)=>{
      const get=store.get(PROFILE);get.onsuccess=()=>{try{
        const p=checkRecord(get.result);
        if(p.accountId!==accountId)throw Error('Ce stockage est associé à un autre compte Google.');
        if(p.pendingUpload||p.pendingLocalResolution||p.pendingRemoteResolution){done('pending');return;}
        if(p.revision!==expectedRevision){done('changed');return;}
        if(!sameData(p.data,snapshot.data)||snapshot.parents.length!==(p.baseId===null?0:1)||
          (p.baseId!==null&&snapshot.parents[0]!==p.baseId))throw Error('Envoi en attente incohérent.');
        p.pendingUpload={snapshot,revision:p.revision,baseId:p.baseId,...(fileId===undefined?{}:{fileId})};store.put(p);done('started');
      }catch(e){fail(e);}};
    },signal);
  }
  /** Caller must first verify the exact immutable snapshot in the same account's remote history. Never replaces local data. */
  confirmUpload(accountId:string,expected:PendingUpload,signal?:AbortSignal):Promise<'confirmed'|'local-edits'|'stale'>{
    if(!accountValid(accountId))return Promise.reject(Error('Compte Google invalide.'));
    const snapshot=parseSnapshot(expected.snapshot);
    return this.transaction('readwrite',(store,done,fail)=>{
      const get=store.get(PROFILE);get.onsuccess=()=>{try{
        const p=checkRecord(get.result),pending=p.pendingUpload;
        if(p.accountId!==accountId)throw Error('Ce stockage est associé à un autre compte Google.');
        if(!pending || pending.revision!==expected.revision || pending.baseId!==expected.baseId || pending.fileId!==expected.fileId ||
          pending.snapshot.id!==snapshot.id || pending.snapshot.createdAt!==snapshot.createdAt ||
          pending.snapshot.parents.length!==snapshot.parents.length || pending.snapshot.parents.some((id,i)=>id!==snapshot.parents[i]) ||
          !sameData(pending.snapshot.data,snapshot.data) || p.baseId!==pending.baseId){done('stale');return;}
        // A verified snapshot can become the base without replacing newer local edits.
        // A subsequent sync will upload those edits as a child of this snapshot.
        const changed=p.revision!==pending.revision || !sameData(p.data,pending.snapshot.data);
        p.baseId=snapshot.id;p.revision=revision();delete p.pendingUpload;store.put(p);done(changed?'local-edits':'confirmed');
      }catch(e){fail(e);}};
    },signal);
  }
  /** Persist a local-choice resolution before its first network request. */
  beginLocalResolution(accountId:string,value:PendingLocalResolution,signal?:AbortSignal):Promise<'started'|'changed'|'pending'>{
    if(!accountValid(accountId))return Promise.reject(Error('Compte Google invalide.'));
    const pending=parsePendingResolution(structuredClone(value));
    return this.transaction('readwrite',(store,done,fail)=>{
      const get=store.get(PROFILE);get.onsuccess=()=>{try{
        const p=checkRecord(get.result);
        if(p.accountId!==accountId)throw Error('Ce stockage est associé à un autre compte Google.');
        if(p.pendingUpload||p.pendingLocalResolution||p.pendingRemoteResolution){done('pending');return;}
        if(p.revision!==pending.revision||p.baseId!==pending.baseId){done('changed');return;}
        if(!sameData(p.data,pending.snapshot.data))throw Error('Résolution en attente incohérente.');
        p.pendingLocalResolution=pending;store.put(p);done('started');
      }catch(e){fail(e);}};
    },signal);
  }
  /** Only after remote verification; preserve all newer local edits unchanged. */
  confirmLocalResolution(accountId:string,value:PendingLocalResolution,signal?:AbortSignal):Promise<'confirmed'|'local-edits'|'stale'>{
    if(!accountValid(accountId))return Promise.reject(Error('Compte Google invalide.'));
    const expected=parsePendingResolution(structuredClone(value));
    return this.transaction('readwrite',(store,done,fail)=>{
      const get=store.get(PROFILE);get.onsuccess=()=>{try{
        const p=checkRecord(get.result),pending=p.pendingLocalResolution;
        if(p.accountId!==accountId)throw Error('Ce stockage est associé à un autre compte Google.');
        if(!pending||!sameResolution(pending,expected)||p.baseId!==pending.baseId){done('stale');return;}
        const changed=p.revision!==pending.revision||!sameData(p.data,pending.snapshot.data);
        p.baseId=pending.snapshot.id;p.revision=revision();delete p.pendingLocalResolution;store.put(p);done(changed?'local-edits':'confirmed');
      }catch(e){fail(e);}};
    },signal);
  }
  /** Records the user's remote choice and safety copy together, before network I/O. */
  beginRemoteResolution(accountId:string,value:PendingRemoteResolution,signal?:AbortSignal):Promise<'started'|'changed'|'pending'>{
    if(!accountValid(accountId))return Promise.reject(Error('Compte Google invalide.'));
    const pending=parseRemoteResolution(structuredClone(value));
    return this.transaction('readwrite',(store,done,fail)=>{
      const get=store.get(PROFILE);get.onsuccess=()=>{try{
        const p=checkRecord(get.result);
        if(p.accountId!==accountId)throw Error('Ce stockage est associé à un autre compte Google.');
        if(p.pendingUpload||p.pendingLocalResolution||p.pendingRemoteResolution){done('pending');return;}
        if(p.revision!==pending.revision||p.baseId!==pending.baseId){done('changed');return;}
        if(!sameData(p.data,pending.localData))throw Error('Résolution distante incohérente.');
        p.pendingRemoteResolution=pending;store.put(p);done('started');
      }catch(e){fail(e);}};
    },signal);
  }
  /** Caller must verify both files and history; never replace local edits or on conflict. */
  confirmRemoteResolution(accountId:string,value:PendingRemoteResolution,applyChoice:boolean,signal?:AbortSignal):Promise<'confirmed'|'local-edits'|'stale'>{
    if(!accountValid(accountId))return Promise.reject(Error('Compte Google invalide.'));
    const expected=parseRemoteResolution(structuredClone(value));
    return this.transaction('readwrite',(store,done,fail)=>{
      const get=store.get(PROFILE);get.onsuccess=()=>{try{
        const p=checkRecord(get.result),pending=p.pendingRemoteResolution;
        if(p.accountId!==accountId)throw Error('Ce stockage est associé à un autre compte Google.');
        if(!pending||!sameRemoteResolution(pending,expected)||p.baseId!==pending.baseId){done('stale');return;}
        const changed=p.revision!==pending.revision||!sameData(p.data,pending.localData);
        if(applyChoice&&!changed)p.data=pending.resolution.snapshot.data;
        p.baseId=pending.resolution.snapshot.id;p.revision=revision();delete p.pendingRemoteResolution;store.put(p);done(changed||!applyChoice?'local-edits':'confirmed');
      }catch(e){fail(e);}};
    },signal);
  }
  private commit(expected:string,data:Data,base:string|undefined,accountId:string|undefined,signal?:AbortSignal):Promise<boolean>{
    const safe=validateBackup(data);
    return this.transaction('readwrite',(store,done,fail)=>{
      const get=store.get(PROFILE);get.onsuccess=()=>{try{
        const p=checkRecord(get.result);
        if(accountId!==undefined && p.accountId!==accountId)throw Error('Ce stockage est associé à un autre compte Google.');
        if(accountId!==undefined && (p.pendingUpload||p.pendingLocalResolution||p.pendingRemoteResolution))throw Error('Envoi en attente : confirmation nécessaire avant une nouvelle synchronisation.');
        if(p.revision!==expected){done(false);return;}
        p.data=safe;if(base!==undefined)p.baseId=base;p.revision=revision();store.put(p);done(true);
      }catch(e){fail(e);}};
    },signal);
  }
}
