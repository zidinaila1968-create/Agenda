import { validateBackup, type Data } from './domain';

/** Immutable snapshots: a concurrent upload creates a separate branch, never replaces another file. */
export type Snapshot = { format:'mes-conges-snapshot-v1'; id:string; parents:string[]; createdAt:string; data:Data };
export const MAX_SNAPSHOTS = 500;
const ID = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export function parseSnapshot(value:unknown):Snapshot {
  if (!value || typeof value!=='object') throw Error('Sauvegarde Drive illisible.');
  const v=value as Record<string,unknown>;
  if (v.format!=='mes-conges-snapshot-v1' || typeof v.id!=='string' || !ID.test(v.id) ||
      !Array.isArray(v.parents) || v.parents.length>MAX_SNAPSHOTS || v.parents.some(p=>typeof p!=='string'||!ID.test(p)) ||
      new Set(v.parents).size!==v.parents.length || v.parents.includes(v.id) ||
      typeof v.createdAt!=='string' || !/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z$/.test(v.createdAt) ||
      !Number.isFinite(Date.parse(v.createdAt))) throw Error('Sauvegarde Drive non reconnue.');
  return {format:'mes-conges-snapshot-v1',id:v.id,parents:v.parents as string[],createdAt:v.createdAt,data:validateBackup(v.data)};
}

/** Reject duplicates, missing history and cycles; never infer the latest revision from clocks. */
export function analyzeHistory(input:unknown[]):{snapshots:Snapshot[];heads:Snapshot[];byId:Map<string,Snapshot>} {
  if(input.length>MAX_SNAPSHOTS) throw Error('Historique Drive trop volumineux : aucune modification effectuée.');
  const snapshots=input.map(parseSnapshot), byId=new Map<string,Snapshot>();
  for(const s of snapshots) { if(byId.has(s.id)) throw Error('Identifiant Drive en double : aucune modification effectuée.'); byId.set(s.id,s); }
  const state=new Map<string,number>(); const referenced=new Set<string>();
  function visit(id:string){
    if(state.get(id)===1)throw Error('Historique Drive cyclique : aucune modification effectuée.');
    if(state.get(id)===2)return;
    const s=byId.get(id); if(!s)throw Error('Historique Drive incomplet : aucune modification effectuée.');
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
  while(todo.length){const id=todo.pop()!;if(id===ancestor)return true;if(seen.has(id))continue;seen.add(id);todo.push(...byId.get(id)!.parents);}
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
export function createSnapshot(data:Data,parents:string[], id:string=crypto.randomUUID(),now:string=new Date().toISOString()):Snapshot {
  return parseSnapshot({format:'mes-conges-snapshot-v1',id,parents,createdAt:now,data});
}
