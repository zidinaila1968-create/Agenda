import { useState } from 'react';
import { ANNUAL_RATES, DEFAULT_ANNUAL_RATE, annualRateLabel, dateValid, type AnnualRate } from './domain';

export const WELCOME_KEY = 'mes-conges-welcome-done';
type Props = {
  today: string;
  canRestore: boolean;
  onStart: (choice: { startDate: string; rate: AnnualRate; seniority: boolean }) => void;
  onRestore: () => void;
  onLater: () => void;
};

/** First launch: the two settings that decide every balance, or restoring a Drive backup on a new phone. */
export function Welcome({ today, canRestore, onStart, onRestore, onLater }: Props) {
  const [startDate, setStartDate] = useState('');
  const [rate, setRate] = useState<AnnualRate>(DEFAULT_ANNUAL_RATE);
  const [seniority, setSeniority] = useState(true);
  const [error, setError] = useState('');
  function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!dateValid(startDate) || startDate > today) { setError('Choisissez votre date de début d’activité (aujourd’hui ou avant).'); return; }
    onStart({ startDate, rate, seniority: rate !== 2.5 && seniority });
  }
  return (
    <section className="panel welcome-panel" aria-labelledby="welcome-title">
      <h2 id="welcome-title">Bienvenue ! Configurons vos soldes</h2>
      {canRestore && (
        <div className="welcome-restore">
          <p><strong>Vous changez de téléphone ou vous avez réinstallé l’application ?</strong> Récupérez vos données depuis Google Drive.</p>
          <button type="button" className="secondary" onClick={onRestore}>Restaurer ma sauvegarde Google Drive</button>
        </div>
      )}
      <form onSubmit={submit} className="welcome-form">
        <p className="muted">Première utilisation : deux informations suffisent pour calculer vos congés annuels.</p>
        <label className="field"><span>Date de début d’activité</span><input type="date" aria-label="Date de début d’activité" value={startDate} max={today} onChange={e => setStartDate(e.target.value)} required /></label>
        <label className="field"><span>Votre régime de congé annuel</span>
          <select aria-label="Votre régime de congé annuel" value={rate} onChange={e => setRate(Number(e.target.value) as AnnualRate)}>
            {ANNUAL_RATES.map(r => <option key={r} value={r}>{annualRateLabel(r)}</option>)}
          </select>
        </label>
        {rate !== 2.5 && (
          <label className="check-field"><input type="checkbox" checked={seniority} onChange={e => setSeniority(e.target.checked)} /> Ajouter automatiquement les jours d’ancienneté (1 jour par 5 ans de service, 18 jours par an au maximum)</label>
        )}
        <p className="muted">Les jours fériés fixes et religieux (dates estimées, modifiables) sont déjà proposés. Vous pourrez tout changer dans Paramètres.</p>
        {error && <p className="form-error" role="alert">{error}</p>}
        <div className="settings-buttons">
          <button type="submit" className="primary">Commencer</button>
          <button type="button" className="text-button" onClick={onLater}>Plus tard</button>
        </div>
      </form>
    </section>
  );
}
