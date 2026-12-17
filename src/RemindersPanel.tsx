import { useState } from 'react';
import type { NativeReminders, NotifyStatus } from './native-reminders';
import { EXPIRY_HOUR, WORK_HOUR, type ReminderPrefs } from './reminders';

type Props = {
  bridge: NativeReminders | null;
  status: NotifyStatus | null;
  onStatus: (s: NotifyStatus) => void;
  prefs: ReminderPrefs;
  onPrefs: (p: ReminderPrefs) => void;
};

/** Ask for the Android permission, or send the user to the system settings when it is blocked. */
export function useEnableReminders(bridge: NativeReminders | null, onStatus: (s: NotifyStatus) => void) {
  const [busy, setBusy] = useState(false);
  async function enable() {
    if (!bridge || busy) return;
    const current = bridge.status();
    if (current === 'blocked') { bridge.openSettings(); return; }
    if (current === 'granted') { onStatus(current); return; }
    setBusy(true);
    try { onStatus(await bridge.request()); } finally { setBusy(false); }
  }
  return { enable, busy };
}

/** Settings card: phone notifications for Sundays / public holidays and expiring balances. */
export function RemindersPanel({ bridge, status, onStatus, prefs, onPrefs }: Props) {
  const { enable, busy } = useEnableReminders(bridge, onStatus);
  if (!bridge) return <p>Les rappels sur le téléphone sont disponibles dans l’application Android.</p>;
  return (
    <div className="reminders-panel">
      <p>Le téléphone vous prévient, même application fermée.</p>
      {status === 'granted'
        ? <p className="status-ok" role="status">Notifications autorisées.</p>
        : <div className="settings-buttons">
            <p className="muted">{status === 'blocked' ? 'Les notifications sont désactivées pour cette application dans les réglages du téléphone.' : 'Autorisez les notifications pour recevoir les rappels.'}</p>
            <button type="button" className="primary" onClick={enable} disabled={busy}>{status === 'blocked' ? 'Ouvrir les réglages du téléphone' : 'Autoriser les notifications'}</button>
          </div>}
      <label className="check-field"><input type="checkbox" checked={prefs.workDays} onChange={(e) => onPrefs({ ...prefs, workDays: e.target.checked })} /> {`Dimanches et jours fériés non enregistrés : « Avez-vous travaillé ? » à ${WORK_HOUR} h`}</label>
      <label className="check-field"><input type="checkbox" checked={prefs.expiry} onChange={(e) => onPrefs({ ...prefs, expiry: e.target.checked })} /> {`Congés qui vont expirer : 30 jours et 7 jours avant, à ${EXPIRY_HOUR} h`}</label>
    </div>
  );
}

/** One-time invitation on the dashboard. */
export function ReminderInvite({ bridge, onStatus, onClose }: { bridge: NativeReminders; onStatus: (s: NotifyStatus) => void; onClose: () => void }) {
  const { enable, busy } = useEnableReminders(bridge, (s) => { onStatus(s); if (s === 'granted') onClose(); });
  return (
    <section className="panel reminder-invite" aria-label="Rappels">
      <p><strong>Ne perdez plus de jours.</strong> Recevez un rappel le dimanche et les jours fériés, et avant qu’un solde n’expire.</p>
      <div className="settings-buttons">
        <button type="button" className="primary" onClick={enable} disabled={busy}>Activer les rappels</button>
        <button type="button" className="text-button" onClick={onClose}>Non merci</button>
      </div>
    </section>
  );
}
