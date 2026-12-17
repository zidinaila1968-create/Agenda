// @vitest-environment jsdom
import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { App } from './main';
import { buildLeave, emptyData, type Data } from './domain';
import { STORAGE_KEY } from './storage';
import { leaveLetter, returnDate } from './LeaveRequest';
import { simulate } from './Simulator';

const data = (): Data => ({ ...emptyData(), annual: [{ year: 2026, days: 20, extended: false }], work: [{ id: 's', date: '2026-11-01', type: 'sunday', hours: 12 }], profile: { name: 'Nader Ben Salah', employer: 'STEG' } });

beforeEach(() => { localStorage.clear(); window.scrollTo = vi.fn() as never; vi.useFakeTimers(); vi.setSystemTime(new Date('2026-11-30T12:00:00Z')); });
afterEach(() => { cleanup(); vi.restoreAllMocks(); vi.useRealTimers(); localStorage.clear(); });

describe('demande de congé imprimable', () => {
  it('rédige la lettre en français et en arabe avec la date de reprise', () => {
    const d = data(); const leave = buildLeave(d, '2026-12-19', 3, 2, 1, '2026-11-30', undefined, 'paid', 'Voyage');
    expect(leave.end).toBe('2026-12-22');
    expect(returnDate(d, leave)).toBe('2026-12-23');
    const fr = leaveLetter(d, leave, '2026-11-30', 'fr');
    expect(fr.body).toBe('J’ai l’honneur de solliciter un congé payé de 3 jours ouvrables, du 19 décembre 2026 au 22 décembre 2026 inclus, avec reprise du travail le 23 décembre 2026.');
    expect(fr.split).toBe('Ce congé sera imputé sur mes droits : 2 jour(s) de repos compensatoire et 1 jour(s) de congé annuel.');
    expect(fr.motif).toBe('Motif : Voyage');
    const ar = leaveLetter(d, leave, '2026-11-30', 'ar');
    expect(ar.body).toContain('عطلة خالصة الأجر مدتها 3 يوم عمل');
    expect(ar.body).toContain('ديسمبر');
    const sick = leaveLetter(d, buildLeave(d, '2026-12-07', 1, 0, 0, '2026-11-30', undefined, 'sick'), '2026-11-30', 'fr');
    expect(sick.body).toContain('un congé de maladie de 1 jour ouvrable');
    expect(sick.split).toBeUndefined();
  });
  it('s’ouvre depuis l’historique avec le profil et se ferme', () => {
    const d = data(); d.leaves = [buildLeave(d, '2026-12-19', 3, 2, 1, '2026-11-30')];
    localStorage.setItem(STORAGE_KEY, JSON.stringify(d)); render(<App/>);
    fireEvent.click(screen.getByRole('button', { name: 'Historique' }));
    fireEvent.click(screen.getByRole('button', { name: 'Demande de congé à imprimer' }));
    const sheet = screen.getByRole('dialog', { name: 'Demande de congé' });
    expect(sheet.textContent).toContain('Nader Ben Salah');
    expect(sheet.textContent).toContain('STEG');
    expect(document.body.classList.contains('request-open')).toBe(true);
    fireEvent.click(within(sheet).getByRole('button', { name: 'Fermer' }));
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(document.body.classList.contains('request-open')).toBe(false);
  });
});

describe('simulateur', () => {
  it('projette les droits futurs et signale les jours perdus', () => {
    const d: Data = { ...emptyData(), startDate: '2025-01-01', annualRate: 1 };
    const r = simulate(d, '2026-11-30', '2027-02-28', 5);
    // 2025 rights (12 days) expire on 31/12/2026; 2026 rights become 12 days, 2027 adds January and February.
    expect(r.lost).toBe(12);
    expect(r.annual).toBe(14);
    expect(r.after).toBe(9);
  });
  it('affiche la projection sur la page des congés annuels', () => {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(data())); render(<App/>);
    fireEvent.click(screen.getByRole('button', { name: 'Congés annuels' }));
    fireEvent.change(screen.getByLabelText('Jours que je souhaite poser'), { target: { value: '30' } });
    expect(screen.getByText('Solde insuffisant : il manquera')).toBeTruthy();
  });
});
