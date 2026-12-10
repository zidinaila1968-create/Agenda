import { BackupError, type BackupErrorCode, type DriveResponse, type DriveTransport } from './drive-backup';

/**
 * Bridge exposed by the Android shell (MainActivity). The Google access token never
 * reaches JavaScript: Java adds it to an allow-listed Drive request and returns the
 * response. Results come back through window.__mesCongesNative.resolve(...).
 */
export type NativeGoogleBridge = {
  googleAccount(): string;
  connectGoogle(requestId: string): void;
  disconnectGoogle(): void;
  driveRequest(requestId: string, method: string, url: string, contentType: string, body: string): void;
};
type Waiter = { resolve: (r: DriveResponse) => void; reject: (e: Error) => void; timer: ReturnType<typeof setTimeout> };
type NativeWindow = Window & {
  MesCongesAndroid?: Partial<NativeGoogleBridge>;
  __mesCongesNative?: { resolve(id: string, status: number, body: string, error: string | null): void };
};

const CODES: BackupErrorCode[] = ['cancelled', 'consent-required', 'auth', 'network', 'not-connected', 'unavailable', 'timeout'];
function nativeError(error: string): BackupError {
  const [code, ...detail] = error.split(':');
  return new BackupError((CODES as string[]).includes(code) ? (code as BackupErrorCode) : 'auth', detail.join(':').trim() || undefined);
}

export class NativeGoogle implements DriveTransport {
  private waiters = new Map<string, Waiter>();
  private counter = 0;

  constructor(private readonly bridge: NativeGoogleBridge, win: NativeWindow) {
    const previous = win.__mesCongesNative;
    win.__mesCongesNative = {
      resolve: (id, status, body, error) => {
        const waiter = this.waiters.get(id);
        if (!waiter) return previous?.resolve(id, status, body, error);
        this.waiters.delete(id);
        clearTimeout(waiter.timer);
        if (error) waiter.reject(nativeError(error));
        else waiter.resolve({ status, body });
      },
    };
  }

  private call(timeoutMs: number, start: (id: string) => void): Promise<DriveResponse> {
    const id = `r${Date.now().toString(36)}-${++this.counter}`;
    return new Promise<DriveResponse>((resolve, reject) => {
      const timer = setTimeout(() => {
        this.waiters.delete(id);
        reject(new BackupError('timeout'));
      }, timeoutMs);
      this.waiters.set(id, { resolve, reject, timer });
      try {
        start(id);
      } catch {
        clearTimeout(timer);
        this.waiters.delete(id);
        reject(new BackupError('unavailable'));
      }
    });
  }

  account(): string | null {
    try {
      return this.bridge.googleAccount() || null;
    } catch {
      return null;
    }
  }

  /** Opens the system account chooser, then Google's consent screen if needed. Resolves to the e-mail. */
  async connect(): Promise<string> {
    const res = await this.call(5 * 60_000, (id) => this.bridge.connectGoogle(id));
    return res.body;
  }

  disconnect(): void {
    try {
      this.bridge.disconnectGoogle();
    } catch {
      /* Nothing stored natively. */
    }
  }

  request(method: 'GET' | 'POST' | 'DELETE', url: string, init: { contentType?: string; body?: string } = {}): Promise<DriveResponse> {
    return this.call(120_000, (id) => this.bridge.driveRequest(id, method, url, init.contentType ?? '', init.body ?? ''));
  }
}

let shared: NativeGoogle | null | undefined;
/** The Android bridge if this page runs inside the APK; null in a normal browser. */
export function nativeGoogle(win: Window = window): NativeGoogle | null {
  const global = typeof window !== 'undefined' && win === window;
  if (shared !== undefined && global) return shared;
  const bridge = (win as NativeWindow).MesCongesAndroid;
  const ok = !!bridge && ['googleAccount', 'connectGoogle', 'disconnectGoogle', 'driveRequest'].every((k) => typeof (bridge as Record<string, unknown>)[k] === 'function');
  const result = ok ? new NativeGoogle(bridge as NativeGoogleBridge, win as NativeWindow) : null;
  if (global) shared = result;
  return result;
}
