// @vitest-environment jsdom
import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { App } from './main';
import { buildLeave, emptyData } from './domain';
import { STORAGE_KEY } from './storage';
import { applyTheme, changeTheme, readTheme, THEME_KEY } from './theme';

type Win = Window & { MesCongesAndroid?: Record<string, unknown>; __mesCongesBack?: () => boolean };
const win = window as Win;
const seed = () => { const d = emptyData(); d.work = [{ id: 's', date: '2026-11-01', type: 'sunday', hours: 12 }]; localStorage.setItem(STORAGE_KEY, JSON.stringify(d)); return d; };

beforeEach(() => { localStorage.clear(); window.scrollTo = vi.fn() as never; vi.useFakeTimers(); vi.setSystemTime(new Date('2026-11-30T12:00:00Z')); });
afterEach(() => { cleanup(); vi.restoreAllMocks(); vi.useRealTimers(); localStorage.clear(); delete win.MesCongesAndroid; delete document.documentElement.dataset.theme; });

describe('thème clair / sombre', () => {
  it('suit le choix enregistré et le thème du téléphone en mode automatique', () => {
    expect(readTheme()).toBe('system');
    expect(changeTheme('dark')).toBe(true);
    expect(document.documentElement.dataset.theme).toBe('dark');
    expect(localStorage.getItem(THEME_KEY)).toBe('dark');
    changeTheme('system');
    expect(localStorage.getItem(THEME_KEY)).toBeNull();
    const setTheme = vi.fn();
    win.MesCongesAndroid = { nightMode: () => true, setTheme };
    expect(applyTheme()).toBe(true);
    expect(setTheme).toHaveBeenCalledWith(true);
    changeTheme('light');
    expect(document.documentElement.dataset.theme).toBe('light');
  });
  it('propose le thème dans les paramètres', () => {
    seed(); render(<App/>);
    fireEvent.click(screen.getByRole('button', { name: 'Paramètres' }));
    fireEvent.click(screen.getByRole('button', { name: 'Sombre' }));
    expect(document.documentElement.dataset.theme).toBe('dark');
    expect(screen.getByRole('button', { name: 'Sombre' }).getAttribute('aria-pressed')).toBe('true');
  });
});

describe('bouton retour Android', () => {
  it('ferme la fenêtre, puis revient au tableau de bord, puis laisse quitter', () => {
    seed(); render(<App/>);
    fireEvent.click(screen.getAllByRole('button', { name: /Poser un congé/ })[0]);
    expect(screen.getByRole('dialog')).toBeTruthy();
    act(() => { expect(win.__mesCongesBack!()).toBe(true); });
    expect(screen.queryByRole('dialog')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Historique' }));
    act(() => { expect(win.__mesCongesBack!()).toBe(true); });
    expect(screen.getByRole('heading', { level: 1 }).textContent).toMatch(/Bonjour/);
    act(() => { expect(win.__mesCongesBack!()).toBe(false); });
  });
});

describe('profil, widget et verrouillage', () => {
  it('enregistre le profil et affiche les initiales', () => {
    seed(); render(<App/>);
    fireEvent.click(screen.getByRole('button', { name: 'Paramètres' }));
    fireEvent.change(screen.getByLabelText('Nom et prénom'), { target: { value: '  Nader Ben Ali ' } });
    fireEvent.change(screen.getByLabelText('Employeur'), { target: { value: 'STEG' } });
    fireEvent.click(screen.getByRole('button', { name: 'Enregistrer le profil' }));
    expect(JSON.parse(localStorage.getItem(STORAGE_KEY)!).profile).toEqual({ name: 'Nader Ben Ali', employer: 'STEG' });
    expect(document.querySelector('.top-avatar')!.textContent).toBe('NB');
    expect(document.querySelector('.side-profile')!.textContent).toContain('STEG');
  });
  it('envoie les soldes et le prochain congé au widget Android', () => {
    const d = seed(); d.annual = [{ year: 2026, days: 10, extended: false }];
    d.leaves = [buildLeave(d, '2026-12-08', 2, 0, 2, '2026-11-30')];
    localStorage.setItem(STORAGE_KEY, JSON.stringify(d));
    const setWidget = vi.fn(); win.MesCongesAndroid = { setWidget };
    render(<App/>);
    expect(JSON.parse(setWidget.mock.calls.at(-1)![0])).toEqual({ comp: 2, annual: 8, next: 'Prochain congé : 08 déc. 2026', lang: 'fr' });
  });
  it('active le verrouillage seulement si le téléphone a un verrouillage de l’écran', () => {
    let on = false;
    win.MesCongesAndroid = { appLockStatus: () => on ? 'on' : 'off', setAppLock: (value: boolean) => { on = value; return true; } };
    seed(); render(<App/>);
    fireEvent.click(screen.getByRole('button', { name: 'Paramètres' }));
    fireEvent.click(screen.getByLabelText('Demander le déverrouillage'));
    expect(on).toBe(true);
    expect(screen.getByText(/Verrouillage activé/)).toBeTruthy();
    cleanup();
    win.MesCongesAndroid = { appLockStatus: () => 'unavailable' };
    render(<App/>);
    fireEvent.click(screen.getByRole('button', { name: 'Paramètres' }));
    expect(screen.getByText('Aucun verrouillage de l’écran n’est configuré sur ce téléphone.')).toBeTruthy();
  });
});
