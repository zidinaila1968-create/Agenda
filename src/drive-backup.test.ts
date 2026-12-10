import { describe, expect, it } from 'vitest';
import { emptyData, type Data } from './domain';
import { BACKUP_PREFIX, BackupError, DriveBackupStore, hasUserData, parseBackupPayload, planRetention, summarizeBackup, type BackupFile } from './drive-backup';
import { FakeDrive } from './fake-drive.testutil';

const sample = (): Data => ({ ...emptyData(), startDate: '2025-01-01', work: [{ id: 'w', date: '2025-01-05', type: 'sunday', hours: 12 }] });
const codeOf = async (p: Promise<unknown>) => {
  try {
    await p;
    return 'ok';
  } catch (e) {
    return e instanceof BackupError ? e.code : 'other';
  }
};

describe('stockage des sauvegardes dans Drive (appDataFolder)', () => {
  it('envoie, liste du plus récent au plus ancien, puis télécharge une copie vérifiée', async () => {
    const drive = new FakeDrive();
    const store = new DriveBackupStore(drive);
    drive.clock = () => '2026-12-01T08:00:00.000Z';
    await store.upload(JSON.stringify(emptyData()), new Date('2026-12-01T08:00:00Z'));
    drive.clock = () => '2026-12-02T08:00:00.000Z';
    const second = await store.upload(JSON.stringify(sample()), new Date('2026-12-02T08:00:00Z'));
    const files = await store.list();
    expect(files.map((f) => f.id)).toEqual([second.id, files[1].id]);
    expect(files[0].name.startsWith(BACKUP_PREFIX)).toBe(true);
    const payload = await store.download(second.id);
    expect(payload.data.startDate).toBe('2025-01-01');
    expect(payload.createdAt).toBe('2026-12-02T08:00:00.000Z');
  });

  it('parcourt toutes les pages et ignore les fichiers étrangers', async () => {
    const drive = new FakeDrive();
    for (let i = 1; i <= 7; i++) drive.add(`${BACKUP_PREFIX}${i}.json`, `2026-12-0${i}T00:00:00.000Z`);
    drive.add('autre-chose.json', '2026-12-08T00:00:00.000Z');
    const files = await new DriveBackupStore(drive).list();
    expect(files).toHaveLength(7);
    expect(drive.calls.filter((c) => c.method === 'GET')).toHaveLength(3);
  });

  it('traduit les erreurs Google en messages compréhensibles', async () => {
    const drive = new FakeDrive();
    const store = new DriveBackupStore(drive);
    const err = (status: number, reason?: string) => ({ status, body: JSON.stringify({ error: { errors: reason ? [{ reason }] : [], message: reason ?? '' } }) });
    drive.failures = [err(401)];
    expect(await codeOf(store.list())).toBe('auth');
    drive.failures = [err(403, 'accessNotConfigured')];
    expect(await codeOf(store.list())).toBe('drive-disabled');
    drive.failures = [err(403, 'storageQuotaExceeded')];
    expect(await codeOf(store.upload(JSON.stringify(emptyData())))).toBe('quota');
    drive.failures = [err(429)];
    expect(await codeOf(store.list())).toBe('rate');
    drive.failures = [err(503)];
    expect(await codeOf(store.list())).toBe('server');
    // Supprimer un fichier déjà absent n’est pas une erreur.
    expect(await codeOf(store.remove('absent'))).toBe('ok');
  });

  it('refuse une sauvegarde au mauvais format ou aux données incohérentes', () => {
    expect(() => parseBackupPayload('pas du json')).toThrow(BackupError);
    expect(() => parseBackupPayload(JSON.stringify({ format: 'autre', createdAt: '2026-01-01T00:00:00Z', data: emptyData() }))).toThrow(/illisible/);
    const broken = { ...emptyData(), leaves: [{ id: 'l', start: '2026-01-01', end: '2026-01-01', days: 1, comp: 1, annual: 0, allocations: [] }] };
    expect(() => parseBackupPayload(JSON.stringify({ format: 'mes-conges-backup-v1', createdAt: '2026-01-01T00:00:00Z', data: broken }))).toThrow(BackupError);
  });

  it('n’envoie jamais des données locales incohérentes', async () => {
    await expect(new DriveBackupStore(new FakeDrive()).upload('{"version":2}')).rejects.toThrow();
  });
});

describe('conservation des anciennes sauvegardes', () => {
  const file = (n: number, iso: string): BackupFile => ({ id: `f${n}`, name: `${BACKUP_PREFIX}${n}`, createdTime: iso });

  it('ne supprime rien tant qu’il y a peu de sauvegardes', () => {
    const files = Array.from({ length: 10 }, (_, i) => file(i, `2026-12-01T0${i}:00:00.000Z`));
    expect(planRetention(files, new Date('2026-12-01T12:00:00Z'))).toEqual([]);
  });

  it('garde les 10 plus récentes, une par jour sur 14 jours et une par mois sur 12 mois', () => {
    const now = new Date('2026-12-20T12:00:00Z');
    const files: BackupFile[] = [];
    let n = 0;
    // 20 copies aujourd’hui, 3 par jour pendant 30 jours, puis une par mois en 2025-2026.
    for (let h = 0; h < 20; h++) files.push(file(n++, `2026-12-20T${String(h).padStart(2, '0')}:00:00.000Z`));
    for (let d = 1; d <= 30; d++)
      for (const h of ['08', '12', '18']) files.push(file(n++, new Date(Date.UTC(2026, 11, 20 - d, Number(h))).toISOString()));
    for (let m = 0; m < 12; m++) files.push(file(n++, new Date(Date.UTC(2025, m, 15)).toISOString()));
    const removed = new Set(planRetention(files, now));
    const kept = files.filter((f) => !removed.has(f.id));
    // Les 10 dernières de la journée sont toutes gardées.
    expect(kept.filter((f) => f.createdTime.startsWith('2026-12-20'))).toHaveLength(10);
    // Une seule par jour pour les jours précédents dans la fenêtre de 14 jours.
    expect(kept.filter((f) => f.createdTime.startsWith('2026-12-10'))).toHaveLength(1);
    expect(kept.find((f) => f.createdTime.startsWith('2026-12-10'))!.createdTime).toContain('T18:');
    // Au-delà : une par mois sur les 12 derniers mois (janvier 2026 → décembre 2026).
    // Fenêtre quotidienne : du 6 au 19 décembre, exactement une copie par jour.
    for (let d = 6; d <= 19; d++) expect(kept.filter((f) => f.createdTime.startsWith(`2026-12-${String(d).padStart(2, '0')}`))).toHaveLength(1);
    expect(kept.filter((f) => f.createdTime.startsWith('2026-12-05'))).toHaveLength(0);
    // Novembre, hors fenêtre quotidienne : seule la plus récente du mois.
    expect(kept.filter((f) => f.createdTime.startsWith('2026-11')).map((f) => f.createdTime)).toEqual(['2026-11-30T18:00:00.000Z']);
    expect(kept.some((f) => f.createdTime.startsWith('2025-'))).toBe(false);
    expect(removed.size).toBeGreaterThan(0);
  });
});

describe('résumé avant restauration', () => {
  it('affiche congés, jours travaillés et soldes', () => {
    expect(summarizeBackup(sample(), '2025-03-01')).toMatchObject({ leaves: 0, workDays: 1, comp: 2, startDate: '2025-01-01' });
    expect(hasUserData(emptyData())).toBe(false);
    expect(hasUserData(sample())).toBe(true);
  });
});
