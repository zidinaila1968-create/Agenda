import { useEffect, useState } from 'react';

const MONTHS = ['janvier', 'février', 'mars', 'avril', 'mai', 'juin', 'juillet', 'août', 'septembre', 'octobre', 'novembre', 'décembre'];
const pad = (n: number) => String(n).padStart(2, '0');
const daysIn = (year: number, month: number) => new Date(Date.UTC(year, month, 0)).getUTCDate();
function parts(value: string) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  return m ? { y: m[1], m: String(Number(m[2])), d: String(Number(m[3])) } : { y: '', m: '', d: '' };
}

type Props = {
  label: string;
  value: string;
  onChange: (iso: string) => void;
  /** Latest allowed date (YYYY-MM-DD); years after it are not offered. */
  max?: string;
  /** Earliest year offered (default 1970). */
  minYear?: number;
  required?: boolean;
};

/**
 * Date entry in three taps: day, month and year lists (old dates without scrolling month
 * after month), plus the native calendar for nearby dates. Emits YYYY-MM-DD once complete.
 */
export function DateField({ label, value, onChange, max, minYear = 1970, required }: Props) {
  const [sel, setSel] = useState(() => parts(value));
  useEffect(() => { setSel((current) => {
    const next = parts(value);
    // Keep a partial choice (e.g. only the year) while the parent still has no date.
    return value || !(current.y || current.m || current.d) ? next : current;
  }); }, [value]);

  const nowYear = new Date().getFullYear();
  const lastYear = max ? Number(max.slice(0, 4)) : nowYear + 2;
  const years: number[] = [];
  for (let y = lastYear; y >= Math.min(minYear, lastYear); y--) years.push(y);
  const dayCount = sel.y && sel.m ? daysIn(Number(sel.y), Number(sel.m)) : 31;

  function pick(key: 'd' | 'm' | 'y', v: string) {
    const next = { ...sel, [key]: v };
    if (next.y && next.m && next.d) {
      const last = daysIn(Number(next.y), Number(next.m));
      if (Number(next.d) > last) next.d = String(last);
      setSel(next);
      onChange(`${next.y}-${pad(Number(next.m))}-${pad(Number(next.d))}`);
    } else {
      setSel(next);
      if (value) onChange('');
    }
  }

  return (
    <fieldset className="field date-field">
      <legend>{label}</legend>
      <div className="date-selects">
        <select aria-label={`${label} : jour`} value={sel.d} onChange={(e) => pick('d', e.target.value)} required={required}>
          <option value="">Jour</option>
          {Array.from({ length: dayCount }, (_, i) => <option key={i} value={String(i + 1)}>{i + 1}</option>)}
        </select>
        <select aria-label={`${label} : mois`} value={sel.m} onChange={(e) => pick('m', e.target.value)} required={required}>
          <option value="">Mois</option>
          {MONTHS.map((name, i) => <option key={name} value={String(i + 1)}>{name}</option>)}
        </select>
        <select aria-label={`${label} : année`} value={sel.y} onChange={(e) => pick('y', e.target.value)} required={required}>
          <option value="">Année</option>
          {years.map((y) => <option key={y} value={String(y)}>{y}</option>)}
        </select>
      </div>
      <label className="date-native">
        <span>Ou avec le calendrier</span>
        <input type="date" aria-label={label} value={value} max={max} onChange={(e) => onChange(e.target.value)} />
      </label>
    </fieldset>
  );
}
