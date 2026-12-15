import { IDBFactory } from 'fake-indexeddb';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { emptyData } from './domain';
import { createSnapshot, type Snapshot } from './sync';
import type { SnapshotStore } from './sync-runner';
import { SyncDatabase } from './sync-db';
import type { GoogleSession } from './google-auth';
import {
  abandonPending,
  migrateLocalStorageToSync,
  openSyncDatabase,
  resolveRemote,
  runSync,
} from './sync-app';

const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;

beforeEach(() => {
  let held = false;
  vi.stubGlobal('navigator', {
    locks: {
      request: async (_name: string, _options: unknown, callback: (lock: object | null) => Promise<unknown>) => {
        if (held) return callback(null);
        held = true;
        try {
          return await callback({});
        } finally {
          held = false;
        }
      },
    },
  });
});
afterEach(() => vi.unstubAllGlobals());

class FakeStore implements SnapshotStore {
  items: Snapshot[] = [];
  fileIds = new Map<string, string>();
  generated = 0;
  pendingReadLoss = false;
  /** When true, a successful fixed-ID write is followed by a lost read-back. */
  simulateLostReadback = false;
  async list() {
    if (this.pendingReadLoss) {
      this.pendingReadLoss = false;
      throw new TypeError('network lost');
    }
    return structuredClone(this.items);
  }
  async create(s: Snapshot) {
    this.items.push(structuredClone(s));
  }
  async allocateFileId() {
    return `file-${++this.generated}`;
  }
  async createWithFileId(s: Snapshot, fid: string) {
    if (this.items.some((f) => f.id === fid)) throw new Error('409');
    this.items.push(structuredClone(s));
    this.fileIds.set(s.id, fid);
    if (this.simulateLostReadback) this.pendingReadLoss = true;
  }
  fileMatches(sid: string, fid: string) {
    return this.fileIds.get(sid) === fid;
  }
  async remove(sid: string) {
    this.items = this.items.filter((f) => f.id !== sid);
  }
}

function session(store: SnapshotStore): GoogleSession {
  return {
    identity: { sub: 'google-sub', email: 'test@gmail.com' },
    signal: new AbortController().signal,
    drive: () => store,
    disconnect() {},
  } as unknown as GoogleSession;
}

function data(startDate: string) {
  const d = emptyData();
  d.startDate = startDate;
  return d;
}

describe('couche d’application de synchronisation (réseau simulé)', () => {
  it('migre les données locales sans toucher à la source et reste idempotente', async () => {
    const db = await openSyncDatabase(new IDBFactory());
    const source = data('2025-01-01');
    let touched = false;
    const getLocal = () => {
      touched = true;
      return { status: 'ready', data: source, raw: JSON.stringify(source) } as const;
    };
    expect(await migrateLocalStorageToSync(db, getLocal, () => JSON.stringify(source))).toBe('migrated');
    expect(touched).toBe(true);
    expect((await db.read()).data.startDate).toBe('2025-01-01');
    // Deuxième appel : ne réécrit pas par-dessus une donnée existante erronée.
    await db.saveData((await db.read()).revision, data('2099-01-01'));
    expect(await migrateLocalStorageToSync(db, getLocal, () => JSON.stringify(source))).toBe('migrated');
    expect((await db.read()).data.startDate).toBe('2099-01-01');
    db.close();
  });

  it('envoie la copie de l’appareil puis la met à jour par un enfant', async () => {
    const db = await openSyncDatabase(new IDBFactory());
    await db.initialize(emptyData());
    await db.bind('google-sub');
    const store = new FakeStore();
    const s = session(store);
    expect((await runSync(db, s, data('2025-01-01'))).type).toBe('synced');
    expect(store.items).toHaveLength(1);
    expect((await db.read()).baseId).toBe(store.items[0].id);
    expect((await runSync(db, s, data('2024-01-01'))).type).toBe('synced');
    expect(store.items).toHaveLength(2);
    expect(store.items[1].parents).toEqual([store.items[0].id]);
    expect((await db.read()).data.startDate).toBe('2024-01-01');
    db.close();
  });

  it('lie le compte à la première synchronisation sans échec de révision', async () => {
    const db = await openSyncDatabase(new IDBFactory());
    await db.initialize(emptyData());
    const store = new FakeStore();
    expect((await runSync(db, session(store), data('2025-01-01'))).type).toBe('synced');
    expect((await db.read()).accountId).toBe('google-sub');
    expect(store.items).toHaveLength(1);
    db.close();
  });

  it('refuse un stockage déjà lié à un autre compte', async () => {
    const db = await openSyncDatabase(new IDBFactory());
    await db.initialize(emptyData());
    await db.bind('other-sub');
    await expect(runSync(db, session(new FakeStore()), data('2025-01-01'))).rejects.toThrow(/autre compte/);
    db.close();
  });

  it('résout un conflit en choisissant la copie distante et préserve la locale', async () => {
    const db = await openSyncDatabase(new IDBFactory());
    await db.initialize(emptyData());
    await db.bind('google-sub');
    const store = new FakeStore();
    const s = session(store);
    const local = data('2025-01-01');
    await runSync(db, s, local);
    // Une autre copie apparaît dans Drive avant la prochaine synchronisation.
    const other = data('2030-01-01');
    store.items.push(createSnapshot(other, [], id(900)));
    const outcome = await runSync(db, s, data('2024-01-01'));
    expect(outcome.type).toBe('conflict');
    if (outcome.type !== 'conflict') throw new Error('attendu: conflit');
    // resolveRemote journalise puis applique immédiatement la résolution (réseau simulé fiable).
    const resolved = await resolveRemote(db, s, (await db.read()).revision, outcome.heads, id(900));
    // L’application de la copie distante peut laisser des modifications locales en attente.
    expect(['synced', 'local-edits-pending']).toContain(resolved.type);
    // La copie distante choisie est envoyée ; un dossier de sécurité conserve la locale.
    expect(store.items.some((f) => f.data.startDate === '2030-01-01')).toBe(true);
    expect(store.items.some((f) => f.data.startDate === '2024-01-01')).toBe(true);
    db.close();
  });

  it('abandonne une opération interrompue sans modifier les données', async () => {
    const db = await openSyncDatabase(new IDBFactory());
    await db.initialize(emptyData());
    await db.bind('google-sub');
    const store = new FakeStore();
    store.simulateLostReadback = true;
    const s = session(store);
    const result = await runSync(db, s, data('2025-01-01'));
    expect(result.type).toBe('remote-unconfirmed');
    const before = await db.read();
    expect(before.pendingUpload?.snapshot.id).toBeDefined();
    const done = await abandonPending(db, s, before.revision);
    expect(done).toBe(true);
    const after = await db.read();
    expect(after.pendingUpload).toBeUndefined();
    // Le mirroir local reflète les données que l’on tentait d’envoyer ; seule l’intention est annulée.
    expect(after.data.startDate).toBe('2025-01-01');
    db.close();
  });
});
