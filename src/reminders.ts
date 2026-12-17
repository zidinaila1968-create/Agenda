import { addDays, availableCredits, dateValid, holidayName, needsWorkPrompt, num, type Data } from './domain';
import { translate, type Lang } from './i18n';

/** A phone notification at a local date and time (Android shows it even when the app is closed). */
export type Reminder = { key: string; date: string; hour: number; minute: number; title: string; text: string };
export type ReminderPrefs = { workDays: boolean; expiry: boolean };
export const REMINDER_PREFS_KEY = 'mes-conges-reminders-v1';
export const REMINDER_PROMPT_KEY = 'mes-conges-reminder-prompt';
export const DEFAULT_PREFS: ReminderPrefs = { workDays: true, expiry: true };
export const WORK_HOUR = 18;
export const EXPIRY_HOUR = 9;
export const EXPIRY_OFFSETS = [30, 7];
const HORIZON_DAYS = 60;
const MAX_REMINDERS = 80;

type StorageLike = Pick<Storage, 'getItem' | 'setItem'>;
export function readReminderPrefs(storage: StorageLike): ReminderPrefs {
  try {
    const v = JSON.parse(storage.getItem(REMINDER_PREFS_KEY) ?? 'null') as Partial<ReminderPrefs> | null;
    return { workDays: v?.workDays !== false, expiry: v?.expiry !== false };
  } catch {
    return { ...DEFAULT_PREFS };
  }
}
export function writeReminderPrefs(storage: StorageLike, prefs: ReminderPrefs) {
  try { storage.setItem(REMINDER_PREFS_KEY, JSON.stringify(prefs)); } catch { /* Preference kept for this session only. */ }
}

const dmy = (iso: string) => `${iso.slice(8, 10)}/${iso.slice(5, 7)}/${iso.slice(0, 4)}`;
const daysBetween = (a: string, b: string) => Math.round((Date.parse(b + 'T00:00:00Z') - Date.parse(a + 'T00:00:00Z')) / 86_400_000);

function workReminder(data: Data, date: string, lang: Lang): Reminder {
  const holiday = holidayName(data, date);
  const ar = lang === 'ar';
  if (holiday) {
    return { key: `work:${date}`, date, hour: WORK_HOUR, minute: 0,
      title: ar ? translate(holiday) : holiday,
      text: ar ? 'يوم عطلة رسمية: هل عملت اليوم؟ اضغط لتسجيله.' : 'Jour férié : avez-vous travaillé aujourd’hui ? Touchez pour l’enregistrer.' };
  }
  return { key: `work:${date}`, date, hour: WORK_HOUR, minute: 0,
    title: ar ? 'هل عملت اليوم؟' : 'Dimanche travaillé ?',
    text: ar ? 'اليوم الأحد: إن عملت، اضغط لتسجيله وكسب يومين راحة.' : 'Si vous avez travaillé aujourd’hui, touchez pour l’enregistrer (+2 jours de repos).' };
}

/** The day count is only written when it cannot change much before the reminder (60 days). */
const EXACT_DAYS = 60;
function expiryReminder(expiry: string, days: number | null, offset: number, at: string, lang: Lang): Reminder {
  const ar = lang === 'ar';
  const amountAr = days === null ? 'أيام من رصيدك' : `${num(days)} يوم من رصيدك`;
  const amountFr = days === null ? 'Des jours de votre solde' : `${num(days)} j de votre solde`;
  return { key: `exp:${expiry}:${offset}`, date: at, hour: EXPIRY_HOUR, minute: 0,
    title: ar ? 'أيام عطلة ستضيع قريباً' : 'Congés bientôt perdus',
    text: ar
      ? `${amountAr} تنتهي في ${dmy(expiry)} (بعد ${offset} يوماً). فكّر في أخذها.`
      : `${amountFr} expirent le ${dmy(expiry)} (dans ${offset} jours). Pensez à les poser.` };
}

/**
 * Upcoming notifications from today: Sundays and public holidays not yet recorded (18:00), and
 * balances which expire in 30 and 7 days (09:00). Recomputed after every change, so a day recorded
 * or a leave taken removes its reminder.
 */
export function planReminders(data: Data, today: string, prefs: ReminderPrefs, lang: Lang = 'fr'): Reminder[] {
  if (!dateValid(today)) return [];
  const out: Reminder[] = [];
  if (prefs.workDays && data.startDate) {
    for (let i = 0; i <= HORIZON_DAYS; i++) {
      const date = addDays(today, i);
      if (date >= data.startDate && needsWorkPrompt(data, date)) out.push(workReminder(data, date, lang));
    }
  }
  if (prefs.expiry) {
    const byExpiry = new Map<string, number>();
    for (const c of availableCredits(data, today)) {
      if (c.expiry && c.available > 0) byExpiry.set(c.expiry, (byExpiry.get(c.expiry) ?? 0) + c.available);
    }
    for (const [expiry, days] of byExpiry) {
      for (const offset of EXPIRY_OFFSETS) {
        const at = addDays(expiry, -offset);
        if (at >= today && daysBetween(today, at) <= 400) out.push(expiryReminder(expiry, daysBetween(today, at) <= EXACT_DAYS ? days : null, offset, at, lang));
      }
    }
  }
  const at = (r: Reminder) => `${r.date} ${String(r.hour).padStart(2, '0')}:${String(r.minute).padStart(2, '0')}`;
  return out.sort((a, b) => at(a).localeCompare(at(b))).slice(0, MAX_REMINDERS);
}
