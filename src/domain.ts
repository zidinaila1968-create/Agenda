export type Work = { id: string; date: string; type: 'sunday' | 'holiday'; hours: 6 | 12; name?: string; note?: string; /** Rest days granted for a worked holiday, fixed when recorded: a later setting change never removes an earned credit. */ credit?: HolidayCredit };
export type Shift = { month: string; count: number };
export type AnnualOverride = { year: number; days: number; extended: boolean };
export type OpeningCredit = { id: string; date: string; days: number; note: string };
export type Holiday = { id: string; date: string; name: string };
export type Allocation = { creditId: string; amount: number; label: string; kind: 'comp' | 'annual' };
/** paid = taken from the compensatory / annual balances; the other types are recorded without deduction. */
export type LeaveType = 'paid' | 'sick' | 'maternity' | 'exceptional' | 'unpaid';
export const LEAVE_TYPES: readonly LeaveType[] = ['paid', 'sick', 'maternity', 'exceptional', 'unpaid'];
export const leaveTypeLabel = (t: LeaveType = 'paid'): string => ({ paid: 'Congé payé (soldes)', sick: 'Congé de maladie', maternity: 'Congé de maternité', exceptional: 'Congé exceptionnel', unpaid: 'Congé sans solde' } as Record<LeaveType, string>)[t];
/**
 * counting 'workdays' (since 0.16): `days` are working days (ouvrables) between start and end, rest days and
 * public holidays excluded (Labour Code art. 118); a .5 means the last day is a half day.
 * Without `counting`, older leaves are consecutive calendar days (end = start + days - 1).
 */
export type Leave = { id: string; start: string; end: string; days: number; comp: number; annual: number; allocations: Allocation[]; counting?: 'workdays'; type?: LeaveType; note?: string };
/** mon-sat: Sunday is the weekly rest day (Labour Code default); mon-fri: Saturday too. */
export type WorkWeek = 'mon-sat' | 'mon-fri';
/** Compensatory days credited for a public holiday worked: 0 = paid double, no rest day (default). */
export type HolidayCredit = 0 | 1 | 2;
export type Data = { version: 1; startDate: string; work: Work[]; shifts: Shift[]; holidays: Holiday[]; openings: OpeningCredit[]; annual: AnnualOverride[]; leaves: Leave[]; dismissed: string[]; catchupEnabled?: boolean; excludedMonths?: string[]; annualExtensions?: number[]; suppressedHolidays?: string[]; annualRate?: AnnualRate; seniorityAuto?: boolean; workWeek?: WorkWeek; holidayCredit?: HolidayCredit; profile?: Profile };
export type Profile = { name?: string; employer?: string; position?: string; matricule?: string };
/** Days of annual leave earned per complete month worked.
 *  2.5 = 30 days/year (fonction publique, nombreuses conventions collectives — historical default);
 *  1 / 1.5 / 2 = Code du travail art. 113 (adult / 18–20 / under 18). */
export type AnnualRate = 1 | 1.5 | 2 | 2.5;
export const ANNUAL_RATES: readonly AnnualRate[] = [2.5, 2, 1.5, 1];
export const DEFAULT_ANNUAL_RATE: AnnualRate = 2.5;
export const annualRate = (data: Data): AnnualRate => data.annualRate ?? DEFAULT_ANNUAL_RATE;
export const annualRateLabel = (rate: AnnualRate): string => ({
  2.5: '2,5 jours par mois · 30 jours par an (fonction publique, convention collective)',
  2: '2 jours par mois · Code du travail, moins de 18 ans',
  1.5: '1,5 jour par mois · Code du travail, 18 à 20 ans',
  1: '1 jour par mois · Code du travail, 21 ans et plus (art. 113)',
} as Record<AnnualRate, string>)[rate];
export type Credit = { id: string; kind: 'comp' | 'annual'; earned: number; available: number; order: string; label: string; expiry?: string; extended?: boolean };
export const emptyData = (): Data => ({ version: 1, startDate: '', work: [], shifts: [], holidays: [], openings: [], annual: [], leaves: [], dismissed: [], catchupEnabled: true, excludedMonths: [], annualExtensions: [], suppressedHolidays: [] });
export const uid = () => globalThis.crypto?.randomUUID?.() ?? `${Date.now()}-${Math.random().toString(36).slice(2)}`;
export const today = () => { const parts = new Intl.DateTimeFormat('en-CA', {timeZone:'Africa/Tunis',year:'numeric',month:'2-digit',day:'2-digit'}).formatToParts(new Date()); const part = (type: string) => parts.find(p=>p.type===type)?.value ?? ''; return `${part('year')}-${part('month')}-${part('day')}`; };
export const dateValid = (value: string) => { if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false; const d = new Date(value+'T00:00:00Z'); return !isNaN(d.valueOf()) && d.toISOString().slice(0,10) === value; };
export const addDays = (date: string, n: number) => { const d = new Date(date+'T00:00:00Z'); d.setUTCDate(d.getUTCDate()+n); return d.toISOString().slice(0,10); };
export const isSunday = (date: string) => dateValid(date) && new Date(date+'T00:00:00Z').getUTCDay() === 0;
export const workWeek = (data: Data): WorkWeek => data.workWeek ?? 'mon-sat';
export const holidayCredit = (data: Data): HolidayCredit => data.holidayCredit ?? 0;
/** Weekly rest day (Sunday, and Saturday for a Monday–Friday week). */
export function isWeeklyRest(data: Data, date: string): boolean {
  const day = new Date(date + 'T00:00:00Z').getUTCDay();
  return day === 0 || (day === 6 && workWeek(data) === 'mon-fri');
}
/** A day deducted from a leave: not a weekly rest day and not a public holiday (art. 118). */
export const isLeaveWorkday = (data: Data, date: string) => !isWeeklyRest(data, date) && !holidayName(data, date);
/** End date of a leave of `days` working days (a final .5 is a half day) and the first working day after it. */
export function leavePeriod(data: Data, start: string, days: number): { end: string; back: string; skipped: { date: string; reason: string }[] } {
  if (!dateValid(start)) throw Error('Saisissez une date de début valide.');
  if (!isLeaveWorkday(data, start)) {
    let next = addDays(start, 1);
    for (let guard = 0; guard < 60 && !isLeaveWorkday(data, next); guard++) next = addDays(next, 1);
    throw Error(`La date de début doit être un jour travaillé (ni repos hebdomadaire ni jour férié). Prochain jour travaillé : ${fmt(next)}.`);
  }
  const whole = Math.ceil(days);
  const skipped: { date: string; reason: string }[] = [];
  let date = start, counted = 0;
  for (let guard = 0; guard < 8000; guard++) {
    if (isLeaveWorkday(data, date)) { counted++; if (counted === whole) break; }
    else skipped.push({ date, reason: holidayName(data, date) ?? (isSunday(date) ? 'Dimanche' : 'Samedi') });
    date = addDays(date, 1);
  }
  let back = addDays(date, 1);
  for (let guard = 0; guard < 60 && !isLeaveWorkday(data, back); guard++) back = addDays(back, 1);
  return { end: date, back, skipped };
}
/** Working days actually deducted between two dates (both included). */
export function workdaysBetween(data: Data, start: string, end: string): number {
  let n = 0;
  for (let d = start, guard = 0; d <= end && guard < 8000; d = addDays(d, 1), guard++) if (isLeaveWorkday(data, d)) n++;
  return n;
}
/** Days counted by a leave on a given date (rest days and holidays inside a working-day leave are not). */
export function leaveOn(data: Data, date: string): Leave | undefined {
  const l = data.leaves.find(x => x.start <= date && x.end >= date);
  return l && (l.counting !== 'workdays' || isLeaveWorkday(data, date)) ? l : undefined;
}
const half = (n: number) => Number.isFinite(n) && Number.isInteger(n * 2);
/** Number typed by the user: accepts « 1,5 », « 1.5 » and Arabic-Indic digits (« ١٫٥ »); empty text is not a number. */
export function parseAmount(value: string | number): number {
  if (typeof value === 'number') return value;
  const text = value.trim()
    .replace(/[\u0660-\u0669]/g, d => String(d.charCodeAt(0) - 0x0660))
    .replace(/[\u06F0-\u06F9]/g, d => String(d.charCodeAt(0) - 0x06F0))
    .replace(/[,\u066B]/g, '.');
  return /^\d+(\.\d+)?$/.test(text) ? Number(text) : NaN;
}
/** Longest leave accepted in one entry (working days). */
export const MAX_LEAVE_DAYS = 366;
/** Nothing can be planned further ahead than this (protects against a mistyped year). */
export const MAX_YEARS_AHEAD = 2;
export const fmt = (date: string, options: Intl.DateTimeFormatOptions = {day:'2-digit', month:'short', year:'numeric'}) => new Intl.DateTimeFormat('fr-FR', {timeZone:'UTC', ...options}).format(new Date(date+'T00:00:00Z'));
export const num = (n: number) => new Intl.NumberFormat('fr-FR', {maximumFractionDigits:1}).format(n);
export const monthLabel = (month: string) => fmt(month+'-01', {month:'long', year:'numeric'});
const fixed: Record<string,string> = { '01-01':'Jour de l’An','03-20':'Fête de l’Indépendance','04-09':'Fête des Martyrs','05-01':'Fête du Travail','07-25':'Fête de la République','08-13':'Fête de la Femme','10-15':'Fête de l’Évacuation','12-17':'Fête de la Révolution' };
export function holidayName(data: Data, date: string): string | undefined {
  const custom = data.holidays.find(h => h.date === date)?.name;
  if (custom) return custom;
  if ((data.suppressedHolidays ?? []).includes(date) || !dateValid(date)) return undefined;
  return indicativeHolidays(data, Number(date.slice(0, 4))).find(h => h.date === date)?.name;
}
/**
 * Islamic holidays (presidential decree 2021-223): Aïd el-Fitr 3 days, Aïd el-Idha 2 days,
 * Hijri new year and Mouled 1 day each. Dates come from the Umm al-Qura calendar: the official
 * Tunisian date depends on the moon sighting and can differ by a day, so they are estimates
 * which the user can hide and replace with a personal holiday. Codes: F=1 Chawwal,
 * A=10 Dhou al-Hijja, H=1 Mouharram, M=12 Rabi' al-awwal; MMDD.
 */
const ISLAMIC: Record<number, string> = {2020:'F0524 A0731 H0820 M1029',2021:'F0513 A0720 H0809 M1018',2022:'F0502 A0709 H0730 M1008',2023:'F0421 A0628 H0719 M0927',2024:'F0410 A0616 H0707 M0915',2025:'F0330 A0606 H0626 M0904',2026:'F0320 A0527 H0616 M0825',2027:'F0309 A0516 H0606 M0814',2028:'F0226 A0505 H0525 M0803',2029:'F0214 A0424 H0514 M0724',2030:'F0204 A0413 H0504 M0713',2031:'F0124 A0402 H0423 M0702',2032:'F0114 A0322 H0411 M0620',2033:'F0103 A0312 H0401 M0610 F1223',2034:'A0301 H0322 M0530 F1212',2035:'A0219 H0311 M0520 F1201',2036:'A0208 H0229 M0509 F1119',2037:'A0127 H0217 M0428 F1109',2038:'A0116 H0206 M0417 F1029',2039:'A0105 H0126 M0406 F1019 A1226',2040:'H0115 M0325 F1007 A1215',2041:'H0104 M0315 F0927 A1204 H1225',2042:'M0305 F0916 A1123 H1214',2043:'M0222 F0905 A1112 H1203',2044:'M0212 F0824 A1101 H1121',2045:'M0131 F0814 A1021 H1111'};
const ISLAMIC_NAMES: Record<string, string[]> = {
  F: ['Aïd el-Fitr', 'Aïd el-Fitr (2e jour)', 'Aïd el-Fitr (3e jour)'],
  A: ['Aïd el-Idha', 'Aïd el-Idha (2e jour)'],
  H: ['Nouvel an de l’Hégire'],
  M: ['Mouled (Mawlid)'],
};
/** Personal holidays near an estimate which look like the same feast replace that estimate. */
const RELIGIOUS_NAME = /a[iï]d|eid|fitr|idha|adha|kebir|seghir|s[ée]ghir|h[ée]gire|hijri|mou?led|mawlid|mouharram|ras el|عيد|مولد|هجري|الهجرية|رأس السنة/i;
/**
 * Official first days announced in Tunisia, keyed by the estimated first day (several feasts of the
 * same kind can fall in one Gregorian year). Loaded from the published list (holiday-updates.ts);
 * a correction further than OFFICIAL_MAX_SHIFT days from the estimate is ignored.
 */
let officialIslamic: Record<string, string> = {};
export const OFFICIAL_MAX_SHIFT = 3;
export function setOfficialIslamic(map: Record<string, string>) {
  const next: Record<string, string> = {};
  for (const [estimate, official] of Object.entries(map)) {
    if (!dateValid(estimate) || !dateValid(official)) continue;
    const shift = Math.abs(Date.parse(official + 'T00:00:00Z') - Date.parse(estimate + 'T00:00:00Z')) / 86400000;
    if (shift <= OFFICIAL_MAX_SHIFT) next[estimate] = official;
  }
  officialIslamic = next;
}
/** Estimated first days of every feast in a year: [kind, YYYY-MM-DD]. */
export function islamicEstimates(year: number): [string, string][] {
  return (ISLAMIC[year] ?? '').split(' ').filter(Boolean).map(code => [code[0], `${year}-${code.slice(1, 3)}-${code.slice(3, 5)}`]);
}
export const isOfficialHoliday = (id: string) => id.startsWith('relig-') && id.endsWith('-ok');
export function religiousHolidays(year: number, data?: Data): Holiday[] {
  const out: Holiday[] = [];
  for (const y of [year - 1, year]) for (const [kind, estimate] of islamicEstimates(y)) {
    const official = officialIslamic[estimate];
    const first = official ?? estimate;
    const names = ISLAMIC_NAMES[kind] ?? [];
    if (data && data.holidays.some(h => RELIGIOUS_NAME.test(h.name) && h.date >= addDays(first, -3) && h.date <= addDays(first, names.length + 2))) continue;
    names.forEach((name, i) => { const date = addDays(first, i); if (date.startsWith(`${year}-`)) out.push({ id: `relig-${date}-${kind}${i}${official ? '-ok' : ''}`, date, name }); });
  }
  return out;
}
/** Fixed holidays plus estimated Islamic holidays, merged when they fall on the same day. */
export function indicativeHolidays(data: Data | undefined, year: number): Holiday[] {
  const byDate = new Map<string, Holiday>();
  for (const h of fixedHolidays(year)) byDate.set(h.date, h);
  for (const h of religiousHolidays(year, data)) {
    const existing = byDate.get(h.date);
    byDate.set(h.date, existing ? { ...existing, name: `${existing.name} · ${h.name}` } : h);
  }
  return [...byDate.values()].sort((a, b) => a.date.localeCompare(b.date));
}
/** Labour Code art. 115: one extra day per complete period of five years of service, within 18 days a year. */
export function seniorityDays(data: Data, year: number): number {
  if (!data.startDate || !dateValid(data.startDate)) return 0;
  const service = year - Number(data.startDate.slice(0, 4));
  const cap = Math.max(0, 18 - 12 * annualRate(data));
  return service >= 5 ? Math.min(Math.floor(service / 5), cap) : 0;
}
/** Art. 114: a period of 26 working days (Monday–Saturday) counts as one month of work. */
const ouvrables = (from: string, to: string) => { let n = 0; for (let d = from; d <= to; d = addDays(d, 1)) if (!isSunday(d)) n++; return n; };
const anniversary = (start: string, year: number) => { const d = `${year}${start.slice(4)}`; return dateValid(d) ? d : `${year}-03-01`; };
export function fixedHolidays(year: number): Holiday[] { return Object.entries(fixed).map(([md,name]) => ({id:`fixed-${year}-${md}`,date:`${year}-${md}`,name})); }

/** Credits are derived from the source records; usage links remain in the leave journal. */
export function credits(data: Data, asOf = today(), excludeLeaveId?: string): Credit[] {
  const out: Credit[] = [];
  const usage=new Map<string,number>();
  for(const leave of data.leaves) if(leave.id!==excludeLeaveId) for(const a of leave.allocations) usage.set(a.creditId,(usage.get(a.creditId)??0)+a.amount);
  const used = (id:string) => usage.get(id)??0;
  const shiftMonths=new Set(data.shifts.map(s=>s.month));
  for (const w of data.work.filter(w => w.type === 'sunday' && w.date <= asOf && !shiftMonths.has(w.date.slice(0,7)))) {
    const id = `work:${w.id}`; out.push({id, kind:'comp', earned:2, available:2-used(id), order:w.date, label:`Dimanche ${fmt(w.date)}`});
  }
  const perHoliday = holidayCredit(data);
  for (const w of data.work.filter(w => w.type === 'holiday' && w.date <= asOf && !shiftMonths.has(w.date.slice(0,7)))) {
    const earned = w.credit ?? perHoliday; if (earned <= 0) continue;
    const id = `work:${w.id}`; out.push({id, kind:'comp', earned, available:earned-used(id), order:w.date, label:`${w.name || 'Jour férié'} ${fmt(w.date)}`});
  }
  for (const c of data.openings.filter(c => c.date <= asOf)) { const id=`opening:${c.id}`; out.push({id,kind:'comp',earned:c.days,available:c.days-used(id),order:c.date,label:c.note || `Solde initial · ${fmt(c.date)}`}); }
  let carry = 0;
  for (const s of [...data.shifts].sort((a,b)=>a.month.localeCompare(b.month))) {
    if (s.month > asOf.slice(0,7)) continue;
    const sum = carry + s.count, earned = Math.floor(sum/5); carry = sum % 5;
    const id = `shift:${s.month}`;
    if (earned) out.push({id,kind:'comp',earned,available:earned-used(id),order:s.month+'-01',label:`Shifts · ${monthLabel(s.month)}`});
  }
  const first = data.startDate ? Number(data.startDate.slice(0,4)) : Number(asOf.slice(0,4));
  const last = Number(asOf.slice(0,4));
  const years = new Set<number>(data.annual.map(a=>a.year));
  if (data.startDate && dateValid(data.startDate) && first <= last && last-first < 100) for (let y=first;y<=last;y++) years.add(y);
  for (const year of [...years].sort()) {
    if (year > last) continue;
    const override = data.annual.find(a=>a.year===year);
    let earned = override?.days ?? 0;
    if (!override && data.startDate) {
      let months = 0;
      for(let m=1;m<=12;m++) { const mm=String(m).padStart(2,'0'); const begin=`${year}-${mm}-01`; const end=addDays(m===12?`${year+1}-01-01`:`${year}-${String(m+1).padStart(2,'0')}-01`,-1); if ((begin >= data.startDate || (data.startDate.slice(0,7) === begin.slice(0,7) && ouvrables(data.startDate, end) >= 26)) && end <= asOf && !(data.excludedMonths ?? []).includes(begin.slice(0,7))) months++; }
      earned=months*annualRate(data);
    }
    const extended=!!override?.extended || (data.annualExtensions ?? []).includes(year);
    const expiry=`${year+(extended?2:1)}-12-31`; const id=`annual:${year}`;
    if (earned > 0) out.push({id,kind:'annual',earned,available:earned-used(id),order:expiry,label:`Congé annuel ${year}`,expiry,extended});
    // Seniority days are credited on the work anniversary; a manual annual total already includes them.
    const bonus = data.seniorityAuto && !override ? seniorityDays(data, year) : 0;
    if (bonus > 0 && anniversary(data.startDate, year) <= asOf) {
      const sid=`seniority:${year}`;
      out.push({id:sid,kind:'annual',earned:bonus,available:bonus-used(sid),order:expiry,label:`Ancienneté ${year}`,expiry,extended});
    }
  }
  return out;
}
/** A Sunday (outside a shifts month) or a public holiday not yet recorded, outside a leave and not dismissed. */
export function needsWorkPrompt(data: Data, date: string): boolean {
  if (data.leaves.some(l => l.start <= date && l.end >= date) || data.work.some(w => w.date === date) || data.dismissed.includes(date)) return false;
  return !!holidayName(data, date) || (isSunday(date) && !data.shifts.some(s => s.month === date.slice(0, 7)));
}
export function availableCredits(data: Data, asOf = today(), excludeLeaveId?: string) { return credits(data,asOf,excludeLeaveId).filter(c => c.available > 0 && (!c.expiry || c.expiry >= asOf)).sort((a,b) => a.order.localeCompare(b.order) || a.id.localeCompare(b.id)); }
/**
 * Credits a leave starting on `start` may use: compensatory rest never expires; an annual right must still be valid on
 * the first day of the leave (a past leave may use a right that has expired since, a future leave cannot use a right
 * that will have expired). Annual rights expiring first come first.
 */
export function usableCredits(data: Data, start: string, asOf = today(), excludeLeaveId?: string) {
  return credits(data,asOf,excludeLeaveId).filter(c => c.available > 0 && (!c.expiry || c.expiry >= start)).sort((a,b) => a.order.localeCompare(b.order) || a.id.localeCompare(b.id));
}
export function usableBalances(data: Data, start: string, asOf = today(), excludeLeaveId?: string) {
  const list = usableCredits(data, start, asOf, excludeLeaveId);
  return { comp: list.filter(c=>c.kind==='comp').reduce((s,c)=>s+c.available,0), annual: list.filter(c=>c.kind==='annual').reduce((s,c)=>s+c.available,0) };
}
/** Suggested split: annual rights first (they expire), compensatory rest last (it never expires). */
export function suggestSplit(data: Data, start: string, days: number, asOf = today(), excludeLeaveId?: string) {
  const b = usableBalances(data, start, asOf, excludeLeaveId);
  const annual = Math.min(days, Math.floor(b.annual * 2) / 2);
  return { annual, comp: days - annual };
}
/** A yearly right can be postponed once, by one year, before it expires. A postponed right cannot be postponed again. */
export function extendAnnual(data: Data, year: number, asOf = today()): Data {
  const c = credits(data, asOf).find(c => c.id === `annual:${year}`);
  if (!c) throw Error(`Aucun droit annuel ${year} à prolonger.`);
  if (c.extended) throw Error(`Le solde ${year} a déjà été prolongé une fois : une nouvelle prolongation n’est pas possible.`);
  if (!c.expiry || c.expiry < asOf) throw Error(`Le solde ${year} a expiré le ${fmt(c.expiry ?? asOf)} : il ne peut plus être prolongé.`);
  if (c.available <= 0) throw Error(`Le solde ${year} est entièrement utilisé.`);
  return { ...data, annualExtensions: [...(data.annualExtensions ?? []), year] };
}
/**
 * After a change of public holidays or of the work week, recompute the end of working-day leaves that are not over yet,
 * so that holidays and rest days stay excluded (art. 118). A leave whose new period would conflict is left unchanged.
 */
export function reflowLeaves(data: Data, asOf = today()): { data: Data; changed: number; blocked: number } {
  let changed = 0, blocked = 0; let leaves = data.leaves;
  for (const l of data.leaves) {
    if (l.counting !== 'workdays' || l.end < asOf) continue;
    let end: string;
    try { end = leavePeriod({ ...data, leaves }, l.start, l.days).end; } catch { blocked++; continue; }
    if (end === l.end) continue;
    const others = leaves.filter(x => x.id !== l.id);
    if (others.some(x => x.start <= end && l.start <= x.end) || data.work.some(w => w.date >= l.start && w.date <= end)) { blocked++; continue; }
    leaves = leaves.map(x => x.id === l.id ? { ...x, end } : x); changed++;
  }
  return { data: changed ? { ...data, leaves } : data, changed, blocked };
}
/** Before changing the worked-holiday setting, fix the credit of the holidays already recorded (earned rest is kept). */
export function changeHolidayCredit(data: Data, value: HolidayCredit): Data {
  const current = holidayCredit(data);
  return { ...data, holidayCredit: value, work: data.work.map(w => w.type === 'holiday' && w.credit === undefined ? { ...w, credit: current } : w) };
}
export function balances(data: Data, asOf = today()) { const list=availableCredits(data,asOf); return { comp:list.filter(c=>c.kind==='comp').reduce((s,c)=>s+c.available,0), annual:list.filter(c=>c.kind==='annual').reduce((s,c)=>s+c.available,0) }; }
export function buildLeave(data: Data, start: string, days: number, comp: number, annual: number, asOf = today(), excludeLeaveId?: string, type: LeaveType = 'paid', note = ''): Leave {
  if (!dateValid(start) || !half(days) || days < 0.5 || days > 3660) throw Error('Saisissez une date valide et un nombre de jours (demi-journées acceptées).');
  if (!LEAVE_TYPES.includes(type)) throw Error('Type de congé inconnu.');
  if (days > MAX_LEAVE_DAYS) throw Error(`Un congé ne peut pas dépasser ${MAX_LEAVE_DAYS} jours ouvrables. Enregistrez une longue absence en plusieurs congés.`);
  if (data.startDate && start < data.startDate) throw Error('Ce congé commence avant votre date de début d’activité. Vérifiez la date (ou corrigez la date de début dans Paramètres).');
  if (start > addDays(asOf, 366 * MAX_YEARS_AHEAD)) throw Error('Cette date est trop éloignée : vérifiez l’année.');
  if (type !== 'paid') { comp = 0; annual = 0; }
  else if (!half(comp) || !half(annual) || comp < 0 || annual < 0 || comp+annual!==days) throw Error('La répartition doit correspondre au nombre de jours demandé.');
  const { end } = leavePeriod(data, start, days);
  if (data.leaves.some(l=>l.id!==excludeLeaveId && l.start<=end && start<=l.end)) throw Error('Cette période chevauche un congé existant.');
  if (data.work.some(w => w.date >= start && w.date <= end)) throw Error('Cette période contient une journée travaillée déjà enregistrée.');
  const list=usableCredits(data,start,asOf,excludeLeaveId); const allocations: Allocation[]=[];
  for (const [kind,count] of [['comp',comp],['annual',annual]] as const) {
    let left=count;
    for (const c of list.filter(c=>c.kind===kind)) { const amount=Math.min(left,c.available); if(amount>0){allocations.push({creditId:c.id,amount,label:c.label,kind});left-=amount;} if(left<=0)break; }
    if(left>0.00001) { const have=count-left; throw Error(kind==='comp' ? `Solde compensatoire insuffisant : ${num(have)} j disponible${have>1?'s':''}, ${num(count)} j demandé${count>1?'s':''}.` : `Solde annuel insuffisant : ${num(have)} j disponible${have>1?'s':''} à cette date, ${num(count)} j demandé${count>1?'s':''}. Un droit annuel doit être encore valable le premier jour du congé.`); }
  }
  const leave: Leave = {id:excludeLeaveId ?? uid(),start,end,days,comp,annual,allocations,counting:'workdays'};
  if (type !== 'paid') leave.type = type;
  if (note.trim()) leave.note = note.trim().slice(0, 200);
  return leave;
}
/** Reallocate a single leave atomically. Failure leaves the original object untouched. */
export function updateLeave(data: Data, leaveId: string, start: string, days: number, comp: number, annual: number, asOf = today(), type: LeaveType = 'paid', note = ''): Data {
  if (!data.leaves.some(l => l.id === leaveId)) throw Error('Congé introuvable.');
  const replacement = buildLeave(data, start, days, comp, annual, asOf, leaveId, type, note);
  return {...data, leaves: data.leaves.map(l => l.id === leaveId ? replacement : l)};
}

/** Reject source edits which would leave a recorded allocation without backing credit. */
export function invalidAllocations(data: Data, asOf = today()): boolean {
  const all = credits(data,asOf); const byId = new Map(all.map(c=>[c.id,c]));
  return data.leaves.some(l=>l.allocations.some(a=>!byId.has(a.creditId) || byId.get(a.creditId)?.kind !== a.kind)) || all.some(c=>c.available < -0.00001);
}
export function shiftsCarry(data: Data) { return [...data.shifts].sort((a,b)=>a.month.localeCompare(b.month)).reduce((carry,s)=>(carry+s.count)%5,0); }
export function isData(v: unknown): v is Data {
  if (!v || typeof v !== 'object') return false;
  const d=v as Data;
  if (d.version!==1 || typeof d.startDate!=='string' || (d.startDate!=='' && !dateValid(d.startDate)) || !['work','shifts','holidays','openings','annual','leaves','dismissed'].every(k=>Array.isArray((d as unknown as Record<string,unknown>)[k]))) return false;
  const ids = (items: {id:string}[]) => items.every(i=>i && typeof i.id==='string' && !!i.id) && new Set(items.map(i=>i.id)).size===items.length;
  try {
    return ids(d.work) && ids(d.holidays) && ids(d.openings) && ids(d.leaves)
      && d.work.every(w=>dateValid(w.date) && ['sunday','holiday'].includes(w.type) && [6,12].includes(w.hours) && (w.name===undefined || typeof w.name==='string') && (w.note===undefined || typeof w.note==='string') && (w.credit===undefined || (w.type==='holiday' && [0,1,2].includes(w.credit))))
      && new Set(d.work.map(w=>w.date)).size===d.work.length
      && d.shifts.every(s=>/^\d{4}-(0[1-9]|1[0-2])$/.test(s.month) && Number.isInteger(s.count) && s.count>=0 && s.count<=15)
      && new Set(d.shifts.map(s=>s.month)).size===d.shifts.length
      && d.holidays.every(h=>dateValid(h.date) && typeof h.name==='string' && h.name.length>0)
      && d.openings.every(c=>dateValid(c.date) && Number.isInteger(c.days) && c.days>0 && typeof c.note==='string')
      && d.annual.every(a=>Number.isInteger(a.year) && a.year>=1900 && a.year<=9998 && Number.isFinite(a.days) && a.days>=0 && a.days<=30 && a.days*2===Math.round(a.days*2) && typeof a.extended==='boolean')
      && new Set(d.annual.map(a=>a.year)).size===d.annual.length
      && d.leaves.every(l=>dateValid(l.start) && dateValid(l.end) && (l.counting===undefined ? Number.isInteger(l.days) && addDays(l.start,l.days-1)===l.end : l.counting==='workdays' && half(l.days) && l.end>=l.start) && l.days>0 && l.days<=3660 && (l.type===undefined || LEAVE_TYPES.includes(l.type)) && (l.note===undefined || typeof l.note==='string') && half(l.comp) && half(l.annual) && l.comp>=0 && l.annual>=0 && ((l.type??'paid')==='paid' ? l.comp+l.annual===l.days : l.comp===0 && l.annual===0) && Array.isArray(l.allocations) && l.allocations.every(a=>typeof a.creditId==='string' && typeof a.label==='string' && ['comp','annual'].includes(a.kind) && Number.isFinite(a.amount) && a.amount>0) && Math.abs(l.allocations.filter(a=>a.kind==='comp').reduce((n,a)=>n+a.amount,0)-l.comp)<0.00001 && Math.abs(l.allocations.filter(a=>a.kind==='annual').reduce((n,a)=>n+a.amount,0)-l.annual)<0.00001)
      && ![...d.leaves].sort((a,b)=>a.start.localeCompare(b.start)).some((leave,i,ordered)=>i>0 && ordered[i-1].end>=leave.start)
      && d.dismissed.every(dateValid)
      && (d.catchupEnabled === undefined || typeof d.catchupEnabled === 'boolean')
      && (d.excludedMonths === undefined || (Array.isArray(d.excludedMonths) && d.excludedMonths.every(m => typeof m === 'string' && /^\d{4}-(0[1-9]|1[0-2])$/.test(m)) && new Set(d.excludedMonths).size === d.excludedMonths.length))
      && (d.annualExtensions === undefined || (Array.isArray(d.annualExtensions) && d.annualExtensions.every(y => Number.isInteger(y) && y>=1900 && y<=9998) && new Set(d.annualExtensions).size === d.annualExtensions.length))
      && (d.seniorityAuto === undefined || typeof d.seniorityAuto === 'boolean')
      && (d.workWeek === undefined || d.workWeek === 'mon-sat' || d.workWeek === 'mon-fri')
      && (d.holidayCredit === undefined || [0,1,2].includes(d.holidayCredit))
      && (d.profile === undefined || (typeof d.profile === 'object' && d.profile !== null && Object.values(d.profile).every(v => v === undefined || (typeof v === 'string' && v.length <= 120))))
      && (d.annualRate === undefined || (ANNUAL_RATES as readonly number[]).includes(d.annualRate))
      && (d.suppressedHolidays === undefined || (Array.isArray(d.suppressedHolidays) && d.suppressedHolidays.every(dateValid) && new Set(d.suppressedHolidays).size === d.suppressedHolidays.length));
  } catch { return false; }
}

/** Rules independent of the clock: incompatible records must not be silently reconciled. */
export function integrityProblem(data:Data):string | undefined {
  const holidayDates=new Set<string>();
  for(const holiday of data.holidays) {
    if(holidayDates.has(holiday.date)) return 'Plusieurs fêtes personnalisées utilisent la même date.';
    holidayDates.add(holiday.date);
  }
  const shiftMonths=new Set(data.shifts.map(s=>s.month));
  // Sorted non-overlapping leaves allow a single linear scan without allocating each day.
  const leaves=[...data.leaves].sort((a,b)=>a.start.localeCompare(b.start));
  const work=[...data.work].sort((a,b)=>a.date.localeCompare(b.date));
  let index=0;
  for(const day of work) {
    if(day.type==='sunday' && (!isSunday(day.date) || day.hours!==12))
      return 'Un dimanche travaillé possède une date ou une durée incohérente.';
    if(shiftMonths.has(day.date.slice(0,7)) && (day.type==='sunday' || day.hours!==12))
      return 'Un jour travaillé est incompatible avec le régime shifts du même mois.';
    while(index<leaves.length && leaves[index].end<day.date) index++;
    if(index<leaves.length && leaves[index].start<=day.date)
      return 'Un jour travaillé chevauche un congé.';
  }
  return undefined;
}

/** A backup must have a valid shape, consistent records, and backed allocations. */
export function validateBackup(value: unknown, asOf = today()): Data {
  if (!isData(value)) throw Error('Format de sauvegarde non reconnu.');
  const problem=integrityProblem(value);
  if(problem) throw Error(problem);
  if (invalidAllocations(value, asOf)) throw Error('La sauvegarde contient des allocations sans solde valide à la date actuelle. Vérifiez aussi la date de l’appareil.');
  return value;
}

/** Correct an opening balance only while no leave depends on that source. */
export function updateOpening(data:Data, id:string, date:string, days:number, note:string, asOf=today()):Data {
  if(!data.openings.some(c=>c.id===id))throw Error('Solde initial introuvable.');
  if(data.leaves.some(l=>l.allocations.some(a=>a.creditId==='opening:'+id)))
    throw Error('Ce solde est lié à un congé. Annulez d’abord les congés concernés.');
  if(!dateValid(date)||date>asOf||!Number.isInteger(days)||days<1||typeof note!=='string')
    throw Error('Saisissez une date passée ou actuelle et un nombre entier positif.');
  return {...data,openings:data.openings.map(c=>c.id===id?{...c,date,days,note:note.trim()}:c)};
}
export function removeOpening(data:Data,id:string):Data {
  if(!data.openings.some(c=>c.id===id))throw Error('Solde initial introuvable.');
  if(data.leaves.some(l=>l.allocations.some(a=>a.creditId==='opening:'+id)))
    throw Error('Ce solde est lié à un congé. Annulez d’abord les congés concernés.');
  return {...data,openings:data.openings.filter(c=>c.id!==id)};
}
/** Removing a shift month can alter carry and every later earned shift credit. */
export function removeShift(data:Data,month:string,asOf=today()):Data {
  if(!data.shifts.some(s=>s.month===month))throw Error('Mois de shifts introuvable.');
  if(data.leaves.some(l=>l.allocations.some(a=>a.creditId.startsWith('shift:')&&a.creditId.slice(6)>=month)))
    throw Error('Des shifts de ce mois ou des mois suivants sont liés à un congé. Annulez d’abord les congés concernés.');
  const next={...data,shifts:data.shifts.filter(s=>s.month!==month)};
  if(invalidAllocations(next,asOf))throw Error('Cette modification affecte un congé déjà utilisé.');
  return next;
}
