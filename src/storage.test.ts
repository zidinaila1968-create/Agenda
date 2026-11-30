import { describe, expect, it } from 'vitest';
import { emptyData } from './domain';
import { readStoredData, restoreBackup, STORAGE_KEY } from './storage';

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
});
