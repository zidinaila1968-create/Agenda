import { useEffect, useState } from 'react';
import { checkDue, pendingUpdate, readUpdateState, writeUpdateState, type NativeUpdates, type UpdateState } from './native-update';

type Props = { updates: NativeUpdates | null; storage: () => Pick<Storage, 'getItem' | 'setItem'>; variant: 'banner' | 'card'; now?: () => number };

/** Banner on the dashboard when a newer version exists; the card in Paramètres shows the version and a manual check. */
export function UpdateNotice({ updates, storage, variant, now = Date.now }: Props) {
  const [state, setState] = useState<UpdateState>(() => readUpdateState(storage()));
  const [checking, setChecking] = useState(false);
  const [note, setNote] = useState('');
  const installed = updates?.installed() ?? null;

  async function check(manual: boolean) {
    if (!updates || checking) return;
    setChecking(true);
    setNote('');
    const latest = await updates.latest();
    setChecking(false);
    const current = readUpdateState(storage());
    if (!latest) {
      if (manual) setNote('Vérification impossible pour le moment. Vérifiez la connexion Internet.');
      return;
    }
    const next: UpdateState = { ...current, checkedAt: new Date(now()).toISOString(), latest };
    writeUpdateState(storage(), next);
    setState(next);
    if (manual) setNote(installed && latest.build > installed.build ? '' : 'Vous avez la dernière version.');
  }

  useEffect(() => {
    if (variant !== 'banner' || !updates) return;
    const online = typeof navigator === 'undefined' || navigator.onLine !== false;
    if (online && checkDue(readUpdateState(storage()), now())) void check(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [updates, variant]);

  if (!updates) return variant === 'card' ? <p className="muted">Les mises à jour se téléchargent depuis la page des versions de l’application Android.</p> : null;
  const available = installed ? pendingUpdate(variant === 'card' ? { ...state, dismissed: undefined } : state, installed.build) : null;
  const dismiss = () => { if (!state.latest) return; const next = { ...state, dismissed: state.latest.tag }; writeUpdateState(storage(), next); setState(next); };

  if (variant === 'banner') {
    if (!available) return null;
    return (
      <div className="expiry-banner update-banner" role="status">
        <span>Nouvelle version disponible : {available.name}.</span>
        <button onClick={() => updates.open(available.url)}>Télécharger</button>
        <button onClick={dismiss} aria-label="Masquer cette mise à jour">Plus tard</button>
      </div>
    );
  }
  return (
    <>
      <p>Version installée : <strong>{installed ? `${installed.name || '?'} (build ${installed.build || '?'})` : 'inconnue'}</strong></p>
      {available ? (
        <p role="status">Nouvelle version disponible : <strong>{available.name}</strong>. Elle s’installe par-dessus l’application actuelle, sans perdre vos données.</p>
      ) : null}
      <div className="settings-buttons">
        {available ? <button className="primary" onClick={() => updates.open(available.url)}>Télécharger la mise à jour</button> : null}
        <button className="secondary" disabled={checking} onClick={() => void check(true)}>{checking ? 'Vérification…' : 'Vérifier les mises à jour'}</button>
      </div>
      {note ? <p className="muted" role="status">{note}</p> : null}
    </>
  );
}
