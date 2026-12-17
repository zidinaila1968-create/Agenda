// @vitest-environment jsdom
import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { App } from './main';
import { buildLeave, emptyData, type Data } from './domain';
import { STORAGE_KEY } from './storage';
import { WELCOME_KEY } from './Welcome';

const seed = (d: Data) => { localStorage.setItem(STORAGE_KEY, JSON.stringify(d)); localStorage.setItem(WELCOME_KEY, '1'); };
const stored = (): Data => JSON.parse(localStorage.getItem(STORAGE_KEY)!);
const data = (): Data => ({ ...emptyData(), annual: [{ year: 2025, days: 10, extended: false }, { year: 2026, days: 20, extended: false }], work: [{ id: 's', date: '2026-11-01', type: 'sunday', hours: 12 }] });

beforeEach(() => { localStorage.clear(); window.scrollTo = vi.fn() as never; vi.useFakeTimers({ toFake: ['Date'] }); vi.setSystemTime(new Date('2026-11-30T12:00:00Z')); });
afterEach(() => { cleanup(); vi.restoreAllMocks(); vi.useRealTimers(); localStorage.clear(); });

describe('prolongation depuis la page des congés annuels', () => {
  it('prolonge une seule fois puis n’affiche plus que « Prolongé »', () => {
    seed(data()); render(<App/>);
    fireEvent.click(screen.getByRole('button', { name: 'Congés annuels' }));
    expect(screen.getByText(/Un solde annuel peut être prolongé une seule fois/)).toBeTruthy();
    const ask = vi.spyOn(window, 'confirm').mockReturnValue(true);
    const buttons = screen.getAllByRole('button', { name: 'Prolonger' });
    fireEvent.click(buttons[0]!);
    expect(ask.mock.calls[0]![0]).toContain('qu’une seule fois');
    expect(stored().annualExtensions).toEqual([2025]);
    expect(screen.getByText('Solde 2025 prolongé jusqu’au 31/12/2027. Il ne pourra plus être prolongé.')).toBeTruthy();
    expect(screen.getAllByText('Prolongé').length).toBeGreaterThan(0);
    expect(screen.getAllByRole('button', { name: 'Prolonger' })).toHaveLength(buttons.length - 1);
  });
  it('le formulaire de saisie manuelle ne permet pas d’annuler une prolongation', () => {
    seed({ ...data(), annualExtensions: [2025] }); render(<App/>);
    fireEvent.click(screen.getByRole('button', { name: 'Congés annuels' }));
    fireEvent.click(screen.getByRole('button', { name: /Ajouter un solde/ }));
    const dialog = screen.getByRole('dialog');
    fireEvent.change(within(dialog).getByLabelText('Année'), { target: { value: '2025' } });
    const box = within(dialog).getByRole('checkbox') as HTMLInputElement;
    expect(box.checked).toBe(true);
    expect(box.disabled).toBe(true);
    expect(within(dialog).getByText(/la prolongation est définitive/)).toBeTruthy();
  });
});

describe('saisie d’un congé', () => {
  it('accepte « 1,5 » jour et propose d’abord les jours annuels', () => {
    seed(data()); render(<App/>);
    fireEvent.click(screen.getAllByRole('button', { name: /Poser un congé/ })[0]!);
    const dialog = screen.getByRole('dialog');
    fireEvent.change(within(dialog).getByLabelText('Jours ouvrables'), { target: { value: '1,5' } });
    expect((within(dialog).getByLabelText(/Congés annuels ·/) as HTMLInputElement).value).toBe('1.5');
    expect((within(dialog).getByLabelText(/Repos compensatoire ·/) as HTMLInputElement).value).toBe('0');
    vi.spyOn(window, 'confirm').mockReturnValue(true);
    fireEvent.submit(dialog.querySelector('form')!);
    const leave = stored().leaves[0]!;
    expect(leave.days).toBe(1.5);
    expect(leave.annual).toBe(1.5);
  });
  it('un champ vide affiche une erreur claire au lieu d’enregistrer 0', () => {
    seed(data()); render(<App/>);
    fireEvent.click(screen.getAllByRole('button', { name: /Poser un congé/ })[0]!);
    const dialog = screen.getByRole('dialog');
    fireEvent.change(within(dialog).getByLabelText(/Repos compensatoire ·/), { target: { value: '' } });
    fireEvent.submit(dialog.querySelector('form')!);
    expect(within(dialog).getByText('La répartition doit correspondre au nombre de jours demandé.')).toBeTruthy();
    expect(stored().leaves).toHaveLength(0);
  });
  it('fermer par Échap une saisie commencée demande confirmation', () => {
    seed(data()); render(<App/>);
    fireEvent.click(screen.getAllByRole('button', { name: /Poser un congé/ })[0]!);
    const dialog = screen.getByRole('dialog');
    fireEvent.change(within(dialog).getByLabelText('Jours ouvrables'), { target: { value: '3' } });
    const ask = vi.spyOn(window, 'confirm').mockReturnValue(false);
    act(() => { fireEvent.keyDown(document, { key: 'Escape' }); });
    expect(ask).toHaveBeenCalledWith('Abandonner la saisie en cours ? Les informations saisies ne seront pas enregistrées.');
    expect(screen.getByRole('dialog')).toBeTruthy();
    ask.mockReturnValue(true);
    act(() => { fireEvent.keyDown(document, { key: 'Escape' }); });
    expect(screen.queryByRole('dialog')).toBeNull();
  });
  it('un formulaire non modifié se ferme sans question', () => {
    seed(data()); render(<App/>);
    fireEvent.click(screen.getAllByRole('button', { name: /Poser un congé/ })[0]!);
    const ask = vi.spyOn(window, 'confirm');
    act(() => { fireEvent.keyDown(document, { key: 'Escape' }); });
    expect(ask).not.toHaveBeenCalled();
    expect(screen.queryByRole('dialog')).toBeNull();
  });
});

describe('date de début d’activité', () => {
  it('refuse une date postérieure à un congé déjà enregistré', () => {
    const d = data(); d.leaves = [buildLeave(d, '2026-03-02', 1, 0, 1, '2026-11-30')]; seed(d); render(<App/>);
    fireEvent.click(screen.getByRole('button', { name: 'Congés annuels' }));
    fireEvent.click(screen.getByRole('button', { name: /date de début/ }));
    const dialog = screen.getByRole('dialog');
    const form = dialog.querySelector('form')!;
    fireEvent.change(within(dialog).getByLabelText('Date de début d’activité'), { target: { value: '2026-06-01' } });
    fireEvent.submit(form);
    expect(within(dialog).getByText(/avant cette date\. Vérifiez la date de début/)).toBeTruthy();
    expect(stored().startDate).toBe('');
  });
});
