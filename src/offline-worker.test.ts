import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import { describe, expect, it, vi } from 'vitest';

// Exercise the same worker template used in the production build with a simulated browser cache.
function worker(failInstall = false) {
  const listeners = new Map<string, (e: any) => void>();
  const stores = new Map<string, Map<string,string>>();
  stores.set('unrelated-cache', new Map());
  stores.set('mes-conges-app-old', new Map());
  const cache = {
    async open(name: string) {
      if (!stores.has(name)) stores.set(name,new Map());
      const store=stores.get(name)!;
      return {
        addAll: async (urls: string[]) => { if (failInstall) throw Error('offline'); urls.forEach(u=>store.set(u,`cached:${u}`)); },
        match: async (url: string) => store.get(url),
      };
    },
    async delete(name: string) { return stores.delete(name); },
    async keys() { return [...stores.keys()]; },
  };
  const source=readFileSync('scripts/offline-worker.js','utf8').replace('__CACHE_VERSION__',JSON.stringify('new')).replace('__PRECACHE_FILES__',JSON.stringify(['index.html','assets/app.js']));
  const fetch=vi.fn(async ()=>'network');
  runInNewContext(source,{self:{registration:{scope:'https://example.test/agenda/'},addEventListener:(name:string,cb:(e:any)=>void)=>listeners.set(name,cb)},caches:cache,fetch,URL});
  async function lifecycle(name:string) { let promise: Promise<void> | undefined; listeners.get(name)!({waitUntil:(p:Promise<void>)=>promise=p}); await promise; }
  function request(url:string, mode='no-cors', method='GET') { let result:Promise<string>|undefined; listeners.get('fetch')!({request:{url,mode,method},respondWith:(p:Promise<string>)=>result=p}); return result; }
  return { lifecycle, request, stores, fetch };
}
describe('cache du service worker',()=>{
  it('prépare les fichiers, sert la page et les ressources hors ligne sous un sous-chemin',async()=>{
    const w=worker();await w.lifecycle('install');await w.lifecycle('activate');
    expect(await w.request('https://example.test/agenda/','navigate')).toBe('cached:https://example.test/agenda/index.html');
    expect(await w.request('https://example.test/agenda/assets/app.js')).toBe('cached:https://example.test/agenda/assets/app.js');
    expect(w.fetch).not.toHaveBeenCalled();
    expect([...w.stores.keys()]).toEqual(['unrelated-cache','mes-conges-app-new']);
  });
  it('ne met jamais en cache les données, requêtes externes ou requêtes non prévues',async()=>{
    const w=worker();await w.lifecycle('install');
    for(const args of [
      ['https://example.test/agenda/api/data'], ['https://example.test/agenda/assets/app.js?private=1'],
      ['https://other.test/agenda/assets/app.js'], ['https://example.test/agenda/assets/app.js','no-cors','POST'],
      ['https://example.test/outside/','navigate'],
    ]) expect(w.request(args[0],args[1],args[2])).toBeUndefined();
  });
  it('abandonne une installation incomplète sans toucher au cache précédent',async()=>{
    const w=worker(true);await expect(w.lifecycle('install')).rejects.toThrow('offline');
    expect([...w.stores.keys()]).toEqual(['unrelated-cache','mes-conges-app-old']);
  });
});
