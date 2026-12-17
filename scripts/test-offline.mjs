// Browser integration test; requires CHROME_PATH (or Google Chrome in /usr/bin).
import { chromium } from 'playwright-core';
import { createServer } from 'node:http';
import { mkdtemp, cp, readFile, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve, extname } from 'node:path';
import assert from 'node:assert/strict';
import { unzipSync, strFromU8 } from 'fflate';

const root=await mkdtemp(join(tmpdir(),'mes-conges-offline-'));
await cp('dist',root,{recursive:true});
const types={'.html':'text/html','.js':'text/javascript','.css':'text/css','.png':'image/png','.svg':'image/svg+xml','.webmanifest':'application/manifest+json'};
const server=createServer(async(req,res)=>{
  try {
    const url=new URL(req.url,'http://localhost');
    if (!url.pathname.startsWith('/agenda/')) {res.writeHead(404).end();return;}
    const file=resolve(root,decodeURIComponent(url.pathname.slice(8)) || 'index.html');
    if(!file.startsWith(root+'/')) {res.writeHead(403).end();return;}
    const content=await readFile(file);
    res.writeHead(200,{'content-type':types[extname(file)]||'application/octet-stream','cache-control':'no-store'}).end(content);
  } catch {res.writeHead(404).end();}
});
await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
const url=`http://127.0.0.1:${server.address().port}/agenda/`;
let browser;
try {
  browser=await chromium.launch({executablePath:process.env.CHROME_PATH||'/usr/bin/google-chrome',headless:true,args:['--no-sandbox']});
  const context=await browser.newContext();
  let page=await context.newPage();
  const errors=[];page.on('pageerror',error=>errors.push(error.message));
  await page.goto(url);
  await page.evaluate(()=>Promise.race([navigator.serviceWorker.ready,new Promise((_,reject)=>setTimeout(()=>reject(Error('service worker non prêt')),15000))]));
  await page.reload();
  assert(await page.evaluate(()=>!!navigator.serviceWorker.controller),'le service worker ne contrôle pas la page');
  await page.getByRole('button',{name:'Paramètres',exact:true}).click();
  await page.getByRole('button',{name:'Modifier la date'}).click();
  await page.getByLabel('Date de début d’activité',{exact:true}).fill('2025-01-01');
  await page.getByRole('button',{name:'Enregistrer',exact:true}).click();
  await context.setOffline(true);
  await page.close();
  page=await context.newPage();
  page.on('pageerror',error=>errors.push(error.message));
  await page.goto(url);
  assert.equal(await page.evaluate(()=>JSON.parse(localStorage.getItem('mes-conges-data-v1')).startDate),'2025-01-01');
  await page.getByRole('button',{name:'Paramètres',exact:true}).click();
  await page.getByRole('button',{name:'Modifier la date'}).click();
  await page.getByLabel('Date de début d’activité',{exact:true}).fill('2025-02-01');
  await page.getByRole('button',{name:'Enregistrer',exact:true}).click();
  await page.reload();
  assert.equal(await page.evaluate(()=>JSON.parse(localStorage.getItem('mes-conges-data-v1')).startDate),'2025-02-01');
  await context.setOffline(false);
  await page.reload();
  assert.equal(await page.evaluate(()=>JSON.parse(localStorage.getItem('mes-conges-data-v1')).startDate),'2025-02-01');
  // Participating tabs cannot edit concurrently. An old version can still write, so the stale check remains essential.
  await page.getByRole('button',{name:'Paramètres',exact:true}).click();
  const stale=await context.newPage();
  stale.on('pageerror',error=>errors.push(error.message));
  await stale.goto(url);
  await stale.getByRole('heading',{name:'Application déjà ouverte'}).waitFor();
  assert.equal(await stale.getByRole('button',{name:'Paramètres',exact:true}).count(),0);
  await page.getByRole('button',{name:'Modifier la date'}).click();
  await page.getByLabel('Date de début d’activité',{exact:true}).fill('2025-03-01');
  await page.getByRole('button',{name:'Enregistrer',exact:true}).click();
  await page.getByRole('button',{name:'Modifier la date'}).click();
  await page.getByLabel('Date de début d’activité',{exact:true}).fill('2025-04-01');
  // Simulate a legacy writer which does not participate in Web Locks.
  await stale.evaluate(()=>{const key='mes-conges-data-v1',data=JSON.parse(localStorage.getItem(key));data.startDate='2025-05-01';localStorage.setItem(key,JSON.stringify(data));});
  await page.getByRole('button',{name:'Enregistrer',exact:true}).click();
  await page.getByRole('dialog').getByText(/Les données ont changé dans une autre fenêtre/).waitFor();
  assert.equal(await page.getByLabel('Date de début d’activité',{exact:true}).inputValue(),'2025-04-01');
  assert.equal(await page.evaluate(()=>JSON.parse(localStorage.getItem('mes-conges-data-v1')).startDate),'2025-05-01');
  await stale.close();await page.reload();
  // A real JSON import preserves the exact previous local value, even offline.
  await context.setOffline(true);
  await page.getByRole('button',{name:'Paramètres',exact:true}).click();
  const oldRaw=await page.evaluate(()=>localStorage.getItem('mes-conges-data-v1'));
  const imported=JSON.parse(oldRaw);imported.startDate='2024-01-01';
  page.once('dialog',dialog=>dialog.accept());
  await page.locator('input[type=file]').setInputFiles({name:'backup.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(imported))});
  await page.getByRole('button',{name:'Restaurer copie 1'}).waitFor();
  assert.equal(await page.evaluate(()=>JSON.parse(localStorage.getItem('mes-conges-data-v1')).startDate),'2024-01-01');
  assert.equal(await page.evaluate(()=>JSON.parse(localStorage.getItem('mes-conges-restore-points-v1')).points[0].raw),oldRaw);
  const savedCopy=page.waitForEvent('download');await page.getByRole('button',{name:'Exporter copie 1'}).click();
  assert.equal(await readFile(await (await savedCopy).path(),'utf8'),oldRaw);
  page.once('dialog',dialog=>dialog.accept());await page.getByRole('button',{name:'Restaurer copie 1'}).click();
  assert.equal(await page.evaluate(()=>JSON.parse(localStorage.getItem('mes-conges-data-v1')).startDate),'2025-05-01');
  assert.equal(await page.evaluate(()=>JSON.parse(localStorage.getItem('mes-conges-restore-points-v1')).points.length),2);
  await context.setOffline(false);
  await page.getByRole('button',{name:'Rapports'}).click();
  await page.getByText('Rapport annuel',{exact:true}).waitFor();
  const downloaded=page.waitForEvent('download');
  await page.getByRole('button',{name:'Exporter CSV'}).click();
  const download=await downloaded;
  assert.match(await readFile(await download.path(),'utf8'),/Rapport Mes Congés/);
  await context.setOffline(true);
  const excelPromise=page.waitForEvent('download');
  await page.getByRole('button',{name:'Exporter Excel'}).click();
  const excel=await excelPromise;
  assert.match(excel.suggestedFilename(),/\.xlsx$/);
  const excelBytes=await readFile(await excel.path());
  const workbook=unzipSync(excelBytes);
  assert.match(strFromU8(workbook['xl/workbook.xml']),/name="Congés"/);
  assert.match(strFromU8(workbook['xl/worksheets/sheet1.xml']),/Rapport Mes Congés/);
  if(process.env.XLSX_OUTPUT) await writeFile(process.env.XLSX_OUTPUT,excelBytes);
  // Exercise the browser side of the Android bridge; this is not a real WebView/device test.
  await page.evaluate(()=>{ window.MesCongesAndroid={saveExcel:value=>{window.__excelBase64=value;}}; });
  await page.getByRole('button',{name:'Exporter Excel'}).click();
  const encoded=await page.evaluate(()=>window.__excelBase64);
  const bridgeWorkbook=unzipSync(Buffer.from(encoded,'base64'));
  // ZIP entry timestamps may differ between successive exports; compare the actual files.
  assert.deepEqual(Object.keys(bridgeWorkbook).sort(),Object.keys(workbook).sort());
  for(const path of Object.keys(workbook))assert.deepEqual(bridgeWorkbook[path],workbook[path],`Android bridge workbook differs: ${path}`);
  await page.evaluate(()=>{delete window.MesCongesAndroid; delete window.__excelBase64;});

  await context.setOffline(false);
  await page.emulateMedia({media:'print'});
  assert.equal(await page.locator('.sidebar').isVisible(),false);
  const pdf=await page.pdf();assert.equal(pdf.subarray(0,4).toString(),'%PDF');
  await page.emulateMedia({media:'screen'});
  // Simulate a new deployment; a running tab must stay on the old shell until closed.
  const worker=await readFile(join(root,'sw.js'),'utf8');
  await writeFile(join(root,'sw.js'),worker.replace(/mes-conges-app-' \+ "[a-f0-9]+"/,`mes-conges-app-' + "test-update"`));
  await writeFile(join(root,'index.html'),(await readFile(join(root,'index.html'),'utf8')).replace('</head>','<!-- test-update --></head>'));
  await page.evaluate(async()=>{const reg=await navigator.serviceWorker.ready;await reg.update();});
  await page.waitForFunction(async()=>!!(await navigator.serviceWorker.getRegistration()).waiting,{timeout:15000});
  assert.equal(await page.evaluate(()=>document.documentElement.outerHTML.includes('test-update')),false);
  await page.reload();
  assert.equal(await page.evaluate(()=>document.documentElement.outerHTML.includes('test-update')),false);
  await page.getByRole('button',{name:'Rapports'}).waitFor();
  const nextTab=await context.newPage();await nextTab.goto(url);
  await nextTab.getByRole('heading',{name:'Application déjà ouverte'}).waitFor();
  await page.close();await nextTab.getByRole('button',{name:'Réessayer'}).click();
  await nextTab.getByRole('heading',{name:/Bonjour/}).waitFor();
  assert.equal(await nextTab.evaluate(()=>JSON.parse(localStorage.getItem('mes-conges-data-v1')).startDate),'2025-05-01');
  assert.deepEqual(errors,[]);
  await context.close();
  // A corrupt-but-parseable dataset must never be silently replaced by an empty profile.
  const recoveryContext=await browser.newContext();
  const recovery=await recoveryContext.newPage();await recovery.goto(url);
  const original=await recovery.evaluate(()=>{
    const data={version:1,startDate:'',work:[],shifts:[],holidays:[],openings:[],annual:[],dismissed:[],leaves:[{id:'l',start:'2025-01-01',end:'2025-01-01',days:1,comp:1,annual:0,allocations:[{creditId:'opening:missing',amount:1,label:'Source perdue',kind:'comp'}]}]};
    const raw=JSON.stringify(data);localStorage.setItem('mes-conges-data-v1',raw);return raw;
  });
  await recovery.reload();
  await recovery.getByText('Protégeons vos données').waitFor();
  assert.match(await recovery.getByRole('alert').textContent(),/allocations/);
  const rawDownload=recovery.waitForEvent('download');
  await recovery.getByRole('button',{name:'Exporter les données à préserver'}).click();
  assert.equal(await readFile(await (await rawDownload).path(),'utf8'),original);
  recovery.on('dialog',dialog=>dialog.accept());
  const fileInput=recovery.locator('input[type=file]');
  await fileInput.setInputFiles({name:'invalid.json',mimeType:'application/json',buffer:Buffer.from(original)});
  await recovery.locator('.form-error').getByText(/allocations/).waitFor();
  assert.equal(await recovery.evaluate(()=>localStorage.getItem('mes-conges-data-v1')),original);
  const valid=JSON.parse(original);valid.leaves=[];
  await fileInput.setInputFiles({name:'valid.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(valid))});
  await recovery.getByText('Tableau de bord',{exact:true}).first().waitFor();
  assert.equal((await recovery.evaluate(()=>JSON.parse(localStorage.getItem('mes-conges-data-v1')))).leaves.length,0);
  assert.equal(await recovery.evaluate(()=>JSON.parse(localStorage.getItem('mes-conges-restore-points-v1')).points[0].raw),original);
  await recovery.getByRole('button',{name:'Paramètres',exact:true}).click();
  const preserved=recovery.waitForEvent('download');await recovery.getByRole('button',{name:'Exporter copie 1'}).click();
  assert.equal(await readFile(await (await preserved).path(),'utf8'),original);
  await recoveryContext.close();
  // Browsers/WebViews without Web Locks remain usable but show the limitation.
  const fallbackContext=await browser.newContext();
  const fallback=await fallbackContext.newPage();
  await fallback.addInitScript(()=>Object.defineProperty(navigator,'locks',{value:undefined}));
  await fallback.goto(url);
  await fallback.getByRole('heading',{name:/Bonjour/}).waitFor();
  assert.match(await fallback.getByRole('status').textContent(),/Protection multi-fenêtres indisponible/);
  await fallbackContext.close();
  console.log('PASS: installation, usage hors ligne, conservation des données et mise à jour en attente.');
} finally {
  if(browser)await browser.close();
  await new Promise(resolve=>server.close(resolve));
  await rm(root,{recursive:true,force:true});
}
