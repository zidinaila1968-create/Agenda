import React, { useEffect, useState } from 'react';
import type { Data } from './domain';
import { num } from './domain';
import type { AutoBackup, BackupState } from './auto-backup';
import { BackupError, hasUserData, summarizeBackup, type BackupFile, type BackupPayload, type DriveBackupStore } from './drive-backup';

type Google = { account(): string | null; connect(): Promise<string>; disconnect(): void };
type Props = {
  google: Google | null;
  backup: AutoBackup;
  makeStore: () => DriveBackupStore | null;
  currentData: Data;
  asOf: string;
  /** Replace the phone's data (with a local safety copy). Returns the stored raw JSON; throws on failure. */
  onRestore: (data: Data) => string;
};
type Phase =
  | { kind: 'idle' }
  | { kind: 'working'; label: string }
  | { kind: 'choose'; account: string; file: BackupFile; payload: BackupPayload; count: number }
  | { kind: 'list'; files: BackupFile[] }
  | { kind: 'preview'; file: BackupFile; payload: BackupPayload; files: BackupFile[] };

const when = (iso: string) =>
  new Intl.DateTimeFormat('fr-FR', { timeZone: 'Africa/Tunis', day: 'numeric', month: 'long', year: 'numeric', hour: '2-digit', minute: '2-digit' }).format(new Date(iso));
const message = (e: unknown) => (e instanceof Error ? e.message : 'Opération impossible.');

function Summary({ payload, asOf }: { payload: BackupPayload; asOf: string }) {
  const s = summarizeBackup(payload.data, asOf);
  return (
    <ul className="backup-summary">
      <li>{s.leaves} congé(s) enregistré(s)</li>
      <li>{s.workDays} journée(s) travaillée(s)</li>
      <li>Repos compensatoire : {num(s.comp)} j · Congé annuel : {num(s.annual)} j</li>
      {s.startDate && <li>Début d’activité : {s.startDate.split('-').reverse().join('/')}</li>}
    </ul>
  );
}

export function BackupPanel({ google, backup, makeStore, currentData, asOf, onRestore }: Props) {
  const [state, setState] = useState<BackupState>(() => backup.state());
  const [phase, setPhase] = useState<Phase>({ kind: 'idle' });
  const [note, setNote] = useState('');
  const [error, setError] = useState('');
  useEffect(() => backup.subscribe(setState), [backup]);

  if (!google)
    return (
      <p className="muted" role="status">
        La sauvegarde automatique dans Google Drive est disponible dans l’application Android. Sur le web, utilisez l’export JSON.
      </p>
    );

  const busy = phase.kind === 'working';
  const store = () => {
    const s = makeStore();
    if (!s) throw new BackupError('not-connected');
    return s;
  };
  async function guard(label: string, task: () => Promise<void>) {
    setError('');
    setNote('');
    setPhase({ kind: 'working', label });
    try {
      await task();
    } catch (e) {
      setError(message(e));
      setPhase({ kind: 'idle' });
    }
  }

  const connect = () =>
    guard('Connexion à Google…', async () => {
      const reconnecting = backup.state().enabled;
      const email = await google.connect();
      if (reconnecting) {
        backup.enable(email);
        setPhase({ kind: 'idle' });
        await backup.runNow();
        setNote('Compte reconnecté.');
        return;
      }
      const files = await store().list();
      if (files.length === 0) {
        backup.enable(email);
        setPhase({ kind: 'idle' });
        const result = await backup.runNow(true);
        setNote(result === 'uploaded' ? 'Compte connecté. Première sauvegarde envoyée dans Drive.' : 'Compte connecté. Les sauvegardes se feront automatiquement après chaque modification.');
        return;
      }
      // Existing backups: never overwrite or restore silently; ask first.
      const payload = await store().download(files[0].id);
      setPhase({ kind: 'choose', account: email, file: files[0], payload, count: files.length });
    });

  const restore = (payload: BackupPayload, account: string | null) =>
    guard('Restauration…', async () => {
      const raw = onRestore(payload.data);
      if (account) backup.enable(account);
      backup.markSynced(raw);
      setPhase({ kind: 'idle' });
      setNote('Sauvegarde restaurée. Les données précédentes de ce téléphone ont été gardées dans « Copies locales avant restauration » (Paramètres).');
    });
  const keepPhone = (account: string | null) =>
    guard('Sauvegarde…', async () => {
      if (account) backup.enable(account);
      setPhase({ kind: 'idle' });
      const result = await backup.runNow(true);
      setNote(
        result === 'uploaded'
          ? 'Les données de ce téléphone sont sauvegardées. Les anciennes sauvegardes restent disponibles dans « Restaurer ».'
          : 'Sauvegarde automatique activée.',
      );
    });
  const openList = () =>
    guard('Lecture des sauvegardes…', async () => {
      const files = await store().list();
      setPhase(files.length ? { kind: 'list', files } : { kind: 'idle' });
      if (!files.length) setNote('Aucune sauvegarde dans Drive pour ce compte.');
    });
  const preview = (file: BackupFile, files: BackupFile[]) =>
    guard('Lecture de la sauvegarde…', async () => {
      const payload = await store().download(file.id);
      setPhase({ kind: 'preview', file, payload, files });
    });
  const backupNow = () =>
    guard('Sauvegarde…', async () => {
      const result = await backup.runNow(true);
      setPhase({ kind: 'idle' });
      const s = backup.state();
      if (result === 'failed' && s.lastError) setError(s.lastError.message);
      else if (result === 'empty') setNote('Aucune donnée à sauvegarder pour l’instant.');
      else setNote('Sauvegarde envoyée dans Drive.');
    });
  const disconnect = () => {
    google.disconnect();
    backup.disable();
    setPhase({ kind: 'idle' });
    setError('');
    setNote('Compte déconnecté. Les sauvegardes déjà envoyées restent dans votre Drive.');
  };

  const connected = state.enabled && !!state.account;
  return (
    <div className="backup-panel">
      {!connected && phase.kind !== 'choose' && (
        <>
          <p className="muted">
            Comme Truecaller ou WhatsApp : après chaque modification, une copie est enregistrée dans un dossier caché de votre Google Drive. En cas de changement de téléphone, connectez le même compte pour la récupérer.
          </p>
          <button className="primary full" disabled={busy} onClick={connect}>
            Connecter mon compte Google
          </button>
        </>
      )}

      {phase.kind === 'choose' && (
        <div className="restore-point" role="group" aria-label="Sauvegarde trouvée">
          <strong>Une sauvegarde existe déjà ({phase.count} version(s)).</strong>
          <p>La plus récente date du {when(phase.file.createdTime)} :</p>
          <Summary payload={phase.payload} asOf={asOf} />
          {hasUserData(currentData) && <p className="muted">Restaurer remplace les données actuelles de ce téléphone ; une copie locale de sécurité est gardée.</p>}
          <div className="settings-buttons">
            <button className="primary" onClick={() => restore(phase.payload, phase.account)}>
              Restaurer cette sauvegarde
            </button>
            <button className="secondary" onClick={() => keepPhone(phase.account)}>
              Garder les données de ce téléphone
            </button>
          </div>
        </div>
      )}

      {connected && (
        <>
          <p>
            Compte : <strong>{state.account}</strong>
          </p>
          <p role="status">
            {backup.isRunning() || busy
              ? 'Sauvegarde en cours…'
              : state.lastError && state.pending
                ? state.lastError.message
                : state.pending
                  ? 'Modification en attente d’envoi…'
                  : state.lastSuccessAt
                    ? `Dernière sauvegarde : ${when(state.lastSuccessAt)}`
                    : 'Sauvegarde automatique activée.'}
          </p>
          <div className="settings-buttons">
            <button className="secondary" disabled={busy} onClick={backupNow}>
              Sauvegarder maintenant
            </button>
            <button className="secondary" disabled={busy} onClick={openList}>
              Restaurer une sauvegarde
            </button>
            {state.lastError?.code === 'consent-required' || state.lastError?.code === 'auth' ? (
              <button className="secondary" disabled={busy} onClick={connect}>
                Reconnecter
              </button>
            ) : null}
            <button className="secondary" disabled={busy} onClick={disconnect}>
              Déconnecter
            </button>
          </div>
        </>
      )}

      {phase.kind === 'list' && (
        <div className="restore-point" role="group" aria-label="Sauvegardes disponibles">
          <strong>Sauvegardes disponibles</strong>
          <ul className="backup-list">
            {phase.files.map((f) => (
              <li key={f.id}>
                <button className="inline-button" onClick={() => preview(f, phase.files)}>
                  {when(f.createdTime)}
                </button>
              </li>
            ))}
          </ul>
          <button className="secondary" onClick={() => setPhase({ kind: 'idle' })}>
            Fermer
          </button>
        </div>
      )}

      {phase.kind === 'preview' && (
        <div className="restore-point" role="group" aria-label="Aperçu de la sauvegarde">
          <strong>Sauvegarde du {when(phase.file.createdTime)}</strong>
          <Summary payload={phase.payload} asOf={asOf} />
          <p className="muted">Vos données actuelles seront gardées dans « Copies locales avant restauration » (Paramètres) avant le remplacement.</p>
          <div className="settings-buttons">
            <button className="primary" onClick={() => restore(phase.payload, null)}>
              Restaurer cette version
            </button>
            <button className="secondary" onClick={() => setPhase({ kind: 'list', files: phase.files })}>
              Retour
            </button>
          </div>
        </div>
      )}

      {phase.kind === 'working' && <p role="status">{phase.label}</p>}
      {note && <p role="status">{note}</p>}
      {error && (
        <p role="alert" className="form-error">
          {error}
        </p>
      )}
    </div>
  );
}
