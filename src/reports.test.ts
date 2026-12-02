import { describe, expect, it } from 'vitest';
import { buildLeave, emptyData } from './domain';
import { makeReport, reportCsv } from './reports';

describe('rapport annuel',()=>{
 it('compte uniquement les jours du congé dans l’année et conserve les sources totales',()=>{
  const d=emptyData();d.annual=[{year:2025,days:30,extended:false}];
  d.leaves=[buildLeave(d,'2025-12-30',5,0,5,'2025-12-01')];
  expect(makeReport(d,2025,'2026-01-04').leaves[0]).toMatchObject({daysInYear:2,totalDays:5,annual:5});
  expect(makeReport(d,2026,'2026-01-04').leaves[0]).toMatchObject({daysInYear:3,totalDays:5,annual:5});
 });
 it('affiche les sources expirées séparément des droits disponibles',()=>{
  const d=emptyData();d.annual=[{year:2024,days:5,extended:false},{year:2025,days:3,extended:false}];
  expect(makeReport(d,2026,'2026-06-01').sources.map(s=>s.status)).toEqual(['Expiré','Disponible']);
 });
 it('échappe les formules et les guillemets pour les tableurs',()=>{
  const d=emptyData();d.openings=[{id:'x',date:'2025-01-01',days:2,note:' =1+1; "texte"'}];
  const csv=reportCsv(makeReport(d,2025,'2025-06-01'));
  expect(csv.startsWith('\ufeff')).toBe(true);expect(csv).toContain('"\' =1+1; ""texte"""');
 });
 it('refuse une période invalide',()=>{expect(()=>makeReport(emptyData(),0,'2025-01-01')).toThrow();});
});
