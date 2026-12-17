// @vitest-environment jsdom
import React from 'react';
import { afterEach, describe, expect, it } from 'vitest';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { App } from './main';
import { STORAGE_KEY } from './storage';
import { applyLanguage } from './i18n';
import { emptyData } from './domain';

afterEach(() => { cleanup(); localStorage.clear(); applyLanguage('fr'); });
const goTo = (label: string) => fireEvent.click(Array.from(document.querySelectorAll('.nav-item')).find((b) => b.textContent?.includes(label))!);
function seed() {
  const data = { ...emptyData(), startDate: '2020-01-01', annualRate: 2.5 as const };
  data.work = [{ id: 'w', date: '2026-01-01', type: 'holiday', hours: 12, name: 'Jour de l’An' } as never];
  localStorage.setItem(STORAGE_KEY, JSON.stringify(data));
}

describe('signature de l’auteur', () => {
  it('apparaît dans le menu, en bas des pages et dans « À propos »', async () => {
    seed();
    render(<App />);
    await act(async () => { await Promise.resolve(); });
    expect(document.querySelector('.sidebar .made-with-love')?.textContent).toBe('Fait avec amourpar Nader');
    expect(document.querySelector('.app-signature')?.textContent).toContain('© 2026 Nader · Tous droits réservés.');
    goTo('Paramètres');
    expect(document.querySelector('.about-card')?.textContent).toContain('Conçue et développée par Nader');
    expect(document.querySelector('.app-signature')).toBeNull();
  });
});

describe('jours fériés travaillés', () => {
  it('marque « TRAVAILLÉ » la fête où vous avez travaillé', async () => {
    seed();
    render(<App />);
    await act(async () => { await Promise.resolve(); });
    goTo('Jours fériés');
    const year = () => Number(/Fêtes de (\d+)/.exec(document.body.textContent ?? '')![1]);
    while (year() > 2026) fireEvent.click(screen.getByRole('button', { name: 'Année précédente des fêtes' }));
    while (year() < 2026) fireEvent.click(screen.getByRole('button', { name: 'Année suivante des fêtes' }));
    const rows = Array.from(document.querySelectorAll('.holiday-row'));
    const newYear = rows.find((r) => r.textContent?.includes('Jour de l’An'))!;
    expect(newYear.querySelector('.worked-badge')?.getAttribute('title')).toBe('12 heures travaillées');
    expect(rows.filter((r) => r.querySelector('.worked-badge'))).toHaveLength(1);
  });
});

describe('signature en arabe', () => {
  it('est traduite en arabe', async () => {
    seed();
    render(<App />);
    await act(async () => { await Promise.resolve(); });
    applyLanguage('ar');
    await act(async () => { await Promise.resolve(); });
    expect(document.querySelector('.app-signature')?.textContent).toBe('صُنع بحبّبيد نادر© 2026 نادر · جميع الحقوق محفوظة.');
  });
});
