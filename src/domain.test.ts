import { describe, expect, it } from 'vitest';
import { addDays, balances, buildLeave, credits, emptyData, holidayName, isSunday, shiftsCarry, updateLeave, updateOpening, removeOpening, removeShift, validateBackup, type Data } from './domain';
const base = (): Data => ({...emptyData(), work:[{id:'a',date:'2025-01-05',type:'sunday',hours:12},{id:'b',date:'2025-01-12',type:'sunday',hours:12}]});
describe('règles métier',()=>{
 it('un dimanche travaillé apporte deux jours',()=>expect(balances(base(),'2025-02-01').comp).toBe(4));
 it('ne transforme pas un jour férié en crédit',()=>{const d=emptyData();d.work=[{id:'h',date:'2023-01-01',type:'holiday',hours:12}];expect(isSunday('2023-01-01')).toBe(true);expect(holidayName(d,'2023-01-01')).toBeTruthy();expect(balances(d,'2023-02-01').comp).toBe(0)});
 it('consomme les crédits anciens en premier et garde la trace',()=>{const d=base();const l=buildLeave(d,'2025-03-01',3,3,0,'2025-02-01');expect(l.allocations.map(a=>[a.creditId,a.amount])).toEqual([['work:a',2],['work:b',1]]);d.leaves.push(l);expect(balances(d,'2025-02-01').comp).toBe(1)});
 it('calcule une période inclusive et refuse les chevauchements',()=>{const d=base();const l=buildLeave(d,'2025-03-01',3,3,0,'2025-02-01');expect(l.end).toBe('2025-03-04');d.leaves.push(l);expect(()=>buildLeave(d,'2025-03-03',1,1,0,'2025-02-01')).toThrow(/chevauche/);expect(addDays('2024-02-28',1)).toBe('2024-02-29')});
 it('reporte les shifts et les rattache au mois où le seuil est atteint',()=>{const d=emptyData();d.shifts=[{month:'2025-04',count:7},{month:'2025-05',count:3}];expect(credits(d,'2025-05-31').filter(c=>c.kind==='comp').map(c=>c.earned)).toEqual([1,1]);expect(shiftsCarry(d)).toBe(0)});
 it('ne compte que les mois complets terminés',()=>{const d=emptyData();d.startDate='2025-03-15';expect(balances(d,'2025-04-29').annual).toBe(0);expect(balances(d,'2025-04-30').annual).toBe(2.5)});
 it('prend les soldes annuels proches de l’expiration et accepte la répartition',()=>{const d=base();d.annual=[{year:2024,days:2.5,extended:true},{year:2025,days:10,extended:false}];const l=buildLeave(d,'2026-12-30',5,2,3,'2026-11-30');expect(l.allocations.map(a=>[a.creditId,a.amount])).toEqual([['work:a',2],['annual:2024',2.5],['annual:2025',0.5]]);expect(l.end).toBe('2027-01-05')});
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
  expect(updated.leaves[0].id).toBe(original.id);expect(updated.leaves[0].end).toBe('2025-03-03');
  expect(balances(updated,'2025-02-01').comp).toBe(2);expect(d.leaves[0].days).toBe(3);
 });
 it('garde le congé original intact si la modification échoue',()=>{
  const d=base(); const original=buildLeave(d,'2025-03-01',3,3,0,'2025-02-01'); d.leaves.push(original);
  expect(()=>updateLeave(d,original.id,'2025-03-01',5,5,0,'2025-02-01')).toThrow(/insuffisant/);
  expect(d.leaves[0]).toEqual(original); expect(balances(d,'2025-02-01').comp).toBe(1);
 });
 it('empêche un congé sur une journée travaillée',()=>{
  const d=base();expect(()=>buildLeave(d,'2025-01-04',2,2,0,'2025-02-01')).toThrow(/travaillée/);
  expect(()=>buildLeave(d,'2025-01-05',1,1,0,'2025-02-01')).toThrow(/jour travaillé/);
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
  d.leaves.push(buildLeave(d,'2025-04-02',7,0,7,'2025-03-31')); // 1 April 2025 = Aïd el-Fitr (3rd day)
  const changed={...d,excludedMonths:['2025-02']};
  expect(()=>validateBackup(changed,'2025-03-31')).toThrow(/allocations/);
  expect(balances(d,'2025-03-31').annual).toBe(0.5);
 });
});


describe('correction des sources compensatoires',()=>{
 it('corrige ou supprime un solde initial sans modifier les autres sources',()=>{
  const d=emptyData();d.openings=[{id:'a',date:'2024-01-01',days:3,note:'Ancien'},{id:'b',date:'2024-03-01',days:2,note:''}];
  const edited=updateOpening(d,'a','2024-02-01',4,' corrigé ','2025-01-01');
  expect(edited.openings[0]).toEqual({id:'a',date:'2024-02-01',days:4,note:'corrigé'});
  expect(d.openings[0].days).toBe(3);expect(removeOpening(edited,'a').openings.map(x=>x.id)).toEqual(['b']);
 });
 it('bloque toute correction ou suppression d’un solde initial partiellement utilisé',()=>{
  const d=emptyData();d.openings=[{id:'a',date:'2024-01-01',days:3,note:''}];
  d.leaves=[buildLeave(d,'2025-02-01',1,1,0,'2025-01-01')];
  expect(()=>updateOpening(d,'a','2024-01-01',4,'','2025-01-01')).toThrow(/lié à un congé/);
  expect(()=>removeOpening(d,'a')).toThrow(/lié à un congé/);expect(d.openings[0].days).toBe(3);
 });
 it('ne supprime pas un mois qui modifie un crédit de shifts postérieur consommé',()=>{
  const d=emptyData();d.shifts=[{month:'2025-01',count:4},{month:'2025-02',count:1}];
  d.leaves=[buildLeave(d,'2025-03-01',1,1,0,'2025-02-28')];
  expect(()=>removeShift(d,'2025-01','2025-02-28')).toThrow(/mois suivants/);expect(d.shifts).toHaveLength(2);
 });
 it('recalcule le report après retrait d’un mois de shifts non utilisé',()=>{
  const d=emptyData();d.shifts=[{month:'2025-01',count:4},{month:'2025-02',count:2}];
  const next=removeShift(d,'2025-01','2025-02-28');expect(shiftsCarry(next)).toBe(2);
  expect(credits(next,'2025-02-28').filter(c=>c.kind==='comp')).toHaveLength(0);expect(d.shifts).toHaveLength(2);
 });
});

describe('intégrité des mouvements lors de la restauration',()=>{
 it('refuse un jour travaillé compris dans un congé',()=>{
  const d=base();d.leaves=[buildLeave(d,'2025-02-01',2,2,0,'2025-01-31')];
  d.work.push({id:'h',date:'2025-02-02',type:'holiday',hours:12,name:'Fête'});
  expect(()=>validateBackup(d,'2025-02-03')).toThrow(/chevauche/);
 });
 it('refuse les dimanches invalides et les conflits entre shifts et journées',()=>{
  const d=emptyData();d.work=[{id:'w',date:'2025-01-06',type:'sunday',hours:12}];
  expect(()=>validateBackup(d,'2025-02-01')).toThrow(/dimanche/);
  d.work[0].date='2025-01-05';d.work[0].hours=6;
  expect(()=>validateBackup(d,'2025-02-01')).toThrow(/dimanche/);
  d.work[0].hours=12;d.shifts=[{month:'2025-01',count:0}];
  expect(()=>validateBackup(d,'2025-02-01')).toThrow(/shifts/);
  d.work=[{id:'w',date:'2025-01-01',type:'holiday',hours:6}];
  expect(()=>validateBackup(d,'2025-02-01')).toThrow(/shifts/);
  d.work[0].hours=12;expect(validateBackup(d,'2025-02-01')).toBe(d);
 });
 it('refuse les fêtes personnalisées multiples et les champs texte non textuels',()=>{
  const d=emptyData();d.holidays=[{id:'a',date:'2025-01-01',name:'A'},{id:'b',date:'2025-01-01',name:'B'}];
  expect(()=>validateBackup(d,'2025-02-01')).toThrow(/même date/);
  d.holidays=[];d.work=[{id:'h',date:'2025-01-01',type:'holiday',hours:12,note:{} as string}];
  expect(()=>validateBackup(d,'2025-02-01')).toThrow(/Format/);
 });
 it('continue d’accepter une sauvegarde ancienne sans champs facultatifs',()=>{
  const d=base();delete d.excludedMonths;delete d.annualExtensions;delete d.suppressedHolidays;delete d.catchupEnabled;
  expect(validateBackup(d,'2025-02-01')).toBe(d);
 });
});

describe('décompte des allocations',()=>{
 it('agrège les utilisations par source et exclut uniquement le congé en cours de modification',()=>{
  const d=base();const a=buildLeave(d,'2025-03-01',1,1,0,'2025-02-01');d.leaves.push(a);
  const b=buildLeave(d,'2025-03-03',2,2,0,'2025-02-01');d.leaves.push(b);
  expect(credits(d,'2025-02-01').map(c=>[c.id,c.available])).toEqual([['work:a',0],['work:b',1]]);
  expect(credits(d,'2025-02-01',a.id).map(c=>[c.id,c.available])).toEqual([['work:a',1],['work:b',1]]);
  expect(validateBackup(d,'2025-02-01')).toBe(d);
 });
 it('repère le chevauchement même lorsque les congés sont en ordre inverse',()=>{
  const d=base();const a=buildLeave(d,'2025-03-01',2,2,0,'2025-02-01');d.leaves.push(a);
  const b=buildLeave(d,'2025-03-05',1,1,0,'2025-02-01');d.leaves=[b,a];
  expect(validateBackup(d,'2025-02-01')).toBe(d);
  b.start='2025-03-02';b.end='2025-03-02';expect(()=>validateBackup(d,'2025-02-01')).toThrow(/Format/);
 });
});
