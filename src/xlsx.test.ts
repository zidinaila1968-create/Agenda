// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { unzipSync, strFromU8 } from 'fflate';
import { reportXlsx } from './xlsx';
import type { Report } from './reports';

const report:Report={year:2025,asOf:'2025-08-01',leaves:[{start:'2025-01-01',end:'2025-01-02',daysInYear:2,totalDays:2,comp:0,annual:2,sources:'Droit & repos',type:'Congé payé (soldes)',note:''}],work:[{date:'2025-03-02',kind:'Dimanche travaillé',hours:12,name:'<fête>',note:'=1+1'}],shifts:[{month:'2025-03',count:4,earned:2.5}],sources:[{label:' +1',kind:'Annuel',earned:30,used:2,remaining:28,expiry:'2026-05-31',status:'Disponible'}]};

describe('export Excel OOXML',()=>{
 it('produit quatre feuilles, des valeurs numériques et des textes littéraux sans formules',()=>{
  const zip=unzipSync(reportXlsx(report));
  const text=(path:string)=>strFromU8(zip[path]);
  const workbook=text('xl/workbook.xml');
  for(const name of ['Congés','Travail','Shifts','Sources']) expect(workbook).toContain(`name="${name}"`);
  const work=text('xl/worksheets/sheet2.xml');
  expect(work).toContain('&lt;fête&gt;');expect(work).toContain('<c r="E2" t="inlineStr"><is><t xml:space="preserve">=1+1</t>');
  expect(text('xl/worksheets/sheet3.xml')).toContain('<c r="C2"><v>2.5</v></c>');
  expect(text('xl/worksheets/sheet1.xml')).toContain('Droit &amp; repos');
  for(const [path,content] of Object.entries(zip)) if(path.endsWith('.xml')) {
   const doc=new DOMParser().parseFromString(strFromU8(content),'application/xml');
   expect(doc.querySelector('parsererror')).toBeNull();
   expect(doc.getElementsByTagName('f').length).toBe(0);
  }
 });
 it('refuse au lieu de tronquer ou altérer les valeurs impossibles à représenter',()=>{
  for(const note of ['\u0000','\ud800','x'.repeat(32768)]) expect(()=>reportXlsx({...report,work:[{...report.work[0],note}]})).toThrow();
  expect(()=>reportXlsx({...report,work:[{...report.work[0],hours:Infinity}]})).toThrow();
 });
});
