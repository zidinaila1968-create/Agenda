import { validateBackup, type Data } from './domain';

/** Immutable snapshots: a concurrent upload creates a separate branch, never replaces another file. */
/** `pruned` (optional): ids of older ancestors this snapshot retires. Once the snapshot exists in
 *  Drive, those files may be deleted and a parent listed there is an intentional history boundary. */
export type Snapshot = { format:'mes-conges-snapshot-v1'; id:string; parents:string[]; createdAt:string; data:Data; pruned?:string[] };
/** Deep copy of JSON-only values (snapshots, journal records). Avoids structuredClone,
 *  which older Android WebViews lack. */
export const jsonClone = <T>(value:T):T => JSON.parse(JSON.stringify(value)) as T;
export const MAX_SNAPSHOTS = 500;
/** Compaction starts well before the hard limit and keeps a recent window of ancestry. */
export const COMPACT_THRESHOLD = 400;
export const KEEP_RECENT_SNAPSHOTS = 100;
const MAX_PRUNED = MAX_SNAPSHOTS * 2;
const ID = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export function parseSnapshot(value:unknown):Snapshot {
  if (!value || typeof value!=='object') throw Error('Sauvegarde Drive illisible.');
  const v=value as Record<string,unknown>;
  if (v.format!=='mes-conges-snapshot-v1' || typeof v.id!=='string' || !ID.test(v.id) ||
      !Array.isArray(v.parents) || v.parents.length>MAX_SNAPSHOTS || v.parents.some(p=>typeof p!=='string'||!ID.test(p)) ||
      new Set(v.parents).size!==v.parents.length || v.parents.includes(v.id) ||
      typeof v.createdAt!=='string' || !/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z$/.test(v.createdAt) ||
      !Number.isFinite(Date.parse(v.createdAt))) throw Error('Sauvegarde Drive non reconnue.');
  if (v.pruned!==undefined && (!Array.isArray(v.pruned) || v.pruned.length===0 || v.pruned.length>MAX_PRUNED ||
      v.pruned.some(p=>typeof p!=='string'||!ID.test(p)) || new Set(v.pruned).size!==v.pruned.length ||
      v.pruned.includes(v.id) || v.pruned.some(p=>(v.parents as string[]).includes(p as string)))) throw Error('Sauvegarde Drive non reconnue.');
  return {format:'mes-conges-snapshot-v1',id:v.id,parents:v.parents as string[],createdAt:v.createdAt,data:validateBackup(v.data),
    ...(v.pruned===undefined?{}:{pruned:v.pruned as string[]})};
}

/** Reject duplicates, missing history and cycles; never infer the latest revision from clocks. */
export function analyzeHistory(input:unknown[]):{snapshots:Snapshot[];heads:Snapshot[];byId:Map<string,Snapshot>} {
  if(input.length>MAX_SNAPSHOTS) throw Error('Historique Drive trop volumineux : aucune modification effectuée.');
  const snapshots=input.map(parseSnapshot), byId=new Map<string,Snapshot>();
  for(const s of snapshots) { if(byId.has(s.id)) throw Error('Identifiant Drive en double : aucune modification effectuée.'); byId.set(s.id,s); }
  // Ancestors deliberately retired by a snapshot present in Drive are a valid boundary;
  // any other missing parent still means an incomplete listing and blocks synchronization.
  const retired=new Set<string>(); for(const s of snapshots) for(const p of s.pruned??[]) retired.add(p);
  const state=new Map<string,number>(); const referenced=new Set<string>();
  function visit(id:string){
    if(state.get(id)===1)throw Error('Historique Drive cyclique : aucune modification effectuée.');
    if(state.get(id)===2)return;
    const s=byId.get(id);
    if(!s){ if(retired.has(id))return; throw Error('Historique Drive incomplet : aucune modification effectuée.'); }
    state.set(id,1); for(const p of s.parents){referenced.add(p);visit(p);} state.set(id,2);
  }
  for(const s of snapshots)visit(s.id);
  return {snapshots,heads:snapshots.filter(s=>!referenced.has(s.id)).sort((a,b)=>a.id.localeCompare(b.id)),byId};
}

function canonical(value:unknown):string {
  if(Array.isArray(value))return '['+value.map(canonical).join(',')+']';
  if(value && typeof value==='object') {
    const obj=value as Record<string,unknown>;
    return '{'+Object.keys(obj).filter(k=>obj[k]!==undefined).sort().map(k=>JSON.stringify(k)+':'+canonical(obj[k])).join(',')+'}';
  }
  return JSON.stringify(value);
}
export function sameData(a:Data,b:Data):boolean { return canonical(a)===canonical(b); }
function isAncestor(ancestor:string,descendant:Snapshot,byId:Map<string,Snapshot>):boolean {
  const todo=[descendant.id], seen=new Set<string>();
  while(todo.length){const id=todo.pop()!;if(id===ancestor)return true;if(seen.has(id))continue;seen.add(id);todo.push(...(byId.get(id)?.parents??[]));}
  return false;
}
export type SyncPlan =
 | {type:'push';parents:string[]}
 | {type:'pull';snapshot:Snapshot}
 | {type:'unchanged';snapshot:Snapshot}
 | {type:'conflict';heads:Snapshot[];reason:'first-sync'|'missing-base'|'diverged'};

/** A first device with existing history always needs an explicit user decision. */
export function planSync(local:Data, baseId:string|null, input:unknown[]):SyncPlan {
  validateBackup(local);
  const {heads,byId}=analyzeHistory(input);
  if(!baseId) return heads.length ? {type:'conflict',heads,reason:'first-sync'} : {type:'push',parents:[]};
  const base=byId.get(baseId);
  if(!base)return {type:'conflict',heads,reason:'missing-base'};
  if(heads.length!==1 || !isAncestor(baseId,heads[0],byId)) return {type:'conflict',heads,reason:'diverged'};
  const head=heads[0], localChanged=!sameData(local,base.data);
  if(head.id===baseId)return localChanged?{type:'push',parents:[head.id]}:{type:'unchanged',snapshot:head};
  return localChanged?{type:'conflict',heads,reason:'diverged'}:{type:'pull',snapshot:head};
}
export function createSnapshot(data:Data,parents:string[], id:string=crypto.randomUUID(),now:string=new Date().toISOString(),pruned?:string[]):Snapshot {
  return parseSnapshot({format:'mes-conges-snapshot-v1',id,parents,createdAt:now,data,...(pruned&&pruned.length?{pruned}:{})});
}

/**
 * Choose which ancestors a new child of `headId` should retire. Only used on a linear tip
 * (the head is the device's base and the only head). Keeps the `keep` nearest ancestors
 * (head included) and lists every older ancestor, plus already-retired boundary ids still
 * referenced by the retained window so the boundary stays valid after older markers go.
 */
export function planCompaction(input:unknown[], headId:string, threshold=COMPACT_THRESHOLD, keep=KEEP_RECENT_SNAPSHOTS):string[] {
  const {snapshots,heads,byId}=analyzeHistory(input);
  if(snapshots.length<threshold || heads.length!==1 || heads[0].id!==headId)return [];
  // Breadth-first from the head: nearer ancestors are retained first.
  const order:string[]=[]; const seen=new Set<string>([headId]); const queue=[headId];
  while(queue.length){const id=queue.shift()!;order.push(id);for(const p of byId.get(id)?.parents??[]) if(!seen.has(p)){seen.add(p);queue.push(p);}}
  const retained=new Set(order.filter(id=>byId.has(id)).slice(0,keep));
  const pruned=order.filter(id=>!retained.has(id)&&id!==headId);
  // An oversized list would make the snapshot invalid; skip compaction rather than fail the upload.
  return pruned.length<=MAX_PRUNED?pruned:[];
}

/**
 * Retired snapshots that may be deleted now, deepest first so an interruption never
 * disconnects the remaining ones. Never deletes a head, the given base, or anything
 * that is not an ancestor of the snapshot that retired it.
 */
export function collectableSnapshots(input:unknown[], protect:(string|null|undefined)[]=[]):string[] {
  const {snapshots,heads,byId}=analyzeHistory(input);
  const guarded=new Set<string>([...heads.map(h=>h.id),...protect.filter((id):id is string=>!!id)]);
  const depth=new Map<string,number>();
  for(const marker of snapshots){
    if(!marker.pruned)continue;
    const claimed=new Set(marker.pruned);
    const seen=new Set<string>(); const queue:[string,number][]=marker.parents.map(p=>[p,1]);
    while(queue.length){
      const [id,d]=queue.shift()!; if(seen.has(id))continue; seen.add(id);
      const s=byId.get(id); if(!s)continue;
      if(claimed.has(id)&&!guarded.has(id))depth.set(id,Math.max(depth.get(id)??0,d));
      for(const p of s.parents)queue.push([p,d+1]);
    }
  }
  return [...depth.entries()].sort((a,b)=>b[1]-a[1]||a[0].localeCompare(b[0])).map(([id])=>id);
}
