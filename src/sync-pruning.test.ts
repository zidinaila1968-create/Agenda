import { IDBFactory } from 'fake-indexeddb';
import { describe, expect, it } from 'vitest';
import { emptyData } from './domain';
import { collectRetired, syncDurably } from './durable-upload';
import {
  analyzeHistory,
  collectableSnapshots,
  COMPACT_THRESHOLD,
  createSnapshot,
  KEEP_RECENT_SNAPSHOTS,
  parseSnapshot,
  planCompaction,
  planSync,
  type Snapshot,
} from './sync';
import { SyncDatabase } from './sync-db';
import type { SnapshotStore } from './sync-runner';

const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const at = (n: number) => new Date(Date.UTC(2026, 0, 1) + n * 60_000).toISOString();
const data = (n: number) => ({ ...emptyData(), openings: [{ id: 'o', date: '2025-01-01', days: (n % 50) + 1, note: '' }] });

/** Linear chain 1..n (1 is the root). */
function chain(n: number): Snapshot[] {
  const out: Snapshot[] = [];
  for (let i = 1; i <= n; i++) out.push(createSnapshot(data(i), i === 1 ? [] : [id(i - 1)], id(i), at(i)));
  return out;
}

class Remote implements SnapshotStore {
  items: Snapshot[] = [];
  removed: string[] = [];
  failRemoveAfter = Infinity;
  async list() {
    return structuredClone(this.items);
  }
  async create(s: Snapshot) {
    this.items.push(structuredClone(s));
  }
  async remove(sid: string) {
    if (this.removed.length >= this.failRemoveAfter) throw new Error('hors ligne');
    if (!this.items.some((s) => s.id === sid)) throw new Error('absent');
    this.items = this.items.filter((s) => s.id !== sid);
    this.removed.push(sid);
  }
}

describe('compaction de l’historique Drive', () => {
  it('ne prévoit rien sous le seuil ni en présence de plusieurs têtes', () => {
    expect(planCompaction(chain(10), id(10))).toEqual([]);
    const forked = [...chain(COMPACT_THRESHOLD), createSnapshot(data(1), [id(1)], id(9000), at(9000))];
    expect(planCompaction(forked, id(COMPACT_THRESHOLD))).toEqual([]);
    // Le parent proposé doit être l’unique tête.
    expect(planCompaction(chain(COMPACT_THRESHOLD), id(5))).toEqual([]);
  });

  it('garde une fenêtre récente et retire les ancêtres plus anciens', () => {
    const history = chain(COMPACT_THRESHOLD);
    const pruned = planCompaction(history, id(COMPACT_THRESHOLD));
    expect(pruned).toHaveLength(COMPACT_THRESHOLD - KEEP_RECENT_SNAPSHOTS);
    expect(pruned).not.toContain(id(COMPACT_THRESHOLD));
    expect(pruned).toContain(id(1));
    expect(pruned).not.toContain(id(COMPACT_THRESHOLD - KEEP_RECENT_SNAPSHOTS + 1));
  });

  it('accepte une frontière retirée mais bloque toujours un parent manquant non déclaré', () => {
    const history = chain(6);
    const marker = createSnapshot(data(7), [id(6)], id(7), at(7), [id(1), id(2), id(3)]);
    const compacted = [...history.filter((s) => ![id(1), id(2), id(3)].includes(s.id)), marker];
    expect(analyzeHistory(compacted).heads.map((h) => h.id)).toEqual([id(7)]);
    expect(planSync(data(7), id(7), compacted).type).toBe('unchanged');
    // Une suppression non déclarée reste une liste incomplète.
    const damaged = compacted.filter((s) => s.id !== id(5));
    expect(() => analyzeHistory(damaged)).toThrow(/incomplet/);
  });

  it('un appareil dont la base a été retirée doit choisir explicitement', () => {
    const marker = createSnapshot(data(7), [id(6)], id(7), at(7), [id(1), id(2)]);
    const compacted = [...chain(6).filter((s) => ![id(1), id(2)].includes(s.id)), marker];
    expect(planSync(data(2), id(2), compacted)).toMatchObject({ type: 'conflict', reason: 'missing-base' });
  });

  it('refuse une liste de retrait incohérente', () => {
    const base = createSnapshot(data(2), [id(1)], id(2), at(2));
    expect(() => parseSnapshot({ ...base, pruned: [id(1)] })).toThrow(); // son propre parent
    expect(() => parseSnapshot({ ...base, pruned: [id(2)] })).toThrow(); // lui-même
    expect(() => parseSnapshot({ ...base, pruned: [] })).toThrow();
    expect(() => parseSnapshot({ ...base, pruned: ['x'] })).toThrow();
  });

  it('ne collecte jamais une tête, la base protégée ni une branche non ancêtre', () => {
    const history = chain(6);
    const side = createSnapshot(data(99), [id(1)], id(50), at(50)); // branche concurrente, tête
    const marker = createSnapshot(data(7), [id(6)], id(7), at(7), [id(2), id(3), id(50)]);
    const all = [...history, side, marker];
    const collectable = collectableSnapshots(all, [id(3)]);
    expect(collectable).toEqual([id(2)]);
  });

  it('supprime d’abord les plus profonds pour ne jamais déconnecter le reste', () => {
    const marker = createSnapshot(data(7), [id(6)], id(7), at(7), [id(1), id(2), id(3)]);
    expect(collectableSnapshots([...chain(6), marker])).toEqual([id(1), id(2), id(3)]);
  });
});

describe('compaction de bout en bout (Drive simulé)', () => {
  async function setup(n: number) {
    const db = await SyncDatabase.open('device', new IDBFactory());
    await db.initialize(emptyData());
    await db.bind('account');
    const remote = new Remote();
    remote.items = chain(n);
    await db.forAccount('account').commit((await db.read()).revision, data(n), id(n));
    return { db, remote };
  }

  it('retire les anciens fichiers seulement après confirmation de la nouvelle version', async () => {
    const { db, remote } = await setup(COMPACT_THRESHOLD);
    let next = 10_000;
    await db.saveData((await db.read()).revision, data(4242));
    expect(await syncDurably(db, 'account', remote, () => id(++next))).toEqual({ type: 'synced', action: 'uploaded' });
    expect(remote.items).toHaveLength(KEEP_RECENT_SNAPSHOTS + 1);
    expect(analyzeHistory(remote.items).heads.map((h) => h.id)).toEqual([id(10_001)]);
    expect((await db.read()).baseId).toBe(id(10_001));
    // La synchronisation suivante fonctionne sur l’historique compacté.
    await db.saveData((await db.read()).revision, data(4243));
    expect(await syncDurably(db, 'account', remote, () => id(++next))).toEqual({ type: 'synced', action: 'uploaded' });
    db.close();
  });

  it('ne supprime rien si l’envoi n’est pas confirmé', async () => {
    const { db, remote } = await setup(COMPACT_THRESHOLD);
    remote.create = async () => {
      throw new Error('hors ligne');
    };
    await db.saveData((await db.read()).revision, data(4242));
    expect((await syncDurably(db, 'account', remote, () => id(10_001))).type).toBe('remote-unconfirmed');
    expect(remote.items).toHaveLength(COMPACT_THRESHOLD);
    expect(remote.removed).toEqual([]);
    db.close();
  });

  it('reprend un nettoyage interrompu à la synchronisation suivante', async () => {
    const { db, remote } = await setup(COMPACT_THRESHOLD);
    remote.failRemoveAfter = 10;
    await db.saveData((await db.read()).revision, data(4242));
    expect(await syncDurably(db, 'account', remote, () => id(10_001))).toEqual({ type: 'synced', action: 'uploaded' });
    expect(remote.removed).toHaveLength(10);
    // L’historique partiellement nettoyé reste valide.
    expect(() => analyzeHistory(remote.items)).not.toThrow();
    remote.failRemoveAfter = Infinity;
    expect(await syncDurably(db, 'account', remote, () => id(10_002))).toEqual({ type: 'synced', action: 'unchanged' });
    expect(remote.items).toHaveLength(KEEP_RECENT_SNAPSHOTS + 1);
    db.close();
  });

  it('collectRetired ignore un stockage sans suppression', async () => {
    const history = chain(3);
    const store: SnapshotStore = { list: async () => history, create: async () => {} };
    expect(await collectRetired(store, history, null)).toBe(history);
  });
});
