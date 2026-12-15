import { describe, expect, it } from 'vitest';
import { annualRate, balances, buildLeave, emptyData, invalidAllocations, isData, validateBackup, DEFAULT_ANNUAL_RATE, type Data } from './domain';

const year = (rate?: Data['annualRate']): Data => ({ ...emptyData(), startDate: '2025-01-01', ...(rate === undefined ? {} : { annualRate: rate }) });

describe('régime de congé annuel', () => {
  it('conserve 2,5 jours par mois pour les données existantes (aucun changement silencieux)', () => {
    expect(DEFAULT_ANNUAL_RATE).toBe(2.5);
    expect(annualRate(year())).toBe(2.5);
    expect(balances(year(), '2025-12-31').annual).toBe(30);
  });

  it('applique le Code du travail (art. 88) : 1 jour par mois pour un adulte', () => {
    expect(balances(year(1), '2025-12-31').annual).toBe(12);
  });

  it('applique 1,5 et 2 jours par mois pour les jeunes travailleurs', () => {
    expect(balances(year(1.5), '2025-12-31').annual).toBe(18);
    expect(balances(year(2), '2025-12-31').annual).toBe(24);
    expect(balances(year(1.5), '2025-03-31').annual).toBe(4.5);
  });

  it('valide le régime dans les sauvegardes', () => {
    expect(isData(year(1))).toBe(true);
    expect(isData({ ...year(), annualRate: 3 })).toBe(false);
    expect(isData({ ...year(), annualRate: '1' })).toBe(false);
    expect(validateBackup(year(1.5), '2025-12-31').annualRate).toBe(1.5);
  });

  it('détecte un passage de régime qui priverait un congé déjà posé de son solde', () => {
    const d = year();
    d.leaves.push(buildLeave(d, '2026-01-05', 20, 0, 20, '2025-12-31'));
    expect(invalidAllocations(d, '2025-12-31')).toBe(false);
    expect(invalidAllocations({ ...d, annualRate: 1 }, '2025-12-31')).toBe(true);
    expect(invalidAllocations({ ...d, annualRate: 2 }, '2025-12-31')).toBe(false);
  });
});
