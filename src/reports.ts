import { credits, dateValid, leaveTypeLabel, workdaysBetween, type Data } from './domain';

export type Report = {
  year: number; asOf: string;
  leaves: {start:string; end:string; daysInYear:number; totalDays:number; comp:number; annual:number; sources:string; type:string; note:string}[];
  work: {date:string; kind:string; hours:number; name:string; note:string}[];
  shifts: {month:string; count:number; earned:number}[];
  sources: {label:string; kind:string; earned:number; used:number; remaining:number; expiry:string; status:string}[];
};

/** A leave spanning years is split per year: working days (or calendar days for older leaves). */
export function makeReport(data:Data, year:number, asOf:string):Report {
  if (!Number.isInteger(year) || year < 1900 || year > 9998 || !dateValid(asOf)) throw Error('Année ou date invalide.');
  const first=`${year}-01-01`, last=`${year}-12-31`;
  const all=credits(data,asOf);
  const leaves=data.leaves.filter(l=>l.start<=last && l.end>=first).sort((a,b)=>a.start.localeCompare(b.start)).map(l=>{
    const from=l.start<first?first:l.start, to=l.end>last?last:l.end;
    // Working-day leaves count their working days in the year (a final half day stays a half day).
    const daysInYear=l.counting==='workdays'
      ? (from===l.start&&to===l.end ? l.days : Math.min(l.days, workdaysBetween(data,from,to) - (to===l.end&&!Number.isInteger(l.days)?0.5:0)))
      : Math.round((Date.parse(to+'T00:00:00Z')-Date.parse(from+'T00:00:00Z'))/86400000)+1;
    return {start:l.start,end:l.end,daysInYear,totalDays:l.days,comp:l.comp,annual:l.annual,type:leaveTypeLabel(l.type),note:l.note??'',sources:l.allocations.map(a=>`${a.label} : ${a.amount} j`).join(' ; ')};
  });
  const work=data.work.filter(w=>w.date>=first&&w.date<=last).sort((a,b)=>a.date.localeCompare(b.date)).map(w=>({date:w.date,kind:w.type==='sunday'?'Dimanche travaillé':'Jour férié travaillé',hours:w.hours,name:w.name??'',note:w.note??''}));
  const shifts=data.shifts.filter(s=>s.month.startsWith(`${year}-`)).sort((a,b)=>a.month.localeCompare(b.month)).map(s=>({month:s.month,count:s.count,earned:all.find(c=>c.id==='shift:'+s.month)?.earned??0}));
  const sources=all.sort((a,b)=>a.order.localeCompare(b.order)||a.id.localeCompare(b.id)).map(c=>({label:c.label,kind:c.kind==='comp'?'Compensatoire':'Annuel',earned:c.earned,used:c.earned-c.available,remaining:c.available,expiry:c.expiry??'',status:c.expiry&&c.expiry<asOf?'Expiré':c.available<=0?'Épuisé':'Disponible'}));
  return {year,asOf,leaves,work,shifts,sources};
}

/** RFC-style quoted CSV; text fields cannot execute spreadsheet formulas. */
function cell(value:string|number):string {
  let s=String(value);
  // eslint-disable-next-line no-control-regex -- strips control characters on purpose
  if(typeof value==='string' && /^[\s\u0000-\u001f]*[=+\-@]/u.test(s)) s="'"+s;
  return '"'+s.replace(/"/g,'""')+'"';
}
export function reportCsv(report:Report):string {
  const rows:(string|number)[][]=[
    ['Rapport Mes Congés',report.year],['Situation des sources au',report.asOf],[],
    ['Congés (répartition et sources pour la période entière)','Début','Fin','Jours dans l’année','Jours totaux','Compensatoire total','Annuel total','Sources totales','Type','Motif'],
    ...report.leaves.map(l=>['Congé',l.start,l.end,l.daysInYear,l.totalDays,l.comp,l.annual,l.sources,l.type,l.note]),[],
    ['Travail','Date','Type','Heures','Occasion','Note'],...report.work.map(w=>['Travail',w.date,w.kind,w.hours,w.name,w.note]),[],
    ['Shifts','Mois','Nombre','Jours compensatoires acquis'],...report.shifts.map(s=>['Shifts',s.month,s.count,s.earned]),[],
    ['Sources (situation actuelle)','Libellé','Type','Acquis','Utilisé','Restant','Expiration','Statut'],
    ...report.sources.map(s=>['Source',s.label,s.kind,s.earned,s.used,s.remaining,s.expiry,s.status]),
  ];
  return '\ufeff'+rows.map(row=>row.map(cell).join(';')).join('\r\n')+'\r\n';
}
