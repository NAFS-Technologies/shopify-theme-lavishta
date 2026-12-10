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
 findings.initial=await page.evaluate(()=>{
 const image=document.querySelector('main .lv-campaign-tile:first-child .lv-campaign-tile__photo--partner img, main media-gallery [fetchpriority="high"]');
 return {preloads:[...document.querySelectorAll('link[rel="preload"][as="image"]')].map(l=>({media:l.media,sizes:l.getAttribute('imagesizes'),hasSrcset:!!l.getAttribute('imagesrcset')})),image:image&&{src:image.currentSrc,loading:image.loading,priority:image.fetchPriority,sizes:image.sizes},catalogCss:!!document.querySelector('link[href*="lavishta-native-facets.css"]')};
 });
 findings.accountComponents=await page.locator('shopify-account').count();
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
 if (await page.locator('.lv-v6-brand-grid').count()) {
  await page.locator('.lv-v6-brand-grid').scrollIntoViewIfNeeded();
  await page.locator('.lv-v6-brand-grid img').evaluateAll(imgs=>Promise.allSettled(imgs.map(i=>i.decode())));
 }
 if (url.includes('/products/')) {
  await page.getByRole('heading',{name:'Similar products',exact:true}).waitFor({state:'visible',timeout:30000});
  await page.getByRole('heading',{name:'Similar products',exact:true}).scrollIntoViewIfNeeded();
  await page.locator('.lv-pdp-pilot__summary summary').click();
  findings.disclosureOpen=await page.locator('.lv-pdp-pilot__summary details').evaluate(e=>e.open);
  await page.locator('.lv-pdp-pilot__summary summary').click();
 }
 findings.geometry=await page.evaluate(()=>{
  const track=document.querySelector('.rt-watch-buy .rt-track');
  const tiles=[...document.querySelectorAll('.rt-watch-buy .rt-buy-tile')];
  const rect=e=>{const r=e?.getBoundingClientRect();return r&&{x:r.x,w:r.width,h:r.height}};
  const grid=document.querySelector('.lv-v6-brand-grid');
  return {viewport:innerWidth,pageWidth:document.documentElement.scrollWidth,track:rect(track),tiles:tiles.map(rect),brandColumns:grid&&getComputedStyle(grid).gridTemplateColumns,brands:[...document.querySelectorAll('.lv-v6-brand-grid .lv-brand')].map(a=>({name:a.innerText||a.querySelector('img')?.alt,loaded:Boolean(a.querySelector('img')?.naturalWidth),background:getComputedStyle(a).backgroundColor,rect:rect(a)}))};
 });
 await page.addScriptTag({path:require.resolve('axe-core/axe.min.js')});
 const axe=await page.evaluate(()=>window.axe.run({runOnly:{type:'tag',values:['wcag2a','wcag2aa','wcag21a','wcag21aa','wcag22aa']}}));
 findings.rails=await page.evaluate(()=>{const h=[...document.querySelectorAll('h2')].find(e=>e.textContent.trim()==='Similar products');const t=h?.closest('product-recommendations')?.querySelector('slideshow-slides');const rails=[...document.querySelectorAll('main .lv-product-rail, main .rt-watch-buy .rt-track'),...(t?[t]:[])];return rails.filter(e=>e.clientWidth&&e.children.length).map(e=>{let r=e.getBoundingClientRect(),c=getComputedStyle(e),f=e.firstElementChild.getBoundingClientRect();return {class:e.className,w:r.width,x:r.x,card:f.width,gap:c.columnGap}})});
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
   }else{
     await page.getByRole('button',{name:'Open menu',exact:true}).filter({visible:true}).click();
     await page.getByRole('button',{name:'Skincare',exact:true}).filter({visible:true}).click();
     findings.drawerImages=await page.locator('dialog[open] .lv-sm-panel:not([hidden]) .lv-sm-row img').count();
   }
 }
}catch(e){findings.browserError=String(e)}
finally{await browser.close();await writeFile('qa-reports/browser.json',JSON.stringify(findings,null,2));console.log('RELEASE_BROWSER '+JSON.stringify(findings));}

const chrome=spawn(process.env.CHROME_PATH,['--headless','--no-sandbox','--disable-dev-shm-usage','--remote-debugging-port=9222','--user-data-dir=/tmp/lavishta-lighthouse-'+device,'about:blank'],{stdio:'ignore'});
try{
 for(let i=0;i<40;i++){try{if((await fetch('http://127.0.0.1:9222/json/version')).ok)break}catch{}await new Promise(r=>setTimeout(r,250))}
 const flags={port:9222,output:'json',logLevel:'error',onlyCategories:['performance','accessibility'],formFactor:device};
 const config=mobile?{extends:'lighthouse:default',settings:{blockedUrlPatterns:['*://connect.facebook.net/*','*://www.googletagmanager.com/*','*://*.clarity.ms/*','*://cdnwidget.judge.me/*','*://shop.lavishta.com/cdn/wpm/*']}}:{extends:'lighthouse:default',settings:{formFactor:'desktop',screenEmulation:{mobile:false,width:1350,height:940,deviceScaleFactor:1,disabled:false},throttlingMethod:'simulate',throttling:{rttMs:40,throughputKbps:10240,cpuSlowdownMultiplier:1}}};
 const result=await lighthouse(url,flags,config);
 const lhr=result.lhr;
 const summary={diagnosticOnly:true,excludedVendorScripts:true,target,device,finalUrl:lhr.finalDisplayedUrl,performance:Math.round(lhr.categories.performance.score*100),accessibility:Math.round(lhr.categories.accessibility.score*100),lcp:lhr.audits['largest-contentful-paint'].displayValue,cls:lhr.audits['cumulative-layout-shift'].displayValue,tbt:lhr.audits['total-blocking-time'].displayValue,issues:Object.values(lhr.audits).filter(a=>a.score!==null&&a.score<.9&&a.scoreDisplayMode!=='informative').map(a=>({id:a.id,score:a.score,displayValue:a.displayValue})),runtimeError:lhr.runtimeError};
 await writeFile('qa-reports/lighthouse.json',JSON.stringify(lhr,null,2));console.log('RELEASE_LIGHTHOUSE '+JSON.stringify(summary));
 console.log('RELEASE_NETWORK '+JSON.stringify({device,url,resources:lhr.audits['network-requests']?.details?.items?.filter(item=>/compiled_assets\/styles\.css|lavishta-native-facets\.css|lavishta-desktop-scroll\.js|lavishta-refinement\.js|BOJ-probiotic-spf-mini-front|SimpleBoosterSerum3_Hyaluronic/i.test(item.url)).map(item=>({url:item.url,transferSize:item.transferSize,resourceSize:item.resourceSize,startTime:item.startTime,endTime:item.endTime}))}));
 console.log('RELEASE_DIAGNOSTICS '+JSON.stringify({url,device,thirdParty:lhr.audits['third-party-summary']?.details?.items,shifts:lhr.audits['layout-shifts']?.details?.items,lcp:lhr.audits['largest-contentful-paint-element']?.details?.items,renderBlocking:lhr.audits['render-blocking-resources']?.details?.items,bootup:lhr.audits['bootup-time']?.details?.items?.slice(0,12)}));
}catch(e){console.error('RELEASE_LIGHTHOUSE_ERROR '+String(e));process.exitCode=1}
finally{chrome.kill('SIGTERM')}
