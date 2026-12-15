// Test fixture only: Drive is simulated, IndexedDB is the browser implementation.
import { emptyData } from '../src/domain';
import { GoogleSession } from '../src/google-auth';
import { preserveGooglePendingBranch, resolveGoogleLocalDurably, recoverGoogleLocalResolution, resolveGoogleRemoteDurably, recoverGoogleRemoteResolution, syncGoogleSession } from '../src/google-sync';
import { SyncDatabase } from '../src/sync-db';
import { createSnapshot, type Snapshot } from '../src/sync';

const filesKey='mock-drive-for-browser-test';
const id=(n:number)=>`00000000-0000-4000-8000-${String(n).padStart(12,'0')}`;
let db:SyncDatabase,session:GoogleSession;
let loseResponse=false,offlineAfterUpload=false,injectConflict=false,failBeforeWrite=false;
let requests=0,generated=0;
const files=()=>JSON.parse(localStorage.getItem(filesKey)||'[]') as {id:string;snapshot:Snapshot}[];
const fakeFetch:typeof fetch=async(input,init)=>{
  const url=new URL(typeof input==='string'?input:input instanceof URL?input.href:input.url);
  if(new Headers(init?.headers).get('Authorization')!=='Bearer mock-token')return new Response('',{status:401});
  if(url.pathname==='/drive/v3/files/generateIds')return Response.json({ids:[`generated-${++generated}-${Date.now()}`],space:'appDataFolder'});
  if(url.pathname==='/upload/drive/v3/files'){
    requests++;if(failBeforeWrite)throw Error('hors ligne avant envoi');
    const snapshot=JSON.parse(String(init?.body).split('\r\n\r\n')[2].split('\r\n--')[0]) as Snapshot;
    const result=files(),metadata=JSON.parse(String(init?.body).split('\r\n\r\n')[1].split('\r\n--')[0]);
    if(result.some(f=>f.id===metadata.id))return new Response('',{status:409});
    const file={id:metadata.id as string,snapshot};result.push(file);
    if(injectConflict){const different=emptyData();different.startDate='2021-01-01';result.push({id:`file-${result.length+1}`,snapshot:createSnapshot(different,snapshot.parents,id(4))});}
    localStorage.setItem(filesKey,JSON.stringify(result));
    if(loseResponse){offlineAfterUpload=true;throw Error('réponse réseau perdue');}
    return Response.json({id:file.id});
  }
  if(url.pathname==='/drive/v3/files'){
    if(offlineAfterUpload)throw Error('hors ligne');
    return Response.json({files:files().map(f=>({id:f.id,name:'mes-conges-snapshot-v1.json'}))});
  }
  const file=files().find(f=>url.pathname===`/drive/v3/files/${f.id}`);
  return file?Response.json(file.snapshot):new Response('',{status:404});
};
const api={
 async open(){db=await SyncDatabase.open('real-browser-sync');await db.initialize(emptyData());await db.bind('account');session=new GoogleSession({sub:'account',email:'test@gmail.com'},'mock-token',Date.now()+60000,fakeFetch);},
 async sendWithFailureBeforeWrite(){failBeforeWrite=true;return syncGoogleSession(db,session,()=>id(1));},
 async sendWithLostResponse(){loseResponse=true;return syncGoogleSession(db,session,()=>id(1));},
 async addConcurrentHead(){const other=emptyData();other.startDate='2025-01-01';const result=files();result.push({id:'other-head',snapshot:createSnapshot(other,[],id(4))});localStorage.setItem(filesKey,JSON.stringify(result));},
 async resolveRemoteWithFailure(){const p=await db.read(),heads=files().map(f=>f.snapshot);failBeforeWrite=true;let n=1;return resolveGoogleRemoteDurably(db,session,p.revision,heads,heads[0].id,()=>id(n++));},
 async recoverRemoteResolution(){return recoverGoogleRemoteResolution(db,session);},
 async resolveLocalWithFailure(){const p=await db.read();failBeforeWrite=true;return resolveGoogleLocalDurably(db,session,p.revision,files().map(f=>f.snapshot),()=>id(1));},
 async recoverLocalResolution(){return recoverGoogleLocalResolution(db,session);},
 async preservePending(){const pending=(await db.read()).pendingUpload;if(!pending)throw Error('No pending upload');return preserveGooglePendingBranch(db,session,pending);},
 async resume(){return syncGoogleSession(db,session,()=>id(2));},
 async editAndSend(){const p=await db.read(),data=structuredClone(p.data);data.startDate='2024-01-01';if(!await db.saveData(p.revision,data))throw Error('écriture refusée');return syncGoogleSession(db,session,()=>id(2));},
 async competingUpload(){injectConflict=true;return syncGoogleSession(db,session,()=>id(3));},
 async concurrentEdits(){
   const b=await SyncDatabase.open('real-browser-sync');
   try{const p=await db.read(),one=structuredClone(p.data),two=structuredClone(p.data);one.startDate='2023-01-01';two.startDate='2022-01-01';
     return await Promise.all([db.saveData(p.revision,one),b.saveData(p.revision,two)]);
   }finally{b.close();}
 },
 async state(){return {profile:await db.read(),files:files(),requests};},
};
Object.assign(window,{syncBrowserTest:api});
