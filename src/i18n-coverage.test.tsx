// @vitest-environment jsdom
import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { App } from './main';
import { STORAGE_KEY } from './storage';
import { applyLanguage, translate } from './i18n';
import { buildLeave, emptyData } from './domain';

const BRANDS = /Google Drive|Google Cloud|Google|Drive|JSON|CSV|Excel|PDF|APK|Truecaller|WhatsApp|Android|Umm al-Qura|SHA-1|API|Mes Congés|Ancien|Dimanche/g; // brand names and user data
const ALLOWED = { test: (t: string) => !/[A-Za-zÀ-ÿ]{2,}/.test(t.replace(BRANDS, '')) };
function leftovers(): string[] {
  const out = new Set<string>();
  const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  for (let n = walker.nextNode(); n; n = walker.nextNode()) {
    const el = n.parentElement!;
    if (el.closest('[data-no-translate],script,style')) continue;
    const t = (n.nodeValue ?? '').trim();
    if (t && /[A-Za-zÀ-ÿ]{2,}/.test(t) && !ALLOWED.test(t)) out.add(t);
  }
  document.querySelectorAll('[aria-label],[placeholder],[title]').forEach(el => {
    if (el.closest('[data-no-translate]')) return;
    for (const a of ['aria-label', 'placeholder', 'title']) { const v = el.getAttribute(a); if (v && /[A-Za-zÀ-ÿ]{3,}/.test(v) && !ALLOWED.test(v)) out.add(`@${a}: ${v}`); }
  });
  return [...out];
}

beforeEach(() => { localStorage.clear(); vi.useFakeTimers(); vi.setSystemTime(new Date('2026-11-30T12:00:00Z')); });
afterEach(() => { cleanup(); vi.useRealTimers(); localStorage.clear(); });

describe('interface arabe', () => {
  it('traduit les dates et les phrases variables', () => {
    expect(translate('Du 02 nov. 2026 au 05 nov. 2026')).toBe('من 02 نوفمبر 2026 إلى 05 نوفمبر 2026');
    expect(translate('Congé annuel 2025')).toBe('عطلة سنوية 2025');
    expect(translate('Fête de l’Indépendance · Aïd el-Fitr')).toBe('عيد الاستقلال · عيد الفطر');
    expect(translate('texte inconnu')).toBe('texte inconnu');
  });
  it('traduit la carte de bienvenue et le rappel du dimanche', async () => {
    vi.setSystemTime(new Date('2026-11-29T12:00:00Z'));
    render(<App />);
    applyLanguage('ar');
    await act(async () => { await Promise.resolve(); });
    expect(screen.getByText('مرحباً! لنضبط أرصدتك')).toBeTruthy();
    expect(leftovers()).toEqual([]);
  });
  it('ne laisse aucun texte français visible sur les pages principales', async () => {
    const data = emptyData(); data.startDate = '2018-03-01'; data.seniorityAuto = true; data.annualRate = 1;
    data.work = [{ id: 'w', date: '2026-11-01', type: 'sunday', hours: 12, name: 'Dimanche' } as never];
    data.openings = [{ id: 'o', date: '2025-06-01', days: 2, note: 'Ancien' } as never];
    data.shifts = [{ month: '2026-10', count: 12 } as never];
    const leave = buildLeave(data, '2026-12-01', 2, 1, 1, '2026-11-30');
    data.leaves = [leave as never];
    localStorage.setItem(STORAGE_KEY, JSON.stringify(data));
    render(<App />);
    applyLanguage('ar');
    expect(document.documentElement.dir).toBe('rtl');
    const found: Record<string, string[]> = {};
    const pages = ['Tableau de bord', 'Calendrier', 'Historique', 'Congés annuels', 'Jours fériés', 'Rapports', 'Paramètres'];
    for (const page of pages) {
      const nav = Array.from(document.querySelectorAll('.nav-item')).find(b => b.textContent?.includes(translate(page)));
      await act(async () => { fireEvent.click(nav as Element); });
      await act(async () => { await Promise.resolve(); });
      found[page] = leftovers();
    }
    const go = async (page: string) => { const nav = Array.from(document.querySelectorAll('.nav-item')).find(b => b.textContent?.includes(translate(page))); await act(async () => { fireEvent.click(nav as Element); }); };
    const modals: [string, string, string][] = [
      ['leave', 'Tableau de bord', 'Poser un congé'], ['work', 'Tableau de bord', 'Enregistrer un dimanche'], ['shift', 'Tableau de bord', 'Ajouter des shifts'],
      ['opening', 'Historique', 'Ajouter'], ['annual', 'Congés annuels', 'Ajouter un solde'], ['months', 'Congés annuels', 'Mois travaillés'],
      ['start', 'Paramètres', 'Modifier la date'], ['holiday', 'Jours fériés', 'Ajouter une fête'],
    ];
    for (const [name, page, label] of modals) {
      await go(page);
      const button = screen.queryAllByRole('button').find(b => b.textContent?.trim() === translate(label) || b.querySelector('strong')?.textContent?.trim() === translate(label));
      if (!button) continue;
      await act(async () => { fireEvent.click(button); });
      found[`modal ${name}`] = leftovers();
      const close = Array.from(document.querySelectorAll('button')).find(b => b.getAttribute('aria-label') === translate('Fermer'));
      if (close) await act(async () => { fireEvent.click(close); });
    }
    expect(Object.keys(found).filter(k => k.startsWith('modal')).sort()).toEqual(['modal annual', 'modal holiday', 'modal leave', 'modal months', 'modal opening', 'modal shift', 'modal start', 'modal work']);
    const bell = document.querySelector('[aria-label="' + translate('Notifications') + '"]');
    if (bell) { await act(async () => { fireEvent.click(bell); }); found.notifications = leftovers(); }
    const remaining = Object.entries(found).filter(([, v]) => v.length);
    expect(remaining, JSON.stringify(remaining, null, 1)).toEqual([]);
  });
});
