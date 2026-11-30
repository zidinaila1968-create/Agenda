import { afterEach, describe, expect, it, vi } from 'vitest';
import { connectGoogle, GOOGLE_SCOPES } from './google-auth';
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
