import { IDBFactory } from 'fake-indexeddb';
import { describe, expect, it } from 'vitest';
import { emptyData } from './domain';
import { SyncDatabase } from './sync-db';

describe('stockage transactionnel pour la future synchronisation',()=>{
 it('migre sans écraser un profil déjà présent',async()=>{
  const factory=new IDBFactory(),a=await SyncDatabase.open('test',factory),b=await SyncDatabase.open('test',factory);
  const first=emptyData();first.startDate='2025-01-01';await a.initialize(first);
  const second=emptyData();second.startDate='2024-01-01';expect((await b.initialize(second)).data.startDate).toBe('2025-01-01');a.close();b.close();
 });
 it('lie un seul compte et interdit un autre compte avant lecture ou écriture',async()=>{
  const db=await SyncDatabase.open('test',new IDBFactory());await db.initialize(emptyData());await db.bind('account-a');
  await expect(db.bind('account-b')).rejects.toThrow(/autre compte/);
  await expect(db.forAccount('account-b').read()).rejects.toThrow(/autre compte/);
  const p=await db.forAccount('account-a').read();expect(p.baseId).toBeNull();db.close();
 });
 it('refuse une synchronisation ancienne si une autre connexion modifie les données',async()=>{
  const factory=new IDBFactory(),a=await SyncDatabase.open('test',factory),b=await SyncDatabase.open('test',factory);
  await a.initialize(emptyData());await a.bind('account-a');const snapshot=await a.forAccount('account-a').read();
  const changed=emptyData();changed.startDate='2024-01-01';expect(await b.saveData(snapshot.revision,changed)).toBe(true);
  expect(await a.forAccount('account-a').commit(snapshot.revision,emptyData(),'remote')).toBe(false);
  const current=await a.read();expect(current.data.startDate).toBe('2024-01-01');expect(current.baseId).toBeNull();a.close();b.close();
 });
 it('sérialise deux sauvegardes concurrentes sur la même révision',async()=>{
  const factory=new IDBFactory(),a=await SyncDatabase.open('test',factory),b=await SyncDatabase.open('test',factory);
  const original=await a.initialize(emptyData()),one=emptyData(),two=emptyData();one.startDate='2023-01-01';two.startDate='2024-01-01';
  const result=await Promise.all([a.saveData(original.revision,one),b.saveData(original.revision,two)]);
  expect(result.filter(Boolean)).toHaveLength(1);
  const p=await a.read();expect(p.data.startDate).toBe(result[0]?'2023-01-01':'2024-01-01');expect(p.revision).not.toBe(original.revision);
  a.close();b.close();
 });
 it('n’inscrit pas de données invalides et laisse intact le profil existant',async()=>{
  const db=await SyncDatabase.open('test',new IDBFactory());const p=await db.initialize(emptyData());
  await expect(db.saveData(p.revision,{version:99} as never)).rejects.toThrow();
  expect((await db.read()).revision).toBe(p.revision);db.close();
 });
});
