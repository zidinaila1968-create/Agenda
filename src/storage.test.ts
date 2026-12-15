import { describe, expect, it } from 'vitest';
import { emptyData } from './domain';
import { readStoredData, restoreBackup, saveIfUnchanged, STORAGE_KEY } from './storage';

function memory(initial: string | null) {
  let raw=initial;
  return {getItem: (_:string) => raw, setItem: (_:string, value:string) => {raw=value;}, value: () => raw};
}
describe('stockage et récupération', () => {
  it('ne remplace pas des données existantes invalides par un solde vide', () => {
    const store=memory('{corrompu');
    expect(readStoredData(()=>store)).toEqual({status:'invalid',raw:'{corrompu'});
    expect(store.value()).toBe('{corrompu');
  });
  it('signale un stockage inaccessible sans prétendre qu’il est vide', () => {
    expect(readStoredData(()=>{throw Error('storage disabled')})).toEqual({status:'unavailable'});
  });
  it('restaure une sauvegarde valide sans écraser un fichier si elle est invalide', () => {
    const store=memory('ancien');
    expect(()=>restoreBackup('{bad',()=>store)).toThrow();
    expect(store.value()).toBe('ancien');
    const data=emptyData();data.startDate='2025-01-01';
    expect(restoreBackup(JSON.stringify(data),()=>store)).toEqual(data);
    expect(JSON.parse(store.value()!)).toEqual(data);
    expect(STORAGE_KEY).toBe('mes-conges-data-v1');
  });
  it('ne prétend pas avoir restauré si le stockage refuse l’écriture', () => {
    expect(()=>restoreBackup(JSON.stringify(emptyData()),()=>({getItem:()=>null,setItem:()=>{throw Error('quota')}}))).toThrow('quota');
  });
  it('refuse les écritures et restaurations si une autre fenêtre a modifié le stockage',()=>{
    const store=memory(JSON.stringify(emptyData()));const before=store.value();
    const other=emptyData();other.startDate='2025-01-01';store.setItem(STORAGE_KEY,JSON.stringify(other));
    const next=emptyData();next.startDate='2024-01-01';
    expect(()=>saveIfUnchanged(next,before,()=>store)).toThrow(/autre fenêtre/);
    expect(()=>restoreBackup(JSON.stringify(next),()=>store,before)).toThrow(/autre fenêtre/);
    expect(JSON.parse(store.value()!).startDate).toBe('2025-01-01');
  });

});

describe('protection des incohérences existantes',()=>{
 it('préserve la copie brute si un solde manque et bloque la restauration incohérente',()=>{
  const d=emptyData();d.leaves=[{id:'l',start:'2025-01-01',end:'2025-01-01',days:1,comp:1,annual:0,allocations:[{creditId:'opening:perdu',kind:'comp',amount:1,label:'Solde'}]}];
  const raw=JSON.stringify(d),store=memory(raw),state=readStoredData(()=>store);
  expect(state.status).toBe('invalid');if(state.status==='invalid')expect(state.reason).toMatch(/allocations/);
  expect(store.value()).toBe(raw);
  expect(()=>restoreBackup(raw,()=>store,raw)).toThrow(/allocations/);
  expect(store.value()).toBe(raw);
 });
 it('préserve les mouvements incompatibles au lieu de les corriger automatiquement',()=>{
  const d=emptyData();d.work=[{id:'w',date:'2025-01-05',type:'sunday',hours:12}];d.shifts=[{month:'2025-01',count:5}];
  const raw=JSON.stringify(d),store=memory(raw),state=readStoredData(()=>store);
  expect(state.status).toBe('invalid');if(state.status==='invalid')expect(state.reason).toMatch(/shifts/);
  expect(store.value()).toBe(raw);
 });
});

it('refuse aussi une écriture normale incohérente avant de toucher le stockage',()=>{
 const before=JSON.stringify(emptyData()),store=memory(before),bad=emptyData();
 bad.work=[{id:'w',date:'2025-01-05',type:'sunday',hours:12}];bad.shifts=[{month:'2025-01',count:5}];
 expect(()=>saveIfUnchanged(bad,before,()=>store)).toThrow(/shifts/);
 expect(store.value()).toBe(before);
});
