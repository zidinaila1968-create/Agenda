// @vitest-environment jsdom
import React from 'react';
import { readFileSync } from 'node:fs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { emptyData, holidayName, indicativeHolidays, islamicEstimates, isOfficialHoliday, OFFICIAL_MAX_SHIFT, setOfficialIslamic, type Data } from './domain';
import { HOLIDAYS_KEY, applyCachedHolidays, parseHolidayList, readHolidayCache, refreshHolidays } from './holiday-updates';
import { planReminders, readReminderPrefs, REMINDER_PREFS_KEY, type Reminder } from './reminders';
import { NativeReminders, type ReminderBridge } from './native-reminders';
import { applyLanguage } from './i18n';

type NativeWin = Window & { MesCongesAndroid?: Partial<ReminderBridge>; __mesCongesNative?: { resolve(id: string, s: number, b: string, e: string | null): void } };
const win = window as NativeWin;
const scheduled: Reminder[][] = [];
let status = 'ask';
win.MesCongesAndroid = {
  notificationStatus: () => status,
  requestNotifications: (id: string) => { setTimeout(() => { status = 'granted'; win.__mesCongesNative?.resolve(id, 200, 'granted', null); }, 0); },
  openNotificationSettings: () => undefined,
  setReminders: (json: string) => { scheduled.push(JSON.parse(json)); return true; },
};
const { App } = await import('./main');
const { STORAGE_KEY } = await import('./storage');

beforeEach(() => { localStorage.clear(); setOfficialIslamic({}); scheduled.length = 0; status = 'ask'; });
afterEach(() => { cleanup(); vi.useRealTimers(); localStorage.clear(); setOfficialIslamic({}); });

const data = (patch: Partial<Data> = {}): Data => ({ ...emptyData(), startDate: '2015-01-01', annualRate: 2.5, ...patch });

describe('dates officielles des fêtes religieuses', () => {
  it('remplace une estimation par la date officielle et l’indique', () => {
    expect(holidayName(emptyData(), '2027-03-09')).toBe('Aïd el-Fitr');
    setOfficialIslamic({ '2027-03-09': '2027-03-10' });
    expect(holidayName(emptyData(), '2027-03-09')).toBeUndefined();
    expect(holidayName(emptyData(), '2027-03-12')).toBe('Aïd el-Fitr (3e jour)');
    const fitr = indicativeHolidays(emptyData(), 2027).find((h) => h.name === 'Aïd el-Fitr')!;
    expect(fitr.date).toBe('2027-03-10');
    expect(isOfficialHoliday(fitr.id)).toBe(true);
  });
  it('ignore une correction trop éloignée de l’estimation ou mal formée', () => {
    setOfficialIslamic({ '2027-03-09': '2027-04-09', '2027-05-16': 'demain', 'x': '2027-05-17' });
    expect(holidayName(emptyData(), '2027-03-09')).toBe('Aïd el-Fitr');
    expect(holidayName(emptyData(), '2027-05-16')).toBe('Aïd el-Idha');
  });
  it('la liste publiée (docs/holidays.json) est valide et ne corrige que des estimations existantes', () => {
    const list = parseHolidayList(readFileSync('docs/holidays.json', 'utf8'));
    expect(list).not.toBeNull();
    const estimates = new Set(Array.from({ length: 26 }, (_, i) => islamicEstimates(2020 + i).map(([, d]) => d)).flat());
    for (const [estimate, official] of Object.entries(list!.official)) {
      expect(estimates.has(estimate), `${estimate} n’est pas une date estimée`).toBe(true);
      expect(Math.abs(Date.parse(official) - Date.parse(estimate)) / 86_400_000).toBeLessThanOrEqual(OFFICIAL_MAX_SHIFT);
    }
  });
  it('télécharge au plus une fois par jour, garde la dernière liste valide et réessaie après une panne réseau', async () => {
    const body = JSON.stringify({ format: 1, updated: '2027-03-08', official: { '2027-03-09': '2027-03-10' } });
    const now = Date.parse('2027-03-08T20:00:00Z');
    expect(await refreshHolidays(localStorage, async () => null, now)).toBeNull();
    expect(readHolidayCache(localStorage).checkedAt).toBeUndefined();
    const changed = await refreshHolidays(localStorage, async () => body, now);
    expect(changed?.official).toEqual({ '2027-03-09': '2027-03-10' });
    expect(holidayName(emptyData(), '2027-03-10')).toBe('Aïd el-Fitr');
    const download = vi.fn(async () => body);
    expect(await refreshHolidays(localStorage, download, now + 3_600_000)).toBeNull();
    expect(download).not.toHaveBeenCalled();
    expect(await refreshHolidays(localStorage, async () => '{"format":2}', now + 2 * 86_400_000)).toBeNull();
    expect(readHolidayCache(localStorage).list?.updated).toBe('2027-03-08');
    setOfficialIslamic({});
    applyCachedHolidays(localStorage);
    expect(holidayName(emptyData(), '2027-03-10')).toBe('Aïd el-Fitr');
    localStorage.setItem(HOLIDAYS_KEY, '{abîmé');
    expect(applyCachedHolidays(localStorage)).toBeUndefined();
    expect(holidayName(emptyData(), '2027-03-09')).toBe('Aïd el-Fitr');
  });
});

describe('rappels planifiés', () => {
  it('rappelle les dimanches et fêtes non enregistrés à 18 h, sans les jours déjà traités', () => {
    const d = data({
      work: [{ id: 'w', date: '2026-12-06', type: 'sunday', hours: 12 }],
      leaves: [{ id: 'l', start: '2026-12-12', end: '2026-12-14', days: 3, comp: 0, annual: 3, allocations: [] }],
      dismissed: ['2026-12-20'],
      shifts: [{ month: '2027-01', count: 10 }],
    });
    const work = planReminders(d, '2026-12-01', { workDays: true, expiry: false }).filter((r) => r.key.startsWith('work:'));
    // 60 days ahead; January 2027 is a shifts month (Sundays included in the shifts).
    expect(work.map((r) => r.date)).toEqual(['2026-12-17', '2026-12-27', '2027-01-01']);
    expect(work.every((r) => r.hour === 18 && r.minute === 0)).toBe(true);
    expect(work[0]).toMatchObject({ title: 'Fête de la Révolution' });
    expect(work[1]).toMatchObject({ title: 'Dimanche travaillé ?' });
  });
  it('prévient 30 et 7 jours avant l’expiration d’un solde, à 9 h, en totalisant les jours', () => {
    const d = data({ startDate: '2024-01-01' });
    const exp = planReminders(d, '2026-11-20', { workDays: false, expiry: true });
    expect(exp.map((r) => [r.key, r.date, r.hour])).toEqual([['exp:2026-12-31:30', '2026-12-01', 9], ['exp:2026-12-31:7', '2026-12-24', 9], ['exp:2027-12-31:30', '2027-12-01', 9], ['exp:2027-12-31:7', '2027-12-24', 9]]);
    expect(exp[0].text).toBe('30 j de votre solde expirent le 31/12/2026 (dans 30 jours). Pensez à les poser.');
    expect(exp[2].text).toBe('Des jours de votre solde expirent le 31/12/2027 (dans 30 jours). Pensez à les poser.');
    expect(planReminders(d, '2026-12-28', { workDays: false, expiry: true }).map((r) => r.key)).toEqual(['exp:2027-12-31:30', 'exp:2027-12-31:7']);
  });
  it('écrit les rappels en arabe et respecte les préférences', () => {
    const d = data();
    const ar = planReminders(d, '2026-12-17', { workDays: true, expiry: true }, 'ar');
    expect(ar[0]).toMatchObject({ title: 'عيد الثورة', text: 'يوم عطلة رسمية: هل عملت اليوم؟ اضغط لتسجيله.' });
    expect(planReminders(d, '2026-12-17', { workDays: false, expiry: false })).toEqual([]);
    expect(planReminders(emptyData(), '2026-12-17', { workDays: true, expiry: true })).toEqual([]);
    localStorage.setItem(REMINDER_PREFS_KEY, '{oops');
    expect(readReminderPrefs(localStorage)).toEqual({ workDays: true, expiry: true });
  });
  it('n’envoie au téléphone qu’une liste modifiée', () => {
    const bridge = { notificationStatus: () => 'granted', requestNotifications: () => undefined, openNotificationSettings: () => undefined, setReminders: vi.fn(() => true) };
    const r = new NativeReminders(bridge, win);
    const list = planReminders(data(), '2026-12-17', { workDays: true, expiry: true });
    r.set(list); r.set(list); r.set([]);
    expect(bridge.setReminders).toHaveBeenCalledTimes(2);
    expect(r.status()).toBe('granted');
  });
});

describe('interface des rappels (application Android)', () => {
  it('invite une fois à activer les rappels, demande l’autorisation puis planifie', async () => {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(data()));
    render(<App />);
    expect(scheduled.at(-1)!.some((r) => r.key.startsWith('work:'))).toBe(true);
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Activer les rappels' })); });
    await act(async () => { await new Promise((r) => setTimeout(r, 5)); });
    expect(screen.queryByRole('button', { name: 'Activer les rappels' })).toBeNull();
    expect(localStorage.getItem('mes-conges-reminder-prompt')).toBe('1');
  });
  it('permet de désactiver chaque type de rappel dans Paramètres', async () => {
    status = 'granted';
    localStorage.setItem(STORAGE_KEY, JSON.stringify(data()));
    render(<App />);
    expect(screen.queryByRole('button', { name: 'Activer les rappels' })).toBeNull();
    fireEvent.click(screen.getAllByRole('button', { name: /Paramètres/ })[0]);
    expect(screen.getByText('Notifications autorisées.')).toBeTruthy();
    fireEvent.click(screen.getByLabelText(/Dimanches et jours fériés non enregistrés/));
    expect(JSON.parse(localStorage.getItem(REMINDER_PREFS_KEY)!)).toEqual({ workDays: false, expiry: true });
    expect(scheduled.at(-1)!.some((r) => r.key.startsWith('work:'))).toBe(false);
  });
  it('propose les réglages du téléphone quand les notifications sont bloquées', () => {
    status = 'blocked';
    localStorage.setItem(STORAGE_KEY, JSON.stringify(data()));
    const open = vi.spyOn(win.MesCongesAndroid!, 'openNotificationSettings');
    render(<App />);
    fireEvent.click(screen.getAllByRole('button', { name: /Paramètres/ })[0]);
    fireEvent.click(screen.getByRole('button', { name: 'Ouvrir les réglages du téléphone' }));
    expect(open).toHaveBeenCalled();
  });
  it('carte des rappels et invitation entièrement traduites en arabe', async () => {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(data()));
    render(<App />);
    applyLanguage('ar');
    await act(async () => { await Promise.resolve(); });
    const invite = document.querySelector('.reminder-invite')!;
    expect(invite.textContent).not.toMatch(/[A-Za-zÀ-ÿ]{3,}/);
    fireEvent.click(Array.from(document.querySelectorAll('.nav-item')).find((b) => b.textContent?.includes('الإعدادات'))!);
    await act(async () => { await Promise.resolve(); });
    const panel = document.querySelector('.reminders-panel')!;
    expect(panel.textContent).not.toMatch(/[A-Za-zÀ-ÿ]{3,}/);
    applyLanguage('fr');
  });
});
