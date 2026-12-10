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
  const mock=vi.fn().mockResolvedValueOnce(json({files:[]})).mockResolvedValueOnce(json({id:'new-drive-file'}));
  const drive=new DriveSnapshots('token-test',mock);await drive.list();await drive.create(a);
  const [url,init]=mock.mock.calls[1];expect(String(url)).toContain('uploadType=multipart');expect(init.method).toBe('POST');
  expect(init.body).toContain('"parents":["appDataFolder"]');expect(init.body).toContain(a.id);
 });
 it('supprime un snapshot retiré par son identifiant de fichier listé, 404 compris',async()=>{
  const mock=vi.fn().mockResolvedValueOnce(json({files:[meta('f1'),meta('f2')]})).mockResolvedValueOnce(json(a)).mockResolvedValueOnce(json(b))
   .mockResolvedValueOnce(new Response(null,{status:204})).mockResolvedValueOnce(new Response(null,{status:404}));
  const drive=new DriveSnapshots('token-test',mock);
  await expect(drive.remove(a.id)).rejects.toThrow(/Relisez/);
  await drive.list();await drive.remove(a.id);
  const [url,init]=mock.mock.calls[3];expect(String(url)).toMatch(/\/files\/f1$/);expect(init.method).toBe('DELETE');expect(init.headers.Authorization).toBe('Bearer token-test');
  await drive.remove(b.id);
  await expect(drive.remove(a.id)).rejects.toThrow(/introuvable/);
  const failing=vi.fn().mockResolvedValueOnce(json({files:[meta('f1')]})).mockResolvedValueOnce(json(a)).mockResolvedValueOnce(new Response(null,{status:403}));
  const d2=new DriveSnapshots('x',failing);await d2.list();await expect(d2.remove(a.id)).rejects.toThrow(/refusé/);
 });
 it('rejette un historique incomplet, une pagination répétée et les fichiers trop grands',async()=>{
  await expect(new DriveSnapshots('x',vi.fn().mockResolvedValueOnce(json({files:[meta('f')]})).mockResolvedValueOnce(json(b))).list()).rejects.toThrow(/incomplet/);
  await expect(new DriveSnapshots('x',vi.fn().mockImplementation(async()=>json({files:[],nextPageToken:'same'}))).list()).rejects.toThrow(/Pagination/);
  await expect(new DriveSnapshots('x',vi.fn().mockResolvedValue(json({files:[{...meta('f'),size:'5000001'}]}))).list()).rejects.toThrow(/volumineux/);
 });
 it('limite la taille cumulée réelle de l’historique même si les métadonnées mentent',async()=>{
  const files=Array.from({length:5},(_,i)=>meta(`f${i}`));let calls=0;
  const mock=vi.fn(async()=>{
   if(calls++===0)return json({files});
   const snapshot=createSnapshot(emptyData(),[],`00000000-0000-4000-8000-${String(calls).padStart(12,'0')}`);
   // Valid JSON with whitespace; every individual response is below 5 MB.
   return new Response(JSON.stringify(snapshot)+' '.repeat(4_500_000));
  });
  await expect(new DriveSnapshots('x',mock).list()).rejects.toThrow(/Historique Drive trop volumineux/);
  expect(mock).toHaveBeenCalledTimes(6);
 });
 it('refuse un envoi avant requête si la dernière lecture est absente ou si l’historique est presque plein',async()=>{
  const files=Array.from({length:4},(_,i)=>meta(`f${i}`));let calls=0;
  const mock=vi.fn(async()=>{
   if(calls++===0)return json({files});
   const snapshot=createSnapshot(emptyData(),[],`00000000-0000-4000-8000-${String(calls).padStart(12,'0')}`);
   return new Response(JSON.stringify(snapshot)+' '.repeat(4_800_000));
  });
  const drive=new DriveSnapshots('x',mock);
  await expect(drive.create(a)).rejects.toThrow(/Relisez/);expect(mock).not.toHaveBeenCalled();
  await drive.list();expect(()=>drive.checkCreate(a)).toThrow(/Historique Drive trop volumineux/);
  await expect(drive.create(a)).rejects.toThrow(/Historique Drive trop volumineux/);
  expect(mock).toHaveBeenCalledTimes(5);
 });
 it('exige une nouvelle lecture après toute tentative d’envoi',async()=>{
  const mock=vi.fn().mockResolvedValueOnce(json({files:[]})).mockResolvedValueOnce(json({},403));
  const drive=new DriveSnapshots('x',mock);await drive.list();await expect(drive.create(a)).rejects.toThrow(/refusé/);
  await expect(drive.create(a)).rejects.toThrow(/Relisez/);expect(mock).toHaveBeenCalledTimes(2);
 });
 it('annule un flux trop grand sans se fier à l’en-tête de taille',async()=>{
  let cancelled=false;
  const stream=new ReadableStream<Uint8Array>({start(controller){controller.enqueue(new Uint8Array(3_000_000));controller.enqueue(new Uint8Array(3_000_000));},cancel(){cancelled=true;}});
  const mock=vi.fn().mockResolvedValueOnce(json({files:[meta('f')]})).mockResolvedValueOnce(new Response(stream,{headers:{'content-length':'100'}}));
  await expect(new DriveSnapshots('x',mock).list()).rejects.toThrow(/volumineuse/);expect(cancelled).toBe(true);
 });
 it('limite les pages vides et les jetons de pagination anormalement longs',async()=>{
  let page=0;
  const mock=vi.fn(async()=>json({files:[],nextPageToken:String(++page)}));
  await expect(new DriveSnapshots('x',mock).list()).rejects.toThrow(/Pagination Drive trop volumineuse/);
  expect(mock).toHaveBeenCalledTimes(1000);
  await expect(new DriveSnapshots('x',vi.fn().mockResolvedValue(json({files:[],nextPageToken:'a'.repeat(4097)}))).list()).rejects.toThrow(/Pagination Drive invalide/);
 });
 it('réserve un identifiant dans appDataFolder et l’utilise pour la création multipart',async()=>{
  const mock=vi.fn().mockResolvedValueOnce(json({files:[]}))
   .mockResolvedValueOnce(json({ids:['generated-id'],space:'appDataFolder',kind:'drive#generatedIds'}))
   .mockResolvedValueOnce(json({id:'generated-id'}))
   .mockResolvedValueOnce(json({files:[meta('generated-id')]})).mockResolvedValueOnce(json(a));
  const drive=new DriveSnapshots('token-test',mock);await drive.list();const fileId=await drive.allocateFileId();
  expect(String(mock.mock.calls[1][0])).toContain('generateIds?count=1&space=appDataFolder&type=files');
  await drive.createWithFileId(a,fileId);expect(mock.mock.calls[2][1].body).toContain('"id":"generated-id"');
  await drive.list();expect(drive.fileMatches(a.id,fileId)).toBe(true);expect(drive.fileMatches(a.id,'other')).toBe(false);
 });
 it('rejette les réponses de réservation invalides sans créer de fichier',async()=>{
  for(const response of [{ids:['x'],space:'drive'},{ids:[],space:'appDataFolder'},{ids:['x','y'],space:'appDataFolder'},{ids:['bad id'],space:'appDataFolder'}]){
   const mock=vi.fn().mockResolvedValue(json(response));await expect(new DriveSnapshots('x',mock).allocateFileId()).rejects.toThrow(/Identifiant Drive invalide/);
   expect(mock).toHaveBeenCalledTimes(1);
  }
 });
 it('ne considère pas un identifiant de fichier différent comme une confirmation',async()=>{
  const mock=vi.fn().mockResolvedValueOnce(json({files:[]})).mockResolvedValueOnce(json({id:'another-id'}));
  const drive=new DriveSnapshots('x',mock);await drive.list();
  await expect(drive.createWithFileId(a,'expected-id')).rejects.toThrow(/Réponse Drive invalide/);
 });
 it('signale les erreurs réseau et les autorisations sans modifier de données',async()=>{
  await expect(new DriveSnapshots('x',vi.fn().mockResolvedValue(json({},401))).list()).rejects.toThrow(/expirée/);
  await expect(new DriveSnapshots('x',vi.fn().mockRejectedValue(Error('offline'))).list()).rejects.toThrow('offline');
  const denied=new DriveSnapshots('x',vi.fn().mockResolvedValueOnce(json({files:[]})).mockResolvedValueOnce(json({},403)));
  await denied.list();await expect(denied.create(a)).rejects.toThrow(/refusé/);
 });
});
