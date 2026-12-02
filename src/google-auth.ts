import { DriveSnapshots } from './drive';

export const GOOGLE_SCOPES = ['https://www.googleapis.com/auth/drive.appdata','https://www.googleapis.com/auth/userinfo.email'] as const;
const USERINFO='https://www.googleapis.com/oauth2/v3/userinfo';
export type GoogleIdentity = {sub:string;email:string};
type TokenResponse = {access_token?:unknown;expires_in?:unknown;scope?:unknown;error?:unknown};
type GoogleTokenProvider = {initTokenClient(config:{client_id:string;scope:string;callback:(r:TokenResponse)=>void;error_callback:()=>void}):{requestAccessToken(options:{prompt:string}):void}};

/** The access token stays in memory. Disconnect is local and does not revoke Google consent. */
export class GoogleSession {
  #token:string;
  #request:typeof fetch;
  #abort=new AbortController();
  #timer:ReturnType<typeof setTimeout>|undefined;
  constructor(readonly identity:GoogleIdentity, token:string, readonly expiresAt:number, request:typeof fetch=fetch) {
    if(!token || !Number.isFinite(expiresAt))throw Error('Connexion Google requise.');
    this.#token=token;this.#request=request;this.#scheduleExpiry();
  }
  #scheduleExpiry(){
    const remaining=this.expiresAt-Date.now();
    if(remaining<=0){this.disconnect();return;}
    this.#timer=setTimeout(()=>this.#scheduleExpiry(),Math.min(remaining,2147483647));
    // A timer should not keep a Node test process alive (browsers return numeric IDs).
    if(typeof this.#timer==='object' && 'unref' in this.#timer) this.#timer.unref();
  }
  #activeToken():string {
    if(Date.now()>=this.expiresAt){this.disconnect();throw Error('Autorisation Google expirée : reconnectez-vous.');}
    if(!this.#token || this.#abort.signal.aborted)throw Error('Connexion Google requise.');
    return this.#token;
  }
  /** Share cancellation with local sync transactions; this does not expose the token. */
  get signal():AbortSignal { return this.#abort.signal; }
  drive():DriveSnapshots {this.#activeToken();return new DriveSnapshots(()=>this.#activeToken(),this.#request,this.#abort.signal);}
  disconnect(){
    this.#token='';
    if(this.#timer!==undefined){clearTimeout(this.#timer);this.#timer=undefined;}
    this.#abort.abort();
  }
}

/** Must be invoked from a user gesture after the Google Identity script is ready. */
export async function connectGoogle(provider:GoogleTokenProvider,clientId:string,request:typeof fetch=fetch):Promise<GoogleSession> {
  if(!/^[A-Za-z0-9_-]+\.apps\.googleusercontent\.com$/.test(clientId))throw Error('Identifiant OAuth Google non configuré.');
  const result=await new Promise<TokenResponse>((resolve,reject)=>{
    const client=provider.initTokenClient({client_id:clientId,scope:GOOGLE_SCOPES.join(' '),callback:resolve,error_callback:()=>reject(Error('Connexion Google annulée ou bloquée.'))});
    client.requestAccessToken({prompt:'select_account'});
  });
  if(result.error || typeof result.access_token!=='string' || !result.access_token ||
    typeof result.expires_in!=='number' || !Number.isFinite(result.expires_in) || result.expires_in<=0 ||
    typeof result.scope!=='string' || GOOGLE_SCOPES.some(scope=>!result.scope!.toString().split(/\s+/).includes(scope)))
    throw Error('Autorisations Google incomplètes. Aucune donnée modifiée.');
  const expiresAt=Date.now()+result.expires_in*1000;
  if(!Number.isFinite(expiresAt))throw Error('Durée d’autorisation Google invalide.');
  const response=await request(USERINFO,{headers:{Authorization:`Bearer ${result.access_token}`},cache:'no-store'});
  if(!response.ok)throw Error('Impossible de vérifier le compte Google.');
  const value:unknown=await response.json();
  if(!value||typeof value!=='object')throw Error('Compte Google non reconnu.');
  const user=value as {sub?:unknown;email?:unknown;email_verified?:unknown};
  if(typeof user.sub!=='string'||!user.sub||typeof user.email!=='string'||! /^[^@\s]+@(gmail\.com|googlemail\.com)$/i.test(user.email)||user.email_verified!==true)
    throw Error('Utilisez un compte Gmail personnel vérifié.');
  if(Date.now()>=expiresAt)throw Error('Autorisation Google expirée : reconnectez-vous.');
  return new GoogleSession({sub:user.sub,email:user.email.toLowerCase()},result.access_token,expiresAt,request);
}
