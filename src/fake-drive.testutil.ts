import type { DriveResponse, DriveTransport } from './drive-backup';

type StoredFile = { id: string; name: string; createdTime: string; content: string };
const json = (status: number, value: unknown): DriveResponse => ({ status, body: JSON.stringify(value) });

/** In-memory imitation of the Drive v3 REST calls used by DriveBackupStore (test only). */
export class FakeDrive implements DriveTransport {
  files: StoredFile[] = [];
  calls: { method: string; url: string }[] = [];
  /** Responses returned instead of the normal behaviour, in order. */
  failures: (DriveResponse | Error)[] = [];
  pageSize = 3;
  private next = 0;
  clock = () => new Date().toISOString();
  /** Called during an upload, before it completes (to simulate concurrent edits). */
  onUpload?: () => void;

  add(name: string, createdTime: string, content = '{}') {
    const id = `file-${++this.next}`;
    this.files.push({ id, name, createdTime, content });
    return id;
  }

  async request(method: 'GET' | 'POST' | 'DELETE', url: string, init: { contentType?: string; body?: string } = {}): Promise<DriveResponse> {
    this.calls.push({ method, url });
    const failure = this.failures.shift();
    if (failure instanceof Error) throw failure;
    if (failure) return failure;
    const u = new URL(url);
    if (method === 'POST' && u.pathname === '/upload/drive/v3/files') {
      const boundary = /boundary=(.+)$/.exec(init.contentType ?? '')?.[1];
      if (!boundary) return json(400, { error: { message: 'no boundary' } });
      const parts = (init.body ?? '').split(`--${boundary}`).slice(1, 3).map((p) => p.split('\r\n\r\n').slice(1).join('\r\n\r\n').replace(/\r\n$/, ''));
      const meta = JSON.parse(parts[0]) as { name: string; parents: string[] };
      if (meta.parents?.[0] !== 'appDataFolder') return json(400, { error: { message: 'wrong folder' } });
      this.onUpload?.();
      const id = this.add(meta.name, this.clock(), parts[1]);
      return json(200, { id, name: meta.name, createdTime: this.files.find((f) => f.id === id)!.createdTime, size: String(parts[1].length) });
    }
    const match = /^\/drive\/v3\/files(?:\/([^/]+))?$/.exec(u.pathname);
    if (!match) return json(404, { error: { message: 'unknown endpoint' } });
    const id = match[1] && decodeURIComponent(match[1]);
    if (method === 'GET' && !id) {
      if (u.searchParams.get('spaces') !== 'appDataFolder') return json(400, { error: { message: 'space' } });
      const prefix = /name contains '([^']+)'/.exec(u.searchParams.get('q') ?? '')?.[1] ?? '';
      const all = this.files.filter((f) => f.name.includes(prefix)).sort((a, b) => b.createdTime.localeCompare(a.createdTime));
      const start = Number(u.searchParams.get('pageToken') ?? '0');
      const page = all.slice(start, start + this.pageSize);
      const more = start + this.pageSize < all.length;
      return json(200, { files: page.map((f) => ({ id: f.id, name: f.name, createdTime: f.createdTime, size: String(f.content.length) })), ...(more ? { nextPageToken: String(start + this.pageSize) } : {}) });
    }
    const file = this.files.find((f) => f.id === id);
    if (!file) return json(404, { error: { message: 'File not found' } });
    if (method === 'GET' && u.searchParams.get('alt') === 'media') return { status: 200, body: file.content };
    if (method === 'DELETE') {
      this.files = this.files.filter((f) => f.id !== id);
      return { status: 204, body: '' };
    }
    return json(400, { error: { message: 'unsupported' } });
  }
}
