import { emptyData, validateBackup, type Data } from './domain';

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
