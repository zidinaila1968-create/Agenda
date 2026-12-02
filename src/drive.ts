import { analyzeHistory, MAX_SNAPSHOTS, parseSnapshot, type Snapshot } from './sync';

const NAME='mes-conges-snapshot-v1.json';
const MAX_BYTES=5_000_000;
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
async function limitedText(response:Response):Promise<string> {
  const length=Number(response.headers.get('content-length')||0);
  if(length>MAX_BYTES) throw Error('Sauvegarde Drive trop volumineuse.');
  if(!response.body){const text=await response.text();if(new TextEncoder().encode(text).length>MAX_BYTES)throw Error('Sauvegarde Drive trop volumineuse.');return text;}
  const reader=response.body.getReader();const chunks:Uint8Array[]=[];let size=0;
  while(true){const {done,value}=await reader.read();if(done)break;size+=value.length;if(size>MAX_BYTES){await reader.cancel();throw Error('Sauvegarde Drive trop volumineuse.');}chunks.push(value);}
  const bytes=new Uint8Array(size);let pos=0;for(const chunk of chunks){bytes.set(chunk,pos);pos+=chunk.length;}
  return new TextDecoder('utf-8',{fatal:true}).decode(bytes);
}

/** Works only with a short-lived access token supplied by the caller. It never stores credentials. */
export class DriveSnapshots {
  #token:()=>string;
  #request:Fetch;
  #signal?:AbortSignal;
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
  private async text(response:Response):Promise<string> {
    try {const value=await limitedText(response);this.requireToken();return value;}
    catch(error){this.requireToken();throw error;}
  }
  async list():Promise<Snapshot[]> {
    let page:string|undefined;const ids:string[]=[];const pages=new Set<string>();
    do {
      const url=new URL(FILES);url.searchParams.set('spaces','appDataFolder');url.searchParams.set('q',`name = '${NAME}' and trashed = false`);
      url.searchParams.set('fields','nextPageToken,files(id,name,size)');url.searchParams.set('pageSize','100');if(page)url.searchParams.set('pageToken',page);
      const res=await check(await this.send(url,{headers:this.headers(),cache:'no-store'}));
      const obj:unknown=JSON.parse(await this.text(res));
      if(!obj||typeof obj!=='object'||!Array.isArray((obj as {files?:unknown}).files))throw Error('Réponse Drive invalide.');
      const payload=obj as {files:unknown[];nextPageToken?:unknown};
      for(const file of payload.files){
        if(!file||typeof file!=='object')throw Error('Réponse Drive invalide.');
        const f=file as {id?:unknown;name?:unknown;size?:unknown};
        if(typeof f.id!=='string'||!f.id||f.name!==NAME||(f.size!==undefined&&(typeof f.size!=='string'||!/^\d+$/.test(f.size)||Number(f.size)>MAX_BYTES)))throw Error('Fichier Drive invalide ou trop volumineux.');
        if(ids.includes(f.id))throw Error('Liste Drive incohérente.');ids.push(f.id);
        if(ids.length>MAX_SNAPSHOTS)throw Error('Historique Drive trop volumineux : aucune modification effectuée.');
      }
      if(payload.nextPageToken!==undefined&&(typeof payload.nextPageToken!=='string'||!payload.nextPageToken))throw Error('Pagination Drive invalide.');
      page=payload.nextPageToken as string|undefined;
      if(page){if(pages.has(page))throw Error('Pagination Drive incohérente.');pages.add(page);}
    }while(page);
    const snapshots:Snapshot[]=[];
    for(const id of ids){
      const url=new URL(`${FILES}/${encodeURIComponent(id)}`);url.searchParams.set('alt','media');
      const response=await check(await this.send(url,{headers:this.headers(),cache:'no-store'}));
      snapshots.push(parseSnapshot(JSON.parse(await this.text(response))));
    }
    analyzeHistory(snapshots);return snapshots;
  }
  async create(value:Snapshot):Promise<void> {
    const snapshot=parseSnapshot(value);const payload=JSON.stringify(snapshot);
    if(new TextEncoder().encode(payload).length>MAX_BYTES)throw Error('Sauvegarde trop volumineuse.');
    const boundary='mes-conges-'+crypto.randomUUID();
    const metadata=JSON.stringify({name:NAME,parents:['appDataFolder'],mimeType:'application/json'});
    const body=`--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${metadata}\r\n--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${payload}\r\n--${boundary}--\r\n`;
    const response=await check(await this.send(UPLOAD,{method:'POST',headers:{...this.headers(),'Content-Type':`multipart/related; boundary=${boundary}`},body,cache:'no-store'}));
    const result:unknown=JSON.parse(await this.text(response));
    if(!result||typeof result!=='object'||typeof (result as {id?:unknown}).id!=='string'||!(result as {id:string}).id)throw Error('Réponse Drive invalide : vérifiez l’historique avant de réessayer.');
  }
}
