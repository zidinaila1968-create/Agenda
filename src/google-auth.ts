import { DriveSnapshots } from './drive';

export const GOOGLE_SCOPES = ['https://www.googleapis.com/auth/drive.appdata','https://www.googleapis.com/auth/userinfo.email'] as const;
const USERINFO='https://www.googleapis.com/oauth2/v3/userinfo';
export type GoogleIdentity = {sub:string;email:string};
type TokenResponse = {access_token?:unknown;expires_in?:unknown;scope?:unknown;error?:unknown};
type GoogleTokenProvider = {initTokenClient(config:{client_id:string;scope:string;callback:(r:TokenResponse)=>void;error_callback:()=>void}):{requestAccessToken(options:{prompt:string}):void}};

/** The access token is kept only in memory and never written into application data. */
export class GoogleSession {
  #token:string;
  #request:typeof fetch;
  constructor(readonly identity:GoogleIdentity, token:string, readonly expiresAt:number, request:typeof fetch=fetch) {this.#token=token;this.#request=request;}
  drive():DriveSnapshots { if(Date.now()>=this.expiresAt)throw Error('Autorisation Google expirée : reconnectez-vous.');return new DriveSnapshots(this.#token,this.#request); }
  disconnect(){this.#token='';}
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
  const response=await request(USERINFO,{headers:{Authorization:`Bearer ${result.access_token}`},cache:'no-store'});
  if(!response.ok)throw Error('Impossible de vérifier le compte Google.');
  const value:unknown=await response.json();
  if(!value||typeof value!=='object')throw Error('Compte Google non reconnu.');
  const user=value as {sub?:unknown;email?:unknown;email_verified?:unknown};
  if(typeof user.sub!=='string'||!user.sub||typeof user.email!=='string'||! /^[^@\s]+@(gmail\.com|googlemail\.com)$/i.test(user.email)||user.email_verified!==true)
    throw Error('Utilisez un compte Gmail personnel vérifié.');
  return new GoogleSession({sub:user.sub,email:user.email.toLowerCase()},result.access_token,Date.now()+result.expires_in*1000,request);
}
