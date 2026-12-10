/** Real Chromium against local, labelled Liquid fixtures. Never touches live Shopify. */
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import fs from 'node:fs/promises';
import path from 'node:path';
import { chromium, webkit, devices } from 'playwright';
import { commonStyles, commonBundle, compactCss } from './build-style-bundle.mjs';
const root=path.resolve(import.meta.dirname,'..'), output=path.join(root,'preview','browser-report');
await fs.mkdir(output,{recursive:true});
const mime={'.html':'text/html; charset=utf-8','.js':'text/javascript; charset=utf-8','.css':'text/css; charset=utf-8','.svg':'image/svg+xml','.webp':'image/webp','.png':'image/png','.jpg':'image/jpeg','.jpeg':'image/jpeg','.woff2':'font/woff2'};
const utilityPageNames = ['password', 'gift-card'];
const extraLayoutPageNames = ['404', 'page', 'policy', 'blog', 'article', 'article-split', 'list-collections', 'collection-editorial'];
const readingAndSupportPages = ['404', 'page', 'policy', 'blog', 'article', 'article-split', 'about', 'contact', 'faq', 'store'];
const facetFixturePattern = /^\/preview\/(collection-facets|search-facets)\.html$/;
const motionFixturePattern = /^\/preview\/navigation-(source|destination)\.html$/;
const motionOptIn = (await fs.readFile(path.join(root, 'snippets', 'view-transition-opt-in.liquid'), 'utf8'))
 .match(/{% style %}([\s\S]*?){% endstyle %}/)[1];
function motionFixture(destination) {
 return `<!doctype html><html lang="en" data-page-transition-enabled="true"><head>
  <title>Navigation motion fixture</title><link rel="stylesheet" href="/assets/base.css">
  <style>${motionOptIn} .qa-navigation-content { min-height: ${destination ? 1400 : 2400}px; }
   main a { position: fixed; top: 1rem; }</style>
  <script src="/assets/view-transitions.js"></script>
  <script type="module" src="/assets/scroll-container.js"></script>
  <script>window.addEventListener('pagereveal', event => {
   window.qaNavigationFinished = event.viewTransition?.finished.catch(() => {});
   window.qaNavigationSnapshot = {
    types: Array.from(event.viewTransition?.types ?? []),
    scrollTop: (innerWidth >= 990 ? document.querySelector('.page-wrapper') : document.scrollingElement).scrollTop,
   };
  });</script></head><body><div class="page-wrapper"><header>Navigation fixture</header>
  <main id="MainContent" class="content-for-layout"><div class="qa-navigation-content">
  <a href="/preview/navigation-${destination ? 'source' : 'destination'}.html">Open next page</a>
  </div></main><span id="lv-scroll-content-ready" hidden></span></div></body></html>`;
}
const server=createServer(async(req,res)=>{
 try {
  const url=new URL(req.url,'http://localhost');
  if(req.method!=='GET'||!/^\/(assets|preview)\//.test(url.pathname)){res.writeHead(404);res.end();return}
  const motionFixtureMatch = url.pathname.match(motionFixturePattern);
  if (motionFixtureMatch) {
   res.setHeader('Content-Type', mime['.html']);
   res.setHeader('Cache-Control', 'no-store');
   const destination = motionFixtureMatch[1] === 'destination';
   const html = motionFixture(destination);
   if (destination) res.end(html);
   else {
    // Exercise Shopify-like streaming where the header can paint before the main content arrives.
    const content = html.indexOf('<div class="qa-navigation-content"');
    res.write(html.slice(0, content));
    setTimeout(() => res.end(html.slice(content)), 250);
   }
   return;
  }
  const tabSection=url.searchParams.get('section_id');
  let file=/^lv-tab-(card|available|editorial)-fragment$/.test(tabSection||'')?path.join(root,'preview','fixtures',tabSection+'.html'):path.resolve(root,'.'+decodeURIComponent(url.pathname));
  const facetFixture = url.pathname.match(facetFixturePattern);
  if (facetFixture && tabSection === 'qa-facet-results') {
   const selected = url.searchParams.getAll('filter.p.product_type');
   const mask = ['Cleansers', 'Serums', 'Moisturisers'].reduce((mask, label, bit) => selected.includes(label) ? mask | 1 << bit : mask, 0);
   file = path.join(root, 'preview', 'fixtures', facetFixture[1] + '-' + mask + '.html');
  }
  if(!file.startsWith(root+path.sep)){res.writeHead(403);res.end();return}
  if((await fs.stat(file)).isDirectory()){
   const id=url.searchParams.get('section_id');
   file=path.join(file,/^lv-product-(card|compare|quick)-fragment$/.test(id||'')?id+'.html':'index.html');
  }
  res.setHeader('Content-Type',mime[path.extname(file)]||'application/octet-stream');
  res.end(await fs.readFile(file));
 }catch{res.writeHead(404);res.end()}
});
await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
const origin='http://127.0.0.1:'+server.address().port;
let browser;
const report={scope:'Local Liquid fixtures and browser device emulation; not live Shopify, physical devices, checkout or performance certification',pages:[],interactions:[],deviceChecks:[],performance:[],scrolling:[],failures:[]};
try{
 browser=await chromium.launch({headless:true});
 const context=await browser.newContext({reducedMotion:'reduce'});
 await context.route('**/*',route=>route.request().url().startsWith(origin+'/')?route.continue():route.abort());
 await context.addInitScript(()=>{
  window.lvPerformance={longTasks:[],lcp:0,cls:0,shifts:[]};
  if(typeof PerformanceObserver!=='function')return;
  for(const type of ['longtask','largest-contentful-paint','layout-shift']){
   try{new PerformanceObserver(list=>{
    for(const entry of list.getEntries()){
     if(type==='longtask')window.lvPerformance.longTasks.push(entry.duration);
     if(type==='largest-contentful-paint')window.lvPerformance.lcp=entry.startTime;
     if(type==='layout-shift'&&!entry.hadRecentInput){
      window.lvPerformance.cls+=entry.value;
      window.lvPerformance.shifts.push({
       time: entry.startTime, value: entry.value,
       sources: entry.sources.map(({node}) => node?.id || node?.getAttribute?.('class') || node?.nodeName || ''),
      });
     }
    }
   }).observe({type,buffered:true})}catch{}
  }
 });
 const page=await context.newPage();
 const errors=[];page.on('pageerror',error=>errors.push(error.message));
 const axePath=path.join(root,'node_modules','axe-core','axe.min.js');
 async function open(name,width,height=900){
  await page.setViewportSize({width,height});errors.length=0;
  await page.goto(origin+'/preview/'+name+'.html',{waitUntil:'load'});
  if (!utilityPageNames.includes(name)) {
   await page.waitForFunction(()=>document.documentElement.classList.contains('lv-commerce-ready'));
  }
 }
 async function sampleScrolling(name,width){
  const sample = await page.evaluate(async () => {
   const waitForPaint = () => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
   await document.fonts.ready;
   await waitForPaint();
   const wrapper = document.querySelector('.page-wrapper');
   const scroller = wrapper && /auto|scroll/.test(getComputedStyle(wrapper).overflowY) && wrapper.scrollHeight > wrapper.clientHeight
    ? wrapper : document.scrollingElement;
   const extent = scroller.scrollHeight - scroller.clientHeight;
   const start = performance.now();
   let maxScrollAdjustment = 0;
   if (extent > 0) {
    for (const fraction of [.25, .55, .9]) {
     scroller.scrollTo({ top: extent * fraction, behavior: 'instant' });
     const before = scroller.scrollTop;
     await waitForPaint();
     const visible = [...document.querySelectorAll('main img[loading="lazy"]')].filter(image => {
      const rect = image.getBoundingClientRect();
      return !image.complete && rect.height && rect.bottom > 0 && rect.top < innerHeight;
     });
     await Promise.race([
      Promise.allSettled(visible.map(image => image.decode())),
      new Promise(resolve => setTimeout(resolve, 400)),
     ]);
     await waitForPaint();
     maxScrollAdjustment = Math.max(maxScrollAdjustment, Math.abs(scroller.scrollTop - before));
    }
    scroller.scrollTo({ top: 0, behavior: 'instant' });
    await waitForPaint();
   }
   const shifts = window.lvPerformance.shifts.filter(shift => shift.time >= start);
   return { extent, maxScrollAdjustment, scrollLayoutShift: shifts.reduce((sum, shift) => sum + shift.value, 0), shifts };
  });
  report.scrolling.push({name,width,...sample});
 }
 async function record(name,width){
  await open(name,width,width<750?844:900);
  if (readingAndSupportPages.includes(name)) {
   assert.equal(await page.locator('main h1:visible').count(),1,name+' renders a single page title');
   assert.equal(await page.locator('[data-lv-spotlight]:visible').count(),0,name+' has an unobstructed reading and support area');
  }
  if (name === 'search-overlay') {
   if (width >= 992) {
    await page.locator('#lv-header-search').focus();
    await page.locator('[data-search-inline] .lv-search-panel__popup').waitFor();
   } else {
    await page.getByRole('button',{name:'Open fixture search'}).click();
    await page.locator('#search-modal-dialog[open]').waitFor();
   }
  }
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
  if ([390,1440].includes(width)&&name!=='search-overlay') await sampleScrolling(name,width);
  await page.addScriptTag({path:axePath});
  const accessibility=await page.evaluate(async()=>{const result=await window.axe.run({runOnly:{type:'tag',values:['wcag2a','wcag2aa','wcag21a','wcag21aa','wcag22aa']}});return result.violations.map(v=>({id:v.id,impact:v.impact,nodes:v.nodes.map(n=>n.target)}))});
  await page.screenshot({path:path.join(output,name+'-'+width+'.png'),fullPage:true,animations:'disabled'});
  report.pages.push({name,width,...dimensions,missingNames,errors:[...errors],accessibility});
  if(dimensions.documentWidth>dimensions.viewport+2)report.failures.push(name+' '+width+': document overflow '+(dimensions.documentWidth-dimensions.viewport)+'px '+JSON.stringify({elements:dimensions.overflowElements,sources:dimensions.overflowSources}));
  if(missingNames)report.failures.push(name+' '+width+': '+missingNames+' unnamed visible controls');
  if(errors.length)report.failures.push(name+' '+width+': '+errors.join('; '));
  if(accessibility.length)report.failures.push(name+' '+width+': automated accessibility violations '+JSON.stringify(accessibility));
  if([390,1440].includes(width)&&['index','product-fixture','collection','cart','search'].includes(name)){
   const sample=await page.evaluate(()=>{
    const navigation=performance.getEntriesByType('navigation')[0];
    const assets=performance.getEntriesByType('resource').filter(entry=>entry.name.includes('/assets/'));
    const grouped={};
    for(const entry of assets){const type=new URL(entry.name).pathname.split('.').at(-1);const value=grouped[type]??={requests:0,transfer:0,decoded:0};value.requests++;value.transfer+=entry.transferSize;value.decoded+=entry.decodedBodySize}
    const observations=window.lvPerformance||{longTasks:[],lcp:0,cls:0};
    return {domNodes:document.querySelectorAll('*').length,assets:grouped,ttfb:navigation?.responseStart??null,fcp:performance.getEntriesByName('first-contentful-paint')[0]?.startTime??null,lcp:observations.lcp,cls:observations.cls,longTaskCount:observations.longTasks.length,longTaskMs:observations.longTasks.reduce((a,b)=>a+b,0)};
   });
   report.performance.push({name,width,mode:'local-fixture',...sample});
   if(sample.domNodes>8000)report.failures.push(name+' '+width+': fixture DOM budget exceeded');
  }
 }
 async function interaction(name,fn){try{await fn();report.interactions.push({name,passed:true})}catch(error){report.interactions.push({name,passed:false,message:error.message});report.failures.push(name+': '+error.message+(error.stack?.split('\n').find(line=>line.includes('browser-qa.mjs'))?.trim()||''))}}
 await interaction('Common stylesheet preserves the original CSSOM cascade', async()=>{
  await open('index',390);
  const rules = await page.evaluate(async ({commonStyles,commonBundle})=>{
   const parse = async name => {
    const response = await fetch('/assets/'+name);
    if(!response.ok) throw new Error(name+' could not be loaded');
    const sheet = new CSSStyleSheet();
    sheet.replaceSync(await response.text());
    return [...sheet.cssRules].map(rule=>rule.cssText);
   };
   return {original:(await Promise.all(commonStyles.map(parse))).flat(),bundle:await parse(commonBundle)};
  },{commonStyles,commonBundle});
  assert.equal(rules.bundle.length,rules.original.length,'CSS rule count');
  for(let i=0;i<rules.original.length;i++) assert.equal(compactCss(rules.bundle[i]),compactCss(rules.original[i]),'CSSOM rule '+i);
 });
 await interaction('Original and bundled CSS preserve mobile and desktop layout',async()=>{
  const bundleLink=/<link rel="stylesheet" href="\/assets\/lavishta-shared-\d+\.css">/g;
  const originalLinks=commonStyles.map(name=>'<link rel="stylesheet" href="/assets/'+name+'">').join('');
  const snapshot=()=>page.evaluate(async()=>{
   await document.fonts.ready;
   await new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)));
   const props=['display','position','fontFamily','fontSize','fontWeight','lineHeight','color','backgroundColor','borderRadius','padding','margin','opacity','visibility','transform'];
   return [...document.querySelectorAll('body, body *')].filter(el=>el.getClientRects().length&&!el.closest('[hidden]')).map(el=>{
    const rect=el.getBoundingClientRect(),style=getComputedStyle(el);
    return [el.tagName,el.id,typeof el.className==='string'?el.className:'',...['x','y','width','height'].map(k=>Math.round(rect[k]*100)/100),...props.map(key=>style[key])];
   });
  });
  for(const name of ['index','index','index']){
   const url=origin+'/preview/'+name+'.html';
   for(const width of [1440]){
    await open(name,width,width<750?844:900);
    // Keep the same hydrated markup for both styles so rail observers and animations cannot change the comparison state.
    const markup=(await page.content()).replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi,'');
    assert.match(markup,bundleLink,name+' fixture loads its bundle');
    const render=async html=>{
     await page.route(url,route=>route.fulfill({contentType:'text/html; charset=utf-8',body:html}),{times:1});
     await page.goto(url,{waitUntil:'load'});
     await page.waitForFunction(()=>[...document.querySelectorAll('link[rel="stylesheet"]')]
      .filter(link=>new URL(link.href).origin===location.origin)
      .every(link=>link.sheet));
     return snapshot();
    };
    const bundled=await render(markup);
    await page.screenshot({path:path.join(output,'parity-'+name+'-'+width+'-bundle.png'),animations:'disabled'});
    let inserted=false;
    const original=await render(markup.replace(bundleLink,()=>{if(inserted)return '';inserted=true;return originalLinks}));
    const differing=original.map((v,i)=>JSON.stringify(v)!==JSON.stringify(bundled[i])?{original:v,bundled:bundled[i]}:null).filter(Boolean);console.log('PARITY_DIAGNOSTIC '+JSON.stringify(differing.slice(0,20)));assert.deepEqual(original,bundled,name+' '+width+' computed visual parity');
    await page.screenshot({path:path.join(output,'parity-'+name+'-'+width+'-original.png'),animations:'disabled'});
   }
  }
 });

}finally{await browser?.close();await new Promise(resolve=>server.close(resolve));}
console.log('PARITY_REPORT '+JSON.stringify(report.failures));assert.equal(report.failures.length,0);
