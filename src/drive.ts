import { analyzeHistory, MAX_SNAPSHOTS, parseSnapshot, type Snapshot } from './sync';

const NAME='mes-conges-snapshot-v1.json';
const MAX_BYTES=5_000_000;
const MAX_HISTORY_BYTES=20_000_000;
const MAX_LIST_PAGES=1_000;
// Leave room for the next list metadata, which is not under our control.
const HISTORY_HEADROOM=1_000_000;
const FILES='https://www.googleapis.com/drive/v3/files';
const UPLOAD='https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&fields=id';
type Fetch = typeof fetch;

async function check(response:Response):Promise<Response> {
  if(response.ok)return response;
  if(response.status===401)throw Error('Autorisation Google expirée : reconnectez-vous.');
  if(response.status===403)throw Error('Accès Google Drive refusé ou quota atteint.');
  if(response.status===429)throw Error('Trop de requêtes Google Drive. Réessayez plus tard.');
  throw Error(`Google Drive indisponible (HTTP ${response.status}). Aucune donnée locale remplacée.`);
}
async function limitedText(response:Response,limit=MAX_BYTES):Promise<{text:string;bytes:number}> {
  const message=limit<MAX_BYTES?'Historique Drive trop volumineux.':'Sauvegarde Drive trop volumineuse.';
  const length=Number(response.headers.get('content-length')||0);
  if(length>limit){try{await response.body?.cancel();}catch{/* Limit error remains authoritative. */}throw Error(message);}
  if(!response.body){const text=await response.text(),bytes=new TextEncoder().encode(text).length;if(bytes>limit)throw Error(message);return {text,bytes};}
  const reader=response.body.getReader();const chunks:Uint8Array[]=[];let size=0;
  while(true){const {done,value}=await reader.read();if(done)break;size+=value.length;if(size>limit){try{await reader.cancel();}catch{/* Limit error remains authoritative. */}throw Error(message);}chunks.push(value);}
  const bytes=new Uint8Array(size);let pos=0;for(const chunk of chunks){bytes.set(chunk,pos);pos+=chunk.length;}
  return {text:new TextDecoder('utf-8',{fatal:true}).decode(bytes),bytes:size};
}

/** Works only with a short-lived access token supplied by the caller. It never stores credentials. */
export class DriveSnapshots {
  #token:()=>string;
  #request:Fetch;
  #signal?:AbortSignal;
  #remainingHistoryBytes:number|undefined;
  #snapshotFileIds:Map<string,string>|undefined;
  constructor(token:string|(()=>string),request:Fetch=fetch,signal?:AbortSignal) {
    this.#token=typeof token==='string'?()=>token:token;this.#request=request;this.#signal=signal;
    this.requireToken();
  }
  private requireToken():string {
    const token=this.#token();
    if(!token || this.#signal?.aborted)throw Error('Connexion Google requise.');
    return token;
  }
  private headers():Record<string,string>{return {Authorization:`Bearer ${this.requireToken()}`};}
  private async send(url:URL|string,init:RequestInit):Promise<Response> {
    this.requireToken();
    try {
      const response=await this.#request(url,{...init,...(this.#signal?{signal:this.#signal}:{})});
      this.requireToken();
      return response;
    } catch(error) {
      // A disconnected or expired session takes precedence over arbitrary network errors.
      this.requireToken();
      throw error;
    }
  }
  private async text(response:Response,limit=MAX_BYTES):Promise<{text:string;bytes:number}> {
    try {const value=await limitedText(response,limit);this.requireToken();return value;}
    catch(error){this.requireToken();throw error;}
  }
  async list():Promise<Snapshot[]> {
    this.#remainingHistoryBytes=undefined;this.#snapshotFileIds=undefined;
    let page:string|undefined,remaining=MAX_HISTORY_BYTES,pageCount=0;const ids:string[]=[];const pages=new Set<string>();
    do {
      if(++pageCount>MAX_LIST_PAGES)throw Error('Pagination Drive trop volumineuse.');
      const url=new URL(FILES);url.searchParams.set('spaces','appDataFolder');url.searchParams.set('q',`name = '${NAME}' and trashed = false`);
      url.searchParams.set('fields','nextPageToken,files(id,name,size)');url.searchParams.set('pageSize','100');if(page)url.searchParams.set('pageToken',page);
      const res=await check(await this.send(url,{headers:this.headers(),cache:'no-store'}));
      const pageBody=await this.text(res,Math.min(MAX_BYTES,remaining));remaining-=pageBody.bytes;
      const obj:unknown=JSON.parse(pageBody.text);
      if(!obj||typeof obj!=='object'||!Array.isArray((obj as {files?:unknown}).files))throw Error('Réponse Drive invalide.');
      const payload=obj as {files:unknown[];nextPageToken?:unknown};
      for(const file of payload.files){
        if(!file||typeof file!=='object')throw Error('Réponse Drive invalide.');
        const f=file as {id?:unknown;name?:unknown;size?:unknown};
        if(typeof f.id!=='string'||!f.id||f.id.length>1024||f.name!==NAME||(f.size!==undefined&&(typeof f.size!=='string'||!/^\d+$/.test(f.size)||Number(f.size)>MAX_BYTES)))throw Error('Fichier Drive invalide ou trop volumineux.');
        if(ids.includes(f.id))throw Error('Liste Drive incohérente.');ids.push(f.id);
        if(ids.length>MAX_SNAPSHOTS)throw Error('Historique Drive trop volumineux : aucune modification effectuée.');
      }
      if(payload.nextPageToken!==undefined&&(typeof payload.nextPageToken!=='string'||!payload.nextPageToken||payload.nextPageToken.length>4096))throw Error('Pagination Drive invalide.');
      page=payload.nextPageToken as string|undefined;
      if(page){if(pages.has(page))throw Error('Pagination Drive incohérente.');pages.add(page);}
    }while(page);
    const snapshots:Snapshot[]=[],snapshotFileIds=new Map<string,string>();
    for(const id of ids){
      const url=new URL(`${FILES}/${encodeURIComponent(id)}`);url.searchParams.set('alt','media');
      const response=await check(await this.send(url,{headers:this.headers(),cache:'no-store'}));
      const fileBody=await this.text(response,Math.min(MAX_BYTES,remaining));remaining-=fileBody.bytes;
      const snapshot=parseSnapshot(JSON.parse(fileBody.text));snapshots.push(snapshot);snapshotFileIds.set(snapshot.id,id);
    }
    analyzeHistory(snapshots);this.#snapshotFileIds=snapshotFileIds;this.#remainingHistoryBytes=remaining;return snapshots;
  }
  /** Check before journaling or sending; a concurrent remote writer can still change the budget. */
  checkCreate(value:Snapshot):void {
    const snapshot=parseSnapshot(value),bytes=new TextEncoder().encode(JSON.stringify(snapshot)).length;
    if(bytes>MAX_BYTES)throw Error('Sauvegarde trop volumineuse.');
    if(this.#remainingHistoryBytes===undefined)throw Error('Relisez l’historique Drive avant tout envoi.');
    if(bytes+HISTORY_HEADROOM>this.#remainingHistoryBytes)throw Error('Historique Drive trop volumineux pour un nouvel envoi.');
  }
  async allocateFileId():Promise<string> {
    const url=new URL(`${FILES}/generateIds`);url.searchParams.set('count','1');url.searchParams.set('space','appDataFolder');url.searchParams.set('type','files');
    const response=await check(await this.send(url,{headers:this.headers(),cache:'no-store'}));
    const result:unknown=JSON.parse((await this.text(response)).text);
    if(!result||typeof result!=='object')throw Error('Identifiant Drive invalide.');
    const r=result as {ids?:unknown;space?:unknown};
    if(r.space!=='appDataFolder'||!Array.isArray(r.ids)||r.ids.length!==1||typeof r.ids[0]!=='string'||!r.ids[0]||r.ids[0].length>1024||/[\u0000-\u0020\u007f]/.test(r.ids[0]))throw Error('Identifiant Drive invalide.');
    return r.ids[0];
  }
  fileMatches(snapshotId:string,fileId:string):boolean {
    if(!this.#snapshotFileIds)throw Error('Relisez l’historique Drive avant confirmation.');
    return this.#snapshotFileIds.get(snapshotId)===fileId;
  }
  /** Delete one listed snapshot file (only from appDataFolder ids captured by the last list). 404 = already gone. */
  async remove(snapshotId:string):Promise<void> {
    const fileId=this.#snapshotFileIds?.get(snapshotId);
    if(!this.#snapshotFileIds)throw Error('Relisez l’historique Drive avant suppression.');
    if(!fileId)throw Error('Sauvegarde Drive introuvable dans la dernière liste.');
    const response=await this.send(`${FILES}/${encodeURIComponent(fileId)}`,{method:'DELETE',headers:this.headers(),cache:'no-store'});
    if(response.status!==404)await check(response);
    this.#snapshotFileIds.delete(snapshotId);
  }
  async create(value:Snapshot):Promise<void> { return this.upload(value); }
  async createWithFileId(value:Snapshot,fileId:string):Promise<void> {
    if(typeof fileId!=='string'||!fileId||fileId.length>1024||/[\u0000-\u0020\u007f]/.test(fileId))throw Error('Identifiant Drive invalide.');
    return this.upload(value,fileId);
  }
  private async upload(value:Snapshot,fileId?:string):Promise<void> {
    this.checkCreate(value);
    // Always require a fresh list after an attempted request, including an ambiguous failure.
    this.#remainingHistoryBytes=undefined;this.#snapshotFileIds=undefined;
    const snapshot=parseSnapshot(value);const payload=JSON.stringify(snapshot);
    const boundary='mes-conges-'+crypto.randomUUID();
    const metadata=JSON.stringify({...(fileId?{id:fileId}:{}),name:NAME,parents:['appDataFolder'],mimeType:'application/json'});
    const body=`--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${metadata}\r\n--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${payload}\r\n--${boundary}--\r\n`;
    const response=await check(await this.send(UPLOAD,{method:'POST',headers:{...this.headers(),'Content-Type':`multipart/related; boundary=${boundary}`},body,cache:'no-store'}));
    const result:unknown=JSON.parse((await this.text(response)).text);
    if(!result||typeof result!=='object'||typeof (result as {id?:unknown}).id!=='string'||!(result as {id:string}).id||(fileId!==undefined&&(result as {id:string}).id!==fileId))throw Error('Réponse Drive invalide : vérifiez l’historique avant de réessayer.');
  }
}
