import React, { useId, useState } from 'react';
import { balances, fmt, num, type Data } from './domain';
import type { PendingUpload } from './sync-db';
import type { Snapshot } from './sync';

type Props = {
 local:Data;revision:string;pending:PendingUpload;heads:Snapshot[];asOf:string;busy?:boolean;
 onExportLocal:()=>void;onExportPending:(snapshot:Snapshot)=>void;onExportRemote:(snapshot:Snapshot)=>void;
 onPreserve:(pending:PendingUpload)=>void;onCancel:()=>void;onAbandon?:()=>void;
};

/** Preview only; the integration must call preservePendingBranch and recheck its result. */
export function PendingUploadPanel({local,revision,pending,heads,asOf,busy=false,onExportLocal,onExportPending,onExportRemote,onPreserve,onCancel,onAbandon}:Props){
 const title=useId();
 // Confirmation expires synchronously whenever any displayed state changes.
 const key=JSON.stringify({revision,local,pending,heads,asOf});
 const [accepted,setAccepted]=useState('');
 const canPreserve=!!pending.fileId;
 const summary=(d:Data)=>{const b=balances(d,asOf);return <><span>Compensatoire : {num(b.comp)} j · Annuel : {num(b.annual)} j</span><span>{d.leaves.length} congé(s) · {d.work.length} journée(s) travaillée(s) · {d.shifts.length} mois de shifts</span><span>Début d’activité : {d.startDate?fmt(d.startDate):'non renseigné'}</span></>;};
 return <section className="sync-conflict" aria-labelledby={title}>
  <h2 id={title}>Envoi interrompu et versions différentes</h2>
  <p>La copie en attente peut être plus ancienne que la copie actuelle de cet appareil. Les versions ne seront pas fusionnées ni remplacées par cette étape.</p>
  <div className="conflict-options">
   <div className="conflict-option"><strong>Copie actuelle de cet appareil</strong><div className="conflict-summary">{summary(local)}</div><button className="secondary" disabled={busy} onClick={onExportLocal}>Exporter la copie actuelle JSON</button></div>
   <div className="conflict-option"><strong>Copie de l’envoi interrompu</strong><div className="conflict-summary">{summary(pending.snapshot.data)}<span>Identifiant : {pending.snapshot.id}</span></div><button className="secondary" disabled={busy} onClick={()=>onExportPending(pending.snapshot)}>Exporter la copie en attente JSON</button></div>
   {heads.map((head,i)=><div className="conflict-option" key={head.id}><strong>Copie Drive {i+1}</strong><div className="conflict-summary">{summary(head.data)}<span>Identifiant : {head.id}</span></div><button className="secondary" disabled={busy} onClick={()=>onExportRemote(head)}>Exporter la copie Drive {i+1} JSON</button></div>)}
  </div>
  {canPreserve?<><p>Vous pouvez préserver l’envoi interrompu comme copie supplémentaire dans Drive. Il faudra ensuite comparer les versions et choisir explicitement ; cette action ne résout pas le conflit.</p>
   <label className="check-field"><input type="checkbox" disabled={busy} checked={accepted===key} onChange={e=>setAccepted(e.target.checked?key:'')}/> Je comprends que cette étape crée éventuellement une copie supplémentaire et ne choisit pas de version.</label></>:
   <p role="status">Cet ancien envoi ne peut pas être réessayé automatiquement. Exportez les copies à préserver et gardez-les jusqu’à la mise en place d’une procédure de récupération.</p>}
  <div className="modal-actions"><button type="button" className="secondary" disabled={busy} onClick={onCancel}>Annuler</button>{onAbandon&&<button type="button" className="secondary" disabled={busy} onClick={onAbandon}>Abandonner l’envoi</button>}<button type="button" className="primary" disabled={busy||!canPreserve||accepted!==key} onClick={()=>onPreserve(pending)}>Préserver l’envoi interrompu</button></div>
 </section>;
}
