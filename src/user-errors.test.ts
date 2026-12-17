import { describe, expect, it } from 'vitest';
import {
  availableCredits, buildLeave, changeHolidayCredit, credits, emptyData, extendAnnual, invalidAllocations, isData,
  parseAmount, reflowLeaves, suggestSplit, usableBalances, type Data,
} from './domain';
import { planReminders } from './reminders';

const NOW = '2026-11-30';
const base = (extra: Partial<Data> = {}): Data => ({ ...emptyData(), ...extra });

describe('prolongation unique du solde annuel', () => {
  it('prolonge une fois jusqu’au 31/12 de l’année + 2, puis refuse toute nouvelle prolongation', () => {
    const d = base({ annual: [{ year: 2025, days: 10, extended: false }] });
    expect(credits(d, NOW).find(c => c.id === 'annual:2025')?.expiry).toBe('2026-12-31');
    const once = extendAnnual(d, 2025, NOW);
    const c = credits(once, NOW).find(c => c.id === 'annual:2025')!;
    expect(c.extended).toBe(true);
    expect(c.expiry).toBe('2027-12-31');
    expect(() => extendAnnual(once, 2025, NOW)).toThrow('déjà été prolongé une fois');
    // Still refused a year later, when the extended right is close to its new expiry.
    expect(() => extendAnnual(once, 2025, '2027-11-30')).toThrow('déjà été prolongé une fois');
  });
  it('refuse aussi un solde saisi manuellement comme déjà prolongé', () => {
    const d = base({ annual: [{ year: 2025, days: 10, extended: true }] });
    expect(() => extendAnnual(d, 2025, NOW)).toThrow('déjà été prolongé une fois');
  });
  it('refuse un solde expiré, épuisé ou inexistant', () => {
    expect(() => extendAnnual(base({ annual: [{ year: 2024, days: 10, extended: false }] }), 2024, NOW)).toThrow('a expiré');
    const used = base({ annual: [{ year: 2025, days: 1, extended: false }] });
    used.leaves = [buildLeave(used, '2026-12-01', 1, 0, 1, NOW)];
    expect(() => extendAnnual(used, 2025, NOW)).toThrow('entièrement utilisé');
    expect(() => extendAnnual(base(), 2025, NOW)).toThrow('Aucun droit annuel 2025');
  });
  it('les jours d’ancienneté suivent la prolongation de leur année', () => {
    const d = base({ startDate: '2015-01-01', seniorityAuto: true, annualRate: 1 });
    const next = extendAnnual(d, 2025, NOW);
    const seniority = credits(next, NOW).find(c => c.id === 'seniority:2025');
    expect(seniority?.expiry).toBe('2027-12-31');
    expect(seniority?.extended).toBe(true);
  });
  it('un fichier importé avec une prolongation en double est refusé', () => {
    expect(isData(base({ annualExtensions: [2025] }))).toBe(true);
    expect(isData(base({ annualExtensions: [2025, 2025] }))).toBe(false);
  });
});

describe('les jours compensatoires n’expirent jamais', () => {
  const old = base({
    work: [{ id: 'w', date: '2015-03-01', type: 'sunday', hours: 12 }],
    openings: [{ id: 'o', date: '2012-01-10', days: 3, note: '' }],
    shifts: [{ month: '2014-05', count: 5 }],
  });
  it('restent disponibles des années plus tard, sans date d’expiration', () => {
    const comp = credits(old, '2040-01-01').filter(c => c.kind === 'comp');
    expect(comp.map(c => c.available)).toEqual([2, 3, 1]);
    expect(comp.every(c => c.expiry === undefined)).toBe(true);
    expect(availableCredits(old, '2040-01-01').filter(c => c.kind === 'comp')).toHaveLength(3);
  });
  it('peuvent être posés pour un congé lointain', () => {
    const leave = buildLeave(old, '2028-06-05', 6, 6, 0, NOW);
    expect(leave.allocations.reduce((s, a) => s + a.amount, 0)).toBe(6);
  });
  it('ne déclenchent jamais de rappel d’expiration', () => {
    const plan = planReminders(old, NOW, { workDays: false, expiry: true }, 'fr');
    expect(plan.filter(r => /expir/i.test(r.title + r.text))).toHaveLength(0);
  });
});

describe('saisie des nombres', () => {
  it('accepte la virgule, le point et les chiffres arabes', () => {
    expect(parseAmount('1,5')).toBe(1.5);
    expect(parseAmount(' 2.5 ')).toBe(2.5);
    expect(parseAmount('١٫٥')).toBe(1.5);
    expect(parseAmount('۳')).toBe(3);
  });
  it('refuse le vide, le texte et les nombres négatifs', () => {
    for (const v of ['', ' ', 'abc', '-1', '1,5,2', '1e3']) expect(parseAmount(v)).toBeNaN();
  });
});

describe('erreurs de saisie d’un congé', () => {
  const d = base({ annual: [{ year: 2025, days: 10, extended: false }], work: [{ id: 's', date: '2026-11-01', type: 'sunday', hours: 12 }] });
  it('ne pose pas un droit annuel qui aura expiré au début du congé, et indique le disponible', () => {
    expect(usableBalances(d, '2026-12-07', NOW).annual).toBe(10);
    expect(usableBalances(d, '2027-01-04', NOW).annual).toBe(0);
    expect(() => buildLeave(d, '2027-01-04', 2, 0, 2, NOW)).toThrow('Solde annuel insuffisant : 0 j disponible à cette date, 2 j demandés.');
    // Compensatory rest is still usable after the annual right has expired.
    expect(buildLeave(d, '2027-01-04', 2, 2, 0, NOW).comp).toBe(2);
  });
  it('affiche le solde compensatoire disponible quand il manque des jours', () => {
    expect(() => buildLeave(d, '2026-12-07', 3, 3, 0, NOW)).toThrow('Solde compensatoire insuffisant : 2 j disponibles, 3 j demandés.');
  });
  it('propose d’abord les jours annuels (qui expirent), puis le repos compensatoire', () => {
    expect(suggestSplit(d, '2026-12-07', 11, NOW)).toEqual({ annual: 10, comp: 1 });
    expect(suggestSplit(d, '2027-01-04', 2, NOW)).toEqual({ annual: 0, comp: 2 });
  });
  it('un dimanche indique le prochain jour travaillé', () => {
    expect(() => buildLeave(d, '2026-12-06', 1, 1, 0, NOW)).toThrow('Prochain jour travaillé : 07 déc. 2026.');
  });
  it('refuse une date avant le début d’activité, trop lointaine, ou une durée démesurée', () => {
    expect(() => buildLeave({ ...d, startDate: '2025-01-01' }, '2024-12-02', 1, 1, 0, NOW)).toThrow('avant votre date de début');
    expect(() => buildLeave(d, '2029-12-03', 1, 1, 0, NOW)).toThrow('trop éloignée');
    expect(() => buildLeave(d, '2026-12-07', 400, 0, 0, NOW, undefined, 'unpaid')).toThrow('ne peut pas dépasser 366');
  });
  it('un congé passé peut toujours être modifié même si son droit annuel a expiré depuis', () => {
    const past = base({ annual: [{ year: 2023, days: 5, extended: false }] });
    const l = buildLeave(past, '2024-03-04', 2, 0, 2, NOW);
    past.leaves = [l];
    expect(() => buildLeave(past, '2024-03-04', 2, 0, 2, NOW, l.id, 'paid', 'Voyage')).not.toThrow();
  });
});

describe('changements de réglages avec des congés existants', () => {
  it('un jour férié ajouté dans un congé à venir décale sa fin', () => {
    const d = base({ annual: [{ year: 2026, days: 20, extended: false }] });
    d.leaves = [buildLeave(d, '2026-12-07', 3, 0, 3, NOW)];
    expect(d.leaves[0]!.end).toBe('2026-12-09');
    const r = reflowLeaves({ ...d, holidays: [{ id: 'h', date: '2026-12-08', name: 'Fête locale' }] }, NOW);
    expect(r.changed).toBe(1);
    expect(r.data.leaves[0]!.end).toBe('2026-12-10');
  });
  it('passer du lundi–samedi au lundi–vendredi recalcule la fin des congés à venir, pas des congés passés', () => {
    const d = base({ annual: [{ year: 2025, days: 20, extended: false }] });
    const past = buildLeave(d, '2026-01-09', 2, 0, 2, NOW);
    const next = buildLeave({ ...d, leaves: [past] }, '2026-12-11', 2, 0, 2, NOW);
    expect(next.end).toBe('2026-12-12');
    const r = reflowLeaves({ ...d, leaves: [past, next], workWeek: 'mon-fri' }, NOW);
    expect(r.data.leaves.find(l => l.id === next.id)!.end).toBe('2026-12-14');
    expect(r.data.leaves.find(l => l.id === past.id)!.end).toBe(past.end);
  });
  it('un recalcul impossible (chevauchement) laisse le congé inchangé et le signale', () => {
    const d = base({ annual: [{ year: 2026, days: 20, extended: false }] });
    const a = buildLeave(d, '2026-12-11', 2, 0, 2, NOW);
    const b = buildLeave({ ...d, leaves: [a] }, '2026-12-14', 1, 0, 1, NOW);
    const r = reflowLeaves({ ...d, leaves: [a, b], workWeek: 'mon-fri' }, NOW);
    expect(r.blocked).toBe(1);
    expect(r.data.leaves.find(l => l.id === a.id)!.end).toBe(a.end);
  });
  it('changer la règle des jours fériés travaillés garde les repos déjà acquis', () => {
    const d = base({ holidayCredit: 2, work: [{ id: 'h', date: '2026-11-01', type: 'holiday', hours: 12, name: 'Fête' }] });
    d.leaves = [buildLeave(d, '2026-12-07', 2, 2, 0, NOW)];
    expect(invalidAllocations({ ...d, holidayCredit: 0 }, NOW)).toBe(true);
    const next = changeHolidayCredit(d, 0);
    expect(invalidAllocations(next, NOW)).toBe(false);
    expect(credits(next, NOW).find(c => c.id === 'work:h')?.earned).toBe(2);
    expect(isData(next)).toBe(true);
  });
});
