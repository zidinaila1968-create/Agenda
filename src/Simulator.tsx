import { useState } from 'react';
import { Calculator } from 'lucide-react';
import { addDays, availableCredits, balances, dateValid, fmt, num, type Data } from './domain';
import { DateField } from './DateField';

/** What-if projection: balances on a future date (monthly accrual, seniority, expirations, planned leaves). */
export function simulate(data: Data, now: string, date: string, take: number) {
  const at = balances(data, date);
  const lost = availableCredits(data, now).filter(c => c.expiry && c.expiry < date).reduce((sum, c) => sum + c.available, 0);
  const total = at.comp + at.annual;
  return { ...at, total, lost, after: total - take };
}

export function SimulatorCard({ data, now }: { data: Data; now: string }) {
  const [date, setDate] = useState(() => addDays(now, 90));
  const [take, setTake] = useState('0');
  const days = Number(take);
  const valid = dateValid(date) && date >= now && Number.isFinite(days) && days >= 0 && days <= 365;
  const result = valid ? simulate(data, now, date, days) : null;
  return <section className="panel simulator-card">
    <div className="panel-heading"><div><h2><Calculator size={18} aria-hidden="true"/> Simulateur</h2><p>Combien de jours aurez-vous à une date future ? Les droits acquis chaque mois, l’ancienneté, les expirations et les congés déjà posés sont pris en compte.</p></div></div>
    <div className="simulator-form">
      <DateField label="À la date du" value={date} onChange={setDate} minYear={Number(now.slice(0, 4))}/>
      <label className="field">Jours que je souhaite poser<input type="number" min={0} max={365} step={0.5} value={take} onChange={e => setTake(e.target.value)}/></label>
    </div>
    {!valid && <p className="form-note" role="alert">Choisissez une date à venir et un nombre de jours positif.</p>}
    {result && <div className="simulator-result" aria-live="polite">
      <div><span>Repos compensatoire</span><b>{num(result.comp)} j</b></div>
      <div><span>Congés annuels</span><b>{num(result.annual)} j</b></div>
      <div className="sim-total"><span>Total le {fmt(date)}</span><b>{num(result.total)} j</b></div>
      {days > 0 && <div className={result.after < 0 ? 'sim-after negative' : 'sim-after'}><span>{result.after < 0 ? 'Solde insuffisant : il manquera' : 'Il vous restera'}</span><b>{num(Math.abs(result.after))} j</b></div>}
      {result.lost > 0 && <p className="sim-warning">Attention : {num(result.lost)} j disponibles aujourd’hui expireront avant cette date. Posez-les avant leur échéance.</p>}
    </div>}
  </section>;
}
