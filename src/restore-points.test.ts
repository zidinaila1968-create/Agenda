import {describe,expect,it} from 'vitest';
import {emptyData} from './domain';
import {MAX_RESTORE_POINTS,RESTORE_POINTS_KEY,STORAGE_KEY,readRestorePoints,removeRestorePoint,restoreWithSafetyCopy} from './storage';

function memory(initial:Record<string,string>={}){
 const values=new Map(Object.entries(initial));
 return {getItem:(key:string)=>values.get(key)??null,setItem:(key:string,value:string)=>{values.set(key,value);},values};
}
const data=(date:string)=>JSON.stringify({...emptyData(),startDate:date});
describe('copies locales avant une restauration',()=>{
 it('préserve exactement la version précédente, même si elle est invalide',()=>{
  const original='{corrompu',store=memory({[STORAGE_KEY]:original});
  const result=restoreWithSafetyCopy(data('2024-01-01'),()=>store,original);
  expect(result.data.startDate).toBe('2024-01-01');expect(store.getItem(STORAGE_KEY)).toBe(result.raw);
  expect(readRestorePoints(()=>store)).toMatchObject([{raw:original}]);
 });
 it('ne crée pas de copie inutile si les données sont identiques ou absentes',()=>{
  const store=memory();restoreWithSafetyCopy(data(''),()=>store,null);
  const raw=store.getItem(STORAGE_KEY)!;restoreWithSafetyCopy(raw,()=>store,raw);
  expect(store.getItem(RESTORE_POINTS_KEY)).toBeNull();
 });
 it('refuse un fichier invalide ou une révision périmée sans rien écrire',()=>{
  const old=data('2024-01-01'),store=memory({[STORAGE_KEY]:old});
  expect(()=>restoreWithSafetyCopy('{bad',()=>store,old)).toThrow();
  expect(()=>restoreWithSafetyCopy(data('2025-01-01'),()=>store,'stale')).toThrow(/autre fenêtre/);
  expect(store.getItem(STORAGE_KEY)).toBe(old);expect(store.getItem(RESTORE_POINTS_KEY)).toBeNull();
 });
 it('arrête la restauration si l’écriture de sécurité est refusée',()=>{
  const old=data('2024-01-01'),store=memory({[STORAGE_KEY]:old});
  const limited={...store,setItem:(key:string,value:string)=>{if(key===RESTORE_POINTS_KEY)throw new DOMException('quota','QuotaExceededError');store.setItem(key,value);}};
  expect(()=>restoreWithSafetyCopy(data('2025-01-01'),()=>limited,old)).toThrow('quota');
  expect(store.getItem(STORAGE_KEY)).toBe(old);expect(store.getItem(RESTORE_POINTS_KEY)).toBeNull();
 });
 it('garde la copie de sécurité si la destination refuse l’écriture',()=>{
  const old=data('2024-01-01'),store=memory({[STORAGE_KEY]:old});
  const limited={...store,setItem:(key:string,value:string)=>{if(key===STORAGE_KEY)throw Error('destination');store.setItem(key,value);}};
  expect(()=>restoreWithSafetyCopy(data('2025-01-01'),()=>limited,old)).toThrow('destination');
  expect(store.getItem(STORAGE_KEY)).toBe(old);expect(readRestorePoints(()=>store)[0].raw).toBe(old);
 });
 it('détecte une modification de la source durant la préparation, sans l’écraser',()=>{
  const old=data('2024-01-01'),other=data('2023-01-01'),store=memory({[STORAGE_KEY]:old});
  const racing={...store,setItem:(key:string,value:string)=>{store.setItem(key,value);if(key===RESTORE_POINTS_KEY)store.setItem(STORAGE_KEY,other);}};
  expect(()=>restoreWithSafetyCopy(data('2025-01-01'),()=>racing,old)).toThrow(/autre fenêtre/);
  expect(store.getItem(STORAGE_KEY)).toBe(other);expect(readRestorePoints(()=>store)[0].raw).toBe(old);
 });
 it('ne détruit pas un registre illisible et bloque la restauration',()=>{
  const old=data('2024-01-01'),store=memory({[STORAGE_KEY]:old,[RESTORE_POINTS_KEY]:'{broken'});
  expect(()=>restoreWithSafetyCopy(data('2025-01-01'),()=>store,old)).toThrow(/illisibles/);
  expect(store.getItem(STORAGE_KEY)).toBe(old);expect(store.getItem(RESTORE_POINTS_KEY)).toBe('{broken');
 });
 it('conserve au maximum cinq copies et exige une suppression explicite',()=>{
  const store=memory({[STORAGE_KEY]:data('2020-01-01')});
  for(let i=1;i<=MAX_RESTORE_POINTS;i++)restoreWithSafetyCopy(data(`${2020+i}-01-01`),()=>store,store.getItem(STORAGE_KEY));
  const before=store.getItem(STORAGE_KEY),points=readRestorePoints(()=>store);
  expect(points).toHaveLength(5);expect(()=>restoreWithSafetyCopy(data('2026-01-01'),()=>store,before)).toThrow(/pleines/);
  expect(store.getItem(STORAGE_KEY)).toBe(before);expect(readRestorePoints(()=>store)).toEqual(points);
  removeRestorePoint(points[0].id,()=>store);restoreWithSafetyCopy(data('2026-01-01'),()=>store,before);
  expect(readRestorePoints(()=>store)).toHaveLength(5);
 });
 it('restaurer une copie préserve à son tour les données remplacées',()=>{
  const first=data('2020-01-01'),store=memory({[STORAGE_KEY]:first});
  restoreWithSafetyCopy(data('2021-01-01'),()=>store,first);const second=store.getItem(STORAGE_KEY)!;
  restoreWithSafetyCopy(readRestorePoints(()=>store)[0].raw,()=>store,second);
  expect(store.getItem(STORAGE_KEY)).toBe(first);expect(readRestorePoints(()=>store).map(p=>p.raw)).toEqual([first,second]);
 });
});
