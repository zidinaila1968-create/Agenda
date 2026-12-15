// Layout regression tests in real Chrome. Run after npm run build.
import { chromium } from 'playwright-core';
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { resolve, extname, sep } from 'node:path';
import assert from 'node:assert/strict';

const root=resolve('dist');
const types={'.html':'text/html','.js':'text/javascript','.css':'text/css','.png':'image/png','.svg':'image/svg+xml','.webmanifest':'application/manifest+json'};
const server=createServer(async(req,res)=>{
  try {
    const pathname=decodeURIComponent(new URL(req.url,'http://localhost').pathname);
    const file=resolve(root,pathname.slice(1)||'index.html');
    if(!file.startsWith(root+sep)){res.writeHead(403).end();return;}
    const contents=await readFile(file);
    res.writeHead(200,{'Content-Type':types[extname(file)]||'application/octet-stream','Cache-Control':'no-store'}).end(contents);
  } catch {if(!res.headersSent)res.writeHead(404);res.end();}
});
await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
const url=`http://127.0.0.1:${server.address().port}/`;
let browser;
try {
 browser=await chromium.launch({executablePath:process.env.CHROME_PATH||'/usr/bin/google-chrome',headless:true,args:['--no-sandbox']});
 const viewports=[{width:280,height:600},{width:320,height:240},{width:320,height:640},{width:360,height:780},{width:390,height:844},{width:667,height:320},{width:768,height:1024},{width:800,height:600},{width:1024,height:768},{width:1280,height:800},{width:1920,height:1080}];
 for(const viewport of viewports){
  const context=await browser.newContext({viewport});
  const page=await context.newPage();const errors=[];page.on('pageerror',e=>errors.push(e.message));
  await page.addInitScript(()=>{
    const data={version:1,startDate:'2024-01-01',work:[{id:'w',date:'2025-01-05',type:'sunday',hours:12}],shifts:[{month:'2025-02',count:10}],holidays:[{id:'h',date:`${new Date().getFullYear()}-04-01`,name:'FêteExtraordinairementLongue'.repeat(4)}],openings:[{id:'o',date:'2024-01-01',days:5,note:'SoldeLongSansEspace'.repeat(6)},{id:'unused',date:'2024-03-01',days:2,note:'Solde à corriger'}],annual:[{year:2025,days:30,extended:false}],leaves:[{id:'l',start:'2025-02-06',end:'2025-02-08',days:3,comp:3,annual:0,allocations:[{creditId:'opening:o',amount:3,label:'SoldeLongSansEspace'.repeat(6),kind:'comp'}]}],dismissed:[],catchupEnabled:false,excludedMonths:[],annualExtensions:[],suppressedHolidays:[]};
    localStorage.setItem('mes-conges-data-v1',JSON.stringify(data));
  });
  await page.goto(url);await page.getByRole('heading',{name:/Bonjour/}).waitFor();
  const check=async(label)=>{
    const size=await page.evaluate(()=>({screen:document.documentElement.clientWidth,doc:document.documentElement.scrollWidth,body:document.body.scrollWidth}));
    assert(size.doc<=size.screen+1 && size.body<=size.screen+1,`${viewport.width}x${viewport.height} ${label}: horizontal overflow ${JSON.stringify(size)}`);
    const clipped=await page.evaluate(()=>Array.from(document.querySelectorAll('button,input,select')).filter(el=>{
      const css=getComputedStyle(el),r=el.getBoundingClientRect();
      return css.visibility==='visible'&&css.display!=='none'&&r.width>0&&el.scrollWidth>el.clientWidth+2&&!el.closest('.annual-table');
    }).map(el=>({text:(el.getAttribute('aria-label')||el.textContent||'').trim().slice(0,70),scroll:el.scrollWidth,width:el.clientWidth})));
    assert.deepEqual(clipped,[],`${viewport.width}x${viewport.height} ${label}: clipped controls ${JSON.stringify(clipped)}`);
  };
  async function nav(name){
    if(viewport.width<=800) await page.getByRole('button',{name:'Ouvrir le menu'}).click();
    await page.locator('.sidebar nav').getByRole('button',{name,exact:true}).click();
    await check(name);
  }
  await check('tableau de bord');
  if(process.env.RESPONSIVE_SCREENSHOTS) await page.screenshot({path:`${process.env.RESPONSIVE_SCREENSHOTS}/dashboard-${viewport.width}x${viewport.height}.png`,fullPage:true});
  if(viewport.width<=800){
    const menu=page.getByRole('button',{name:'Ouvrir le menu'});
    assert.equal(await menu.getAttribute('aria-expanded'),'false');
    assert.equal(await page.locator('.sidebar nav').isVisible(),false);
    await menu.click();assert.equal(await menu.getAttribute('aria-expanded'),'true');
    assert.equal(await page.evaluate(()=>document.body.style.overflow),'hidden');
    await page.keyboard.press('Escape');assert.equal(await menu.getAttribute('aria-expanded'),'false');
    assert.equal(await page.locator('.sidebar nav').isVisible(),false);
    await menu.click();
    // The overlay spans the viewport but its centre is covered by the drawer on narrow screens.
    await page.getByRole('button',{name:'Fermer le menu'}).click({position:{x:viewport.width-3,y:Math.floor(viewport.height/2)}});
    assert.equal(await menu.getAttribute('aria-expanded'),'false');
  }
  for(const name of ['Calendrier','Historique','Congés annuels','Jours fériés','Rapports','Paramètres'])await nav(name);
  async function dialog(button,label){
    const opener=page.getByRole('button',{name:new RegExp('^'+button)}).first();
    await opener.click();
    const modal=page.getByRole('dialog');await modal.waitFor();await check(label);
    assert(await modal.evaluate(el=>el.contains(document.activeElement)),`${label}: focus outside dialog`);
    await page.keyboard.press('Shift+Tab');
    assert(await modal.evaluate(el=>el.contains(document.activeElement)),`${label}: focus escaped dialog`);
    const bounds=await modal.evaluate(el=>{const r=el.getBoundingClientRect();return {left:r.left,right:r.right,top:r.top,bottom:r.bottom,width:el.clientWidth,scroll:el.scrollWidth}});
    assert(bounds.left>=-1 && bounds.right<=viewport.width+1 && bounds.top>=-1 && bounds.bottom<=viewport.height+1 && bounds.scroll<=bounds.width+1,`${viewport.width} ${label}: invalid dialog ${JSON.stringify(bounds)}`);
    const lastButton=modal.locator('button:visible').last();
    await lastButton.scrollIntoViewIfNeeded();
    const visible=await lastButton.evaluate(el=>{const b=el.getBoundingClientRect();return b.top>=-1&&b.bottom<=innerHeight+1&&b.left>=-1&&b.right<=innerWidth+1});
    assert(visible,`${viewport.width}x${viewport.height} ${label}: action is not reachable`);
    await page.keyboard.press('Escape');
    assert.equal(await modal.count(),0,`${label}: Escape must close dialog`);
    assert(await opener.evaluate(el=>el===document.activeElement),`${label}: focus did not return`);
  }
  await dialog('Modifier la date','date');
  await nav('Congés annuels');await dialog('Mois travaillés','mois');await dialog('Ajouter un solde','solde');
  await nav('Jours fériés');await dialog('Ajouter une fête','fête');
  await nav('Historique');await dialog('Modifier le solde initial du 01 mars 2024','correction du solde');
  await nav('Tableau de bord');await dialog('Poser un congé','congé');await dialog('Ajouter des shifts','shifts');
  assert.deepEqual(errors,[]);
  const locked=await context.newPage();await locked.goto(url);
  await locked.getByRole('heading',{name:'Application déjà ouverte'}).waitFor();
  const lockedSize=await locked.evaluate(()=>({screen:document.documentElement.clientWidth,doc:document.documentElement.scrollWidth,body:document.body.scrollWidth}));
  assert(lockedSize.doc<=lockedSize.screen+1 && lockedSize.body<=lockedSize.screen+1,`${viewport.width}x${viewport.height} lock: horizontal overflow ${JSON.stringify(lockedSize)}`);
  await locked.getByRole('button',{name:'Réessayer'}).scrollIntoViewIfNeeded();await locked.close();
  await context.close();
  const recoveryContext=await browser.newContext({viewport});const recovery=await recoveryContext.newPage();
  await recovery.addInitScript(()=>localStorage.setItem('mes-conges-data-v1',JSON.stringify({version:1,startDate:'',work:[{id:'w',date:'2025-01-05',type:'sunday',hours:12}],shifts:[{month:'2025-01',count:5}],holidays:[],openings:[],annual:[],leaves:[],dismissed:[]})));
  await recovery.goto(url);await recovery.getByRole('alert').waitFor();
  const recoverySize=await recovery.evaluate(()=>({screen:document.documentElement.clientWidth,doc:document.documentElement.scrollWidth,body:document.body.scrollWidth}));
  assert(recoverySize.doc<=recoverySize.screen+1 && recoverySize.body<=recoverySize.screen+1,`${viewport.width}x${viewport.height} recovery: horizontal overflow ${JSON.stringify(recoverySize)}`);
  const exportButton=recovery.getByRole('button',{name:'Exporter les données à préserver'});
  await exportButton.scrollIntoViewIfNeeded();assert(await exportButton.isVisible());
  await recovery.getByText('Restaurer une sauvegarde JSON').scrollIntoViewIfNeeded();
  await recoveryContext.close();console.log(`PASS ${viewport.width}x${viewport.height}`);
 }
} catch(error) {
 console.error('::error title=Responsive test::'+String(error?.stack||error).replace(/\r?\n/g,' %0A '));
 throw error;
} finally {if(browser)await browser.close();await new Promise(resolve=>server.close(resolve));}
