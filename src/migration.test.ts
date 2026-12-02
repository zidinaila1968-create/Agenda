import { IDBFactory } from 'fake-indexeddb';
import { describe, expect, it } from 'vitest';
import { emptyData } from './domain';
import { SyncDatabase } from './sync-db';
import { stageLegacyMigration } from './migration';

function legacy(initial:string|null){let raw=initial;return {getItem:()=>raw,set:(s:string|null)=>{raw=s;},value:()=>raw};}
describe('préparation de la migration locale',()=>{
 it('copie la version existante avec son empreinte exacte sans supprimer la source',async()=>{
  const db=await SyncDatabase.open('a',new IDBFactory()),data=emptyData();data.startDate='2025-01-01';const raw=JSON.stringify(data),store=legacy(raw);
  const result=await stageLegacyMigration(db,()=>store);expect(result.status).toBe('ready');expect((await db.read()).legacyRaw).toBe(raw);expect(store.value()).toBe(raw);db.close();
 });
 it('détecte un changement de l’ancien stockage entre les sessions et conserve les deux copies',async()=>{
  const db=await SyncDatabase.open('a',new IDBFactory()),first=emptyData();first.startDate='2025-01-01';const store=legacy(JSON.stringify(first));
  await stageLegacyMigration(db,()=>store);const second=emptyData();second.startDate='2024-01-01';store.set(JSON.stringify(second));
  const result=await stageLegacyMigration(db,()=>store);expect(result.status).toBe('legacy-changed');
  expect((await db.read()).data.startDate).toBe('2025-01-01');expect(JSON.parse(store.value()!).startDate).toBe('2024-01-01');db.close();
 });
 it('signale les données illisibles sans créer de profil vide',async()=>{
  const db=await SyncDatabase.open('a',new IDBFactory()),store=legacy('{corrompu');
  expect(await stageLegacyMigration(db,()=>store)).toEqual({status:'legacy-invalid',raw:'{corrompu'});
  await expect(db.read()).rejects.toThrow();expect(store.value()).toBe('{corrompu');db.close();
 });
 it('refuse de préparer des données structurellement lisibles mais incohérentes',async()=>{
  const db=await SyncDatabase.open('a',new IDBFactory()),data=emptyData();
  data.work=[{id:'w',date:'2025-01-05',type:'sunday',hours:12}];data.shifts=[{month:'2025-01',count:5}];
  const raw=JSON.stringify(data),store=legacy(raw);
  expect(await stageLegacyMigration(db,()=>store)).toEqual({status:'legacy-invalid',raw});
  await expect(db.read()).rejects.toThrow();expect(store.value()).toBe(raw);db.close();
 });
 it('ne considère pas un ancien profil sans référence comme une migration vérifiée',async()=>{
  const db=await SyncDatabase.open('a',new IDBFactory());await db.initialize(emptyData());
  expect((await stageLegacyMigration(db,()=>legacy(null))).status).toBe('baseline-missing');db.close();
 });
 it('détecte une écriture ancienne pendant la préparation',async()=>{
  const db=await SyncDatabase.open('a',new IDBFactory()),store=legacy(null);let calls=0;
  const result=await stageLegacyMigration(db,()=>({getItem:()=>++calls===1?null:'nouvelle version'}));
  expect(result.status).toBe('legacy-changed');expect((await db.read()).legacyRaw).toBeNull();expect(store.value()).toBeNull();db.close();
 });
});
