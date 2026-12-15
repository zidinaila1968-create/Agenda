import { emptyData, uid, validateBackup, type Data } from './domain';

export const STORAGE_KEY = 'mes-conges-data-v1';
type StorageLike = Pick<Storage, 'getItem' | 'setItem'>;
export type StorageState =
  | { status: 'ready'; data: Data; raw: string | null }
  | { status: 'invalid'; raw: string; reason?: string }
  | { status: 'unavailable' };

/** Never turn unreadable existing data into an empty save which could overwrite it. */
export function readStoredData(getStorage: () => StorageLike): StorageState {
  try {
    const raw = getStorage().getItem(STORAGE_KEY);
    if (raw === null) return { status: 'ready', data: emptyData(), raw: null };
    try {
      const parsed: unknown = JSON.parse(raw);
      try { return { status: 'ready', data: validateBackup(parsed), raw }; }
      catch (error) { return { status: 'invalid', raw, reason: error instanceof Error ? error.message : 'Données incohérentes.' }; }
    } catch { return { status: 'invalid', raw }; }
  } catch { return { status: 'unavailable' }; }
}

/** Validate first; if the write fails, the existing storage value remains untouched. */
export function restoreBackup(raw: string, getStorage: () => StorageLike, expectedRaw?: string | null): Data {
  const value: unknown = JSON.parse(raw);
  const data = validateBackup(value);
  const store=getStorage();
  if(expectedRaw !== undefined && store.getItem(STORAGE_KEY)!==expectedRaw)throw new StorageConflict();
  store.setItem(STORAGE_KEY, JSON.stringify(data));
  return data;
}

/** Detect a stale tab before saving. This is not an atomic compare-and-swap across browser processes. */
export class StorageConflict extends Error {
  constructor(){super('Les données ont changé dans une autre fenêtre. Rien n’a été enregistré ici. Notez les champs non enregistrés ; exportez si nécessaire la copie déjà enregistrée, puis rechargez cette page.');}
}
export function saveIfUnchanged(next:Data, expectedRaw:string|null, getStorage:()=>StorageLike):string {
  const store=getStorage();
  if(store.getItem(STORAGE_KEY)!==expectedRaw)throw new StorageConflict();
  const raw=JSON.stringify(validateBackup(next));store.setItem(STORAGE_KEY,raw);return raw;
}

/** Local, same-device safety copies made before a destructive JSON restore. */
export const RESTORE_POINTS_KEY='mes-conges-restore-points-v1';
export const MAX_RESTORE_POINTS=5;
export type RestorePoint={id:string;createdAt:string;raw:string};
type RestorePointList={version:1;points:RestorePoint[]};

function parseRestorePoints(raw:string|null):RestorePointList {
  if(raw===null)return {version:1,points:[]};
  let value:unknown;try{value=JSON.parse(raw);}catch{throw Error('Les copies locales de sécurité sont illisibles. Exportez leur contenu avant de continuer.');}
  const list=value as Partial<RestorePointList>|null;
  if(!list||list.version!==1||!Array.isArray(list.points)||list.points.length>MAX_RESTORE_POINTS||
    list.points.some(p=>!p||typeof p.id!=='string'||!p.id||typeof p.createdAt!=='string'||!Number.isFinite(Date.parse(p.createdAt))||typeof p.raw!=='string')||
    new Set(list.points.map(p=>p.id)).size!==list.points.length)
    throw Error('Les copies locales de sécurité sont illisibles. Exportez leur contenu avant de continuer.');
  return {version:1,points:list.points.map(p=>({id:p.id,createdAt:p.createdAt,raw:p.raw}))};
}
export function readRestorePoints(getStorage:()=>StorageLike):RestorePoint[]{return parseRestorePoints(getStorage().getItem(RESTORE_POINTS_KEY)).points;}

/**
 * Write-ahead safety copy before replacing localStorage, including invalid raw
 * data. Keeps the MAX_RESTORE_POINTS most recent copies (the oldest is dropped).
 * If quota or corruption prevents a safety copy, the restore fails before replacing the data.
 * localStorage cannot provide an atomic CAS with older/non-cooperating writers.
 */
export function restoreWithSafetyCopy(raw:string,getStorage:()=>StorageLike,expectedRaw:string|null):{data:Data;raw:string} {
  const data=validateBackup(JSON.parse(raw)),next=JSON.stringify(data),store=getStorage();
  if(store.getItem(STORAGE_KEY)!==expectedRaw)throw new StorageConflict();
  if(expectedRaw!==null && expectedRaw!==next){
    const oldPoints=store.getItem(RESTORE_POINTS_KEY),list=parseRestorePoints(oldPoints);
    // Keep the most recent copies: the oldest one makes room for the new safety copy.
    const kept=list.points.slice(Math.max(0,list.points.length-MAX_RESTORE_POINTS+1));
    const point={id:uid(),createdAt:new Date().toISOString(),raw:expectedRaw};
    if(kept.some(existing=>existing.id===point.id))throw Error('Impossible de créer un identifiant unique pour la copie locale.');
    const journal=JSON.stringify({version:1,points:[...kept,point]});
    if(store.getItem(RESTORE_POINTS_KEY)!==oldPoints)throw new StorageConflict();
    store.setItem(RESTORE_POINTS_KEY,journal);
    if(store.getItem(RESTORE_POINTS_KEY)!==journal)throw Error('Impossible de confirmer la copie locale de sécurité.');
  }
  // A changed source or interrupted backup must never be followed by an overwrite.
  if(store.getItem(STORAGE_KEY)!==expectedRaw)throw new StorageConflict();
  store.setItem(STORAGE_KEY,next);
  return {data,raw:next};
}

/** Explicit deletion only; callers should offer an independent export first. */
export function removeRestorePoint(id:string,getStorage:()=>StorageLike):void {
  const store=getStorage(),raw=store.getItem(RESTORE_POINTS_KEY),list=parseRestorePoints(raw);
  if(!list.points.some(point=>point.id===id))throw Error('Copie locale introuvable.');
  if(store.getItem(RESTORE_POINTS_KEY)!==raw)throw new StorageConflict();
  store.setItem(RESTORE_POINTS_KEY,JSON.stringify({version:1,points:list.points.filter(point=>point.id!==id)}));
}
