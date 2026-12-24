// look.cjs <folder> <device> <mode>: opens on the live pages what the rig cannot show, and says whether the page scrolls sideways.
const L=require('./live.cjs');const [,,folder='final',device='phone',mode='light',only='']=process.argv;
const T={
 'cockpit-mvp':{menu:async p=>{await p.click('#menu > summary')},where:async p=>{await p.click('#where > summary')},help:async p=>{await p.click('#menu > summary');const b=p.locator('#menu button',{hasText:/help/i}).first();if(await b.count())await b.click();else console.log('no help')}},
 'cockpit-list':{options:async p=>{await p.locator('.list-options').first().click()},filter:async p=>{await p.locator('.list-options').first().click();await p.waitForTimeout(300);const b=p.locator('.options-menu button').filter({hasText:/Properties/});if(await b.count())await b.click()}},
 'document-table':{options:async p=>{await p.locator('.options-menu-toggle:visible').first().click()},row:async p=>{await p.locator('.data-table-tree-toggle:visible').first().click()},menu:async p=>{await p.locator('.top-band .menu-button:visible, .top-band [aria-label*="enu"]:visible').last().click()},crumbs:async p=>{await p.locator('.chapter-breadcrumb-toggle:visible').first().click()}},
 'document-review':{sensitivity:async p=>{await p.locator('[role="tab"]',{hasText:'Sensitivity'}).click()},pareto:async p=>{await p.locator('[role="tab"]',{hasText:'Pareto'}).click()},full:async p=>{await p.locator('.figure-expand:visible').first().click()},mark:async p=>{await p.locator('.pugh-mark-button:visible').first().click()},decline:async p=>{await p.locator('[data-bless-key="decline"]').click()}},
 'document-numbers':{plain:async p=>{}},'cockpit-plan-line':{plain:async p=>{}},'cockpit-statistics':{plain:async p=>{}},
};
(async()=>{await L.start();for(const[n,ts]of Object.entries(T))for(const[t,f]of Object.entries(ts)){if(!(n+'.'+t).includes(only))continue;
 const{page,said,close}=await L.openLive(folder,n,device,mode);try{await f(page)}catch(e){console.log(n,t,'FAILED',e.message.split('\n')[0])}await page.waitForTimeout(500);
 const side=await page.evaluate(()=>document.documentElement.scrollWidth-document.documentElement.clientWidth);
 await page.screenshot({path:`${__dirname}/look/${n}.${t}.${device}.${mode}.png`});console.log(n,t,'sideways',side,said.join('|'));await close()}await L.stop()})().catch(e=>{console.error(e);process.exit(1)});
