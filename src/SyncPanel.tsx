import React, { useEffect, useRef, useState } from 'react';
import type { GoogleSession } from './google-auth';
import type { Data } from './domain';
import type { Snapshot } from './sync';
import type { StorageState } from './storage';
import type { PendingUpload, Profile } from './sync-db';
import type { DurableUploadOutcome } from './durable-upload';
import { PendingUploadPanel } from './PendingUploadPanel';
import { SyncConflictPanel } from './SyncConflictPanel';
import {
  abandonPending,
  migrateLocalStorageToSync,
  openSyncDatabase,
  preservePending,
  recover,
  resolveLocal,
  resolveRemote,
  resumeLocalResolution,
  resumeRemoteResolution,
  runSync,
} from './sync-app';

type Props = {
  localData: Data;
  localRaw: string | null;
  getLocal: () => StorageState;
  session: GoogleSession | null;
  onApplyRemote: (raw: string) => void;
  onMessage?: (message: string) => void;
  /** Test/embed hook: inject a database factory; defaults to the browser global. */
  databaseFactory?: IDBFactory;
};

/** Download a copy as a JSON file. Never alters the app's data. */
export function downloadJson(data: Data, label: string) {
  const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `mes-conges-${label}-${new Date().toISOString().slice(0, 10)}.json`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 0);
}

let counter = 0;
const makeId = () => `00000000-0000-4000-8000-${String(++counter).padStart(12, '0')}`;

/** Wires the prepared durable-sync engine to the UI. Google features stay gated behind
 *  a configured session; without one the panel only offers the local database copy. */
export function SyncPanel({ localData, localRaw, getLocal, session, onApplyRemote, onMessage, databaseFactory }: Props) {
  const dbRef = useRef<null | Awaited<ReturnType<typeof openSyncDatabase>>>(null);
  const [profile, setProfile] = useState<Profile | null>(null);
  const [dbReady, setDbReady] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const [outcome, setOutcome] = useState<DurableUploadOutcome | null>(null);
  const [error, setError] = useState('');

  useEffect(() => {
    let closed = false;
    openSyncDatabase(databaseFactory)
      .then((db) => {
        if (closed) {
          db.close();
          return null;
        }
        dbRef.current = db;
        if (!closed) setDbReady(true);
        return db.read().catch(() => null);
      })
      .then((p) => {
        if (!closed) setProfile(p);
      })
      .catch(() => {
        if (!closed) setError('Base locale de synchronisation indisponible.');
      });
    return () => {
      closed = true;
      dbRef.current?.close();
      dbRef.current = null;
    };
  }, []);

  const note = (m: string) => {
    setMessage(m);
    onMessage?.(m);
  };
  const refresh = async () => {
    const db = dbRef.current;
    if (db) setProfile(await db.read().catch(() => null));
  };
  /** Push the sync profile's data into the app (with its own local safety copy). */
  const applyFromProfile = async () => {
    const db = dbRef.current;
    if (!db) return;
    const p = await db.read();
    onApplyRemote(JSON.stringify(p.data));
  };

  async function migrate() {
    const db = dbRef.current;
    if (!db) return;
    setBusy(true);
    setError('');
    try {
      await migrateLocalStorageToSync(db, getLocal, () => localRaw);
      await refresh();
      note('Copie locale de synchronisation initialisée à partir de cet appareil.');
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Migration impossible.');
    } finally {
      setBusy(false);
    }
  }

  async function synchronize() {
    const db = dbRef.current;
    if (!db || !session) {
      note('Connectez un compte Google pour activer la synchronisation.');
      return;
    }
    setBusy(true);
    setError('');
    setOutcome(null);
    try {
      const result = await runSync(db, session, localData, makeId);
      await refresh();
      if (result.type === 'conflict' || (result.type === 'remote-unconfirmed' && 'pending' in result)) {
        setOutcome(result);
      } else if (result.type === 'synced') {
        if (result.action === 'downloaded') await applyFromProfile();
        note('Synchronisation terminée : ' + (result.action === 'downloaded' ? 'copie distante appliquée.' : result.action === 'uploaded' ? 'copie envoyée.' : 'aucun changement.'));
      } else if (result.type === 'local-edits-pending') {
        note('Envoi terminé ; vos modifications locales seront envoyées à la prochaine synchronisation.');
      } else if (result.type === 'resolution-pending') {
        note('Une résolution est déjà en attente ; reprenez-la ou abandonnez-la.');
        await refresh();
      } else {
        setOutcome(result as DurableUploadOutcome);
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Synchronisation impossible.');
    } finally {
      setBusy(false);
    }
  }

  async function handleResolve(selection: 'local' | string, revision: string, heads: Snapshot[]) {
    const db = dbRef.current;
    if (!db || !session) return;
    setBusy(true);
    setError('');
    try {
      const result =
        selection === 'local'
          ? await resolveLocal(db, session, revision, heads, makeId)
          : await resolveRemote(db, session, revision, heads, selection, makeId);
      await refresh();
      reportResolution(result, selection === 'local' ? 'local' : 'remote');
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Résolution impossible.');
    } finally {
      setBusy(false);
    }
  }

  type ResolutionResult = Awaited<ReturnType<typeof resolveLocal>> | Awaited<ReturnType<typeof resolveRemote>>;
  function reportResolution(result: ResolutionResult, kind: 'local' | 'remote') {
    switch (result.type) {
      case 'synced':
      case 'local-edits-pending':
        setOutcome(null);
        if (kind === 'remote') void applyFromProfile();
        note(
          result.type === 'synced'
            ? 'Version choisie enregistrée et envoyée.'
            : 'Version choisie envoyée ; vos modifications locales seront envoyées à la prochaine synchronisation.',
        );
        return;
      case 'conflict':
        setOutcome({ type: 'conflict', heads: result.heads, reason: result.reason } as DurableUploadOutcome);
        note('Drive a changé pendant la résolution : examinez de nouveau les copies.');
        return;
      case 'remote-unconfirmed':
        note('Envoi non confirmé par Drive. La résolution est conservée : reprenez-la quand la connexion revient.');
        return;
      case 'local-changed':
        note('Les données ont changé sur cet appareil pendant la résolution : relancez la synchronisation.');
        return;
      case 'operation-pending':
        note('Une autre opération de synchronisation est en cours ; réessayez dans un instant.');
        return;
      case 'no-pending':
        setOutcome(null);
        note('Aucune résolution en attente.');
        return;
    }
  }

  async function handlePreserve(pending: PendingUpload) {
    const db = dbRef.current;
    if (!db || !session) return;
    setBusy(true);
    setError('');
    try {
      const result = await preservePending(db, session, pending);
      await refresh();
      if (result.type === 'conflict') setOutcome(result);
      else {
        await recover(db, session, makeId);
        await refresh();
        setOutcome(null);
        note('Envoi interrompu préservé comme copie distincte dans Drive.');
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Préservation impossible.');
    } finally {
      setBusy(false);
    }
  }

  async function handleAbandon() {
    const db = dbRef.current;
    if (!db || !session || !profile) return;
    setBusy(true);
    setError('');
    try {
      const done = await abandonPending(db, session, profile.revision);
      await refresh();
      setOutcome(null);
      note(done ? 'Opération interrompue annulée. Aucune donnée n’a été modifiée.' : 'Rien à annuler : l’état a changé.');
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Annulation impossible.');
    } finally {
      setBusy(false);
    }
  }

  async function resumePending(kind: 'local' | 'remote') {
    const db = dbRef.current;
    if (!db || !session) return;
    setBusy(true);
    setError('');
    try {
      const result = kind === 'local' ? await resumeLocalResolution(db, session) : await resumeRemoteResolution(db, session);
      await refresh();
      reportResolution(result, kind);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Reprise impossible.');
    } finally {
      setBusy(false);
    }
  }

  const pendingUpload =
    outcome && outcome.type === 'remote-unconfirmed' && 'pending' in outcome ? outcome.pending : profile?.pendingUpload;

  return (
    <div className="sync-panel">
      <p className="muted">
        La synchronisation utilise une base locale transactionnelle sur cet appareil. Les copies restent sur l’appareil tant que vous n’avez pas connecté un compte Google.
      </p>
      {!profile && (
        <button className="primary" disabled={busy || !dbReady} onClick={migrate}>
          Copier les données de cet appareil dans la base locale
        </button>
      )}
      {profile && (
        <>
          <div className="settings-buttons">
            {session ? (
              <button className="primary" disabled={busy} onClick={synchronize}>
                {busy ? 'Synchronisation…' : 'Synchroniser avec Google Drive'}
              </button>
            ) : (
              <span className="badge muted-badge">Compte Google non configuré</span>
            )}
          </div>
          {!session && (
            <p role="status">
              La connexion Google et la synchronisation Drive ne sont pas encore activées dans cette version. La base locale protège vos données contre une restauration accidentelle ; exportez aussi une sauvegarde JSON indépendante.
            </p>
          )}
          {profile.pendingLocalResolution && (
            <div className="restore-point">
              <strong>Une résolution locale est en attente.</strong>
              <div className="settings-buttons">
                <button className="secondary" disabled={busy || !session} onClick={() => resumePending('local')}>
                  Reprendre la résolution locale
                </button>
                {session && <button className="secondary" disabled={busy} onClick={handleAbandon}>Abandonner</button>}
              </div>
            </div>
          )}
          {profile.pendingRemoteResolution && (
            <div className="restore-point">
              <strong>Une résolution distante est en attente.</strong>
              <div className="settings-buttons">
                <button className="secondary" disabled={busy || !session} onClick={() => resumePending('remote')}>
                  Reprendre la résolution distante
                </button>
                {session && <button className="secondary" disabled={busy} onClick={handleAbandon}>Abandonner</button>}
              </div>
            </div>
          )}
          {pendingUpload && session && (
            <PendingUploadPanel
              local={localData}
              revision={profile.revision}
              pending={pendingUpload}
              heads={[]}
              asOf={localData.startDate || new Date().toISOString().slice(0, 10)}
              busy={busy}
              onExportLocal={() => downloadJson(localData, 'appareil')}
              onExportPending={(s) => downloadJson(s.data, 'envoi-interrompu')}
              onExportRemote={(s) => downloadJson(s.data, 'drive')}
              onPreserve={handlePreserve}
              onCancel={() => setOutcome(null)}
              onAbandon={handleAbandon}
            />
          )}
          {outcome && outcome.type === 'conflict' && (
            <SyncConflictPanel
              local={localData}
              revision={profile.revision}
              heads={outcome.heads}
              asOf={localData.startDate || new Date().toISOString().slice(0, 10)}
              busy={busy}
              onExportLocal={() => downloadJson(localData, 'appareil')}
              onExportRemote={(s) => downloadJson(s.data, 'drive')}
              onResolve={handleResolve}
              onCancel={() => setOutcome(null)}
              onAbandon={session ? handleAbandon : undefined}
            />
          )}
        </>
      )}
      {message && <p role="status">{message}</p>}
      {error && (
        <p role="alert" className="form-error">
          {error}
        </p>
      )}
    </div>
  );
}
