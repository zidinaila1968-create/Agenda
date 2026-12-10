import React, { useId, useState } from 'react';
import { balances, fmt, num, type Data } from './domain';
import { jsonClone, type Snapshot } from './sync';

export type ConflictSelection = 'local' | string;
type Props = {
  local: Data;
  revision: string;
  heads: Snapshot[];
  asOf: string;
  busy?: boolean;
  onExportLocal: () => void;
  onExportRemote: (snapshot:Snapshot) => void;
  onResolve: (selection:ConflictSelection, revision:string, heads:Snapshot[]) => void;
  onCancel: () => void;
  onAbandon?: () => void;
};

/** Presentation only. The caller must use resolveConflict's revision/head checks. */
export function SyncConflictPanel({local,revision,heads,asOf,busy=false,onExportLocal,onExportRemote,onResolve,onCancel,onAbandon}:Props){
  const group=useId();
  // Reset synchronously whenever what was reviewed changes, even if IDs stay the same.
  const key=JSON.stringify({revision,local,heads,asOf});
  const [decision,setDecision]=useState<{key:string;choice:ConflictSelection;ack:boolean}>({key:'',choice:'',ack:false});
  const choice=decision.key===key?decision.choice:'';
  const ack=decision.key===key&&decision.ack;
  const headIds=heads.map(h=>h.id).sort();
  const validChoice=headIds.length>0&&(choice==='local'||headIds.includes(choice));
  const setChoice=(next:ConflictSelection)=>setDecision({key,choice:next,ack:false});
  const setAck=(next:boolean)=>setDecision({key,choice,ack:next});
  function summary(d:Data){const b=balances(d,asOf);return <><span>Compensatoire : {num(b.comp)} j · Annuel : {num(b.annual)} j</span><span>{d.leaves.length} congé(s) · {d.work.length} journée(s) travaillée(s) · {d.shifts.length} mois de shifts</span><span>Début d’activité : {d.startDate?fmt(d.startDate):'non renseigné'}</span></>;}
  return <section className="sync-conflict" aria-labelledby={`${group}-title`}>
    <h2 id={`${group}-title`}>Des versions différentes existent</h2>
    <p>Aucune version n’a été remplacée. Comparez les copies, exportez-les si nécessaire, puis choisissez celle à utiliser. Cette action ne fusionne pas les données.</p>
    <div className="conflict-options" role="radiogroup" aria-label="Version à conserver">
      <div className="conflict-option">
        <label><input type="radio" name={group} checked={choice==='local'} disabled={busy} onChange={()=>setChoice('local')}/><strong>Copie de cet appareil</strong></label>
        <div className="conflict-summary">{summary(local)}</div>
        <button type="button" className="secondary" disabled={busy} onClick={onExportLocal}>Exporter cette copie JSON</button>
      </div>
      {heads.map((head,index)=><div className="conflict-option" key={head.id}>
        <label><input type="radio" name={group} checked={choice===head.id} disabled={busy} onChange={()=>setChoice(head.id)}/><strong>Copie Drive {index+1}</strong></label>
        <div className="conflict-summary">{summary(head.data)}<span>Identifiant : {head.id}</span><span>Date déclarée par l’appareil : {head.createdAt}</span></div>
        <button type="button" className="secondary" disabled={busy} onClick={()=>onExportRemote(head)}>Exporter cette copie JSON</button>
      </div>)}
    </div>
    <p>Les dates proviennent des appareils et ne prouvent pas quelle copie est la plus récente. Les versions précédentes resteront dans l’historique Drive si l’opération aboutit.</p>
    <label className="check-field"><input type="checkbox" checked={ack} disabled={busy} onChange={e=>setAck(e.target.checked)}/> Je comprends que les différences ne seront pas fusionnées et j’ai conservé les copies nécessaires.</label>
    <div className="modal-actions"><button type="button" className="secondary" disabled={busy} onClick={onCancel}>Annuler</button>{onAbandon&&<button type="button" className="secondary" disabled={busy} onClick={onAbandon}>Abandonner la résolution</button>}<button type="button" className="primary" disabled={busy||!ack||!validChoice} onClick={()=>onResolve(choice,revision,jsonClone(heads))}>Utiliser la version choisie</button></div>
  </section>;
}
