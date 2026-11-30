import { describe, expect, it } from 'vitest';
import { addDays, balances, buildLeave, credits, emptyData, holidayName, isSunday, shiftsCarry, type Data } from './domain';
const base = (): Data => ({...emptyData(), work:[{id:'a',date:'2025-01-05',type:'sunday',hours:12},{id:'b',date:'2025-01-12',type:'sunday',hours:12}]});
describe('règles métier',()=>{
 it('un dimanche travaillé apporte deux jours',()=>expect(balances(base(),'2025-02-01').comp).toBe(4));
 it('ne transforme pas un jour férié en crédit',()=>{const d=emptyData();d.work=[{id:'h',date:'2023-01-01',type:'holiday',hours:12}];expect(isSunday('2023-01-01')).toBe(true);expect(holidayName(d,'2023-01-01')).toBeTruthy();expect(balances(d,'2023-02-01').comp).toBe(0)});
 it('consomme les crédits anciens en premier et garde la trace',()=>{const d=base();const l=buildLeave(d,'2025-03-01',3,3,0,'2025-02-01');expect(l.allocations.map(a=>[a.creditId,a.amount])).toEqual([['work:a',2],['work:b',1]]);d.leaves.push(l);expect(balances(d,'2025-02-01').comp).toBe(1)});
 it('calcule une période inclusive et refuse les chevauchements',()=>{const d=base();const l=buildLeave(d,'2025-03-01',3,3,0,'2025-02-01');expect(l.end).toBe('2025-03-03');d.leaves.push(l);expect(()=>buildLeave(d,'2025-03-03',1,1,0,'2025-02-01')).toThrow(/chevauche/);expect(addDays('2024-02-28',1)).toBe('2024-02-29')});
 it('reporte les shifts et les rattache au mois où le seuil est atteint',()=>{const d=emptyData();d.shifts=[{month:'2025-04',count:7},{month:'2025-05',count:3}];expect(credits(d,'2025-05-31').filter(c=>c.kind==='comp').map(c=>c.earned)).toEqual([1,1]);expect(shiftsCarry(d)).toBe(0)});
 it('ne compte que les mois complets terminés',()=>{const d=emptyData();d.startDate='2025-03-15';expect(balances(d,'2025-04-29').annual).toBe(0);expect(balances(d,'2025-04-30').annual).toBe(2.5)});
 it('prend les soldes annuels proches de l’expiration et accepte la répartition',()=>{const d=base();d.annual=[{year:2024,days:2.5,extended:true},{year:2025,days:10,extended:false}];const l=buildLeave(d,'2026-12-30',5,2,3,'2026-11-30');expect(l.allocations.map(a=>[a.creditId,a.amount])).toEqual([['work:a',2],['annual:2024',2.5],['annual:2025',0.5]]);expect(l.end).toBe('2027-01-03')});
 it('refuse un solde insuffisant et exclut les droits expirés',()=>{const d=emptyData();d.annual=[{year:2024,days:30,extended:false}];expect(balances(d,'2026-01-01').annual).toBe(0);expect(()=>buildLeave(d,'2026-01-02',1,0,1,'2026-01-01')).toThrow(/insuffisant/) });
});

describe('sauvegarde et cas limites',()=>{
 it('ne rend pas disponible un solde annuel expiré lorsqu’un congé est annulé',()=>{
  const d=emptyData(); d.annual=[{year:2024,days:10,extended:false}];
  d.leaves=[buildLeave(d,'2025-12-29',2,0,2,'2025-12-01')];
  expect(balances(d,'2026-01-01').annual).toBe(0);
  d.leaves=[]; expect(balances(d,'2026-01-01').annual).toBe(0);
 });
 it('préserve le reliquat quand un mois comporte quinze shifts',()=>{
  const d=emptyData(); d.shifts=[{month:'2025-01',count:4},{month:'2025-02',count:15}];
  expect(credits(d,'2025-02-28').filter(c=>c.id==='shift:2025-02')[0].earned).toBe(3);
  expect(shiftsCarry(d)).toBe(4);
 });
 it('restaure le crédit compensatoire à l’annulation du congé',()=>{
  const d=base(); const l=buildLeave(d,'2025-03-01',2,2,0,'2025-02-01'); d.leaves.push(l);
  expect(balances(d,'2025-02-01').comp).toBe(2);d.leaves=[];expect(balances(d,'2025-02-01').comp).toBe(4);
 });
});
