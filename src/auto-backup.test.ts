import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { emptyData } from './domain';
import { AutoBackup, BACKUP_STATE_KEY, readBackupState } from './auto-backup';
import { BACKUP_PREFIX, DriveBackupStore } from './drive-backup';
import { FakeDrive } from './fake-drive.testutil';
import { STORAGE_KEY } from './storage';

class MemoryStorage {
  map = new Map<string, string>();
  getItem(k: string) {
    return this.map.has(k) ? this.map.get(k)! : null;
  }
  setItem(k: string, v: string) {
    this.map.set(k, v);
  }
}
const raw = (startDate: string) => JSON.stringify({ ...emptyData(), startDate });

function setup() {
  const storage = new MemoryStorage();
  const drive = new FakeDrive();
  drive.clock = () => new Date().toISOString();
  const backup = new AutoBackup({
    store: () => new DriveBackupStore(drive),
    storage: () => storage,
    readRaw: () => storage.getItem(STORAGE_KEY),
    delayMs: 1000,
    retryDelaysMs: [5000, 20000],
  });
  return { storage, drive, backup };
}
const flush = async (ms: number) => {
  await vi.advanceTimersByTimeAsync(ms);
};

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date('2026-12-10T10:00:00Z'));
});
afterEach(() => vi.useRealTimers());

describe('sauvegarde automatique', () => {
  it('ne fait rien tant qu’aucun compte n’est connecté', async () => {
    const { storage, drive, backup } = setup();
    storage.setItem(STORAGE_KEY, raw('2025-01-01'));
    backup.notifyChanged();
    await flush(5000);
    expect(drive.files).toHaveLength(0);
    expect(await backup.runNow()).toBe('disabled');
  });

  it('envoie une copie quelques secondes après une modification, une seule fois par contenu', async () => {
    const { storage, drive, backup } = setup();
    backup.enable('moi@gmail.com');
    storage.setItem(STORAGE_KEY, raw('2025-01-01'));
    backup.notifyChanged();
    backup.notifyChanged();
    await flush(500);
    expect(drive.files).toHaveLength(0);
    await flush(1000);
    expect(drive.files).toHaveLength(1);
    expect(backup.state()).toMatchObject({ pending: false, lastError: null });
    backup.notifyChanged();
    await flush(2000);
    expect(drive.files).toHaveLength(1);
    storage.setItem(STORAGE_KEY, raw('2025-02-01'));
    backup.notifyChanged();
    await flush(1500);
    expect(drive.files).toHaveLength(2);
  });

  it('renvoie la dernière version si les données changent pendant l’envoi', async () => {
    const { storage, drive, backup } = setup();
    backup.enable('moi@gmail.com');
    storage.setItem(STORAGE_KEY, raw('2025-01-01'));
    drive.onUpload = () => {
      drive.onUpload = undefined;
      storage.setItem(STORAGE_KEY, raw('2025-03-01'));
    };
    await backup.runNow();
    expect(backup.state().pending).toBe(true);
    await flush(1500);
    expect(drive.files).toHaveLength(2);
    expect(JSON.parse(drive.files[1].content).data.startDate).toBe('2025-03-01');
    expect(backup.state().pending).toBe(false);
  });

  it('garde la modification en attente hors connexion et réessaie seule', async () => {
    const { storage, drive, backup } = setup();
    backup.enable('moi@gmail.com');
    storage.setItem(STORAGE_KEY, raw('2025-01-01'));
    drive.failures = [new Error('réseau')];
    expect(await backup.runNow()).toBe('failed');
    expect(backup.state()).toMatchObject({ pending: true, lastError: { code: 'network' } });
    await flush(5000);
    expect(drive.files).toHaveLength(1);
    expect(backup.state()).toMatchObject({ pending: false, lastError: null });
  });

  it('ne réessaie pas en boucle quand Google refuse l’accès', async () => {
    const { storage, drive, backup } = setup();
    backup.enable('moi@gmail.com');
    storage.setItem(STORAGE_KEY, raw('2025-01-01'));
    drive.failures = [{ status: 401, body: '{}' }];
    await backup.runNow();
    expect(backup.state().lastError?.code).toBe('auth');
    await flush(60000);
    expect(drive.calls).toHaveLength(1);
    // Une reprise (réseau ou réouverture) retente.
    backup.resume();
    await flush(1000);
    expect(drive.files).toHaveLength(1);
  });

  it('n’envoie jamais des données locales incohérentes', async () => {
    const { storage, drive, backup } = setup();
    backup.enable('moi@gmail.com');
    storage.setItem(STORAGE_KEY, '{endommagé');
    expect(await backup.runNow()).toBe('failed');
    expect(backup.state().lastError?.code).toBe('invalid-local');
    expect(drive.calls).toHaveLength(0);
  });

  it('nettoie les vieilles copies seulement après un envoi confirmé, sans toucher la nouvelle', async () => {
    const { storage, drive, backup } = setup();
    for (let i = 0; i < 15; i++) drive.add(`${BACKUP_PREFIX}old-${i}`, `2026-12-10T0${Math.floor(i / 2)}:0${i % 2}:00.000Z`);
    backup.enable('moi@gmail.com');
    storage.setItem(STORAGE_KEY, raw('2025-01-01'));
    drive.failures = [{ status: 503, body: '{}' }];
    await backup.runNow();
    expect(drive.files).toHaveLength(15);
    await flush(5000);
    // 10 plus récentes conservées (dont la nouvelle) ; le jour courant est déjà représenté.
    expect(drive.files).toHaveLength(10);
    expect(drive.files.some((f) => JSON.parse(f.content || '{}').data?.startDate === '2025-01-01')).toBe(true);
  });

  it('ne renvoie pas une copie qui vient d’être restaurée', async () => {
    const { storage, drive, backup } = setup();
    backup.enable('moi@gmail.com');
    storage.setItem(STORAGE_KEY, raw('2025-01-01'));
    backup.markSynced(raw('2025-01-01'));
    backup.notifyChanged();
    await flush(3000);
    expect(drive.files).toHaveLength(0);
  });

  it('reprend au démarrage une modification restée en attente', async () => {
    const { storage, drive, backup } = setup();
    backup.enable('moi@gmail.com');
    storage.setItem(STORAGE_KEY, raw('2025-01-01'));
    backup.resume();
    await flush(1000);
    expect(drive.files).toHaveLength(1);
  });

  it('tolère un état enregistré illisible et se déconnecte proprement', () => {
    const { storage, backup } = setup();
    storage.setItem(BACKUP_STATE_KEY, '{oops');
    expect(readBackupState(storage)).toMatchObject({ enabled: false, account: null });
    backup.enable('moi@gmail.com');
    backup.disable();
    expect(backup.state()).toMatchObject({ enabled: false, account: null, pending: false });
  });
});
