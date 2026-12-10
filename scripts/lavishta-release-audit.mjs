import { chromium } from 'playwright';
import lighthouse from 'lighthouse';
import { spawn } from 'node:child_process';
import { mkdir, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const target = process.env.TARGET, device = process.env.DEVICE;
const url = target === 'preview' ? process.env.PREVIEW_URL : process.env.LIVE_URL;
const mobile = device === 'mobile';
const viewport = mobile ? {width:390,height:844} : {width:1440,height:900};
const browser = await chromium.launch({executablePath: process.env.CHROME_PATH, headless:true,args:['--no-sandbox','--disable-dev-shm-usage']});
const context = await browser.newContext({viewport,isMobile:mobile,hasTouch:mobile,reducedMotion:'reduce'});
const page=await context.newPage();
const findings={target,device,url};
try{
 const res=await page.goto(url,{waitUntil:'domcontentloaded',timeout:60000});
 if(!res?.ok()) throw new Error('Storefront HTTP '+res?.status());
 await page.locator('main').waitFor({state:'visible',timeout:15000});
 findings.accountComponents=await page.locator('shopify-account').count();
 const axeCheck=async()=>{const a=await page.evaluate(()=>window.axe.run({runOnly:{type:'tag',values:['wcag2a','wcag2aa','wcag21a','wcag21aa','wcag22aa']}}));return a.violations.map(v=>({id:v.id,impact:v.impact,nodes:v.nodes.map(n=>({target:n.target,summary:n.failureSummary}))}));};
 if(target==='preview'){
   for (const sel of ['.lv-categories__grid img','.lv-home-guides img','.lv-card__image[src*="lv-shelf-"]']) {
     const nodes=page.locator(sel);
     if(await nodes.count()) {
       await nodes.first().scrollIntoViewIfNeeded();
       await nodes.evaluateAll(imgs=>Promise.allSettled(imgs.map(i=>i.decode())));
       findings[sel]=await nodes.evaluateAll(imgs=>imgs.map(i=>({loaded:Boolean(i.naturalWidth),src:i.currentSrc})));
     }
   }
 }
 await page.locator('.lv-v6-brand-grid').scrollIntoViewIfNeeded();
 await page.locator('.lv-v6-brand-grid img').evaluateAll(imgs=>Promise.allSettled(imgs.map(i=>i.decode())));
 findings.geometry=await page.evaluate(()=>{
  const track=document.querySelector('.rt-watch-buy .rt-track');
  const tiles=[...document.querySelectorAll('.rt-watch-buy .rt-buy-tile')];
  const rect=e=>{const r=e?.getBoundingClientRect();return r&&{x:r.x,w:r.width,h:r.height}};
  const grid=document.querySelector('.lv-v6-brand-grid');
  return {viewport:innerWidth,pageWidth:document.documentElement.scrollWidth,track:rect(track),tiles:tiles.map(rect),brandColumns:grid&&getComputedStyle(grid).gridTemplateColumns,brands:[...document.querySelectorAll('.lv-v6-brand-grid .lv-brand')].map(a=>({name:a.innerText||a.querySelector('img')?.alt,loaded:Boolean(a.querySelector('img')?.naturalWidth),background:getComputedStyle(a).backgroundColor,rect:rect(a)}))};
 });
 await page.addScriptTag({path:require.resolve('axe-core/axe.min.js')});
 const axe=await page.evaluate(()=>window.axe.run({runOnly:{type:'tag',values:['wcag2a','wcag2aa','wcag21a','wcag21aa','wcag22aa']}}));
 findings.axe=axe.violations.map(v=>({id:v.id,impact:v.impact,nodes:v.nodes.map(n=>({target:n.target,summary:n.failureSummary}))}));
 if(target==='preview'){
   if(!mobile){
     await page.evaluate(()=>{window.scrollTo(0,0);document.querySelector('.page-wrapper')?.scrollTo(0,0)});
     await page.waitForTimeout(500);
     const summary=page.locator('.lv-desktop-navigation .lv-nav-disclosure > summary:visible').first();
     await summary.waitFor({state:'visible',timeout:10000});
     await summary.hover();
     const category=page.locator('.lv-nav-disclosure[open] .lv-mega-department__categories > li > a:visible').first();
     await category.waitFor({state:'visible',timeout:10000});
     const expected=await category.getAttribute('href');
     await category.focus();
     findings.previewHref=await page.locator('.lv-nav-disclosure[open] [data-lv-category-feature] > a').first().getAttribute('href').catch(()=>null);
     findings.previewMatches=expected===findings.previewHref;
     findings.previewImage=await page.locator('.lv-nav-disclosure[open] [data-lv-category-feature] img').first().getAttribute('src').catch(()=>null);
     findings.menuAxe=await axeCheck();
     await page.keyboard.press('Escape');
     if(await page.locator('shopify-account').count()){
       const account=page.getByRole('button',{name:'Account',exact:true}).first();
       findings.accountButtonVisible=await account.isVisible();
     }
   }else{
     await page.getByRole('button',{name:'Open menu',exact:true}).filter({visible:true}).click();
     await page.getByRole('button',{name:'Skincare',exact:true}).filter({visible:true}).click();
     findings.drawerImages=await page.locator('dialog[open] .lv-sm-panel:not([hidden]) .lv-sm-row img').count();
     findings.menuAxe=await axeCheck();
     await page.keyboard.press('Escape');
     findings.mobileAccountRoute=await page.locator('dialog[open] .lv-sm-sign-in').getAttribute('href').catch(()=>null);
     await page.getByRole('button',{name:/close menu/i}).filter({visible:true}).click().catch(()=>page.keyboard.press('Escape'));
   }
   const reel=page.locator('.rt-watch-buy .rt-buy-tile [data-rt-open]').first();
   await reel.scrollIntoViewIfNeeded();
   await reel.click();
   const player=page.locator('.rt-watch-buy dialog[open]').first();
   await player.waitFor({state:'visible',timeout:10000});
   findings.playerOpened=true;
   findings.playerAxe=await axeCheck();
   const close=player.locator('[data-rt-close]:visible').first();
   if(await close.count()) await close.click();
   else await page.keyboard.press('Escape');
   findings.playerClosed=await player.isHidden();
 }
}catch(e){findings.browserError=String(e)}
finally{await browser.close();await writeFile('qa-reports/browser.json',JSON.stringify(findings,null,2));console.log('RELEASE_BROWSER '+JSON.stringify(findings));}

