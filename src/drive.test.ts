import { describe, expect, it, vi } from 'vitest';
import { DriveSnapshots } from './drive';
import { emptyData } from './domain';
import { createSnapshot } from './sync';

const a=createSnapshot(emptyData(),[],'00000000-0000-4000-8000-000000000001','2026-01-01T00:00:00.000Z');
const b=createSnapshot(emptyData(),[a.id],'00000000-0000-4000-8000-000000000002','2026-01-02T00:00:00.000Z');
const json=(value:unknown,status=200)=>new Response(JSON.stringify(value),{status,headers:{'Content-Type':'application/json'}});
const meta=(id:string)=>({id,name:'mes-conges-snapshot-v1.json',size:'100'});

describe('client Drive à snapshots immuables',()=>{
 it('parcourt toutes les pages et télécharge chaque fichier avec le jeton en en-tête',async()=>{
  const mock=vi.fn().mockResolvedValueOnce(json({files:[meta('f1')],nextPageToken:'next'})).mockResolvedValueOnce(json({files:[meta('f2')]})).mockResolvedValueOnce(json(a)).mockResolvedValueOnce(json(b));
  const result=await new DriveSnapshots('token-test',mock).list();
  expect(result.map(s=>s.id)).toEqual([a.id,b.id]);expect(mock).toHaveBeenCalledTimes(4);
  for(const [url,init] of mock.mock.calls){expect(String(url)).not.toContain('token-test');expect(init.headers.Authorization).toBe('Bearer token-test');expect(init.cache).toBe('no-store');}
  expect(String(mock.mock.calls[0][0])).toContain('spaces=appDataFolder');
  expect(String(mock.mock.calls[1][0])).toContain('pageToken=next');
 });
 it('crée un nouveau fichier au lieu de mettre à jour ou supprimer un historique',async()=>{
  const mock=vi.fn().mockResolvedValue(json({id:'new-drive-file'}));
  await new DriveSnapshots('token-test',mock).create(a);
  const [url,init]=mock.mock.calls[0];expect(String(url)).toContain('uploadType=multipart');expect(init.method).toBe('POST');
  expect(init.body).toContain('"parents":["appDataFolder"]');expect(init.body).toContain(a.id);
 });
 it('rejette un historique incomplet, une pagination répétée et les fichiers trop grands',async()=>{
  await expect(new DriveSnapshots('x',vi.fn().mockResolvedValueOnce(json({files:[meta('f')]})).mockResolvedValueOnce(json(b))).list()).rejects.toThrow(/incomplet/);
  await expect(new DriveSnapshots('x',vi.fn().mockImplementation(async()=>json({files:[],nextPageToken:'same'}))).list()).rejects.toThrow(/Pagination/);
  await expect(new DriveSnapshots('x',vi.fn().mockResolvedValue(json({files:[{...meta('f'),size:'5000001'}]}))).list()).rejects.toThrow(/volumineux/);
 });
 it('signale les erreurs réseau et les autorisations sans modifier de données',async()=>{
  await expect(new DriveSnapshots('x',vi.fn().mockResolvedValue(json({},401))).list()).rejects.toThrow(/expirée/);
  await expect(new DriveSnapshots('x',vi.fn().mockRejectedValue(Error('offline'))).list()).rejects.toThrow('offline');
  await expect(new DriveSnapshots('x',vi.fn().mockResolvedValue(json({},403))).create(a)).rejects.toThrow(/refusé/);
 });
});
