// @vitest-environment jsdom
import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { App } from './main';
import { STORAGE_KEY } from './storage';
import { WELCOME_KEY } from './Welcome';
import { NativeUpdates, UPDATE_STATE_KEY, checkDue, parseRelease, pendingUpdate, type UpdateBridge } from './native-update';
import { UpdateNotice } from './UpdateNotice';

beforeEach(() => { localStorage.clear(); vi.useFakeTimers(); vi.setSystemTime(new Date('2026-11-30T12:00:00Z')); });
afterEach(() => { cleanup(); vi.restoreAllMocks(); vi.useRealTimers(); localStorage.clear(); });

describe('premier lancement', () => {
  it('configure la date de début, le régime et l’ancienneté puis disparaît', () => {
    render(<App />);
    expect(screen.getByText('Bienvenue ! Configurons vos soldes')).toBeTruthy();
    expect(screen.queryByText('Restaurer ma sauvegarde Google Drive')).toBeNull(); // no Android bridge in a browser
    fireEvent.change(screen.getByLabelText('Date de début d’activité'), { target: { value: '2015-02-01' } });
    fireEvent.change(screen.getByLabelText('Votre régime de congé annuel'), { target: { value: '1' } });
    fireEvent.click(screen.getByRole('button', { name: 'Commencer' }));
    const saved = JSON.parse(localStorage.getItem(STORAGE_KEY)!);
    expect(saved).toMatchObject({ startDate: '2015-02-01', annualRate: 1, seniorityAuto: true });
    expect(localStorage.getItem(WELCOME_KEY)).toBe('1');
    expect(screen.queryByText('Bienvenue ! Configurons vos soldes')).toBeNull();
  });
  it('refuse une date future et peut être reporté', () => {
    render(<App />);
    fireEvent.change(screen.getByLabelText('Date de début d’activité'), { target: { value: '2027-01-01' } });
    // The browser blocks it through max=today; the component validates as well.
    fireEvent.submit(screen.getByRole('button', { name: 'Commencer' }).closest('form')!);
    expect(screen.getByRole('alert').textContent).toMatch(/date de début/);
    expect(localStorage.getItem(STORAGE_KEY)).toBeNull();
    fireEvent.click(screen.getAllByRole('button', { name: 'Plus tard' })[0]);
    expect(screen.queryByText('Bienvenue ! Configurons vos soldes')).toBeNull();
  });
  it('n’apparaît pas quand des données existent', () => {
    localStorage.setItem(STORAGE_KEY, JSON.stringify({ version: 1, startDate: '2020-01-01', work: [], shifts: [], holidays: [], openings: [], annual: [], leaves: [], dismissed: [] }));
    render(<App />);
    expect(screen.queryByText('Bienvenue ! Configurons vos soldes')).toBeNull();
  });
});

const release = (tag: string, extra: Record<string, unknown> = {}) => JSON.stringify({ tag_name: tag, name: `Mes Congés (${tag})`, html_url: `https://github.com/zidinaila1968-create/Agenda/releases/tag/${tag}`, draft: false, prerelease: false, ...extra });

describe('mises à jour', () => {
  it('lit le numéro de build de la dernière version stable', () => {
    expect(parseRelease(release('v0.14.0-build70'))).toMatchObject({ build: 70, tag: 'v0.14.0-build70' });
    expect(parseRelease(release('v0.14.0-build70', { prerelease: true }))).toBeNull();
    expect(parseRelease(release('v0.14.0-build70', { html_url: 'https://evil.example/x' }))).toBeNull();
    expect(parseRelease('{oops')).toBeNull();
  });
  it('signale une version plus récente non masquée, une fois par jour au plus', () => {
    const latest = parseRelease(release('v0.14.0-build70'))!;
    expect(pendingUpdate({ latest }, 65)).toEqual(latest);
    expect(pendingUpdate({ latest }, 70)).toBeNull();
    expect(pendingUpdate({ latest, dismissed: latest.tag }, 65)).toBeNull();
    expect(pendingUpdate({ latest }, 0)).toBeNull(); // local build: unknown version
    const now = Date.parse('2026-11-30T12:00:00Z');
    expect(checkDue({}, now)).toBe(true);
    expect(checkDue({ checkedAt: '2026-11-30T01:00:00Z' }, now)).toBe(false);
    expect(checkDue({ checkedAt: '2026-11-29T11:00:00Z' }, now)).toBe(true);
  });
  it('vérifie via le pont Android et ouvre la page de la version', async () => {
    vi.useRealTimers();
    const win = window as unknown as Window & { __mesCongesNative?: { resolve(id: string, s: number, b: string, e: string | null): void } };
    const opened: string[] = [];
    const bridge: UpdateBridge = {
      appVersion: () => '1065|0.13.0',
      checkUpdate: (id) => setTimeout(() => win.__mesCongesNative!.resolve(id, 200, release('v0.14.0-build70'), null), 0),
      openRelease: (url) => opened.push(url),
    };
    const updates = new NativeUpdates(bridge, win);
    expect(updates.installed()).toEqual({ build: 65, name: '0.13.0' });
    render(<UpdateNotice updates={updates} storage={() => localStorage} variant="banner" />);
    await screen.findByText(/Nouvelle version disponible/);
    expect(JSON.parse(localStorage.getItem(UPDATE_STATE_KEY)!).latest.build).toBe(70);
    fireEvent.click(screen.getByRole('button', { name: 'Télécharger' }));
    expect(opened).toEqual(['https://github.com/zidinaila1968-create/Agenda/releases/tag/v0.14.0-build70']);
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Masquer cette mise à jour' })); });
    expect(screen.queryByText(/Nouvelle version disponible/)).toBeNull();
    updates.open('https://evil.example/');
    expect(opened).toHaveLength(1);
  });
  it('erreur réseau : aucune bannière, message seulement en vérification manuelle', async () => {
    vi.useRealTimers();
    const win = window as unknown as Window & { __mesCongesNative?: { resolve(id: string, s: number, b: string, e: string | null): void } };
    const bridge: UpdateBridge = { appVersion: () => '1065|0.13.0', checkUpdate: (id) => setTimeout(() => win.__mesCongesNative!.resolve(id, 0, '', 'network'), 0), openRelease: () => undefined };
    render(<UpdateNotice updates={new NativeUpdates(bridge, win)} storage={() => localStorage} variant="card" />);
    expect(screen.getByText(/0.13.0 \(build 65\)/)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Vérifier les mises à jour' }));
    await screen.findByText(/Vérification impossible/);
  });
});

describe('jours fériés et ancienneté dans l’interface', () => {
  const stored = (patch: Record<string, unknown>) => localStorage.setItem(STORAGE_KEY, JSON.stringify({ version: 1, startDate: '2010-01-01', work: [], shifts: [], holidays: [], openings: [], annual: [], leaves: [], dismissed: [], ...patch }));
  it('affiche les fêtes religieuses estimées et permet de les masquer', () => {
    stored({});
    vi.spyOn(window, 'confirm').mockReturnValue(true);
    render(<App />);
    fireEvent.click(screen.getAllByRole('button', { name: /Jours fériés/ })[0]);
    expect(screen.getAllByText('Aïd el-Idha').length).toBeGreaterThan(0);
    expect(screen.getAllByText(/date estimée, à confirmer/).length).toBeGreaterThan(0);
    fireEvent.click(screen.getByRole('button', { name: 'Masquer Aïd el-Idha' }));
    expect(JSON.parse(localStorage.getItem(STORAGE_KEY)!).suppressedHolidays).toEqual(['2026-05-27']);
  });
  it('active les jours d’ancienneté seulement pour le Code du travail', () => {
    stored({ annualRate: 1 });
    render(<App />);
    fireEvent.click(screen.getAllByRole('button', { name: /Paramètres/ })[0]);
    const box = screen.getByLabelText('Jours d’ancienneté automatiques') as HTMLInputElement;
    expect(box.disabled).toBe(false);
    fireEvent.click(box);
    expect(JSON.parse(localStorage.getItem(STORAGE_KEY)!).seniorityAuto).toBe(true);
    cleanup(); localStorage.clear(); stored({});
    render(<App />);
    fireEvent.click(screen.getAllByRole('button', { name: /Paramètres/ })[0]);
    expect((screen.getByLabelText('Jours d’ancienneté automatiques') as HTMLInputElement).disabled).toBe(true);
  });
});
