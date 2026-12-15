import { validateBackup } from './domain';
import { BackupError, planRetention, retryable, type BackupErrorCode, type DriveBackupStore } from './drive-backup';

export const BACKUP_STATE_KEY = 'mes-conges-drive-backup-v1';
export type BackupState = {
  enabled: boolean;
  account: string | null;
  lastSuccessAt: string | null;
  lastHash: string | null;
  /** A change exists that is not yet confirmed in Drive. */
  pending: boolean;
  lastError: { code: BackupErrorCode; message: string; at: string } | null;
};
export const initialBackupState = (): BackupState => ({ enabled: false, account: null, lastSuccessAt: null, lastHash: null, pending: false, lastError: null });
type StorageLike = Pick<Storage, 'getItem' | 'setItem'>;

export function readBackupState(storage: StorageLike): BackupState {
  try {
    const v = JSON.parse(storage.getItem(BACKUP_STATE_KEY) ?? 'null') as Partial<BackupState> | null;
    if (!v || typeof v !== 'object') return initialBackupState();
    return {
      enabled: v.enabled === true,
      account: typeof v.account === 'string' ? v.account : null,
      lastSuccessAt: typeof v.lastSuccessAt === 'string' ? v.lastSuccessAt : null,
      lastHash: typeof v.lastHash === 'string' ? v.lastHash : null,
      pending: v.pending === true,
      lastError: v.lastError && typeof v.lastError === 'object' && typeof v.lastError.message === 'string' ? v.lastError : null,
    };
  } catch {
    return initialBackupState();
  }
}

/** Change detection only (cyrb53), not a security hash. */
export function contentHash(text: string): string {
  let h1 = 0xdeadbeef,
    h2 = 0x41c6ce57;
  for (let i = 0; i < text.length; i++) {
    const c = text.charCodeAt(i);
    h1 = Math.imul(h1 ^ c, 2654435761);
    h2 = Math.imul(h2 ^ c, 1597334677);
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  return (4294967296 * (2097151 & h2) + (h1 >>> 0)).toString(36);
}

export type RunResult = 'uploaded' | 'unchanged' | 'disabled' | 'busy' | 'failed' | 'empty';
type Options = {
  store: () => DriveBackupStore | null;
  storage: () => StorageLike;
  readRaw: () => string | null;
  now?: () => Date;
  delayMs?: number;
  retryDelaysMs?: number[];
};

/** Debounced, single-flight automatic backup. Never restores or deletes local data. */
export class AutoBackup {
  private timer: ReturnType<typeof setTimeout> | null = null;
  private running = false;
  private rerun = false;
  private failures = 0;
  private listeners = new Set<(s: BackupState) => void>();
  private readonly now: () => Date;
  private readonly delayMs: number;
  private readonly retryDelaysMs: number[];

  constructor(private readonly opts: Options) {
    this.now = opts.now ?? (() => new Date());
    this.delayMs = opts.delayMs ?? 4000;
    this.retryDelaysMs = opts.retryDelaysMs ?? [30_000, 120_000, 600_000, 1_800_000];
  }

  state(): BackupState {
    return readBackupState(this.opts.storage());
  }
  isRunning() {
    return this.running;
  }
  subscribe(fn: (s: BackupState) => void): () => void {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }
  private update(patch: Partial<BackupState>): BackupState {
    const next = { ...this.state(), ...patch };
    try {
      this.opts.storage().setItem(BACKUP_STATE_KEY, JSON.stringify(next));
    } catch {
      /* Status persistence is best effort; local data is unaffected. */
    }
    this.listeners.forEach((fn) => fn(next));
    return next;
  }

  enable(account: string) {
    this.update({ enabled: true, account, lastError: null, pending: true });
  }
  disable() {
    this.cancelTimer();
    this.update({ ...initialBackupState() });
  }
  /** After a restore from Drive: the local copy equals a backup, nothing to send. */
  markSynced(raw: string) {
    this.update({ lastHash: contentHash(raw), pending: false, lastError: null });
  }

  /** Call after every local change. */
  notifyChanged() {
    const s = this.state();
    if (!s.enabled) return;
    const raw = this.opts.readRaw();
    if (raw !== null && contentHash(raw) === s.lastHash) return;
    if (!s.pending) this.update({ pending: true });
    this.schedule(this.delayMs);
  }
  /** Network back, app resumed or opened: send what is still pending. */
  resume() {
    const s = this.state();
    if (s.enabled && s.pending) this.schedule(500);
  }

  private cancelTimer() {
    if (this.timer !== null) clearTimeout(this.timer);
    this.timer = null;
  }
  private schedule(ms: number) {
    this.cancelTimer();
    this.timer = setTimeout(() => {
      this.timer = null;
      void this.runNow();
    }, ms);
  }

  async runNow(force = false): Promise<RunResult> {
    if (!this.state().enabled) return 'disabled';
    if (this.running) {
      this.rerun = true;
      return 'busy';
    }
    const store = this.opts.store();
    if (!store) return 'disabled';
    this.running = true;
    this.cancelTimer();
    try {
      const raw = this.opts.readRaw();
      if (raw === null) {
        this.update({ pending: false });
        return 'empty';
      }
      try {
        validateBackup(JSON.parse(raw));
      } catch {
        throw new BackupError('invalid-local');
      }
      const hash = contentHash(raw);
      if (!force && hash === this.state().lastHash) {
        this.update({ pending: false, lastError: null });
        return 'unchanged';
      }
      const uploaded = await store.upload(raw, this.now());
      this.failures = 0;
      // A change made during the upload keeps the backup pending.
      const changed = this.opts.readRaw() !== raw;
      this.update({ lastHash: hash, lastSuccessAt: uploaded.createdTime, pending: changed, lastError: null });
      if (changed) this.rerun = true;
      await this.prune(store, uploaded.id);
      return 'uploaded';
    } catch (e) {
      const error = e instanceof BackupError ? e : new BackupError('network', e instanceof Error ? e.message : undefined);
      this.update({ pending: true, lastError: { code: error.code, message: error.message, at: this.now().toISOString() } });
      if (retryable(error.code)) {
        const delay = this.retryDelaysMs[Math.min(this.failures, this.retryDelaysMs.length - 1)];
        this.failures++;
        this.schedule(delay);
      }
      return 'failed';
    } finally {
      this.running = false;
      if (this.rerun) {
        this.rerun = false;
        this.schedule(this.delayMs);
      }
    }
  }

  /** Only after a confirmed upload, and never the copy just sent. Failures are harmless. */
  private async prune(store: DriveBackupStore, keepId: string) {
    try {
      const files = await store.list();
      for (const id of planRetention(files, this.now())) if (id !== keepId) await store.remove(id);
    } catch {
      /* Old copies are removed on a later run. */
    }
  }

  dispose() {
    this.cancelTimer();
  }
}
