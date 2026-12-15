import { afterEach, describe, expect, it, vi } from 'vitest';
import { BackupError } from './drive-backup';
import { NativeGoogle, nativeGoogle, type NativeGoogleBridge } from './native-google';

type Win = Window & { __mesCongesNative?: { resolve(id: string, status: number, body: string, error: string | null): void }; MesCongesAndroid?: Partial<NativeGoogleBridge> };
function fakeWindow(bridge?: Partial<NativeGoogleBridge>): Win {
  return { MesCongesAndroid: bridge } as unknown as Win;
}
afterEach(() => vi.useRealTimers());

describe('pont Google natif (APK)', () => {
  it('est absent dans un navigateur ordinaire', () => {
    expect(nativeGoogle(fakeWindow())).toBeNull();
    expect(nativeGoogle(fakeWindow({ saveBackup() {} } as unknown as NativeGoogleBridge))).toBeNull();
  });

  it('transmet la requête Drive sans jeton et reçoit la réponse de Java', async () => {
    const win = fakeWindow();
    const sent: string[][] = [];
    const bridge: NativeGoogleBridge = {
      googleAccount: () => 'moi@gmail.com',
      connectGoogle: () => {},
      disconnectGoogle: () => {},
      driveRequest: (id, method, url, contentType, body) => {
        sent.push([method, url, contentType, body]);
        setTimeout(() => win.__mesCongesNative!.resolve(id, 200, '{"files":[]}', null), 0);
      },
    };
    const google = new NativeGoogle(bridge, win);
    expect(google.account()).toBe('moi@gmail.com');
    await expect(google.request('GET', 'https://www.googleapis.com/drive/v3/files')).resolves.toEqual({ status: 200, body: '{"files":[]}' });
    expect(sent[0]).toEqual(['GET', 'https://www.googleapis.com/drive/v3/files', '', '']);
  });

  it('convertit les erreurs natives (annulation, consentement, réseau)', async () => {
    const win = fakeWindow();
    let next = 'cancelled';
    const bridge: NativeGoogleBridge = {
      googleAccount: () => '',
      connectGoogle: (id) => setTimeout(() => win.__mesCongesNative!.resolve(id, 0, '', next), 0) as unknown as void,
      disconnectGoogle: () => {},
      driveRequest: (id) => setTimeout(() => win.__mesCongesNative!.resolve(id, 0, '', 'auth:UNREGISTERED_ON_API_CONSOLE'), 0) as unknown as void,
    };
    const google = new NativeGoogle(bridge, win);
    expect(google.account()).toBeNull();
    await expect(google.connect()).rejects.toMatchObject({ code: 'cancelled' });
    next = 'consent-required';
    await expect(google.connect()).rejects.toMatchObject({ code: 'consent-required' });
    const error = await google.request('GET', 'https://www.googleapis.com/drive/v3/files').catch((e) => e);
    expect(error).toBeInstanceOf(BackupError);
    expect(error.code).toBe('auth');
    expect(error.message).toContain('UNREGISTERED_ON_API_CONSOLE');
  });

  it('abandonne une requête sans réponse', async () => {
    vi.useFakeTimers();
    const win = fakeWindow();
    const google = new NativeGoogle({ googleAccount: () => '', connectGoogle() {}, disconnectGoogle() {}, driveRequest() {} }, win);
    const pending = google.request('GET', 'https://www.googleapis.com/drive/v3/files').catch((e) => e.code);
    await vi.advanceTimersByTimeAsync(121_000);
    expect(await pending).toBe('timeout');
    // Une réponse tardive est ignorée sans erreur.
    expect(() => win.__mesCongesNative!.resolve('inconnu', 200, '', null)).not.toThrow();
  });
});
