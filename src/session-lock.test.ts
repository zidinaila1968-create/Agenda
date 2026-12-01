import {describe,expect,it} from 'vitest';
import {acquireSessionLock} from './session-lock';

describe('verrou coopératif des fenêtres',()=>{
 it('signale explicitement l’absence ou le refus de Web Locks',async()=>{
  expect(await acquireSessionLock(undefined)).toEqual({status:'unsupported'});
  const bad={request:()=>Promise.reject(Error('disabled'))} as unknown as LockManager;
  expect(await acquireSessionLock(bad)).toEqual({status:'unsupported'});
 });
 it('conserve le verrou jusqu’à sa libération et refuse une seconde fenêtre',async()=>{
  let taken=false;
  const manager={request:async (_name:string,_options:unknown,callback:(value:object|null)=>Promise<void>|void)=>{
    if(taken)return callback(null);taken=true;
    try{return await callback({name:'lock'});}finally{taken=false;}
  }} as unknown as LockManager;
  const first=await acquireSessionLock(manager);expect(first.status).toBe('acquired');
  expect(await acquireSessionLock(manager)).toEqual({status:'busy'});
  if(first.status==='acquired')first.release();
  await Promise.resolve();await Promise.resolve();
  const next=await acquireSessionLock(manager);expect(next.status).toBe('acquired');if(next.status==='acquired')next.release();
 });
});
