import { setOfficialIslamic } from './domain';

/**
 * Official dates of the Islamic holidays, published in this repository (docs/holidays.json on main)
 * so a correction reaches every phone without a new APK. Checked at most once a day; the last good
 * list is cached and applied at startup. Only date corrections near an estimate are accepted.
 */
export const HOLIDAYS_URL = 'https://raw.githubusercontent.com/zidinaila1968-create/Agenda/main/docs/holidays.json';
export const HOLIDAYS_KEY = 'mes-conges-holidays-v1';
const DAY = 86_400_000;

export type HolidayList = { updated: string; official: Record<string, string> };
export type HolidayCache = { checkedAt?: string; list?: HolidayList };
type StorageLike = Pick<Storage, 'getItem' | 'setItem'>;
type NativeWin = Window & {
  MesCongesAndroid?: { fetchHolidays?: (id: string) => void };
  __mesCongesNative?: { resolve(id: string, status: number, body: string, error: string | null): void };
};

const ISO = /^\d{4}-\d{2}-\d{2}$/;
export function parseHolidayList(body: string): HolidayList | null {
  try {
    if (body.length > 100_000) return null;
    const v = JSON.parse(body) as { format?: unknown; updated?: unknown; official?: unknown };
    if (v.format !== 1 || typeof v.updated !== 'string' || !ISO.test(v.updated) || !v.official || typeof v.official !== 'object' || Array.isArray(v.official)) return null;
    const official: Record<string, string> = {};
    for (const [k, d] of Object.entries(v.official as Record<string, unknown>)) {
      if (ISO.test(k) && typeof d === 'string' && ISO.test(d)) official[k] = d;
    }
    return { updated: v.updated, official };
  } catch {
    return null;
  }
}

export function readHolidayCache(storage: StorageLike): HolidayCache {
  try {
    const raw = storage.getItem(HOLIDAYS_KEY);
    if (!raw) return {};
    const v = JSON.parse(raw) as HolidayCache;
    const list = v.list ? parseHolidayList(JSON.stringify({ format: 1, ...v.list })) : null;
    return { checkedAt: typeof v.checkedAt === 'string' ? v.checkedAt : undefined, list: list ?? undefined };
  } catch {
    return {};
  }
}
function writeHolidayCache(storage: StorageLike, cache: HolidayCache) {
  try { storage.setItem(HOLIDAYS_KEY, JSON.stringify(cache)); } catch { /* Next start uses the bundled estimates. */ }
}
export const holidayCheckDue = (cache: HolidayCache, now: number) => !cache.checkedAt || !(now - Date.parse(cache.checkedAt) < DAY) || Date.parse(cache.checkedAt) > now + DAY;

/** Apply the cached list (call before the first render). */
export function applyCachedHolidays(storage: StorageLike): HolidayList | undefined {
  const cache = readHolidayCache(storage);
  setOfficialIslamic(cache.list?.official ?? {});
  return cache.list;
}

/** Download through the Android app (the WebView may not reach the network) or fetch() on the web. */
export function downloadHolidays(win: Window = window, timeoutMs = 30_000): Promise<string | null> {
  const w = win as NativeWin;
  const native = w.MesCongesAndroid?.fetchHolidays;
  if (typeof native === 'function') {
    return new Promise((resolve) => {
      const id = `h${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
      const previous = w.__mesCongesNative;
      const timer = setTimeout(() => finish(null), timeoutMs);
      function finish(body: string | null) { clearTimeout(timer); if (w.__mesCongesNative === hook) w.__mesCongesNative = previous; resolve(body); }
      const hook = { resolve: (rid: string, status: number, body: string, error: string | null) => {
        if (rid !== id) return previous?.resolve(rid, status, body, error);
        finish(!error && status === 200 ? body : null);
      } };
      w.__mesCongesNative = hook;
      try { native.call(w.MesCongesAndroid, id); } catch { finish(null); }
    });
  }
  if (typeof win.fetch !== 'function') return Promise.resolve(null);
  const ctrl = typeof AbortController === 'function' ? new AbortController() : undefined;
  const timer = setTimeout(() => ctrl?.abort(), timeoutMs);
  return win.fetch(HOLIDAYS_URL, { cache: 'no-store', signal: ctrl?.signal })
    .then((r) => (r.ok ? r.text() : null)).catch(() => null).finally(() => clearTimeout(timer));
}

/** Daily refresh. Resolves with the new list when it changed the dates, otherwise null. */
export async function refreshHolidays(storage: StorageLike, download: () => Promise<string | null>, now = Date.now(), force = false): Promise<HolidayList | null> {
  const cache = readHolidayCache(storage);
  if (!force && !holidayCheckDue(cache, now)) return null;
  const body = await download();
  const list = body === null ? null : parseHolidayList(body);
  if (!list) { if (body !== null) writeHolidayCache(storage, { ...cache, checkedAt: new Date(now).toISOString() }); return null; }
  writeHolidayCache(storage, { checkedAt: new Date(now).toISOString(), list });
  const changed = JSON.stringify(cache.list?.official ?? {}) !== JSON.stringify(list.official);
  if (changed) setOfficialIslamic(list.official);
  return changed ? list : null;
}
