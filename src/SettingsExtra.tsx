import { useState } from 'react';
import { LockKeyhole, Moon, UserRound } from 'lucide-react';
import { appLockStatus, setAppLock } from './native-shell';
import type { Data, Profile } from './domain';
import { changeTheme, readTheme, type ThemePref } from './theme';

/** Light / dark / system appearance. */
export function ThemeCard() {
  const [pref, setPref] = useState<ThemePref>(readTheme());
  const choose = (next: ThemePref) => { setPref(next); changeTheme(next); };
  return <section className="panel setting-card theme-card"><span className="card-icon green"><Moon size={20}/></span><h2>Apparence</h2><p>Le thème sombre repose les yeux le soir et économise la batterie.</p>
    <div className="settings-buttons" role="group" aria-label="Thème">
      {([['system', 'Automatique'], ['light', 'Clair'], ['dark', 'Sombre']] as const).map(([value, label]) =>
        <button key={value} type="button" className={pref === value ? 'primary' : 'secondary'} aria-pressed={pref === value} onClick={() => choose(value)}>{label}</button>)}
    </div></section>;
}

const FIELDS: [keyof Profile, string, string][] = [
  ['name', 'Nom et prénom', 'name'],
  ['employer', 'Employeur', 'organization'],
  ['position', 'Poste', 'organization-title'],
  ['matricule', 'Matricule', 'off'],
];

/** Optional identity used on the reports, the side menu and future leave requests. */
export function ProfileCard({ data, save }: { data: Data; save: (next: Data, msg?: string) => void }) {
  const initial = data.profile ?? {};
  const [form, setForm] = useState<Profile>({ name: initial.name ?? '', employer: initial.employer ?? '', position: initial.position ?? '', matricule: initial.matricule ?? '' });
  const submit = (event: React.FormEvent) => {
    event.preventDefault();
    const profile: Profile = {};
    for (const [key] of FIELDS) { const value = (form[key] ?? '').trim().slice(0, 120); if (value) profile[key] = value; }
    const next: Data = { ...data };
    if (Object.keys(profile).length) next.profile = profile; else delete next.profile;
    save(next, 'Profil enregistré.');
  };
  return <section className="panel setting-card profile-card"><span className="card-icon green"><UserRound size={20}/></span><h2>Mon profil</h2><p>Facultatif. Ces informations restent sur ce téléphone et apparaissent sur vos rapports.</p>
    <form className="profile-form" onSubmit={submit}>
      {FIELDS.map(([key, label, autoComplete]) => <label key={key}>{label}<input value={form[key] ?? ''} maxLength={120} autoComplete={autoComplete} onChange={e => setForm({ ...form, [key]: e.target.value })}/></label>)}
      <button className="primary" type="submit">Enregistrer le profil</button>
    </form></section>;
}

/** App lock with the phone's own screen lock (Android app only). */
export function AppLockCard() {
  const [status, setStatus] = useState(appLockStatus());
  const [note, setNote] = useState('');
  if (status === null) return null;
  const toggle = () => {
    const enable = status !== 'on';
    if (setAppLock(enable)) { setStatus(enable ? 'on' : 'off'); setNote(enable ? 'Verrouillage activé : il sera demandé à l’ouverture et après une minute en arrière-plan.' : 'Verrouillage désactivé.'); }
    else { setStatus(appLockStatus()); setNote('Activez d’abord un verrouillage de l’écran (code, schéma ou empreinte) dans les réglages du téléphone.'); }
  };
  return <section className="panel setting-card lock-card"><span className="card-icon green"><LockKeyhole size={20}/></span><h2>Verrouillage de l’application</h2><p>Protège vos données avec le code, le schéma, l’empreinte ou le visage du téléphone.</p>
    {status === 'unavailable' ? <p className="muted">Aucun verrouillage de l’écran n’est configuré sur ce téléphone.</p> :
      <label className="check-field"><input type="checkbox" checked={status === 'on'} onChange={toggle}/> Demander le déverrouillage</label>}
    {note && <p className="form-note" role="status">{note}</p>}
  </section>;
}
