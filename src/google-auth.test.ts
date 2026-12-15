import { afterEach, describe, expect, it, vi } from 'vitest';
import { connectGoogle, GoogleSession, GOOGLE_SCOPES } from './google-auth';
import { emptyData } from './domain';
import { syncOnce, type LocalSyncStore } from './sync-runner';
const token={access_token:'private-token',expires_in:3600,scope:GOOGLE_SCOPES.join(' ')};
const clientId='public-client.apps.googleusercontent.com';
function provider(response:unknown){return {initTokenClient:vi.fn((c:any)=>({requestAccessToken:vi.fn(()=>c.callback(response))}))};}
function request(user:unknown,status=200){return vi.fn().mockResolvedValue(new Response(JSON.stringify(user),{status}));}
afterEach(()=>vi.useRealTimers());
describe('autorisation Google',()=>{
 it('vérifie le compte et garde le jeton hors des paramètres et URLs',async()=>{
  const req=request({sub:'123',email:'USER@gmail.com',email_verified:true});
  const session=await connectGoogle(provider(token),clientId,req);
  expect(session.identity).toEqual({sub:'123',email:'user@gmail.com'});
  expect(String(req.mock.calls[0][0])).not.toContain('private-token');
  expect(req.mock.calls[0][1].headers.Authorization).toBe('Bearer private-token');
  expect(JSON.stringify(session)).not.toContain('private-token');expect(JSON.stringify(session.drive())).not.toContain('private-token');session.disconnect();expect(()=>session.drive()).toThrow(/requise/);
 });
 it('refuse les autorisations partielles, les comptes non vérifiés et non Gmail',async()=>{
  const req=request({sub:'1',email:'x@gmail.com',email_verified:true});
  await expect(connectGoogle(provider({...token,scope:GOOGLE_SCOPES[0]}),clientId,req)).rejects.toThrow(/incomplètes/);expect(req).not.toHaveBeenCalled();
  await expect(connectGoogle(provider(token),clientId,request({sub:'1',email:'x@company.com',email_verified:true}))).rejects.toThrow(/Gmail/);
  await expect(connectGoogle(provider(token),clientId,request({sub:'1',email:'x@gmail.com',email_verified:false}))).rejects.toThrow(/Gmail/);
 });
 it('refuse un identifiant manquant, une fenêtre annulée et un jeton expiré',async()=>{
  await expect(connectGoogle(provider(token),'',request({}))).rejects.toThrow(/non configuré/);
  const denied={initTokenClient:(c:any)=>({requestAccessToken:()=>c.error_callback()})};
  await expect(connectGoogle(denied,clientId,request({}))).rejects.toThrow(/annulée/);
  vi.useFakeTimers();vi.setSystemTime(new Date('2026-01-01T00:00:00Z'));
  const session=await connectGoogle(provider(token),clientId,request({sub:'1',email:'x@gmail.com',email_verified:true}));
  vi.advanceTimersByTime(3600_000);expect(()=>session.drive()).toThrow(/expirée/);
 });
});


describe('durée de vie de la session Google préparatoire',()=>{
 it('lie de façon immuable l’identité à son jeton',()=>{
  const identity={sub:'1',email:'x@gmail.com'},session=new GoogleSession(identity,'secret',Date.now()+60000);
  identity.sub='autre-compte';expect(session.identity.sub).toBe('1');
  expect(Reflect.set(session.identity,'sub','autre-compte')).toBe(false);
  expect(Reflect.set(session,'identity',{sub:'autre-compte',email:'x@gmail.com'})).toBe(false);
  expect(session.identity.sub).toBe('1');session.disconnect();
 });
 it('révoque explicitement en invalidant immédiatement les clients et sans exposer le jeton dans le résultat',async()=>{
  let callback!:(result:unknown)=>void;const revoke=vi.fn((_token:string,cb:(result:unknown)=>void)=>{callback=cb;});
  const session=new GoogleSession({sub:'1',email:'x@gmail.com'},'secret-token',Date.now()+60000);
  const drive=session.drive(),pending=session.revoke({revoke});
  expect(session.signal.aborted).toBe(true);await expect(drive.list()).rejects.toThrow(/requise/);
  expect(revoke).toHaveBeenCalledWith('secret-token',expect.any(Function));callback({successful:true});
  expect(await pending).toBe('revoked');expect(JSON.stringify(session)).not.toContain('secret-token');
 });
 it('ne prétend pas révoquer si Google refuse, ne répond pas ou si la requête échoue',async()=>{
  vi.useFakeTimers();
  const create=()=>new GoogleSession({sub:'1',email:'x@gmail.com'},'secret-token',Date.now()+60000);
  const denied=create();expect(await denied.revoke({revoke:(_t,cb)=>cb({successful:false,error:'invalid_token'})})).toBe('unconfirmed');
  const failure=create();expect(await failure.revoke({revoke:()=>{throw Error('secret-token');}})).toBe('unconfirmed');
  const timeout=create();const pending=timeout.revoke({revoke:()=>{}});vi.advanceTimersByTime(10000);
  expect(await pending).toBe('unconfirmed');expect(timeout.signal.aborted).toBe(true);
 });
 it('invalide tous les clients Drive obtenus avant la déconnexion',async()=>{
  const fetcher=vi.fn().mockResolvedValue(new Response(JSON.stringify({files:[]})));
  const session=new GoogleSession({sub:'1',email:'x@gmail.com'},'secret',Date.now()+60000,fetcher);
  const a=session.drive(),b=session.drive();session.disconnect();session.disconnect();
  await expect(a.list()).rejects.toThrow(/requise/);
  await expect(b.list()).rejects.toThrow(/requise/);
  expect(fetcher).not.toHaveBeenCalled();expect(JSON.stringify(session)).not.toContain('secret');
 });
 it('annule toutes les requêtes en cours sans accepter leurs réponses tardives',async()=>{
  const release:(()=>void)[]=[];const signals:AbortSignal[]=[];
  const fetcher=vi.fn((_url:unknown,init:RequestInit)=>new Promise<Response>(resolve=>{
   signals.push(init.signal!);release.push(()=>resolve(new Response(JSON.stringify({files:[]}))));
  }));
  const session=new GoogleSession({sub:'1',email:'x@gmail.com'},'secret',Date.now()+60000,fetcher as typeof fetch);
  const drive=session.drive(),a=drive.list(),b=drive.list();
  const assertions=Promise.all([expect(a).rejects.toThrow(/requise/),expect(b).rejects.toThrow(/requise/)]);
  expect(signals).toHaveLength(2);session.disconnect();expect(signals.every(s=>s.aborted)).toBe(true);
  // A non-cooperative provider might still resolve; its result must be discarded.
  release.forEach(resolve=>resolve());await assertions;
 });
 it('ignore une réponse dont le corps arrive après la déconnexion',async()=>{
  let release!:()=>void;const stream=new ReadableStream<Uint8Array>({start(controller){release=()=>{controller.enqueue(new TextEncoder().encode('{"files":[]}'));controller.close();};}});
  const session=new GoogleSession({sub:'1',email:'x@gmail.com'},'secret',Date.now()+60000,vi.fn().mockResolvedValue(new Response(stream)));
  const pending=session.drive().list();const assertion=expect(pending).rejects.toThrow(/requise/);
  await Promise.resolve();await Promise.resolve();session.disconnect();release();await assertion;
 });
 it('expire également les clients précédemment créés et annule les opérations en cours',async()=>{
  vi.useFakeTimers();vi.setSystemTime(new Date('2026-01-01T00:00:00Z'));
  let signal!:AbortSignal,release!:()=>void;
  const fetcher=vi.fn((_url:unknown,init:RequestInit)=>new Promise<Response>(resolve=>{signal=init.signal!;release=()=>resolve(new Response('{"files":[]}'));}));
  const session=new GoogleSession({sub:'1',email:'x@gmail.com'},'secret',Date.now()+1000,fetcher as typeof fetch);
  const drive=session.drive(),pending=drive.list(),assertion=expect(pending).rejects.toThrow(/expirée/);
  vi.advanceTimersByTime(1000);expect(signal.aborted).toBe(true);release();await assertion;
  await expect(drive.list()).rejects.toThrow(/expirée/);
 });
 it('ne modifie pas le stockage local si la déconnexion interrompt la lecture distante',async()=>{
  let release!:()=>void;
  const fetcher=vi.fn(()=>new Promise<Response>(resolve=>{release=()=>resolve(new Response('{"files":[]}'));}));
  const session=new GoogleSession({sub:'1',email:'x@gmail.com'},'secret',Date.now()+60000,fetcher as typeof fetch);
  const commit=vi.fn();const local:LocalSyncStore={read:async()=>({data:emptyData(),baseId:null,revision:'r'}),commit};
  const pending=syncOnce(local,session.drive());const assertion=expect(pending).rejects.toThrow(/requise/);
  await vi.waitFor(()=>expect(fetcher).toHaveBeenCalled());session.disconnect();release();await assertion;expect(commit).not.toHaveBeenCalled();
 });
 it('ne met pas à jour la base locale si un envoi devient ambigu après déconnexion',async()=>{
  let release!:()=>void;let sent=false;
  const fetcher=vi.fn((url:unknown)=>{
   if(String(url).includes('/upload/')){sent=true;return new Promise<Response>(resolve=>{release=()=>resolve(new Response('{"id":"remote-file"}'));});}
   return Promise.resolve(new Response('{"files":[]}'));
  });
  const session=new GoogleSession({sub:'1',email:'x@gmail.com'},'secret',Date.now()+60000,fetcher as typeof fetch);
  const commit=vi.fn();const local:LocalSyncStore={read:async()=>({data:emptyData(),baseId:null,revision:'r'}),commit};
  const pending=syncOnce(local,session.drive(),()=> '00000000-0000-4000-8000-000000000001');
  await vi.waitFor(()=>expect(sent).toBe(true));session.disconnect();release();
  expect(await pending).toMatchObject({type:'remote-unconfirmed'});
  // The server may have accepted the upload: retry must inspect history, not assume failure.
  expect(commit).not.toHaveBeenCalled();
 });
 it('ne prolonge pas la validité du jeton par le temps passé à vérifier le compte',async()=>{
  vi.useFakeTimers();vi.setSystemTime(new Date('2026-01-01T00:00:00Z'));
  const fetcher=vi.fn(async()=>{vi.advanceTimersByTime(2000);return new Response(JSON.stringify({sub:'1',email:'x@gmail.com',email_verified:true}));});
  await expect(connectGoogle(provider({...token,expires_in:1}),clientId,fetcher)).rejects.toThrow(/expirée/);
 });
});
