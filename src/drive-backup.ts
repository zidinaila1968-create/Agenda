import { balances, validateBackup, type Data } from './domain';

/**
 * Truecaller-style backup: complete copies of the data stored in the app's hidden
 * Drive folder (appDataFolder, scope drive.appdata). One phone writes; restoring is
 * always an explicit user choice. No merging, no multi-device conflict handling.
 */
export const BACKUP_FORMAT = 'mes-conges-backup-v1';
export const BACKUP_PREFIX = 'mes-conges-sauvegarde-';
const FILES = 'https://www.googleapis.com/drive/v3/files';
const UPLOAD = 'https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&fields=id,name,createdTime,size';
const MAX_BYTES = 5_000_000;
const MAX_PAGES = 10;

export type BackupFile = { id: string; name: string; createdTime: string; size?: number };
export type BackupPayload = { format: typeof BACKUP_FORMAT; createdAt: string; data: Data };
export type DriveResponse = { status: number; body: string };
export interface DriveTransport {
  request(method: 'GET' | 'POST' | 'DELETE', url: string, init?: { contentType?: string; body?: string }): Promise<DriveResponse>;
}

export type BackupErrorCode =
  | 'unavailable'
  | 'not-connected'
  | 'cancelled'
  | 'consent-required'
  | 'auth'
  | 'network'
  | 'drive-disabled'
  | 'quota'
  | 'rate'
  | 'not-found'
  | 'server'
  | 'invalid'
  | 'invalid-local'
  | 'timeout';

const MESSAGES: Record<BackupErrorCode, string> = {
  unavailable: 'La sauvegarde Google Drive est disponible uniquement dans l’application Android.',
  'not-connected': 'Aucun compte Google n’est connecté.',
  cancelled: 'Connexion annulée.',
  'consent-required': 'Google demande de confirmer à nouveau l’accès : touchez « Reconnecter ».',
  auth: 'Google a refusé l’accès. Vérifiez que l’application est enregistrée dans Google Cloud (nom du paquet et empreinte SHA-1) et que votre adresse est autorisée.',
  network: 'Pas de connexion Internet. La sauvegarde sera envoyée automatiquement plus tard.',
  'drive-disabled': 'L’API Google Drive n’est pas activée dans votre projet Google Cloud.',
  quota: 'Votre espace Google Drive est plein.',
  rate: 'Google Drive est momentanément surchargé. Nouvel essai automatique.',
  'not-found': 'Sauvegarde introuvable dans Drive.',
  server: 'Google Drive est momentanément indisponible. Nouvel essai automatique.',
  invalid: 'Sauvegarde Drive illisible ou incompatible : elle n’a pas été utilisée.',
  'invalid-local': 'Les données de ce téléphone sont incohérentes : elles ne sont pas envoyées dans Drive.',
  timeout: 'Google ne répond pas. Nouvel essai automatique.',
};

export class BackupError extends Error {
  constructor(readonly code: BackupErrorCode, detail?: string) {
    super(MESSAGES[code] + (detail ? ` (${detail})` : ''));
  }
}
/** Errors the scheduler can retry by itself; the others need a user action. */
export const retryable = (code: BackupErrorCode) => ['network', 'rate', 'server', 'timeout'].includes(code);

function reasonOf(body: string): string {
  try {
    const parsed = JSON.parse(body) as { error?: { errors?: { reason?: string }[]; status?: string; message?: string } };
    return [parsed.error?.errors?.[0]?.reason, parsed.error?.status, parsed.error?.message].filter(Boolean).join(' ');
  } catch {
    return '';
  }
}
function check(res: DriveResponse): DriveResponse {
  if (res.status >= 200 && res.status < 300) return res;
  const reason = reasonOf(res.body);
  if (res.status === 401) throw new BackupError('auth');
  if (res.status === 403 || res.status === 429) {
    if (/accessNotConfigured|SERVICE_DISABLED|has not been used|is disabled/i.test(reason)) throw new BackupError('drive-disabled');
    if (/storageQuotaExceeded|quotaExceeded/i.test(reason)) throw new BackupError('quota');
    if (res.status === 429 || /rateLimit/i.test(reason)) throw new BackupError('rate');
    throw new BackupError('auth', reason || `HTTP ${res.status}`);
  }
  if (res.status === 404) throw new BackupError('not-found');
  if (res.status >= 500) throw new BackupError('server', `HTTP ${res.status}`);
  throw new BackupError('server', `HTTP ${res.status}`);
}

const ISO = /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(\.\d+)?Z$/;
function parseFile(value: unknown): BackupFile {
  const f = value as Record<string, unknown> | null;
  if (!f || typeof f.id !== 'string' || !f.id || f.id.length > 1024 || typeof f.name !== 'string' || typeof f.createdTime !== 'string' || !ISO.test(f.createdTime))
    throw new BackupError('invalid', 'liste Drive');
  const size = typeof f.size === 'string' && /^\d+$/.test(f.size) ? Number(f.size) : undefined;
  return { id: f.id, name: f.name, createdTime: f.createdTime, ...(size === undefined ? {} : { size }) };
}

/** Parse and fully validate a downloaded backup; never returns unchecked data. */
export function parseBackupPayload(text: string): BackupPayload {
  if (text.length > MAX_BYTES) throw new BackupError('invalid', 'trop volumineuse');
  let value: unknown;
  try {
    value = JSON.parse(text);
  } catch {
    throw new BackupError('invalid');
  }
  const v = value as Partial<BackupPayload> | null;
  if (!v || v.format !== BACKUP_FORMAT || typeof v.createdAt !== 'string' || !Number.isFinite(Date.parse(v.createdAt))) throw new BackupError('invalid');
  try {
    return { format: BACKUP_FORMAT, createdAt: v.createdAt, data: validateBackup(v.data) };
  } catch (e) {
    throw new BackupError('invalid', e instanceof Error ? e.message : undefined);
  }
}

export class DriveBackupStore {
  constructor(private readonly transport: DriveTransport) {}

  /** Newest first. */
  async list(): Promise<BackupFile[]> {
    const files: BackupFile[] = [];
    let page: string | undefined;
    for (let i = 0; i < MAX_PAGES; i++) {
      const url = new URL(FILES);
      url.searchParams.set('spaces', 'appDataFolder');
      url.searchParams.set('q', `name contains '${BACKUP_PREFIX}' and trashed = false`);
      url.searchParams.set('orderBy', 'createdTime desc');
      url.searchParams.set('fields', 'nextPageToken,files(id,name,createdTime,size)');
      url.searchParams.set('pageSize', '100');
      if (page) url.searchParams.set('pageToken', page);
      const res = check(await this.transport.request('GET', url.toString()));
      let body: { files?: unknown; nextPageToken?: unknown };
      try {
        body = JSON.parse(res.body);
      } catch {
        throw new BackupError('invalid', 'liste Drive');
      }
      if (!Array.isArray(body.files)) throw new BackupError('invalid', 'liste Drive');
      for (const f of body.files) {
        const file = parseFile(f);
        if (file.name.startsWith(BACKUP_PREFIX)) files.push(file);
      }
      page = typeof body.nextPageToken === 'string' && body.nextPageToken ? body.nextPageToken : undefined;
      if (!page) break;
    }
    return files.sort((a, b) => b.createdTime.localeCompare(a.createdTime) || b.id.localeCompare(a.id));
  }

  async upload(raw: string, now: Date = new Date()): Promise<BackupFile> {
    const data = validateBackup(JSON.parse(raw));
    const createdAt = now.toISOString();
    const payload = JSON.stringify({ format: BACKUP_FORMAT, createdAt, data } satisfies BackupPayload);
    if (payload.length > MAX_BYTES) throw new BackupError('invalid-local', 'trop volumineuse');
    const name = `${BACKUP_PREFIX}${createdAt.replace(/[:.]/g, '-')}.json`;
    const boundary = `mes-conges-${Math.random().toString(36).slice(2)}${Date.now().toString(36)}`;
    const metadata = JSON.stringify({ name, parents: ['appDataFolder'], mimeType: 'application/json' });
    const body =
      `--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${metadata}\r\n` +
      `--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${payload}\r\n--${boundary}--\r\n`;
    const res = check(await this.transport.request('POST', UPLOAD, { contentType: `multipart/related; boundary=${boundary}`, body }));
    try {
      return parseFile(JSON.parse(res.body));
    } catch {
      throw new BackupError('invalid', 'réponse Drive');
    }
  }

  async download(id: string): Promise<BackupPayload> {
    const res = check(await this.transport.request('GET', `${FILES}/${encodeURIComponent(id)}?alt=media`));
    return parseBackupPayload(res.body);
  }

  async remove(id: string): Promise<void> {
    const res = await this.transport.request('DELETE', `${FILES}/${encodeURIComponent(id)}`);
    if (res.status !== 404) check(res);
  }
}

/**
 * Which backups to delete after a confirmed upload: keep the newest `latest`, the newest
 * of each of the last `days` days and of each of the last `months` months. A mistake can
 * therefore be undone from yesterday's or last month's copy.
 */
export function planRetention(files: BackupFile[], now: Date, latest = 10, days = 14, months = 12): string[] {
  const sorted = [...files].sort((a, b) => b.createdTime.localeCompare(a.createdTime) || b.id.localeCompare(a.id));
  const keep = new Set(sorted.slice(0, latest).map((f) => f.id));
  const dayLimit = new Date(now.getTime() - days * 86_400_000).toISOString().slice(0, 10);
  const monthStart = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - (months - 1), 1)).toISOString().slice(0, 7);
  const seenDays = new Set<string>();
  const seenMonths = new Set<string>();
  for (const f of sorted) {
    const day = f.createdTime.slice(0, 10);
    const month = f.createdTime.slice(0, 7);
    if (day >= dayLimit && !seenDays.has(day)) {
      seenDays.add(day);
      keep.add(f.id);
    }
    if (month >= monthStart && !seenMonths.has(month)) {
      seenMonths.add(month);
      keep.add(f.id);
    }
  }
  return sorted.filter((f) => !keep.has(f.id)).map((f) => f.id);
}

export type BackupSummary = { leaves: number; workDays: number; comp: number; annual: number; startDate: string };
export function summarizeBackup(data: Data, asOf: string): BackupSummary {
  const b = balances(data, asOf);
  return { leaves: data.leaves.length, workDays: data.work.length, comp: b.comp, annual: b.annual, startDate: data.startDate };
}
export const hasUserData = (data: Data) =>
  !!data.startDate || data.work.length > 0 || data.leaves.length > 0 || data.shifts.length > 0 || data.openings.length > 0 || data.annual.length > 0 || data.holidays.length > 0;
