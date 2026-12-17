import { strToU8, zipSync } from 'fflate';
import type { Report } from './reports';

const mime = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
export const xlsxMime = mime;
type Cell = string | number;

function xml(value:string):string {
  // XML 1.0 cannot represent these characters. Fail explicitly instead of silently altering data.
// eslint-disable-next-line no-control-regex -- characters forbidden in XML 1.0
  if (/[\u0000-\u0008\u000b\u000c\u000e-\u001f\ufffe\uffff]/u.test(value) || /[\ud800-\udbff](?![\udc00-\udfff])|(?<![\ud800-\udbff])[\udc00-\udfff]/u.test(value) || value.length > 32767)
    throw Error('Une valeur contient des caractères incompatibles avec Excel ou dépasse 32 767 caractères.');
  return value.replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;');
}
function column(n:number):string { let result=''; for(n++;n;n=Math.floor((n-1)/26)) result=String.fromCharCode(65+(n-1)%26)+result; return result; }
function sheet(rows:Cell[][]):string {
  if(rows.length>1048576) throw Error('Le rapport dépasse le nombre de lignes autorisé par Excel.');
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData>${rows.map((row,i)=>`<row r="${i+1}">${row.map((value,j)=>{
    const ref=column(j)+(i+1);
    if(typeof value==='number') { if(!Number.isFinite(value)) throw Error('Le rapport contient un nombre invalide.'); return `<c r="${ref}"><v>${value}</v></c>`; }
    // Inline strings are literal cell values, never formulas, even when starting with =, +, - or @.
    return `<c r="${ref}" t="inlineStr"><is><t xml:space="preserve">${xml(value)}</t></is></c>`;
  }).join('')}</row>`).join('')}</sheetData></worksheet>`;
}

/** Real OOXML workbook. Dates are ISO text to avoid timezone/locale conversions. */
export function reportXlsx(report:Report):Uint8Array {
  const sheets:{name:string;rows:Cell[][]}[]=[
    {name:'Congés',rows:[['Rapport Mes Congés',report.year],['Situation des sources au',report.asOf],[],['Début','Fin','Jours dans l’année','Jours totaux','Compensatoire total','Annuel total','Sources totales','Type','Motif'],...report.leaves.map(l=>[l.start,l.end,l.daysInYear,l.totalDays,l.comp,l.annual,l.sources,l.type,l.note])]},
    {name:'Travail',rows:[['Date','Type','Heures','Occasion','Note'],...report.work.map(w=>[w.date,w.kind,w.hours,w.name,w.note])]},
    {name:'Shifts',rows:[['Mois','Nombre','Jours compensatoires acquis'],...report.shifts.map(s=>[s.month,s.count,s.earned])]},
    {name:'Sources',rows:[['Situation au',report.asOf],['Libellé','Type','Acquis','Utilisé','Restant','Expiration','Statut'],...report.sources.map(s=>[s.label,s.kind,s.earned,s.used,s.remaining,s.expiry,s.status])]},
  ];
  const files:Record<string,Uint8Array>={};
  const put=(path:string,content:string)=>{files[path]=strToU8(content);};
  put('[Content_Types].xml',`<?xml version="1.0" encoding="UTF-8"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>${sheets.map((_,i)=>`<Override PartName="/xl/worksheets/sheet${i+1}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`).join('')}</Types>`);
  put('_rels/.rels','<?xml version="1.0" encoding="UTF-8"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>');
  put('xl/workbook.xml',`<?xml version="1.0" encoding="UTF-8"?><workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets>${sheets.map((s,i)=>`<sheet name="${xml(s.name)}" sheetId="${i+1}" r:id="rId${i+1}"/>`).join('')}</sheets></workbook>`);
  put('xl/_rels/workbook.xml.rels',`<?xml version="1.0" encoding="UTF-8"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${sheets.map((_,i)=>`<Relationship Id="rId${i+1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet${i+1}.xml"/>`).join('')}</Relationships>`);
  sheets.forEach((s,i)=>put(`xl/worksheets/sheet${i+1}.xml`,sheet(s.rows)));
  return zipSync(files,{level:6});
}
