import type { Reminder } from './reminders';

/** Notification permission as seen by Android: granted, can be asked, or blocked in the system settings. */
export type NotifyStatus = 'granted' | 'ask' | 'blocked';
export type ReminderBridge = {
  notificationStatus(): string;
  requestNotifications(id: string): void;
  openNotificationSettings(): void;
  setReminders(json: string): boolean;
};
type Win = Window & { MesCongesAndroid?: Partial<ReminderBridge>; __mesCongesNative?: { resolve(id: string, status: number, body: string, error: string | null): void } };
const asStatus = (v: unknown): NotifyStatus => (v === 'granted' || v === 'ask' ? v : 'blocked');

export class NativeReminders {
  private counter = 0;
  private last = '';
  constructor(private bridge: ReminderBridge, private win: Win) {}
  status(): NotifyStatus {
    try { return asStatus(this.bridge.notificationStatus()); } catch { return 'blocked'; }
  }
  /** Shows the Android permission dialog (Android 13+); resolves with the resulting status. */
  request(timeoutMs = 120_000): Promise<NotifyStatus> {
    const id = `n${Date.now().toString(36)}-${++this.counter}`;
    return new Promise((resolve) => {
      const previous = this.win.__mesCongesNative;
      const done = (s: NotifyStatus) => { clearTimeout(timer); if (this.win.__mesCongesNative === hook) this.win.__mesCongesNative = previous; resolve(s); };
      const timer = setTimeout(() => done(this.status()), timeoutMs);
      const hook = { resolve: (rid: string, status: number, body: string, error: string | null) => {
        if (rid !== id) return previous?.resolve(rid, status, body, error);
        done(asStatus(body));
      } };
      this.win.__mesCongesNative = hook;
      try { this.bridge.requestNotifications(id); } catch { done(this.status()); }
    });
  }
  openSettings() { try { this.bridge.openNotificationSettings(); } catch { /* Settings unavailable. */ } }
  /** Replace the scheduled notifications (skipped when unchanged). */
  set(reminders: Reminder[]): boolean {
    const json = JSON.stringify(reminders);
    if (json === this.last) return true;
    try { const ok = this.bridge.setReminders(json) !== false; if (ok) this.last = json; return ok; } catch { return false; }
  }
}

let shared: NativeReminders | null | undefined;
export function nativeReminders(win?: Window): NativeReminders | null {
  const global = win === undefined;
  if (global && shared !== undefined) return shared;
  const target = (win ?? (typeof window !== 'undefined' ? window : undefined)) as Win | undefined;
  const bridge = target?.MesCongesAndroid;
  const ok = !!bridge && ['notificationStatus', 'requestNotifications', 'openNotificationSettings', 'setReminders'].every((k) => typeof (bridge as Record<string, unknown>)[k] === 'function');
  const result = ok && target ? new NativeReminders(bridge as ReminderBridge, target) : null;
  if (global) shared = result;
  return result;
}
