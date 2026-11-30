/** Real Chromium against local, labelled Liquid fixtures. Never touches live Shopify. */
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import fs from 'node:fs/promises';
import path from 'node:path';
import { chromium, webkit, devices } from 'playwright';
const root=path.resolve(import.meta.dirname,'..'), output=path.join(root,'preview','browser-report');
await fs.mkdir(output,{recursive:true});
const mime={'.html':'text/html; charset=utf-8','.js':'text/javascript; charset=utf-8','.css':'text/css; charset=utf-8','.svg':'image/svg+xml','.webp':'image/webp','.png':'image/png','.jpg':'image/jpeg','.jpeg':'image/jpeg','.woff2':'font/woff2'};
const server=createServer(async(req,res)=>{
 try {
  const url=new URL(req.url,'http://localhost');
  if(req.method!=='GET'||!/^\/(assets|preview)\//.test(url.pathname)){res.writeHead(404);res.end();return}
  let file=path.resolve(root,'.'+decodeURIComponent(url.pathname));
  if(!file.startsWith(root+path.sep)){res.writeHead(403);res.end();return}
  if((await fs.stat(file)).isDirectory())file=path.join(file,'index.html');
  res.setHeader('Content-Type',mime[path.extname(file)]||'application/octet-stream');
  res.end(await fs.readFile(file));
 }catch{res.writeHead(404);res.end()}
});
await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
const origin='http://127.0.0.1:'+server.address().port;
let browser;
const report={scope:'Local Liquid fixtures and browser device emulation; not live Shopify, physical devices, checkout or performance certification',pages:[],interactions:[],deviceChecks:[],failures:[]};
try{
 browser=await chromium.launch({headless:true});
 const context=await browser.newContext({reducedMotion:'reduce'});
 await context.route('**/*',route=>route.request().url().startsWith(origin+'/')?route.continue():route.abort());
 const page=await context.newPage();
 const errors=[];page.on('pageerror',error=>errors.push(error.message));
 const axePath=path.join(root,'node_modules','axe-core','axe.min.js');
 async function open(name,width,height=900){
  await page.setViewportSize({width,height});errors.length=0;
  await page.goto(origin+'/preview/'+name+'.html',{waitUntil:'load'});
  await page.waitForFunction(()=>document.documentElement.classList.contains('lv-commerce-ready'));
 }
 async function record(name,width){
  await open(name,width,width<750?844:900);
  const dimensions=await page.evaluate(()=>({viewport:window.innerWidth,documentWidth:document.documentElement.scrollWidth,overflowElements:document.documentElement.scrollWidth>window.innerWidth+2?[...document.querySelectorAll('body, body *')].filter(el=>{const r=el.getBoundingClientRect();if(!r.width||r.right<=window.innerWidth+2||el.closest('[hidden]'))return false; for(let p=el.parentElement;p&&p!==document.body;p=p.parentElement){if(/auto|scroll|hidden|clip/.test(getComputedStyle(p).overflowX)&&p.getBoundingClientRect().right<=window.innerWidth+2)return false;}return true}).slice(0,15).map(el=>({tag:el.tagName,classes:typeof el.className==='string'?el.className:'',parent:typeof el.parentElement?.className==='string'?el.parentElement.className:'',right:Math.round(el.getBoundingClientRect().right)})):[]}));
  if (dimensions.documentWidth>dimensions.viewport+2) {
   dimensions.overflowSources=await page.evaluate(()=>{
    const root=document.documentElement, baseline=root.scrollWidth, findings=[];
    const label=el=>({tag:el.tagName,id:el.id,classes:typeof el.className==='string'?el.className:''});
    function isolate(parent,depth=0){
     if(depth>7)return;
     for(const el of parent.children){
      if(!el.getClientRects().length)continue;
      const old=el.style.getPropertyValue('display'),priority=el.style.getPropertyPriority('display');
      el.style.setProperty('display','none','important'); const after=root.scrollWidth;
      if(old)el.style.setProperty('display',old,priority);else el.style.removeProperty('display');
      if(after<baseline){findings.push({...label(el),widthWithout:after});isolate(el,depth+1);}
     }
    }
    isolate(document.body);
    return findings;
   });
  }
  const missingNames=await page.evaluate(()=>[...document.querySelectorAll('main button')].filter(el=>el.getClientRects().length&&!el.disabled&&!el.closest('[hidden]')&&!el.textContent.trim()&&!el.getAttribute('aria-label')&&!el.getAttribute('aria-labelledby')&&!el.title).length);
  await page.addScriptTag({path:axePath});
  const accessibility=await page.evaluate(async()=>{const result=await window.axe.run({runOnly:{type:'tag',values:['wcag2a','wcag2aa','wcag21a','wcag21aa','wcag22aa']}});return result.violations.map(v=>({id:v.id,impact:v.impact,nodes:v.nodes.map(n=>n.target)}))});
  await page.screenshot({path:path.join(output,name+'-'+width+'.png'),fullPage:true,animations:'disabled'});
  report.pages.push({name,width,...dimensions,missingNames,errors:[...errors],accessibility});
  if(dimensions.documentWidth>dimensions.viewport+2)report.failures.push(name+' '+width+': document overflow '+(dimensions.documentWidth-dimensions.viewport)+'px '+JSON.stringify({elements:dimensions.overflowElements,sources:dimensions.overflowSources}));
  if(missingNames)report.failures.push(name+' '+width+': '+missingNames+' unnamed visible controls');
  if(errors.length)report.failures.push(name+' '+width+': '+errors.join('; '));
 }
 for(const width of [360,390,768,1440,1920])await record('index',width);
 for(const name of ['empty','product-fixture','brands','faq','ingredients','store','about','offers','cart','collection','search','beauty-finder','beauty-sets','budget','campaign','compare','gifts','ingredient-detail','minis','rankings','routine','shade-finder','wishlist','contact','account-hub','cart-empty','collection-brand','collection-ingredient','search-overlay'])for(const width of [390,1440])await record(name,width);
 for(const name of ['index','product-fixture','cart'])for(const width of [320,360,430,480])await record(name,width);
 async function interaction(name,fn){try{await fn();report.interactions.push({name,passed:true})}catch(error){report.interactions.push({name,passed:false,message:error.message});report.failures.push(name+': '+error.message)}}
 await interaction('V6 home split campaign, photographic discovery and compact product actions',async()=>{
  await open('index',390,844);
  const hero=page.locator('lv-hero').first();
  assert.equal(await hero.locator('[data-lv-hero-slide]').count(),3);
  assert.equal(await hero.locator('[data-lv-hero-controls]').count(),1);
  assert.ok(await page.locator('.lv-v6-campaign-grid').count());
  assert.ok(await page.locator('main lv-product-tabs').count());
  assert.equal(await page.locator('main .lv-card__preview').count(),0);
  assert.ok(await page.locator('main .lv-v6-price-row').count()>0);
  assert.ok(await page.locator('main .lv-category__image img').count()>0);
  assert.equal(await page.locator('.lv-mobile-bar').count(),0);
  assert.ok(await page.locator('.lv-v6-mobile-search').isVisible());
  assert.equal(await page.locator('.lv-v6-side-campaign').isVisible(),false);
  assert.equal(await page.locator('header-actions [data-lv-open="compare"]').count(),0);
  const action=page.locator('.lv-v6-price-row .lv-card__add').first();
  const hit=await action.boundingBox();assert.ok(hit.width>=44&&hit.height>=44);
  await open('index',1440,900);
  assert.ok(await page.locator('.lv-v6-side-campaign').isVisible());
  const grid=await page.locator('.lv-v6-campaign-grid').evaluate(el=>({primary:el.firstElementChild.getBoundingClientRect().width,secondary:el.lastElementChild.getBoundingClientRect().width}));
  assert.ok(grid.primary>grid.secondary*1.8);
  await page.locator('.lv-product-rail').first().scrollIntoViewIfNeeded();
  const rail=page.locator('.lv-product-rail').first();
  await rail.focus();
  await page.keyboard.press('End');
  await page.waitForFunction(()=>{const rail=document.querySelector('.lv-product-rail');return Math.abs(rail.scrollLeft)>1});
  assert.ok(await page.locator('.lv-v6-rail-meter:visible').count()>0);
  await open('product-fixture',390);
  const facts=page.locator('.lv-page-pdp .lv-beauty-summary__facts');
  assert.equal(await facts.count(),0);
  assert.ok(await page.locator('.lv-beauty-details .lv-detail').count()>0);
 });
 await interaction('dedicated collection navigation and native product detail layout',async()=>{
  await open('collection',390);
  assert.ok(await page.locator('.lv-page-catalog-head').isVisible());
  assert.equal((await page.locator('.lv-page-catalog-shortcuts a[aria-current="true"]').textContent()).trim(),'Cleansers');
  assert.match(await page.locator('.lv-page-catalog-shortcuts a').nth(1).getAttribute('href'),/filter\.p\.product_type=Serums/);
  await open('product-fixture',1440);
  assert.ok(await page.locator('.lv-page-pdp-grid').isVisible());
  const gallery=await page.locator('.lv-page-pdp-gallery').boundingBox();
  const details=await page.locator('.lv-page-pdp-grid .product-details').boundingBox();
  assert.ok(gallery&&details&&gallery.x<details.x);
  const link=page.locator('[data-lv-disclosure-jump][href^="#LvUse-"]');
  await link.click();
  assert.equal(await page.locator('details[id^="LvUse-"]').evaluate(el=>el.open),true);
 });
 await interaction('populated bag, empty bag and support contact layouts',async()=>{
  await open('cart',390);
  const items=await page.locator('.lv-page-bag-items').boundingBox();
  const summary=await page.locator('.lv-page-bag-summary').boundingBox();
  assert.ok(items&&summary&&summary.y>=items.y+items.height-2);
  await open('cart',1440);
  const wideItems=await page.locator('.lv-page-bag-items').boundingBox();
  const wideSummary=await page.locator('.lv-page-bag-summary').boundingBox();
  assert.ok(wideItems&&wideSummary&&wideSummary.x>wideItems.x);
  await open('cart-empty',390);
  assert.equal(await page.locator('.lv-page-bag-summary').count(),0);
  await open('contact',390);
  assert.ok(await page.locator('.lv-page-contact-fields input[type=email]').isVisible());
  assert.equal(await page.locator('.lv-page-contact-fields textarea').getAttribute('name'),'contact[body]');
  await open('search-overlay',390);
  assert.ok(await page.locator('.lv-page-search-result').count()>0);
 });
 await interaction('hero next/previous and reduced motion',async()=>{
  await open('carousel',390,844);
  const hero=page.locator('lv-hero').first();
  assert.ok(await hero.locator('[data-lv-hero-slide]').count()>=4);
  await hero.locator('[data-lv-hero-next]').click();
  await page.waitForFunction(()=>document.querySelector('[data-lv-hero-go="1"]')?.getAttribute('aria-pressed')==='true');
  await hero.locator('[data-lv-hero-previous]').click();
  await page.waitForFunction(()=>document.querySelector('[data-lv-hero-go="0"]')?.getAttribute('aria-pressed')==='true');
 });
 await interaction('side menu navigation, brand filter, keyboard and focus restoration',async()=>{
  await open('index',390,844);
  const trigger=page.locator('#header-component .lv-mobile-menu-trigger [data-lv-dialog="lv-menu-dialog"]');
  await trigger.click();
  const menu=page.locator('#lv-menu-dialog');
  await menu.waitFor();
  assert.equal(await menu.evaluate(el=>el.open),true);
  assert.equal(await trigger.getAttribute('aria-expanded'),'true');
  assert.equal(await menu.locator('[data-lv-sm-close]').evaluate(el=>el===document.activeElement),true);
  const skincare=menu.locator('#lv-sm-shop [data-lv-sm-push]').first();
  await skincare.click();
  assert.equal(await menu.locator('#lv-sm-fallback-1').isVisible(),true);
  assert.equal(await menu.locator('#lv-sm-shop').isVisible(),false);
  assert.equal(await menu.locator('#lv-sm-fallback-1 h2').evaluate(el=>el===document.activeElement),true);
  await page.keyboard.press('Escape');
  assert.equal(await menu.evaluate(el=>el.open),true);
  assert.equal(await skincare.evaluate(el=>el===document.activeElement),true);
  await menu.locator('#lv-sm-tab-brands').click();
  await menu.locator('[data-lv-sm-brand-search]').fill('QA Atelier');
  assert.equal(await menu.locator('[data-lv-sm-brand]:visible').count(),1);
  await menu.locator('[data-lv-sm-brand-search]').fill('no-such-brand-xyz');
  assert.equal(await menu.locator('[data-lv-sm-no-brands]').isVisible(),true);
  await menu.locator('[data-lv-sm-brand-search]').fill('');
  await menu.locator('[data-lv-sm-letter="E"]').click();
  assert.equal(await menu.locator('[data-lv-sm-brand]:visible').count(),1);
  await menu.locator('#lv-sm-tab-brands').focus();
  await page.keyboard.press('ArrowRight');
  assert.equal(await menu.locator('#lv-sm-tab-concerns').getAttribute('aria-selected'),'true');
  await page.keyboard.press('Escape');
  await page.waitForFunction(()=>!document.querySelector('#lv-menu-dialog')?.open);
  assert.equal(await trigger.evaluate(el=>el===document.activeElement),true);
  assert.equal(await trigger.getAttribute('aria-expanded'),'false');
  await open('index',1440,900);
  const desktop=page.locator('.lv-side-desktop-trigger');
  await desktop.click();
  assert.equal(await menu.evaluate(el=>el.open),true);
  const width=await menu.evaluate(el=>el.getBoundingClientRect().width);
  assert.ok(width<=480&&width>=400);
  await menu.locator('[data-lv-sm-close]').click();
  await page.waitForFunction(()=>!document.querySelector('#lv-menu-dialog')?.open);
 });
 await interaction('optional mobile cart badge and context-aware overlay visibility',async()=>{
  await open('mobile-bar',390,844);
  const bar=page.locator('.lv-mobile-bar');
  const badge=bar.locator('[data-lv-cart-count]');
  await page.evaluate(()=>{const e=new Event('shopify:cart:lines-update');e.promise=Promise.resolve({cart:{totalQuantity:3}});document.dispatchEvent(e);});
  await page.waitForFunction(()=>document.querySelector('[data-lv-cart-count]')?.textContent==='3');
  assert.equal(await badge.isVisible(),true);
  await bar.locator('[data-lv-dialog="lv-menu-dialog"]').click();
  assert.equal(await bar.isVisible(),false);
  await page.locator('[data-lv-sm-close]').click();
  await page.waitForFunction(()=>!document.querySelector('#lv-menu-dialog')?.open);
  assert.equal(await bar.isVisible(),true);
  await page.evaluate(()=>{const e=new Event('shopify:cart:lines-update');e.promise=Promise.resolve({cart:{totalQuantity:0}});document.dispatchEvent(e);});
  await page.waitForFunction(()=>document.querySelector('[data-lv-cart-count]')?.hidden);
  // Fixture only: test the native purchase-bar state contract without making a purchase.
  await page.evaluate(()=>{const dock=document.createElement('sticky-add-to-cart');dock.dataset.variantAvailable='true';dock.innerHTML='<div class="sticky-add-to-cart__bar" data-stuck="true"></div>';document.body.append(dock);});
  assert.equal(await bar.isVisible(),false);
  await page.evaluate(()=>{document.querySelector('sticky-add-to-cart .sticky-add-to-cart__bar').dataset.stuck='false';});
  assert.equal(await bar.isVisible(),true);
  await page.evaluate(()=>document.querySelector('sticky-add-to-cart')?.remove());
 });
 await interaction('catalog anchor preserves actual product page, filter and sort',async()=>{
  await open('index',390,844);
  const result=await page.evaluate(async()=>{
    const m=await import('/assets/lavishta-shopping-model.js');
    const current=location.origin+'/collections/all?filter.p.vendor=QA&sort_by=price-ascending&page=2';
    const next=m.catalogReturn(current,'9001',4,130);
    return {url:next.url,valid:m.canRestoreAnchor(next.anchor,current),invalid:m.canRestoreAnchor(next.anchor,current.replace('vendor=QA','vendor=Other'))};
  });
  assert.match(result.url,/page=4/);assert.match(result.url,/sort_by=price-ascending/);
  assert.equal(result.valid,true);assert.equal(result.invalid,false);
 });
 await interaction('actual catalog history entry restores product page and viewport on browser Back',async()=>{
  await context.route('**/products/qa-history-product',route=>route.fulfill({contentType:'text/html',body:'<!doctype html><title>QA product</title><h1>QA product</h1>'}));
  await page.setViewportSize({width:390,height:844});
  await page.goto(origin+'/preview/catalog-return.html?filter.p.vendor=QA&sort_by=price-ascending',{waitUntil:'load'});
  const card=page.locator('[data-product-id="9001"]');
  await card.evaluate(el=>window.scrollTo(0,el.getBoundingClientRect().top+window.scrollY-160));
  await card.locator('a').click();
  await page.waitForURL('**/products/qa-history-product');
  await page.goBack({waitUntil:'load'});
  assert.equal(new URL(page.url()).searchParams.get('page'),'4');
  assert.equal(new URL(page.url()).searchParams.get('filter.p.vendor'),'QA');
  assert.equal(new URL(page.url()).searchParams.get('sort_by'),'price-ascending');
  await page.waitForFunction(()=>Math.abs(document.querySelector('[data-product-id="9001"]').getBoundingClientRect().top-history.state.lvCatalogAnchor.offset)<8);
  await context.unroute('**/products/qa-history-product');
 });
 await interaction('confirmed plain cart removal can be undone once through the native action',async()=>{
  await open('cart',390,844);
  await page.evaluate(()=>{
    const host=document.createElement('cart-items-component');host.dataset.sectionId='qa-cart-undo';document.querySelector('main').append(host);
    window.__qaUndoCalls=[];
    window.Shopify.actions={updateCart:async args=>{window.__qaUndoCalls.push(args);return {userErrors:[]}},openCart:async()=>{}};
    document.dispatchEvent(new CustomEvent('lv:cart-removed',{detail:{id:'900100',quantity:2,sectionId:'qa-cart-undo'}}));
  });
  const button=page.locator('.lv-cart-undo button').first();
  await button.click();
  await page.waitForFunction(()=>window.__qaUndoCalls.length===1);
  const calls=await page.evaluate(()=>window.__qaUndoCalls);
  assert.equal(calls[0].lines[0].merchandiseId,'900100');assert.equal(calls[0].lines[0].quantity,2);
  await page.waitForFunction(()=>!document.querySelector('.lv-cart-undo'));
 });
 await interaction('mobile quick view is reachable and closes back to the shopping rail',async()=>{
  await open('index',390,844);
  await page.locator('.lv-card__add[data-lv-quick-view]:visible').first().click({timeout:10000});
  const dialog=page.locator('#lv-quick-view-dialog');
  await dialog.locator('.lv-quick-view-content').waitFor();
  assert.equal(await dialog.evaluate(el=>el.open),true);
  assert.ok(await dialog.evaluate(el=>el.getBoundingClientRect().width>=window.innerWidth-2));
  await dialog.locator('[data-lv-close]').click();
  await page.waitForFunction(()=>!document.querySelector('#lv-quick-view-dialog')?.open);
 });
 await interaction('mobile footer expand and desktop open',async()=>{
  await open('index',390,844);
  const footer=page.locator('details.lv-footer-group').first();
  await page.waitForFunction(()=>!document.querySelector('details.lv-footer-group')?.open);
  await footer.locator('summary').click();assert.equal(await footer.getAttribute('open'),'');
  await page.setViewportSize({width:1440,height:900});
  await page.waitForFunction(()=>[...document.querySelectorAll('details.lv-footer-group')].every(el=>el.open));
 });
 await interaction('real local quick-view fragment and close',async()=>{
  await open('index',1440);
  assert.ok(await page.locator('.lv-card').count()>0,'Populated home fixture must render product cards');
  assert.ok(await page.locator('.lv-card [data-lv-quick-view]').count()>0,'Populated cards must expose quick view');
  await page.locator('.lv-card__add[data-lv-quick-view]:visible').first().click({timeout:10000});
  const dialog=page.locator('#lv-quick-view-dialog');
  await dialog.locator('.lv-quick-view-content').waitFor();
  assert.equal(await dialog.evaluate(el=>el.open),true);
  await dialog.locator('[data-lv-close]').click();
  await page.waitForFunction(()=>!document.querySelector('#lv-quick-view-dialog')?.open);
 });
 await interaction('FAQ search and clear',async()=>{
  await open('faq',390,844);
  const input=page.locator('[data-lv-faq-input]');
  await input.fill('no-such-faq-xyz');
  await page.locator('[data-lv-faq-empty]').waitFor();
  assert.equal(await page.locator('[data-lv-faq-question]:visible').count(),0);
  await page.locator('[data-lv-faq-clear]').click();
  assert.ok(await page.locator('[data-lv-faq-question]:visible').count()>0);
 });
 await interaction('comparison mode discloses card actions without losing wishlist',async()=>{
  await open('index',1440); const card = page.locator('.lv-card:visible').first();
  assert.equal(await card.locator('.lv-card-compare').isVisible(),false);
  assert.equal(await card.locator('[data-lv-save]').isVisible(),true);
  await page.evaluate(()=>{const b=document.createElement('button');b.dataset.lvCompareMode='';b.textContent='Compare';b.setAttribute('aria-pressed','false');document.querySelector('main').prepend(b)});
  const mode=page.locator('[data-lv-compare-mode]').first(); await mode.click();
  assert.equal(await mode.getAttribute('aria-pressed'),'true'); assert.equal(await card.locator('.lv-card-compare').isVisible(),true);
  await mode.click(); assert.equal(await card.locator('.lv-card-compare').isVisible(),false);
 });
 await interaction('guided routine supports back, next and full overview',async()=>{
  await open('routine-flow',390); const flow=page.locator('lv-routine-flow');
  await flow.locator('[data-lv-steps-nav]').waitFor();
  assert.equal(await flow.locator('[data-lv-step]:visible').count(),1);
  await flow.locator('[data-lv-step-next]').click();assert.equal(await flow.locator('[data-lv-step]').nth(1).isVisible(),true);
  await flow.locator('[data-lv-step-back]').click();assert.equal(await flow.locator('[data-lv-step]').first().isVisible(),true);
  await flow.locator('[data-lv-step-all]').click();assert.equal(await flow.locator('[data-lv-step]:visible').count(),2);
 });
 await interaction('brand directory uses actual fixture vendor names',async()=>{
  await open('brands',1440);
  await page.locator('[data-lv-brand-search]').fill('QA Atelier');
  assert.equal(await page.locator('[data-lv-brand-name]:visible').count(),1);
  await page.locator('[data-lv-brand-search]').fill('no-such-brand-xyz');
  await page.locator('[data-lv-brand-reset]').click();
  assert.ok(await page.locator('[data-lv-brand-name]:visible').count()>1);
 });
 await interaction('session search history and differences-only comparison',async()=>{
  await open('interactions',1440);
  await page.evaluate(()=>{
   localStorage.setItem('lavishta:v1:compare','["qa-beauty-0","qa-beauty-1"]');
   sessionStorage.setItem('lavishta:session:search-history:v1','["serum"]');
  });
  await open('interactions',1440);
  await page.locator('lv-search-history a').filter({hasText:'serum'}).waitFor();
  await page.locator('[data-lv-clear-history]').click();
  assert.equal(await page.evaluate(()=>sessionStorage.getItem('lavishta:session:search-history:v1')),null);
  const toggle=page.locator('.lv-comparison-toggle');
  await toggle.waitFor();
  const before=await page.locator('.lv-comparison-table tbody tr:visible').count();
  await toggle.click();
  const after=await page.locator('.lv-comparison-table tbody tr:visible').count();
  assert.ok(after>0&&after<before);
  await toggle.click();assert.equal(await page.locator('.lv-comparison-table tbody tr:visible').count(),before);
 });
 await context.close();
 // Touch-enabled Chromium and WebKit emulation. These are browser-engine
 // regressions, not real Android/iPhone or social-app webview certification.
 for(const [name,engine,device] of [['Android Chrome',chromium,'Pixel 7'],['iOS Safari engine',webkit,'iPhone 13']]){
  await interaction(name+' — touch menu, quick view, mobile layout',async()=>{
   const mobileBrowser=await engine.launch({headless:true});
   try{
    const mobileContext=await mobileBrowser.newContext({...devices[device],reducedMotion:'reduce'});
    await mobileContext.route('**/*',route=>route.request().url().startsWith(origin+'/')?route.continue():route.abort());
    const mobile=await mobileContext.newPage();
    const pageErrors=[];mobile.on('pageerror',e=>pageErrors.push(e.message));
    await mobile.goto(origin+'/preview/index.html',{waitUntil:'load'});
    await mobile.waitForFunction(()=>document.documentElement.classList.contains('lv-commerce-ready'));
    // Linux WebKit does not always expose iOS pointer capability flags. Verify
    // actual touch delivery and UI behavior rather than assuming those flags.
    const capabilities=await mobile.evaluate(()=>({coarsePointer:matchMedia('(pointer:coarse)').matches,maxTouchPoints:navigator.maxTouchPoints??null}));
    if(engine===chromium) assert.ok(capabilities.coarsePointer && capabilities.maxTouchPoints>0);
    await mobile.evaluate(()=>{ window.lvQATouchStarts=0;document.addEventListener('touchstart',()=>window.lvQATouchStarts++,{passive:true,capture:true}); });
    assert.ok(await mobile.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+2));
    const menu=mobile.locator('#lv-menu-dialog');
    await mobile.locator('#header-component .lv-mobile-menu-trigger [data-lv-dialog="lv-menu-dialog"]').tap();
    await menu.waitFor();
    assert.ok(await menu.evaluate(el=>el.open));
    assert.ok(await mobile.evaluate(()=>window.lvQATouchStarts>0),'Menu tap must deliver a touch event');
    await menu.locator('#lv-sm-shop [data-lv-sm-push]').first().tap();
    await menu.locator('[data-lv-sm-back]').tap();
    await menu.locator('[data-lv-sm-close]').tap();
    await mobile.waitForFunction(()=>!document.querySelector('#lv-menu-dialog')?.open);
    await mobile.locator('.lv-card__add[data-lv-quick-view]:visible').first().tap({timeout:10000});
    const dialog=mobile.locator('#lv-quick-view-dialog');
    await dialog.locator('.lv-quick-view-content').waitFor();
    await mobile.screenshot({path:path.join(output,device.replaceAll(' ','-')+'-quick-view.png'),animations:'disabled'});
    await dialog.locator('[data-lv-close]').tap();
    await mobile.waitForFunction(()=>!document.querySelector('#lv-quick-view-dialog')?.open);
    assert.deepEqual(pageErrors,[]);
    report.deviceChecks.push({name,device,passed:true,capabilities,touchStarts:await mobile.evaluate(()=>window.lvQATouchStarts),viewport:await mobile.evaluate(()=>({width:innerWidth,height:innerHeight}))});
    await mobileContext.close();
   }finally{await mobileBrowser.close();}
  });
 }
}catch(error){report.failures.push(error.stack||error.message)}
finally{await browser?.close();await new Promise(resolve=>server.close(resolve));await fs.writeFile(path.join(output,'report.json'),JSON.stringify(report,null,2)+'\n')}
console.log(JSON.stringify({pages:report.pages.length,interactions:report.interactions,deviceChecks:report.deviceChecks,accessibilityFindings:report.pages.reduce((n,p)=>n+p.accessibility.length,0),accessibilityRules:[...new Set(report.pages.flatMap(p=>p.accessibility.map(v=>v.id)))],accessibilityExamples:[...new Map(report.pages.flatMap(p=>p.accessibility.map(v=>[v.id+JSON.stringify(v.nodes),{page:p.name,id:v.id,nodes:v.nodes}]))).values()].slice(0,12),failures:report.failures},null,2));
assert.equal(report.failures.length,0,'Browser fixture regressions; see preview/browser-report/report.json');
