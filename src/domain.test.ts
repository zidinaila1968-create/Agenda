import { describe, expect, it } from 'vitest';
import { addDays, balances, buildLeave, credits, emptyData, holidayName, isSunday, shiftsCarry, updateLeave, validateBackup, type Data } from './domain';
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


describe('modification et validation des sauvegardes',()=>{
 it('modifie un congé sans double-consommer les jours',()=>{
  const d=base(); const original=buildLeave(d,'2025-03-01',3,3,0,'2025-02-01'); d.leaves.push(original);
  const updated=updateLeave(d,original.id,'2025-03-01',2,2,0,'2025-02-01');
  expect(updated.leaves[0].id).toBe(original.id);expect(updated.leaves[0].end).toBe('2025-03-02');
  expect(balances(updated,'2025-02-01').comp).toBe(2);expect(d.leaves[0].days).toBe(3);
 });
 it('garde le congé original intact si la modification échoue',()=>{
  const d=base(); const original=buildLeave(d,'2025-03-01',3,3,0,'2025-02-01'); d.leaves.push(original);
  expect(()=>updateLeave(d,original.id,'2025-03-01',5,5,0,'2025-02-01')).toThrow(/insuffisant/);
  expect(d.leaves[0]).toEqual(original); expect(balances(d,'2025-02-01').comp).toBe(1);
 });
 it('empêche un congé sur une journée travaillée',()=>{
  const d=base();expect(()=>buildLeave(d,'2025-01-05',1,1,0,'2025-02-01')).toThrow(/travaillée/);
 });
 it('refuse une sauvegarde dont les allocations sont orphelines',()=>{
  const d=base();d.leaves.push(buildLeave(d,'2025-03-01',1,1,0,'2025-02-01'));
  expect(validateBackup(d,'2025-02-01')).toBe(d);d.work=[];
  expect(()=>validateBackup(d,'2025-02-01')).toThrow(/allocations/);
 });
 it('refuse une sauvegarde dont le type de crédit est incohérent',()=>{
  const d=base();d.leaves.push(buildLeave(d,'2025-03-01',1,1,0,'2025-02-01'));
  d.leaves[0].allocations[0].creditId='annual:2025';d.annual=[{year:2025,days:5,extended:false}];
  expect(()=>validateBackup(d,'2025-02-01')).toThrow(/allocations/);
 });
});

describe('mois effectivement travaillés',()=>{
 it('exclut les mois explicitement indiqués comme non travaillés',()=>{
  const d=emptyData(); d.startDate='2025-01-01'; d.excludedMonths=['2025-02'];
  expect(balances(d,'2025-03-31').annual).toBe(5);
  expect(balances(d,'2025-02-28').annual).toBe(2.5);
 });
 it('maintient la compatibilité avec les anciennes sauvegardes sans exclusions',()=>{
  const d=emptyData();d.startDate='2025-01-01';delete d.excludedMonths;
  expect(balances(d,'2025-03-31').annual).toBe(7.5);
  expect(validateBackup(d,'2025-03-31')).toBe(d);
 });
 it('ne recalcule pas une année définie manuellement à partir des mois',()=>{
  const d=emptyData();d.startDate='2025-01-01';d.excludedMonths=['2025-02'];
  d.annual=[{year:2025,days:9,extended:false}];
  expect(balances(d,'2025-03-31').annual).toBe(9);
 });
 it('protège les congés consommés si retirer un mois rend le solde insuffisant',()=>{
  const d=emptyData();d.startDate='2025-01-01';
  d.leaves.push(buildLeave(d,'2025-04-01',7,0,7,'2025-03-31'));
  const changed={...d,excludedMonths:['2025-02']};
  expect(()=>validateBackup(changed,'2025-03-31')).toThrow(/allocations/);
  expect(balances(d,'2025-03-31').annual).toBe(0.5);
 });
});
