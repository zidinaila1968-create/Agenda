/**
 * "New version available" check for the Android app. Java fetches the latest GitHub Release
 * (fixed URL, no token) and can open the releases page in the browser. Only stable releases
 * (published from the main branch) are reported; the installed build is versionCode - 1000.
 */
export const RELEASES_PAGE = 'https://github.com/zidinaila1968-create/Agenda/releases/';
export const UPDATE_STATE_KEY = 'mes-conges-update-v1';
const CHECK_EVERY_MS = 24 * 3600_000;

export type ReleaseInfo = { tag: string; build: number; name: string; url: string };
export type UpdateState = { checkedAt?: string; latest?: ReleaseInfo; dismissed?: string };
export type UpdateBridge = { appVersion(): string; checkUpdate(requestId: string): void; openRelease(url: string): void };
type Win = Window & { MesCongesAndroid?: Partial<UpdateBridge>; __mesCongesNative?: { resolve(id: string, status: number, body: string, error: string | null): void } };
type StorageLike = Pick<Storage, 'getItem' | 'setItem'>;

export function parseRelease(body: string): ReleaseInfo | null {
  try {
    const v = JSON.parse(body) as { tag_name?: unknown; name?: unknown; html_url?: unknown; draft?: unknown; prerelease?: unknown };
    if (typeof v.tag_name !== 'string' || typeof v.html_url !== 'string' || v.draft || v.prerelease) return null;
    const m = /-build(\d+)$/.exec(v.tag_name);
    if (!m || !v.html_url.startsWith(RELEASES_PAGE)) return null;
    return { tag: v.tag_name, build: Number(m[1]), name: typeof v.name === 'string' ? v.name : v.tag_name, url: v.html_url };
  } catch {
    return null;
  }
}

export function readUpdateState(storage: StorageLike): UpdateState {
  try {
    const v = JSON.parse(storage.getItem(UPDATE_STATE_KEY) ?? '{}') as UpdateState;
    return v && typeof v === 'object' ? v : {};
  } catch {
    return {};
  }
}
export function writeUpdateState(storage: StorageLike, state: UpdateState) {
  try { storage.setItem(UPDATE_STATE_KEY, JSON.stringify(state)); } catch { /* Not essential. */ }
}
export const checkDue = (state: UpdateState, now: number) => !state.checkedAt || !(now - Date.parse(state.checkedAt) < CHECK_EVERY_MS);
/** A newer release which the user has not dismissed. */
export function pendingUpdate(state: UpdateState, installedBuild: number): ReleaseInfo | null {
  const l = state.latest;
  return l && installedBuild > 0 && l.build > installedBuild && state.dismissed !== l.tag ? l : null;
}

export class NativeUpdates {
  private waiters = new Map<string, (r: { status: number; body: string } | null) => void>();
  private counter = 0;
  constructor(private readonly bridge: UpdateBridge, win: Win) {
    const previous = win.__mesCongesNative;
    win.__mesCongesNative = {
      resolve: (id, status, body, error) => {
        const done = this.waiters.get(id);
        if (!done) return previous?.resolve(id, status, body, error);
        this.waiters.delete(id);
        done(error ? null : { status, body });
      },
    };
  }
  /** Installed build number (versionCode - 1000) and version name, or null. */
  installed(): { build: number; name: string } | null {
    try {
      const [code, name] = this.bridge.appVersion().split('|');
      const n = Number(code);
      return Number.isFinite(n) && n > 0 ? { build: n > 1000 ? n - 1000 : 0, name: name ?? '' } : null;
    } catch {
      return null;
    }
  }
  latest(timeoutMs = 30_000): Promise<ReleaseInfo | null> {
    const id = `u${Date.now().toString(36)}-${++this.counter}`;
    return new Promise((resolve) => {
      const timer = setTimeout(() => { this.waiters.delete(id); resolve(null); }, timeoutMs);
      this.waiters.set(id, (r) => { clearTimeout(timer); resolve(r && r.status === 200 ? parseRelease(r.body) : null); });
      try { this.bridge.checkUpdate(id); } catch { clearTimeout(timer); this.waiters.delete(id); resolve(null); }
    });
  }
  open(url: string) {
    if (!url.startsWith(RELEASES_PAGE)) return;
    try { this.bridge.openRelease(url); } catch { /* Browser unavailable. */ }
  }
}

let shared: NativeUpdates | null | undefined;
export function nativeUpdates(win?: Window): NativeUpdates | null {
  const global = win === undefined;
  const target = (win ?? (typeof window !== 'undefined' ? window : undefined)) as Win | undefined;
  if (global && shared !== undefined) return shared;
  const bridge = target?.MesCongesAndroid;
  const ok = !!bridge && ['appVersion', 'checkUpdate', 'openRelease'].every((k) => typeof (bridge as Record<string, unknown>)[k] === 'function');
  const result = ok && target ? new NativeUpdates(bridge as UpdateBridge, target) : null;
  if (global) shared = result;
  return result;
}
