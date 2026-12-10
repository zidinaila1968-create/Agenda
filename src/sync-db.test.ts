import { IDBFactory } from 'fake-indexeddb';
import { describe, expect, it, vi } from 'vitest';
import { emptyData } from './domain';
import { SyncDatabase } from './sync-db';

describe('stockage transactionnel pour la future synchronisation',()=>{
 it('ferme une connexion arrivée après un refus pour ouverture bloquée',async()=>{
  const close=vi.fn(),abort=vi.fn();
  const request:{onblocked?:()=>void;onsuccess?:()=>void;onupgradeneeded?:()=>void;result:{close:()=>void};transaction:{abort:()=>void}}={result:{close},transaction:{abort}};
  const factory={open:()=>request} as unknown as IDBFactory;
  const pending=SyncDatabase.open('test',factory);request.onblocked!();
  await expect(pending).rejects.toThrow(/autres onglets/);
  request.onupgradeneeded!();expect(abort).toHaveBeenCalledOnce();
  request.onsuccess!();expect(close).toHaveBeenCalledOnce();
 });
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
 it('annule une transaction locale de synchronisation et empêche toute transaction ultérieure après déconnexion',async()=>{
  const db=await SyncDatabase.open('test',new IDBFactory());await db.initialize(emptyData());await db.bind('account');
  const controller=new AbortController(),store=db.forAccount('account',controller.signal),before=await store.read();
  const modified=emptyData();modified.startDate='2024-01-01';
  const pending=store.commit(before.revision,modified,'remote-id');controller.abort();
  await expect(pending).rejects.toThrow(/Session interrompue/);
  expect((await db.read()).data.startDate).toBe('');expect((await db.read()).baseId).toBeNull();
  await expect(store.read()).rejects.toThrow(/Session interrompue/);
  await expect(store.commit(before.revision,modified,'remote-id')).rejects.toThrow(/Session interrompue/);
  db.close();
 });
 it('ne lie pas un compte lorsque la session est interrompue durant la transaction',async()=>{
  const db=await SyncDatabase.open('test',new IDBFactory());const before=await db.initialize(emptyData());
  const controller=new AbortController();const pending=db.bind('account',controller.signal);controller.abort();
  await expect(pending).rejects.toThrow(/Session interrompue/);
  const current=await db.read();expect(current.accountId).toBeNull();expect(current.revision).toBe(before.revision);db.close();
 });
 it('ne remplace pas une transaction déjà validée si la session est interrompue ensuite',async()=>{
  const db=await SyncDatabase.open('test',new IDBFactory());await db.initialize(emptyData());await db.bind('account');
  const controller=new AbortController(),store=db.forAccount('account',controller.signal),before=await store.read();
  const changed=emptyData();changed.startDate='2024-01-01';expect(await store.commit(before.revision,changed,'remote-id')).toBe(true);
  controller.abort();const after=await db.read();expect(after.data.startDate).toBe('2024-01-01');expect(after.baseId).toBe('remote-id');db.close();
 });
 it('n’inscrit pas de données invalides et laisse intact le profil existant',async()=>{
  const db=await SyncDatabase.open('test',new IDBFactory());const p=await db.initialize(emptyData());
  await expect(db.saveData(p.revision,{version:99} as never)).rejects.toThrow();
  expect((await db.read()).revision).toBe(p.revision);db.close();
 });
});
