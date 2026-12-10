export type Work = { id: string; date: string; type: 'sunday' | 'holiday'; hours: 6 | 12; name?: string; note?: string };
export type Shift = { month: string; count: number };
export type AnnualOverride = { year: number; days: number; extended: boolean };
export type OpeningCredit = { id: string; date: string; days: number; note: string };
export type Holiday = { id: string; date: string; name: string };
export type Allocation = { creditId: string; amount: number; label: string; kind: 'comp' | 'annual' };
export type Leave = { id: string; start: string; end: string; days: number; comp: number; annual: number; allocations: Allocation[] };
export type Data = { version: 1; startDate: string; work: Work[]; shifts: Shift[]; holidays: Holiday[]; openings: OpeningCredit[]; annual: AnnualOverride[]; leaves: Leave[]; dismissed: string[]; catchupEnabled?: boolean; excludedMonths?: string[]; annualExtensions?: number[]; suppressedHolidays?: string[]; annualRate?: AnnualRate };
/** Days of annual leave earned per complete month worked.
 *  2.5 = 30 days/year (fonction publique, nombreuses conventions collectives — historical default);
 *  1 / 1.5 / 2 = Code du travail art. 88 (adult over 20 / 18–20 / under 18). */
export type AnnualRate = 1 | 1.5 | 2 | 2.5;
export const ANNUAL_RATES: readonly AnnualRate[] = [2.5, 2, 1.5, 1];
export const DEFAULT_ANNUAL_RATE: AnnualRate = 2.5;
export const annualRate = (data: Data): AnnualRate => data.annualRate ?? DEFAULT_ANNUAL_RATE;
export const annualRateLabel = (rate: AnnualRate): string => ({
  2.5: '2,5 jours par mois · 30 jours par an (fonction publique, convention collective)',
  2: '2 jours par mois · Code du travail, moins de 18 ans',
  1.5: '1,5 jour par mois · Code du travail, 18 à 20 ans',
  1: '1 jour par mois · Code du travail, plus de 20 ans (art. 88)',
} as Record<AnnualRate, string>)[rate];
export type Credit = { id: string; kind: 'comp' | 'annual'; earned: number; available: number; order: string; label: string; expiry?: string; extended?: boolean };
export const emptyData = (): Data => ({ version: 1, startDate: '', work: [], shifts: [], holidays: [], openings: [], annual: [], leaves: [], dismissed: [], catchupEnabled: true, excludedMonths: [], annualExtensions: [], suppressedHolidays: [] });
export const uid = () => globalThis.crypto?.randomUUID?.() ?? `${Date.now()}-${Math.random().toString(36).slice(2)}`;
export const today = () => { const parts = new Intl.DateTimeFormat('en-CA', {timeZone:'Africa/Tunis',year:'numeric',month:'2-digit',day:'2-digit'}).formatToParts(new Date()); const part = (type: string) => parts.find(p=>p.type===type)?.value ?? ''; return `${part('year')}-${part('month')}-${part('day')}`; };
export const dateValid = (value: string) => { if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false; const d = new Date(value+'T00:00:00Z'); return !isNaN(d.valueOf()) && d.toISOString().slice(0,10) === value; };
export const addDays = (date: string, n: number) => { const d = new Date(date+'T00:00:00Z'); d.setUTCDate(d.getUTCDate()+n); return d.toISOString().slice(0,10); };
export const isSunday = (date: string) => dateValid(date) && new Date(date+'T00:00:00Z').getUTCDay() === 0;
export const fmt = (date: string, options: Intl.DateTimeFormatOptions = {day:'2-digit', month:'short', year:'numeric'}) => new Intl.DateTimeFormat('fr-FR', {timeZone:'UTC', ...options}).format(new Date(date+'T00:00:00Z'));
export const num = (n: number) => new Intl.NumberFormat('fr-FR', {maximumFractionDigits:1}).format(n);
export const monthLabel = (month: string) => fmt(month+'-01', {month:'long', year:'numeric'});
const fixed: Record<string,string> = { '01-01':'Jour de l’An','03-20':'Fête de l’Indépendance','04-09':'Fête des Martyrs','05-01':'Fête du Travail','07-25':'Fête de la République','08-13':'Fête de la Femme','10-15':'Fête de l’Évacuation','12-17':'Fête de la Révolution' };
export function holidayName(data: Data, date: string): string | undefined { return data.holidays.find(h => h.date === date)?.name || ((data.suppressedHolidays ?? []).includes(date) ? undefined : fixed[date.slice(5)]); }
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
      for(let m=1;m<=12;m++) { const mm=String(m).padStart(2,'0'); const begin=`${year}-${mm}-01`; const end=addDays(m===12?`${year+1}-01-01`:`${year}-${String(m+1).padStart(2,'0')}-01`,-1); if (begin >= data.startDate && end <= asOf && !(data.excludedMonths ?? []).includes(begin.slice(0,7))) months++; }
      earned=months*annualRate(data);
    }
    const extended=!!override?.extended || (data.annualExtensions ?? []).includes(year);
    const expiry=`${year+(extended?2:1)}-12-31`; const id=`annual:${year}`;
    if (earned > 0) out.push({id,kind:'annual',earned,available:earned-used(id),order:expiry,label:`Congé annuel ${year}`,expiry,extended});
  }
  return out;
}
export function availableCredits(data: Data, asOf = today(), excludeLeaveId?: string) { return credits(data,asOf,excludeLeaveId).filter(c => c.available > 0 && (!c.expiry || c.expiry >= asOf)).sort((a,b) => a.order.localeCompare(b.order) || a.id.localeCompare(b.id)); }
export function balances(data: Data, asOf = today()) { const list=availableCredits(data,asOf); return { comp:list.filter(c=>c.kind==='comp').reduce((s,c)=>s+c.available,0), annual:list.filter(c=>c.kind==='annual').reduce((s,c)=>s+c.available,0) }; }
export function buildLeave(data: Data, start: string, days: number, comp: number, annual: number, asOf = today(), excludeLeaveId?: string): Leave {
  if (!dateValid(start) || !Number.isInteger(days) || days < 1 || days > 3660) throw Error('Saisissez une date valide et un nombre entier de jours.');
  if (!Number.isInteger(comp) || !Number.isInteger(annual) || comp < 0 || annual < 0 || comp+annual!==days) throw Error('La répartition doit correspondre au nombre de jours demandé.');
  const end=addDays(start,days-1);
  if (data.leaves.some(l=>l.id!==excludeLeaveId && l.start<=end && start<=l.end)) throw Error('Cette période chevauche un congé existant.');
  if (data.work.some(w => w.date >= start && w.date <= end)) throw Error('Cette période contient une journée travaillée déjà enregistrée.');
  const list=availableCredits(data,asOf,excludeLeaveId); const allocations: Allocation[]=[];
  for (const [kind,count] of [['comp',comp],['annual',annual]] as const) {
    let left=count;
    for (const c of list.filter(c=>c.kind===kind)) { const amount=Math.min(left,c.available); if(amount>0){allocations.push({creditId:c.id,amount,label:c.label,kind});left-=amount;} if(left<=0)break; }
    if(left>0) throw Error(`Solde ${kind==='comp'?'compensatoire':'annuel'} insuffisant.`);
  }
  return {id:excludeLeaveId ?? uid(),start,end,days,comp,annual,allocations};
}
/** Reallocate a single leave atomically. Failure leaves the original object untouched. */
export function updateLeave(data: Data, leaveId: string, start: string, days: number, comp: number, annual: number, asOf = today()): Data {
  if (!data.leaves.some(l => l.id === leaveId)) throw Error('Congé introuvable.');
  const replacement = buildLeave(data, start, days, comp, annual, asOf, leaveId);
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
      && d.work.every(w=>dateValid(w.date) && ['sunday','holiday'].includes(w.type) && [6,12].includes(w.hours) && (w.name===undefined || typeof w.name==='string') && (w.note===undefined || typeof w.note==='string'))
      && new Set(d.work.map(w=>w.date)).size===d.work.length
      && d.shifts.every(s=>/^\d{4}-(0[1-9]|1[0-2])$/.test(s.month) && Number.isInteger(s.count) && s.count>=0 && s.count<=15)
      && new Set(d.shifts.map(s=>s.month)).size===d.shifts.length
      && d.holidays.every(h=>dateValid(h.date) && typeof h.name==='string' && h.name.length>0)
      && d.openings.every(c=>dateValid(c.date) && Number.isInteger(c.days) && c.days>0 && typeof c.note==='string')
      && d.annual.every(a=>Number.isInteger(a.year) && a.year>=1900 && a.year<=9998 && Number.isFinite(a.days) && a.days>=0 && a.days<=30 && a.days*2===Math.round(a.days*2) && typeof a.extended==='boolean')
      && new Set(d.annual.map(a=>a.year)).size===d.annual.length
      && d.leaves.every(l=>dateValid(l.start) && dateValid(l.end) && Number.isInteger(l.days) && l.days>0 && l.days<=3660 && addDays(l.start,l.days-1)===l.end && Number.isInteger(l.comp) && Number.isInteger(l.annual) && l.comp>=0 && l.annual>=0 && l.comp+l.annual===l.days && Array.isArray(l.allocations) && l.allocations.every(a=>typeof a.creditId==='string' && typeof a.label==='string' && ['comp','annual'].includes(a.kind) && Number.isFinite(a.amount) && a.amount>0) && Math.abs(l.allocations.filter(a=>a.kind==='comp').reduce((n,a)=>n+a.amount,0)-l.comp)<0.00001 && Math.abs(l.allocations.filter(a=>a.kind==='annual').reduce((n,a)=>n+a.amount,0)-l.annual)<0.00001)
      && ![...d.leaves].sort((a,b)=>a.start.localeCompare(b.start)).some((leave,i,ordered)=>i>0 && ordered[i-1].end>=leave.start)
      && d.dismissed.every(dateValid)
      && (d.catchupEnabled === undefined || typeof d.catchupEnabled === 'boolean')
      && (d.excludedMonths === undefined || (Array.isArray(d.excludedMonths) && d.excludedMonths.every(m => typeof m === 'string' && /^\d{4}-(0[1-9]|1[0-2])$/.test(m)) && new Set(d.excludedMonths).size === d.excludedMonths.length))
      && (d.annualExtensions === undefined || (Array.isArray(d.annualExtensions) && d.annualExtensions.every(y => Number.isInteger(y) && y>=1900 && y<=9998) && new Set(d.annualExtensions).size === d.annualExtensions.length))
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
