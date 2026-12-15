// @vitest-environment jsdom
import React, { useState } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { DateField } from './DateField';
import { App } from './main';
import { STORAGE_KEY } from './storage';

afterEach(() => { cleanup(); vi.useRealTimers(); localStorage.clear(); });

function Harness({ initial = '', max, onValue }: { initial?: string; max?: string; onValue: (v: string) => void }) {
  const [value, setValue] = useState(initial);
  return <DateField label="Date de début d’activité" value={value} max={max} onChange={(v) => { setValue(v); onValue(v); }} />;
}
const pick = (part: 'jour' | 'mois' | 'année', value: string) => fireEvent.change(screen.getByLabelText(`Date de début d’activité : ${part}`), { target: { value } });

describe('saisie rapide des dates', () => {
  it('choisit une date ancienne en trois listes, dans n’importe quel ordre', () => {
    const values: string[] = [];
    render(<Harness max="2026-11-30" onValue={(v) => values.push(v)} />);
    pick('année', '2008'); pick('mois', '3');
    expect(values).toEqual([]);
    pick('jour', '15');
    expect(values).toEqual(['2008-03-15']);
    expect((screen.getByLabelText('Date de début d’activité') as HTMLInputElement).value).toBe('2008-03-15');
  });
  it('ajuste le jour au dernier jour du mois et respecte la date maximale', () => {
    const values: string[] = [];
    render(<Harness initial="2023-01-31" max="2026-11-30" onValue={(v) => values.push(v)} />);
    pick('mois', '2');
    expect(values.at(-1)).toBe('2023-02-28');
    const years = Array.from((screen.getByLabelText('Date de début d’activité : année') as HTMLSelectElement).options).map((o) => o.value);
    expect(years[1]).toBe('2026');
    expect(years).toContain('1970');
    expect(years).not.toContain('2027');
  });
  it('suit le calendrier natif et vide la date si une liste est remise à zéro', () => {
    const values: string[] = [];
    render(<Harness onValue={(v) => values.push(v)} />);
    fireEvent.change(screen.getByLabelText('Date de début d’activité'), { target: { value: '2019-07-04' } });
    expect((screen.getByLabelText('Date de début d’activité : jour') as HTMLSelectElement).value).toBe('4');
    expect((screen.getByLabelText('Date de début d’activité : mois') as HTMLSelectElement).value).toBe('7');
    pick('jour', '');
    expect(values.at(-1)).toBe('');
    expect((screen.getByLabelText('Date de début d’activité : année') as HTMLSelectElement).value).toBe('2019');
  });
  it('sert à la carte de bienvenue', () => {
    vi.useFakeTimers(); vi.setSystemTime(new Date('2026-11-30T12:00:00Z'));
    render(<App />);
    pick('jour', '1'); pick('mois', '9'); pick('année', '2005');
    fireEvent.click(screen.getByRole('button', { name: 'Commencer' }));
    expect(JSON.parse(localStorage.getItem(STORAGE_KEY)!).startDate).toBe('2005-09-01');
  });
});
