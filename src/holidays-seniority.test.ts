import { describe, expect, it } from 'vitest';
import { balances, credits, emptyData, holidayName, indicativeHolidays, isData, religiousHolidays, seniorityDays, type Data } from './domain';

const base = (patch: Partial<Data> = {}): Data => ({ ...emptyData(), ...patch });

describe('fêtes religieuses estimées', () => {
  it('ajoute les fêtes religieuses avec leur durée officielle (Fitr 3 j, Idha 2 j)', () => {
    const list = religiousHolidays(2025);
    expect(list.map(h => h.date)).toEqual(['2025-03-30', '2025-03-31', '2025-04-01', '2025-06-06', '2025-06-07', '2025-06-26', '2025-09-04']);
    expect(list[0].name).toBe('Aïd el-Fitr');
    expect(list[5].name).toBe('Nouvel an de l’Hégire');
  });
  it('correspond aux dates observées en Tunisie en 2024', () => {
    const dates = religiousHolidays(2024).filter(h => !/jour\)/.test(h.name)).map(h => h.date);
    expect(dates).toEqual(['2024-04-10', '2024-06-16', '2024-07-07', '2024-09-15']);
  });
  it('fusionne une fête fixe et une fête religieuse le même jour', () => {
    const day = indicativeHolidays(base(), 2026).find(h => h.date === '2026-03-20');
    expect(day?.name).toBe('Fête de l’Indépendance · Aïd el-Fitr');
    expect(holidayName(base(), '2026-03-21')).toBe('Aïd el-Fitr (2e jour)');
  });
  it('une fête masquée ou une fête personnelle proche remplace l’estimation', () => {
    expect(holidayName(base({ suppressedHolidays: ['2025-06-06'] }), '2025-06-06')).toBeUndefined();
    const custom = base({ holidays: [{ id: 'h1', date: '2025-06-07', name: 'Aïd el-Kébir' }] });
    expect(holidayName(custom, '2025-06-06')).toBeUndefined();
    expect(holidayName(custom, '2025-06-07')).toBe('Aïd el-Kébir');
    // A personal holiday with an unrelated name keeps the estimate.
    expect(holidayName(base({ holidays: [{ id: 'h2', date: '2025-06-05', name: 'Mariage' }] }), '2025-06-06')).toBe('Aïd el-Idha');
  });
  it('les jours d’une fête qui débordent sur l’année suivante sont rattachés à cette année', () => {
    expect(religiousHolidays(2039).some(h => h.date === '2039-12-27')).toBe(true);
    expect(religiousHolidays(2040).every(h => h.date.startsWith('2040-'))).toBe(true);
  });
});

describe('jours d’ancienneté (art. 88)', () => {
  const asOf = '2026-06-30';
  it('un jour par période de cinq ans, plafonné à 18 jours par an', () => {
    const d = base({ startDate: '2010-03-01', annualRate: 1, seniorityAuto: true });
    expect(seniorityDays(d, 2014)).toBe(0);
    expect(seniorityDays(d, 2015)).toBe(1);
    expect(seniorityDays(d, 2026)).toBe(3);
    expect(seniorityDays({ ...d, startDate: '1980-01-01' }, 2026)).toBe(6);
    expect(seniorityDays({ ...d, annualRate: 2.5 }, 2026)).toBe(0);
    expect(seniorityDays({ ...d, annualRate: 1.5 }, 2026)).toBe(0);
  });
  it('crédite le bonus à la date anniversaire, seulement si l’option est activée', () => {
    const d = base({ startDate: '2016-09-15', annualRate: 1, seniorityAuto: true });
    expect(credits(d, asOf).some(c => c.id === 'seniority:2026')).toBe(false);
    const sept = credits(d, '2026-09-15').find(c => c.id === 'seniority:2026');
    expect(sept).toMatchObject({ kind: 'annual', earned: 2, expiry: '2027-12-31' });
    expect(credits({ ...d, seniorityAuto: false }, '2026-09-15').some(c => c.id.startsWith('seniority:'))).toBe(false);
    expect(balances(d, '2026-09-15').annual - balances({ ...d, seniorityAuto: false }, '2026-09-15').annual).toBe(1 + 2); // 2025 (1 day, valid until end 2026) + 2026 (2 days); 2024 has expired
  });
  it('un droit annuel saisi manuellement inclut déjà l’ancienneté', () => {
    const d = base({ startDate: '2010-01-01', annualRate: 1, seniorityAuto: true, annual: [{ year: 2026, days: 15, extended: false }] });
    expect(credits(d, asOf).some(c => c.id === 'seniority:2026')).toBe(false);
  });
  it('valide le champ seniorityAuto', () => {
    expect(isData(base({ seniorityAuto: true }))).toBe(true);
    expect(isData({ ...base(), seniorityAuto: 'oui' })).toBe(false);
  });
});
