import { emptyData, isData, validateBackup, type Data } from './domain';

export const STORAGE_KEY = 'mes-conges-data-v1';
type StorageLike = Pick<Storage, 'getItem' | 'setItem'>;
export type StorageState =
  | { status: 'ready'; data: Data }
  | { status: 'invalid'; raw: string }
  | { status: 'unavailable' };

/** Never turn unreadable existing data into an empty save which could overwrite it. */
export function readStoredData(getStorage: () => StorageLike): StorageState {
  try {
    const raw = getStorage().getItem(STORAGE_KEY);
    if (raw === null) return { status: 'ready', data: emptyData() };
    try {
      const parsed: unknown = JSON.parse(raw);
      return isData(parsed) ? { status: 'ready', data: parsed } : { status: 'invalid', raw };
    } catch { return { status: 'invalid', raw }; }
  } catch { return { status: 'unavailable' }; }
}

/** Validate first; if the write fails, the existing storage value remains untouched. */
export function restoreBackup(raw: string, getStorage: () => StorageLike): Data {
  const value: unknown = JSON.parse(raw);
  const data = validateBackup(value);
  getStorage().setItem(STORAGE_KEY, JSON.stringify(data));
  return data;
}
