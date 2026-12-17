import { describe, expect, it } from 'vitest';
import { balances, buildLeave, credits, emptyData, isData, leaveOn, leavePeriod, validateBackup, workdaysBetween, type Data } from './domain';
import { makeReport } from './reports';

const base = (patch: Partial<Data> = {}): Data => ({ ...emptyData(), annual: [{ year: 2026, days: 30, extended: false }], ...patch });

describe('congés en jours ouvrables (Code du travail, art. 118)', () => {
  it('ne décompte ni le dimanche ni les jours fériés, et calcule la date de reprise', () => {
    // Lundi 16 mars 2026 + 6 jours ouvrables : le 20 mars (Indépendance et Aïd el-Fitr), 21-22 (Aïd) et le dimanche 22 sont exclus.
    const p = leavePeriod(base(), '2026-03-16', 6);
    expect(p.end).toBe('2026-03-24');
    expect(p.skipped.map(s => s.date)).toEqual(['2026-03-20', '2026-03-21', '2026-03-22']);
    expect(p.back).toBe('2026-03-25');
    const d = base();
    const l = buildLeave(d, '2026-03-16', 6, 0, 6, '2026-03-01');
    expect(l).toMatchObject({ end: '2026-03-24', days: 6, counting: 'workdays' });
    d.leaves.push(l);
    expect(balances(d, '2026-03-01').annual).toBe(24);
    expect(leaveOn(d, '2026-03-20')).toBeUndefined();
    expect(leaveOn(d, '2026-03-23')?.id).toBe(l.id);
    expect(workdaysBetween(d, '2026-03-16', '2026-03-24')).toBe(6);
  });
  it('accepte une demi-journée (dernier jour) et des soldes fractionnés', () => {
    const d = base({ work: [{ id: 'w', date: '2026-02-01', type: 'sunday', hours: 12 }] });
    const l = buildLeave(d, '2026-04-13', 1.5, 0.5, 1, '2026-04-01');
    expect(l).toMatchObject({ end: '2026-04-14', days: 1.5, comp: 0.5, annual: 1 });
    expect(leavePeriod(d, '2026-04-13', 1.5).back).toBe('2026-04-15');
    d.leaves.push(l);
    expect(balances(d, '2026-04-01')).toEqual({ comp: 1.5, annual: 29 });
    expect(() => buildLeave(d, '2026-04-20', 1.25, 0, 1.25, '2026-04-01')).toThrow(/demi-journées/);
  });
  it('compte le samedi comme repos pour une semaine du lundi au vendredi', () => {
    const d = base({ workWeek: 'mon-fri' });
    expect(leavePeriod(d, '2026-04-13', 6).end).toBe('2026-04-20');
    expect(() => buildLeave(d, '2026-04-18', 1, 0, 1, '2026-04-01')).toThrow(/jour travaillé/);
    expect(leavePeriod(base(), '2026-04-13', 6).end).toBe('2026-04-18');
  });
  it('enregistre les congés de maladie, maternité, exceptionnels ou sans solde sans toucher aux soldes', () => {
    const d = base();
    const sick = buildLeave(d, '2026-04-13', 3, 2, 1, '2026-04-01', undefined, 'sick', '  Grippe  ');
    expect(sick).toMatchObject({ type: 'sick', comp: 0, annual: 0, allocations: [], note: 'Grippe' });
    d.leaves.push(sick);
    expect(balances(d, '2026-04-01').annual).toBe(30);
    expect(validateBackup(d, '2026-04-01')).toBe(d);
    expect(() => buildLeave(d, '2026-04-14', 1, 0, 1, '2026-04-01')).toThrow(/chevauche/);
    expect(makeReport(d, 2026, '2026-04-01').leaves[0]).toMatchObject({ type: 'Congé de maladie', note: 'Grippe', daysInYear: 3 });
  });
  it('reste compatible avec les anciens congés en jours calendaires', () => {
    const d = base();
    d.leaves.push({ id: 'old', start: '2026-04-11', end: '2026-04-13', days: 3, comp: 0, annual: 3, allocations: [{ creditId: 'annual:2026', amount: 3, label: 'Congé annuel 2026', kind: 'annual' }] });
    expect(isData(d)).toBe(true);
    expect(leaveOn(d, '2026-04-12')?.id).toBe('old');
    expect(isData({ ...d, leaves: [{ ...d.leaves[0], end: '2026-04-14' }] })).toBe(false);
    expect(isData({ ...d, workWeek: 'mon-thu' })).toBe(false);
    expect(isData({ ...d, holidayCredit: 3 })).toBe(false);
  });
});

describe('jour férié travaillé et mois partiel', () => {
  it('ne donne aucun repos par défaut (payé double), 1 ou 2 jours selon le réglage', () => {
    const work = [{ id: 'h', date: '2026-05-01', type: 'holiday' as const, hours: 12 as const, name: 'Fête du Travail' }];
    expect(credits(base({ work }), '2026-06-01').filter(c => c.kind === 'comp')).toEqual([]);
    expect(balances(base({ work, holidayCredit: 1 }), '2026-06-01').comp).toBe(1);
    expect(credits(base({ work, holidayCredit: 2 }), '2026-06-01').find(c => c.id === 'work:h')).toMatchObject({ earned: 2, label: 'Fête du Travail 01 mai 2026' });
  });
  it('compte le premier mois s’il contient au moins 26 jours ouvrables (art. 114)', () => {
    const d = { ...emptyData(), startDate: '2026-03-02', annualRate: 1 as const };
    expect(balances(d, '2026-03-31').annual).toBe(1);
    expect(balances({ ...d, startDate: '2026-03-03' }, '2026-03-31').annual).toBe(0);
  });
});
