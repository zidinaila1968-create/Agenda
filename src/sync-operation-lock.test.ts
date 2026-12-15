import {afterEach,describe,expect,it,vi} from 'vitest';
import {withSyncOperationLock} from './sync-operation-lock';

function fakeLocks(){
 let held=false;
 return {request:async (_name:string,_options:unknown,callback:(lock:object|null)=>Promise<unknown>)=>{
  if(held)return callback(null);
  held=true;try{return await callback({});}finally{held=false;}
 }};
}
afterEach(()=>vi.unstubAllGlobals());
describe('exclusion des opérations de synchronisation',()=>{
 it('refuse sans verrou et sans exécuter de travail',async()=>{
  vi.stubGlobal('navigator',{});const work=vi.fn(async()=>1);
  await expect(withSyncOperationLock(work)).rejects.toThrow(/verrou exclusif/);expect(work).not.toHaveBeenCalled();
 });
 it('exclut les opérations pendant toute la durée et libère après succès',async()=>{
  vi.stubGlobal('navigator',{locks:fakeLocks()});let release!:()=>void,started!:()=>void;
  const wait=new Promise<void>(resolve=>{release=resolve;}),ready=new Promise<void>(resolve=>{started=resolve;});
  const first=withSyncOperationLock(async()=>{started();await wait;return 42;});await ready;
  const other=vi.fn(async()=>0);await expect(withSyncOperationLock(other)).rejects.toThrow(/déjà en cours/);expect(other).not.toHaveBeenCalled();
  release();expect(await first).toBe(42);expect(await withSyncOperationLock(other)).toBe(0);
 });
 it('libère après une erreur et refuse une session interrompue',async()=>{
  vi.stubGlobal('navigator',{locks:fakeLocks()});await expect(withSyncOperationLock(async()=>{throw Error('network');})).rejects.toThrow('network');
  const controller=new AbortController();controller.abort();const work=vi.fn(async()=>1);
  await expect(withSyncOperationLock(work,controller.signal)).rejects.toThrow(/interrompue/);expect(work).not.toHaveBeenCalled();
  expect(await withSyncOperationLock(work)).toBe(1);
 });
 it('ne libère pas prématurément quand la session expire pendant une opération',async()=>{
  vi.stubGlobal('navigator',{locks:fakeLocks()});let release!:()=>void,started!:()=>void;
  const wait=new Promise<void>(resolve=>{release=resolve;}),ready=new Promise<void>(resolve=>{started=resolve;}),controller=new AbortController();
  const first=withSyncOperationLock(async()=>{started();await wait;},controller.signal);await ready;controller.abort();
  await expect(withSyncOperationLock(async()=>1)).rejects.toThrow(/déjà en cours/);release();await first;
  expect(await withSyncOperationLock(async()=>1)).toBe(1);
 });
});
