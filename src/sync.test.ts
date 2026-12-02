import { describe, expect, it } from 'vitest';
import { emptyData } from './domain';
import { analyzeHistory, createSnapshot, planSync, sameData } from './sync';

const id=(n:number)=>`00000000-0000-4000-8000-${String(n).padStart(12,'0')}`;
function snap(n:number,parents:number[]=[],note=''){const d=emptyData();d.startDate=note;return createSnapshot(d,parents.map(id),id(n),'2026-01-01T12:00:00.000Z');}
describe('planification de synchronisation sans écrasement',()=>{
 it('prépare la première sauvegarde et ne remplace pas les données en première connexion',()=>{
  expect(planSync(emptyData(),null,[])).toEqual({type:'push',parents:[]});
  expect(planSync(emptyData(),null,[snap(1)])).toMatchObject({type:'conflict',reason:'first-sync'});
 });
 it('détecte les changements locaux, les changements distants et l’absence de changement',()=>{
  const a=snap(1),b=snap(2,[1],'2025-01-01'),local=emptyData();
  expect(planSync(local,a.id,[a])).toMatchObject({type:'unchanged'});
  local.startDate='2024-01-01';expect(planSync(local,a.id,[a])).toEqual({type:'push',parents:[a.id]});
  expect(planSync(a.data,a.id,[a,b])).toMatchObject({type:'pull',snapshot:{id:b.id}});
  expect(planSync(local,a.id,[a,b])).toMatchObject({type:'conflict',reason:'diverged'});
 });
 it('repère deux écritures concurrentes et conserve les deux branches',()=>{
  const root=snap(1),a=snap(2,[1],'2024-01-01'),b=snap(3,[1],'2025-01-01');
  expect(analyzeHistory([a,b,root]).heads.map(s=>s.id)).toEqual([a.id,b.id]);
  expect(planSync(a.data,a.id,[root,a,b])).toMatchObject({type:'conflict',heads:[{id:a.id},{id:b.id}]});
  const merged=snap(4,[2,3],'2025-01-01');
  expect(analyzeHistory([root,a,b,merged]).heads.map(s=>s.id)).toEqual([merged.id]);
 });
 it('refuse les historiques incomplets, cycliques ou dupliqués',()=>{
  const a=snap(1), b=snap(2,[1]);
  expect(()=>analyzeHistory([b])).toThrow(/incomplet/);
  expect(()=>analyzeHistory([a,a])).toThrow(/double/);
  const cycle={...a,parents:[b.id]};expect(()=>analyzeHistory([cycle,b])).toThrow(/cyclique/);
 });
 it('ne masque pas une base locale disparue et ne compare pas les dates des appareils',()=>{
  expect(planSync(emptyData(),id(8),[snap(1)])).toMatchObject({type:'conflict',reason:'missing-base'});
  const data=emptyData();const reordered=JSON.parse(JSON.stringify(data));expect(sameData(data,reordered)).toBe(true);
 });
 it('rejette les données malformées et les références illégitimes',()=>{
  expect(()=>analyzeHistory([{...snap(1),data:{version:1}}])).toThrow();
  expect(()=>analyzeHistory([{...snap(1),parents:['not-an-id']}])).toThrow();
 });
});
