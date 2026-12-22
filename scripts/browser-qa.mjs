/** Real Chromium against local, labelled Liquid fixtures. Never touches live Shopify. */
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import fs from 'node:fs/promises';
import path from 'node:path';
import { chromium, webkit, devices } from 'playwright';
import { commonStyles, commonBundle, compactCss, styleGroups } from './build-style-bundle.mjs';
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
 // Wait for the slide-in and viewport resize before measuring the final rectangle.
 async function settledBox(dialog){
  await dialog.waitFor();
  await dialog.evaluate(async el=>{
   const paint=()=>new Promise(resolve=>requestAnimationFrame(resolve));
   await paint();
   await Promise.allSettled(el.getAnimations().filter(a=>Number.isFinite(a.effect?.getComputedTiming().endTime)).map(a=>a.finished));
   await paint();
  });
  return dialog.boundingBox();
 }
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
 for(const width of [360,390,768,1440,1920])await record('index',width);
 for(const name of ['empty','product-fixture','brands','faq','ingredients','store','about','offers','cart','collection','search','beauty-finder','beauty-sets','budget','campaign','compare','gifts','ingredient-detail','minis','rankings','routine','shade-finder','wishlist','contact','account-hub','cart-empty','collection-brand','collection-ingredient','search-overlay'])for(const width of [390,1440])await record(name,width);
 for (const name of [...extraLayoutPageNames, ...utilityPageNames, 'collection-facets', 'search-facets']) {
  for (const width of [390,1440]) {
   await record(name,width);
   assert.equal(await page.locator('h1:visible').count(),1,name+' renders its page title');
  }
 }
 for(const name of ['index','product-fixture','cart'])for(const width of [320,360,430,480])await record(name,width);
 for(const width of [320,390,1440])await record('lookbook',width);
 async function interaction(name,fn){try{await fn();report.interactions.push({name,passed:true})}catch(error){report.interactions.push({name,passed:false,message:error.message});report.failures.push(name+': '+error.message+(error.stack?.split('\n').find(line=>line.includes('browser-qa.mjs'))?.trim()||''))}}
 await interaction('Reduced-motion mobile announcements keep the full message readable',async()=>{
  await open('contact',320,720);
  const announcement = page.getByRole('region',{name:'Store announcements'});
  const message = announcement.getByRole('link',{name:/Free standard delivery/});
  await message.waitFor();
  await page.evaluate(()=>document.fonts.ready);
  assert.ok(await message.evaluate(link=>{
   const viewport = link.closest('.lv-campaign-bar__messages').getBoundingClientRect();
   const text = new Range();
   text.selectNodeContents(link);
   return Array.from(text.getClientRects(), rect=>rect.left>=viewport.left-1 && rect.right<=viewport.right+1).every(Boolean);
  }));
  const nextMessage = announcement.getByRole('link',{name:/Explore Lavishta/});
  await nextMessage.focus();
  assert.ok(await nextMessage.evaluate(link=>{
   const viewport = link.closest('.lv-campaign-bar__messages').getBoundingClientRect();
   const bounds = link.getBoundingClientRect();
   return bounds.left>=viewport.left-1 && bounds.right<=viewport.right+1;
  }));
 });
 await interaction('Static content remains readable, with real paths from help to policy and contact',async()=>{
  await open('page',320,720);
  const document = page.locator('main');
  await document.getByRole('heading',{level:1,name:'QA Standard Page'}).waitFor();
  await document.getByRole('heading',{level:2,name:'More information'}).waitFor();
  const longLink = document.getByRole('link',{name:/https:\/\/lavishta\.example\/policies\//});
  assert.ok(await longLink.evaluate(el=>[...el.getClientRects()].every(rect=>rect.left >= 0 && rect.right <= innerWidth)));
  await longLink.click();
  await page.waitForURL('**/preview/policy.html');
  await document.getByRole('heading',{level:1,name:'QA Shipping Policy'}).waitFor();
  assert.ok(await document.getByRole('link',{name:/https:\/\/lavishta\.example\/pages\//}).evaluate(el=>
   [...el.getClientRects()].every(rect=>rect.left >= 0 && rect.right <= innerWidth)));
  await document.getByRole('link',{name:/https:\/\/lavishta\.example\/pages\//}).click();
  await page.waitForURL('**/preview/contact.html');
  await document.getByRole('heading',{level:1,name:'Contact',exact:true}).waitFor();
  const formTitle = await document.getByRole('heading',{level:2,name:'Send us a message'}).boundingBox();
  const helpTitle = await document.getByRole('heading',{level:2,name:'Quick help'}).boundingBox();
  assert.ok(formTitle && helpTitle && formTitle.y < helpTitle.y,'mobile contact form precedes supplementary help');
  assert.equal(await document.getByRole('link',{name:/^Call us/}).getAttribute('href'),'tel:+8801601212340');
  await document.getByRole('link',{name:'FAQs',exact:true}).click();
  await page.waitForURL('**/preview/faq.html');
  const faqSearch = await document.getByRole('searchbox',{name:'Search questions'}).boundingBox();
  const faqBrowse = await document.getByRole('combobox',{name:'Question topics'}).boundingBox();
  assert.ok(faqSearch && faqBrowse && faqSearch.y < faqBrowse.y,'mobile FAQ search is above its topic selector');
  await document.getByRole('link',{name:'Delivery information'}).click();
  await page.waitForURL('**/preview/policy.html');

  await open('about',390,844);
  await document.getByRole('heading',{level:1,name:'Beauty that feels like you.'}).waitFor();
  await document.getByRole('heading',{level:2,name:'QA merchant story'}).waitFor();
  await document.getByRole('heading',{level:2,name:'Our authenticity commitment'}).waitFor();
  assert.equal(await document.getByRole('link',{name:'Contact Lavishta'}).getAttribute('href'),'/preview/contact.html');
  await document.getByRole('link',{name:'Explore the ingredient guide'}).click();
  await page.waitForURL('**/preview/ingredients.html');
  await page.goBack();
  await document.getByRole('link',{name:/Visit the Experience Zone/}).click();
  await page.waitForURL('**/preview/store.html');
  const directions = document.getByRole('link',{name:/Get directions/});
  assert.match(await directions.getAttribute('href'),/^https:\/\/www\.google\.com\/maps\//);
  assert.equal(await directions.getAttribute('target'),'_blank');
  assert.match(await document.locator('a[href^="tel:"]').first().getAttribute('href'),/^tel:\+?[\d-]+$/);
  await document.getByRole('link',{name:'Ask about your visit'}).click();
  await page.waitForURL('**/preview/contact.html');
 });
 await interaction('Native contact form presents validation and preserves message on a retry',async()=>{
  await open('contact',390,844);
  const form = page.locator('form.lv-page-contact-fields');
  const email = form.getByRole('textbox',{name:'Email',exact:true});
  const comment = form.getByRole('textbox',{name:'Comment',exact:true});
  assert.equal(await email.getAttribute('name'),'contact[email]');
  assert.equal(await comment.getAttribute('name'),'contact[body]');
  assert.equal(await form.evaluate(el=>el.checkValidity()),false);
  await email.fill('qa@example.test');
  await comment.fill('A sample message');
  assert.equal(await form.evaluate(el=>el.checkValidity()),true);
  await open('contact-error',390,844);
  assert.equal(await email.getAttribute('aria-invalid'),'true');
  const alert = form.getByRole('alert');
  assert.equal(await email.getAttribute('aria-describedby'),await alert.getAttribute('id'));
  assert.equal(await form.getByLabel('Name',{exact:true}).inputValue(),'QA visitor');
  assert.equal(await comment.inputValue(),'Preserve this message after an error.');
 });
 await interaction('Journal links, split article reading order and missing-page recovery',async()=>{
  await open('blog',390,844);
  const content = page.locator('main');
  await content.getByTestId('blog-post-link').filter({hasText:'QA Journal Post 1'}).click();
  await page.waitForURL('**/preview/article.html');
  await content.getByRole('heading',{level:1,name:'QA Journal Post 1'}).waitFor();

  const story = content.locator('.lv-native-article-story');
  const heading = story.getByRole('heading',{level:1});
  const photo = story.locator('.blog-post-featured-image');
  await open('article-split',390,844);
  let textBox = await heading.boundingBox();
  let photoBox = await photo.boundingBox();
  assert.ok(textBox && photoBox && textBox.y+textBox.height <= photoBox.y,'mobile title appears before the article photo');
  await open('article-split',1440);
  textBox = await heading.boundingBox();
  photoBox = await photo.boundingBox();
  assert.ok(textBox && photoBox && photoBox.x+photoBox.width <= textBox.x,'desktop split image stays beside the story');

  await open('404',390,640);
  const errorSection = content.locator('.lv-native-error');
  const sectionBox = await errorSection.boundingBox();
  const errorTitle = await errorSection.getByRole('heading',{level:1}).boundingBox();
  const recover = errorSection.getByRole('link',{name:'Continue shopping'});
  const recoveryBox = await recover.boundingBox();
  assert.ok(sectionBox && errorTitle && errorTitle.y-sectionBox.y < 165,'404 code leaves the error title near the top');
  assert.ok(recoveryBox && recoveryBox.y+recoveryBox.height <= 640,'missing-page recovery action appears without scrolling');
  await recover.click();
  await page.waitForURL('**/preview/index.html');
 });
 // Verify browser-parsed CSS rules, in their original order, before checking
 // representative fixture layouts against the original unbundled CSS.
 await interaction('Common stylesheet preserves the original CSSOM cascade', async()=>{
  await open('index',390);
  const bundles = { [commonBundle]: commonStyles, ...styleGroups };
  for(const [commonBundle,commonStyles] of Object.entries(bundles)){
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
   for(let i=0;i<rules.original.length;i++) assert.equal(compactCss(rules.bundle[i]),compactCss(rules.original[i]),commonBundle+' CSSOM rule '+i);
  }
 });
 await interaction('Original and bundled CSS preserve mobile and desktop layout',async()=>{
  const bundleLink=/<link rel="stylesheet" href="\/assets\/lavishta-shared-\d+\.css">/g;
  const originalLinks=commonStyles.map(name=>'<link rel="stylesheet" href="/assets/'+name+'">').join('');
  const snapshot=()=>page.evaluate(async()=>{
   // Offscreen shelf titles can request their face only on first layout. Load
   // both local fonts and lay out skipped subtrees before comparing two documents.
   await Promise.all(['Epilogue', 'Instrument Sans'].map(face => document.fonts.load('600 32px "' + face + '"')));
   for (const node of document.querySelectorAll('body *')) node.getClientRects();
   await document.fonts.ready;
   await new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)));
   const props=['display','position','fontFamily','fontSize','fontWeight','lineHeight','color','backgroundColor','borderRadius','padding','opacity','visibility','transform'];
   // Chromium 145 can resolve the same auto margin as 0px or 16px on identical
   // offscreen shelves. Compare all four computed values and the actual rect.
   const margins=['margin-top','margin-right','margin-bottom','margin-left'];
   return [...document.querySelectorAll('body, body *')].filter(el=>el.getClientRects().length&&!el.closest('[hidden]')).map(el=>{
    const rect=el.getBoundingClientRect(),style=getComputedStyle(el);
    const computed=el.computedStyleMap();
    return [el.tagName,...['x','y','width','height'].map(k=>Math.round(rect[k]*100)/100),
      ...props.map(key=>style[key]),...margins.map(key=>computed.get(key).toString())];
   });
  });
  for(const name of ['index','product-fixture','collection','cart','search','account-hub','faq','lookbook']){
   const url=origin+'/preview/'+name+'.html';
   for(const width of [390,1440]){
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
    let unbundled=markup.replace(bundleLink,()=>{if(inserted)return '';inserted=true;return originalLinks});
    for(const [asset,sources] of Object.entries(styleGroups)){
     const link=name=>'<link rel="stylesheet" href="/assets/'+name+'">';
     unbundled=unbundled.replace(link(asset),sources.map(link).join(''));
    }
    const original=await render(unbundled);
    assert.deepEqual(original,bundled,name+' '+width+' computed visual parity');
    await page.screenshot({path:path.join(output,'parity-'+name+'-'+width+'-original.png'),animations:'disabled'});
   }
  }
 });
 await interaction('Current offers keeps photos, prices and actions in order', async () => {
  for (const width of [320, 390, 1440]) {
   await open('index', width);
   const card = page.locator('#shopify-section-lv_offers_rail .lv-retail-card').first();
   const photo = await card.locator('.lv-card-gallery-frame').boundingBox();
   const details = await card.locator('.lv-card__details').boundingBox();
   const price = await card.locator('.lv-card__price').boundingBox();
   const currentPrice = await card.locator('.lv-card__amounts > span').first().boundingBox();
   const saving = await card.locator('.lv-card__price > .lv-card__saving').boundingBox();
   assert.equal(await card.locator('.lv-card__media .lv-card__badge').count(), 0);
   const regularPrice = await card.locator('.lv-card__amounts > s').boundingBox();
   const action = card.getByRole('button', { name: /Add to bag/i });
   const button = await action.boundingBox();
   assert.ok(photo && details && price && currentPrice && regularPrice && button);
   assert.ok(photo.y + photo.height <= details.y, `${width}px: photo above details`);
   assert.ok(currentPrice.y < regularPrice.y || currentPrice.x < regularPrice.x, `${width}px: sale price first`);
   assert.ok(saving && Math.abs(saving.x + saving.width - price.x - price.width) <= 1, `${width}px: saving at the right edge of the price row`);
   assert.ok(saving.y < currentPrice.y + currentPrice.height, `${width}px: saving stays next to the current price`);
   assert.ok(price.y + price.height <= button.y, `${width}px: action below price`);
   assert.equal(await action.evaluate(el => getComputedStyle(el.closest('.lv-retail-card-action')).opacity), '1');
   assert.match(await card.locator('.lv-card__title').evaluate(el => getComputedStyle(el).fontFamily), /^Epilogue/);
   assert.match(await card.locator('.lv-card__amounts > span').first().evaluate(el => getComputedStyle(el).fontFamily), /^Epilogue/);
   assert.match(await action.evaluate(el => getComputedStyle(el).fontFamily), /^"?Instrument Sans/);
  }
 });
 await interaction('Campaigns connects the featured landing pages', async () => {
  for (const width of [320, 1440]) {
   await open('campaign', width);
   const main = page.locator('main');
   assert.equal(await main.getByRole('link', { name: 'Lookbook' }).getAttribute('href'), '/preview/lookbook.html');
   const hubEdits = main.locator('.lv-campaign-hub__edit');
   const edits = hubEdits.locator('.lv-campaign-hub__summary a');
   const destinations = [
    ['winter-skincare-edit', 'Winter Skincare Edit', 'dry-skin-skincare'],
    ['daily-spf-edit', 'The Daily SPF Edit', 'sunscreen'],
    ['blush-edit', 'The Blush Edit', 'blush'],
    ['beauty-gift-sets', 'Beauty Gift Sets', 'gift-picks'],
   ];
   assert.deepEqual(await edits.evaluateAll(links => links.map(link => link.getAttribute('href'))),
    destinations.map(([handle]) => `/preview/${handle}.html`));
   assert.equal(await hubEdits.locator('.lv-campaign-hub__art img').count(), destinations.length);
   assert.equal(await hubEdits.locator('.lv-campaign-hub__preview a[data-product-handle] img').count(), destinations.length * 3);
   assert.equal(await hubEdits.locator('.lv-campaign-hub__preview a[data-product-handle]').evaluateAll(
    links => new Set(links.map(link => link.dataset.productHandle)).size,
   ), destinations.length * 3);
   const jumpToGift = main.locator('.lv-campaign-hub__nav').getByRole('link', { name: 'Gift sets' });
   const hubFragment = await jumpToGift.getAttribute('href');
   assert.equal(hubFragment, '#' + await hubEdits.last().getAttribute('id'));
   await jumpToGift.click();
   assert.equal(new URL(page.url()).hash, hubFragment);
   assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 2));
   assert.equal(await main.locator('.lv-merch-rail').count(), 0);
   for (const [handle, heading, collection] of destinations) {
    await open(handle, width);
    assert.equal(await main.getByRole('heading', { level: 1 }).textContent(), heading);
    assert.ok(await main.locator('.lv-campaign-edit__cover img').isVisible());
    assert.equal(await main.getByRole('link', { name: 'Back to Campaigns' }).getAttribute('href'), '/preview/campaign.html');
    const chapters = main.locator('.lv-campaign-edit__chapter');
    assert.equal(await chapters.count(), 3);
    const featured = chapters.locator('.lv-campaign-edit__feature .lv-retail-card');
    assert.equal(await featured.count(), 3);
    assert.equal(await featured.locator('img.lv-card__image:not(.lv-card__image--hover)').count(), 3);
    assert.equal(await featured.locator('.lv-card__price:visible').count(), 3);
    assert.equal(await featured.locator('.lv-card__add:visible').count(), 3);
    assert.equal(await chapters.locator('.lv-retail-card').count(), handle === 'beauty-gift-sets' ? 8 : 9);
    const heroButton = main.locator('.lv-campaign-edit__hero .lv-merch-pill');
    const firstChapter = '#' + await chapters.first().getAttribute('id');
    assert.equal(await heroButton.getAttribute('href'), firstChapter);
    await heroButton.click();
    assert.equal(new URL(page.url()).hash, firstChapter);
    const comparisons = main.locator('.lv-campaign-edit__choice > span');
    assert.equal(await comparisons.count(), 3);
    assert.ok((await comparisons.allTextContents()).every(copy => copy.trim()));
    const jump = main.locator('.lv-campaign-edit__guide a').first();
    const fragment = await jump.getAttribute('href');
    assert.ok(fragment && await chapters.first().getAttribute('id') === fragment.slice(1));
    await jump.click();
    assert.equal(new URL(page.url()).hash, fragment);
    const question = main.locator('.lv-campaign-edit__answer').first();
    await question.locator('summary').click();
    assert.equal(await question.getAttribute('open'), '');
    assert.equal(await main.locator('.lv-campaign-edit__answers-heading a').getAttribute('href'), `/collections/${collection}`);
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 2));
   }
  }
 });
 await interaction('Offers shows a responsive markdown grid, budgets and an empty state', async () => {
  for (const width of [320, 390, 768, 1440]) {
   await open('offers', width);
   const main = page.locator('main');
   const grid = main.locator('.lv-offers-shop__grid');
   const cards = grid.locator('.lv-retail-card');
   assert.deepEqual(await cards.evaluateAll(items => items.map(item => item.dataset.productHandle)), [
    'qa-beauty-2', 'qa-beauty-3', 'qa-beauty-7',
    ...Array.from({ length: 9 }, (_, index) => `qa-extra-offer-${index + 1}`),
   ]);
   assert.equal(await cards.locator('.lv-card__amounts s').count(), 12);
   assert.equal(await grid.locator('.lv-retail-card.lv-card--sold-out').count(), 0);
   assert.equal(await cards.locator('img.lv-card__image[src^="/preview/fixtures/"]:not(.lv-card__image--hover)').count(), 12);
   assert.equal(await grid.evaluate(el => getComputedStyle(el).gridTemplateColumns.split(' ').length), width >= 990 ? 4 : width >= 750 ? 3 : 2);
   assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 2));
   const saleHref = '/collections/current-offers?filter.v.availability=1';
   assert.deepEqual(await main.getByRole('link', { name: 'Shop all offers' }).evaluateAll(links => links.map(link => link.getAttribute('href'))), [saleHref, saleHref]);
   assert.deepEqual(await main.locator('.lv-offers-shop__budget a').evaluateAll(links => links.map(link => link.getAttribute('href'))), [
    saleHref + '&filter.v.price.lte=1000&sort_by=price-ascending',
    saleHref + '&filter.v.price.lte=2000&sort_by=price-ascending',
   ]);
   assert.ok(await main.locator('.lv-page-offers-art img').isVisible());

   await open('offers-empty', width);
   assert.equal(await cards.count(), 0);
   assert.ok(await main.getByText('There are no offers available right now.').isVisible());
   assert.equal(await main.getByRole('link', { name: 'Continue shopping' }).getAttribute('href'), '/preview/index.html');
   assert.equal(await main.getByRole('link', { name: 'Shop all offers' }).count(), 0);
   assert.equal(await main.locator('.lv-offers-shop__budget').count(), 0);
  }
 });
 await interaction('Sold-out cards retain the purchase button slot', async () => {
  for (const width of [320, 390, 1440]) {
   await open('collection', width);
   const card = page.locator('.lv-retail-card.lv-card--sold-out').first();
   const action = card.getByRole('button', { name: /^Sold out$/i });
   const button = await action.boundingBox();
   const price = await card.locator('.lv-card__price').boundingBox();
   assert.ok(await action.isDisabled());
   assert.ok(button && price && button.height >= 44);
   assert.ok(Math.abs(button.width - price.width) <= 1 && button.y >= price.y + price.height);
   assert.equal(await card.locator('.lv-card__badge, form, [data-lv-quick-view]').count(), 0);
  }
 });
 await interaction('Desktop wheel easing settles and leaves mobile, reduced motion and rails native',async()=>{
  await open('index-motion',1440,900);
  await page.emulateMedia({reducedMotion:'no-preference'});
  try {
   const root=page.locator('.page-wrapper');
   await root.evaluate(e=>e.scrollTo({top:0,behavior:'instant'}));
   await page.waitForFunction(()=>matchMedia('(min-width:990px) and (hover:hover) and (pointer:fine) and (prefers-reduced-motion:no-preference)').matches);
   const sample=await root.evaluate(e=>{
    const event=new WheelEvent('wheel',{deltaY:240,bubbles:true,cancelable:true});
    e.dispatchEvent(event);
    return {prevented:event.defaultPrevented,initial:e.scrollTop};
   });
   assert.ok(sample.prevented,'Desktop coarse wheel activates easing');
   assert.equal(sample.initial,0,'Wheel does not jump immediately');
   await page.waitForFunction(()=>Math.abs(document.querySelector('.page-wrapper').scrollTop-240)<=1);
   const rail=page.locator('.lv-product-rail:visible').first();
   assert.equal(await rail.evaluate(e=>{const event=new WheelEvent('wheel',{deltaY:240,bubbles:true,cancelable:true});e.dispatchEvent(event);return event.defaultPrevented}),false);
   await page.emulateMedia({reducedMotion:'reduce'});
   await page.waitForFunction(()=>matchMedia('(prefers-reduced-motion: reduce)').matches);
   assert.equal(await root.evaluate(e=>{const event=new WheelEvent('wheel',{deltaY:240,bubbles:true,cancelable:true});e.dispatchEvent(event);return event.defaultPrevented}),false);
   await page.setViewportSize({width:390,height:844});
   await page.emulateMedia({reducedMotion:'no-preference'});
   assert.equal(await root.evaluate(e=>{const event=new WheelEvent('wheel',{deltaY:240,bubbles:true,cancelable:true});e.dispatchEvent(event);return event.defaultPrevented}),false);
   assert.equal(await page.locator('body').evaluate(e=>getComputedStyle(e).getPropertyValue('--lv-store-reveal-duration').trim()),'300ms');
  }finally{await page.emulateMedia({reducedMotion:'reduce'})}
 });
 await interaction('Native PDP quantity controls stay inside their pill at narrow and wide viewports', async()=>{
  const extractStyles = source => source.match(/{% stylesheet %}([\s\S]*?){% endstylesheet %}/)[1];
  const styles = [
   await fs.readFile(path.join(root,'assets','base.css'),'utf8'),
   extractStyles(await fs.readFile(path.join(root,'snippets','buy-buttons-styles.liquid'),'utf8')),
   extractStyles(await fs.readFile(path.join(root,'snippets','quantity-selector-styles.liquid'),'utf8')),
   extractStyles(await fs.readFile(path.join(root,'snippets','quantity-selector.liquid'),'utf8')),
   await fs.readFile(path.join(root,'assets','lavishta-editorial-product.css'),'utf8'),
  ].join('\n');
  const fixture = '<!doctype html><html><head><meta name="viewport" content="width=device-width,initial-scale=1"><style>'+styles+
   ':root{--minimum-touch-target:44px;--style-border-width-inputs:1px;--lv-pdp-line:#aaa;--lv-store-white:white;--lv-pdp-font:Arial}body{font:16px Arial}.qa-quantity{width:calc(100% - 32px);max-width:500px;margin:16px auto}</style></head>'+
   '<body class="lv-purevea"><section class="lv-editorial-product"><div class="lv-pdp-pilot"><div class="product-details qa-quantity"><div class="product-form-buttons">'+
   '<div class="quantity-selector-wrapper"><quantity-selector-component class="quantity-selector"><button class="button quantity-minus button-unstyled" aria-label="Decrease quantity">−</button><input type="number" min="1" value="2" aria-label="Quantity"><button class="button quantity-plus button-unstyled" aria-label="Increase quantity">+</button></quantity-selector-component></div>'+
   '<div><add-to-cart-component><button class="add-to-cart-button">Add to bag</button></add-to-cart-component></div></div></div></div></section></body></html>';
  const quantityPage = await context.newPage();
  try {
   for(const width of [320,360,390,402,430,749,750,1440]){
    await quantityPage.setViewportSize({width,height:900});
    await quantityPage.setContent(fixture);
    const bounds = await quantityPage.locator('.quantity-selector').evaluate(selector=>{
     const box=el=>{const r=el.getBoundingClientRect();return {left:r.left,right:r.right,top:r.top,bottom:r.bottom,width:r.width,height:r.height}};
     return {pill:box(selector),children:Array.from(selector.children,box),bag:box(document.querySelector('.add-to-cart-button'))};
    });
    const {pill,children,bag}=bounds;
    assert.equal(pill.width,128,`Quantity pill width at ${width}px`);
    for(const child of children){
     assert.ok(child.left>=pill.left+0.5 && child.right<=pill.right-0.5,`Horizontal quantity overflow at ${width}px: ${JSON.stringify(bounds)}`);
    }
    for(const button of [children[0],children[2]]){
     assert.ok(button.width>=44 && button.height>=44,`Quantity touch target at ${width}px`);
    }
    assert.ok(children[1].width>=32,`Count field too narrow at ${width}px`);
    assert.ok(pill.right<bag.left,`Purchase controls overlap at ${width}px`);
    assert.equal(pill.height,bag.height,`Purchase controls have unequal heights at ${width}px`);
   }
  } finally { await quantityPage.close(); }
 });
 await interaction('Content rails keep exact fractional previews across viewport sizes', async()=>{
  for(const width of [320,390,768,1440,1920]){
   await open('index',width);
   const expected=width>=990?4.25:width>=750?2.25:1.25;
   const rails=await page.locator('main .lv-product-rail:visible').evaluateAll((items,count)=>items.filter(e=>e.children.length>=Math.ceil(count)).map(e=>{
    const style=getComputedStyle(e),gap=parseFloat(style.columnGap),first=e.firstElementChild.getBoundingClientRect();
    const inner=e.clientWidth-parseFloat(style.paddingInlineStart)-parseFloat(style.paddingInlineEnd);
    return {inner,gap,card:first.width,compact:e.hasAttribute('data-lv-compact-rail'),makeup:!!e.closest('#makeup-picks')};
   }),expected);
   assert.ok(rails.length>0,'Published fixture contains a populated content rail');
   for(const rail of rails) {
    // Stacked shelves show whole cards plus a 26px preview. Makeup has two full cards on phones.
    const count=rail.compact ? (width>=1380?6:width>=1120?5:width>=900?4:width>=650?3:2)
      : rail.makeup && width<750 ? 2 : expected;
    const gaps=rail.compact ? count : Math.ceil(count)-1;
    const size=(rail.inner-gaps*rail.gap-(rail.compact?26:0))/rail.card;
    assert.ok(Math.abs(size-count)<=.025, JSON.stringify({width,rail,count,size}));
   }
   assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));
  }
 });
 await interaction('Compact header rail uses directional cloud and aligned touch targets',async()=>{
  await open('index',320);
  const rail=page.locator('#header-component .lv-department-nav');
  await rail.waitFor();
  const actions=await page.locator('#header-component .header__row--top :is(.lv-mobile-menu-trigger button,.search-action button,header-actions .header-actions__action):visible').evaluateAll(items=>items.map(e=>{const r=e.getBoundingClientRect();return {width:r.width,height:r.height,center:r.top+r.height/2}}));
  assert.ok(actions.length>=3 && actions.every(a=>a.width>=44&&a.height>=44&&Math.abs(a.center-actions[0].center)<1),JSON.stringify(actions));
  if(await rail.evaluate(e=>e.scrollWidth-e.clientWidth>=3)){
   await rail.and(page.locator('[data-lv-cloud="end"]')).waitFor();
   await rail.evaluate(e=>e.scrollLeft=e.scrollWidth);
   await rail.and(page.locator('[data-lv-cloud="start"]')).waitFor();
   await rail.locator(':scope > li > a:visible').last().focus();
   assert.equal(await rail.evaluate(e=>getComputedStyle(e).maskImage),'none');
  }
  assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));
  await open('index',1440);
  assert.equal(await page.locator('#header-component .lv-department-nav').evaluate(e=>getComputedStyle(e).maskImage),'none');
 });
 await interaction('K-Beauty links open the full collection and four preview cards fill the desktop shelf',async()=>{
  for(const width of [1440,1920]){
   await open('index',width);
   const rail=page.locator('#shop-k-beauty .lv-product-rail');
   for (const selector of ['.lv-campaign-tile__surface', '.lv-category', '#shop-k-beauty .lv-text-link']) {
    const link=page.locator(selector).filter({hasText:'K-Beauty'});
    assert.equal(await link.getAttribute('href'),'/collections/k-beauty');
   }
   assert.equal(await rail.locator(':scope > .lv-merch-item').count(),4);
   const metrics=await rail.evaluate(e=>({client:e.clientWidth,scroll:e.scrollWidth,first:e.firstElementChild.getBoundingClientRect().left,last:e.lastElementChild.getBoundingClientRect().right,left:e.getBoundingClientRect().left,right:e.getBoundingClientRect().right}));
   assert.ok(metrics.scroll<=metrics.client+1,'Four cards do not create horizontal overflow');
   assert.ok(Math.abs(metrics.first-metrics.left)<=1.5 && Math.abs(metrics.last-metrics.right)<=1.5,'Four cards fill the shelf');
  }
 });
 await interaction('Cloud cue follows only available rail edges and releases on keyboard focus',async()=>{
  for(const width of [390,1440]){
   await open('index',width);
   const rail=page.locator('main .lv-product-rail:visible').filter({has:page.locator(':scope > :nth-child(6)')}).first();
   await rail.waitFor();
   await rail.and(page.locator('[data-lv-cloud="end"]')).waitFor();
   await rail.evaluate(e=>e.scrollTo({left:(e.scrollWidth-e.clientWidth)/2,behavior:'instant'}));
   await rail.and(page.locator('[data-lv-cloud="both"]')).waitFor();
   await rail.evaluate(e=>e.scrollTo({left:e.scrollWidth,behavior:'instant'}));
   await rail.and(page.locator('[data-lv-cloud="start"]')).waitFor();
   await rail.focus();
   assert.equal(await rail.evaluate(e=>getComputedStyle(e).maskImage),'none');
  }
  for(const width of [390,1440]){
   await open('product-fixture',width);
   const intro=page.locator('.lv-pdp-compact-details .lv-beauty-details__intro');
   const accordion=page.locator('.lv-pdp-compact-details .lv-beauty-details__accordions');
   assert.equal(await intro.evaluate(e=>getComputedStyle(e).position),'static');
   const h=await intro.boundingBox(),a=await accordion.boundingBox();
   assert.ok(h && a && h.y+h.height<=a.y,'Compact PDP heading does not cover details');
  }
 });
 await interaction('Inactive homepage tabs materialize their real cards on activation',async()=>{
  await open('tabs-regression',390);
  const pending=page.locator('[data-lv-tab-panel][hidden]').filter({has:page.locator('template[data-lv-tab-template]')}).first();
  // Locators re-resolve on each action. Keep the panel's stable ID rather
  // than querying the first hidden panel again after activating it.
  assert.ok(await pending.count(),'Fixture must contain an inactive deferred panel');
  const id=await pending.getAttribute('id');
  assert.ok(id,'Deferred panel must have an accessible control relationship');
  const panel=page.locator('[id="'+id+'"]');
  const control=page.locator('[aria-controls="'+id+'"]');
  assert.equal(await panel.locator('.lv-card,.lv-home-collection-tabs__product').count(),0);
  assert.equal(await panel.locator('template[data-lv-tab-template]').count(),1);
  const fragment = /section_id=lv-tab-(card|available|editorial)-fragment/;
  const ready = Promise.withResolvers();
  const hold = async route => { await ready.promise; await route.continue(); };
  await page.route(fragment,hold);
  try {
   await control.click();
   await panel.waitFor({state:'visible'});
   assert.equal(await panel.locator('template[data-lv-tab-template]').count(),0);
   assert.equal(await control.getAttribute('aria-selected'),'true');
   await panel.locator('[data-lv-tab-placeholder]').first().waitFor();
   const height = await panel.evaluate(el=>el.offsetHeight);
   ready.resolve();
   const cards = panel.locator(':is(.lv-card,.lv-home-collection-tabs__product):not([data-lv-tab-placeholder])');
   await cards.first().waitFor();
   assert.equal(await panel.locator('[data-lv-tab-url]').count(),0,'Successful collection fetch clears the deferred marker');
   assert.ok(Math.abs(await panel.evaluate(el=>el.offsetHeight)-height) < 40,'Loading cards should reserve the populated panel footprint');
  } finally {
   ready.resolve();
   await page.unroute(fragment,hold);
  }
 });
 await interaction('Throttled mobile fixture retains motion and interaction responsiveness',async()=>{
  const slow=await browser.newContext({...devices['Pixel 7'],reducedMotion:'no-preference'});
  try{
   await slow.route('**/*',route=>route.request().url().startsWith(origin+'/')?route.continue():route.abort());
   const mobile=await slow.newPage();const errors=[];mobile.on('pageerror',error=>errors.push(error.message));
   const session=await slow.newCDPSession(mobile);
   await session.send('Emulation.setCPUThrottlingRate',{rate:4});
   await session.send('Network.emulateNetworkConditions',{offline:false,latency:150,downloadThroughput:200000,uploadThroughput:100000});
   await mobile.goto(origin+'/preview/index-motion.html',{waitUntil:'load',timeout:90000});
   await mobile.waitForFunction(()=>document.documentElement.classList.contains('lv-commerce-ready'));
   assert.equal(await mobile.locator('body').getAttribute('data-lv-motion'),'true');
   const button=mobile.locator('[data-lv-hero-next]:visible').first();
   if(await button.count()){await button.click();await mobile.waitForFunction(()=>[...document.querySelectorAll('[data-lv-hero-go]')].some((el,i)=>i>0&&el.getAttribute('aria-pressed')==='true'))}
   assert.deepEqual(errors,[]);
   const sample=await mobile.evaluate(()=>({domNodes:document.querySelectorAll('*').length,loadMs:performance.getEntriesByType('navigation')[0]?.loadEventEnd??null,assets:performance.getEntriesByType('resource').filter(e=>e.name.includes('/assets/')).length}));
   report.performance.push({name:'index-motion',width:await mobile.evaluate(()=>innerWidth),mode:'local-fixture-4x-cpu-slow-network',...sample});
  }finally{await slow.close()}
 });
 await interaction('Lookbook split cover, product mosaic and featured quick view',async()=>{
  await open('lookbook',1440,960);
  const desktopCover=await page.locator('.lv-lookbook__cover').boundingBox();
  const desktopPanel=await page.locator('.lv-lookbook__intro-panel').boundingBox();
  const desktopIntro=await page.locator('.lv-lookbook__intro').boundingBox();
  assert.ok(desktopCover && desktopPanel && desktopIntro);
  assert.ok(Math.abs(desktopCover.width-(desktopIntro.width-10)/2)<=1, 'Cover occupies half of the available container after its 10px gap');
  assert.ok(Math.abs(desktopCover.height-desktopCover.width*568/665)<=2, 'Cover preserves specified aspect ratio');
  assert.ok(Math.abs(desktopCover.x-desktopIntro.x)<=1 && Math.abs(desktopPanel.x+desktopPanel.width-desktopIntro.x-desktopIntro.width)<=1);
  assert.ok(Math.abs(desktopPanel.width-desktopCover.width)<=1&&Math.abs(desktopPanel.y-desktopCover.y)<=1);
  assert.ok(Math.abs(desktopPanel.x-desktopCover.x-desktopCover.width-10)<=1);
  assert.equal(await page.locator('.lv-lookbook__scene').count(),3);
  assert.equal(await page.locator('.lv-lookbook__mosaic-tile').count(),4);
  const desktopHotspot=page.locator('.lv-lookbook__hotspot:has(.lv-lookbook__preview [data-lv-quick-view]) [popovertarget]').first();
  await desktopHotspot.press('Enter');
  const preview=page.locator('.lv-lookbook__preview:popover-open');
  await preview.waitFor();
  assert.equal(await preview.locator('.lv-lookbook__price strong').count(),1);
  await preview.locator('[data-lv-quick-view]').click();
  const quick=page.locator('#lv-quick-view-dialog');
  await quick.locator('.lv-quick-view-content').waitFor();
  await page.keyboard.press('Escape');
  await desktopHotspot.and(page.locator(':focus')).waitFor();
  assert.equal(await preview.count(),0);
  await open('lookbook',390,844);
  const cover=await page.locator('.lv-lookbook__cover').boundingBox();
  const panel=await page.locator('.lv-lookbook__intro-panel').boundingBox();
  assert.ok(Math.abs(cover.width-358)<=2&&Math.abs(cover.height-306)<=2);
  assert.ok(panel.y>=cover.y+cover.height+7);
  assert.equal(await page.locator('.lv-lookbook__preview-grid a').count(),4);
  const chapter = page.getByRole('navigation',{name:'Browse the lookbook'}).getByRole('link',{name:'Hair & body'});
  const target = await chapter.getAttribute('href');
  await chapter.click();
  assert.equal(new URL(page.url()).hash,target);
  const scene = page.locator(target);
  assert.equal(await scene.getAttribute('data-scene-layout'),'panorama');
  assert.ok(await page.locator('.lv-lookbook__products [data-lv-card-layout]').count()>0);
  const hotspot = scene.locator('.lv-lookbook__visual:visible');
  await hotspot.focus();
  await page.keyboard.press('Enter');
  await quick.locator('.lv-quick-view-content').waitFor();
  await page.keyboard.press('Escape');
  await page.waitForFunction(()=>!document.querySelector('#lv-quick-view-dialog')?.open);
  assert.equal(await hotspot.evaluate(element=>document.activeElement===element),true);
 });
 await interaction('Back-to-top progress and image comparison respond to keyboard', async()=>{
  for (const width of [390,1440]) {
   await open('index',width,844);
   const top=page.getByRole('button',{name:'Back to top',exact:true});
   assert.equal(await top.isVisible(),false);
   await page.evaluate(()=>{
    const scroller=innerWidth>=990 ? document.querySelector('.page-wrapper') : document.scrollingElement;
    scroller.scrollTo({top:250,behavior:'instant'});
   });
   await top.waitFor();
   assert.ok(await top.evaluate(el=>parseFloat(el.style.getPropertyValue('--lv-scroll-progress'))>0));
   await top.press('Enter');
   await page.waitForFunction(()=>!(innerWidth>=990 ? document.querySelector('.page-wrapper') : document.scrollingElement).scrollTop);
   assert.equal(await page.locator('#MainContent').evaluate(el=>el===document.activeElement),true);
  }
  await open('comparison-photos',390,844);
  const slider=page.getByRole('slider',{name:'Compare before and after'});
  assert.equal(await slider.inputValue(),'50');
  await slider.press('ArrowRight');
  assert.equal(await slider.inputValue(),'51');
  const frame=page.locator('[data-comparison-slider]');
  assert.equal(await frame.evaluate(el=>el.style.getPropertyValue('--compare')),'51');
  assert.equal(await frame.evaluate(el=>el.style.getPropertyValue('--transition-duration')),'');
  assert.ok(Math.abs((await frame.boundingBox()).width-358)<=1);
  const staticContext=await browser.newContext({javaScriptEnabled:false,viewport:{width:390,height:844}});
  try {
   const staticPage=await staticContext.newPage();
   await staticPage.goto(origin+'/preview/comparison-photos.html');
   assert.equal(await staticPage.getByRole('slider').count(),0);
   const images=await staticPage.locator('.comparison-slider__layer:visible').evaluateAll(layers=>layers.map(layer=>({
    clip:getComputedStyle(layer).clipPath,
    x:layer.getBoundingClientRect().x,
    label:layer.innerText.trim(),
   })));
   assert.deepEqual(images.map(image=>image.clip),['none','none']);
   assert.deepEqual(images.map(image=>image.label),['Before','After']);
   assert.ok(images[0].x<images[1].x);
  } finally {
   await staticContext.close();
  }
 });
 await interaction('Short mobile hero and back-to-top clear the Shopify preview bar',async()=>{
  await open('carousel',320,568);
  await page.locator('.qa-banner').evaluate(el=>el.remove());
  const heroLink=page.locator('lv-hero .is-active .lv-v6-hero-actions a').first();
  const initialLink=await heroLink.boundingBox();
  assert.ok(initialLink.y+initialLink.height<=568);
  await page.evaluate(()=>{
   const toolbar=document.createElement('div');
   toolbar.id='PBarNextFrameWrapper';
   toolbar.style.cssText='position:fixed;inset:auto 0 0;height:68px;z-index:9999';
   document.body.append(toolbar);
  });
  await page.waitForFunction(()=>document.querySelector('lv-hero .is-active .lv-v6-hero-actions a').getBoundingClientRect().bottom<=500);
  await page.evaluate(()=>document.scrollingElement.scrollTo({top:850,behavior:'instant'}));
  const top=page.getByRole('button',{name:'Back to top',exact:true});
  await top.click();
  await page.waitForFunction(()=>!document.scrollingElement.scrollTop);
 });
 await interaction('Campaign controls reserve space before their module loads',async()=>{
  for(const width of [390,768,1440]){
   await page.setViewportSize({width,height:900});
   const release=Promise.withResolvers();
   const gallery=page.locator('.lv-home-campaigns');
   const controls=gallery.locator('lv-campaign-pagination');
   await page.route('**/assets/lv-campaign-pagination.js',async route=>{
    await release.promise;
    await route.continue();
   },{times:1});
   let before;
   try{
    await page.goto(origin+'/preview/index.html',{waitUntil:'commit'});
    await controls.waitFor({state:'attached'});
    await page.waitForFunction(()=>[...document.querySelectorAll('link[rel="stylesheet"]')].every(link=>link.sheet));
    await page.evaluate(()=>document.fonts.ready.then(()=>{}));
    assert.equal(await controls.isVisible(),false);
    before=(await gallery.boundingBox()).height;
   }finally{release.resolve()}
   await controls.waitFor({state:'visible'});
   assert.equal((await gallery.boundingBox()).height,before,'Gallery changed height at '+width+'px');
  }
 });
 await interaction('Published campaign gallery, product shelf and compact product actions',async()=>{
  for(const width of [390,1440]){
   await open('index',width,width===390?844:900);
   const gallery=page.locator('.lv-home-campaigns');
   assert.ok(await gallery.isVisible());
   const tiles=gallery.locator('.lv-campaign-tile');
   assert.equal(await tiles.count(),6);
   assert.equal(await page.getByRole('heading',{level:1}).count(),1);
   const hero=tiles.first().getByRole('link',{name:/Is it original/});
   assert.ok(await hero.isVisible());
   const heroAction=hero.locator('.lv-campaign-tile__action');
   assert.ok(await heroAction.isVisible());
   const artwork=await hero.locator('img').boundingBox();
   assert.ok(artwork.y+artwork.height<=(await heroAction.boundingBox()).y);
   assert.equal(await hero.getAttribute('href'),'/preview/collection.html');
   assert.equal(await hero.locator('img').evaluate(img=>getComputedStyle(img).objectFit),'contain');
   assert.equal(await hero.locator('img').getAttribute('loading'),'eager');
   assert.ok(await hero.locator('img').evaluate(async img=>{await img.decode();return img.naturalWidth>0}));
   const gift=tiles.nth(1);
   assert.equal(await gift.getByRole('link',{name:'Shop gift cards'}).getAttribute('href'),'/preview/product-fixture.html');
   assert.ok(await gift.getByRole('heading',{name:'Her wishlist. Your treat.'}).isVisible());
   assert.match(await gift.locator('.lv-campaign-tile__description').innerText(),/৳500\s*· Delivered by email/);
   assert.ok(await gift.locator('.lv-campaign-tile__gift').evaluate(async img=>{await img.decode();return img.naturalWidth>0}));
   const firstCampaign=tiles.nth(2);
   assert.ok(await firstCampaign.locator('.lv-campaign-tile__photo--lead img').count());
   assert.ok(await firstCampaign.locator('.lv-campaign-tile__action').isVisible());
   const arrivals=page.locator('main .lv-home-collection-shelf').filter({has:page.getByRole('heading',{name:'New arrivals',exact:true})});
   assert.ok(await arrivals.isVisible());
   assert.ok(await arrivals.locator('[data-lv-compact-rail] .lv-home-preview-card').count()>0);
   const dots=gallery.locator('[data-lv-campaign-dot]:visible');
   assert.ok(await dots.count()>1);
   const categories=page.locator('main .lv-categories').first();
   const top=(await categories.boundingBox()).y;
   await dots.nth(1).click();
   await page.waitForFunction(()=>document.querySelectorAll('[data-lv-campaign-dot]')[1].getAttribute('aria-current')==='true');
   assert.equal((await categories.boundingBox()).y,top);
   assert.ok(await page.locator('main .lv-category__image img').count()>0);
   const action=page.locator('main .lv-v6-price-row .lv-card__add').first();
   const hit=await action.boundingBox();
   assert.ok(hit.width>=44&&hit.height>=44);
  }
 });
 await interaction('product editorial tabs, ingredient carousel and expiring offer at mobile and desktop sizes',async()=>{
  for(const width of [390,1440]){
   await open('product-fixture',width);
   const info=page.locator('.lv-product-info-tabs');
   const tabs=info.getByRole('tab');
   assert.equal(await tabs.count(),4);
   await tabs.first().focus();
   await page.keyboard.press('ArrowRight');
   assert.equal(await tabs.nth(1).getAttribute('aria-selected'),'true');
   assert.match(await info.getByRole('tabpanel').innerText(),/QA instructions/);
   assert.equal(await info.getByRole('tabpanel').count(),1);
   assert.equal(await page.locator('.lv-pdp-benefits__tile img').count(),4);
   const rail=page.locator('[data-ingredient-track]');
   assert.equal(await rail.locator('li').count(),5);
   const previous=page.locator('[data-ingredient-previous]');
   assert.ok(await previous.isDisabled());
   await page.locator('[data-ingredient-next]').click();
   await page.waitForFunction(()=>Math.abs(document.querySelector('[data-ingredient-track]').scrollLeft)>1 && !document.querySelector('[data-ingredient-previous]').disabled);
   assert.equal(await page.locator('.lv-product-study__result').count(),4);
   const countdown=page.locator('.lv-pdp-sale-countdown');
   await countdown.waitFor();
   assert.equal(await countdown.locator('[data-lv-deadline-unit]').count(),4);
   await countdown.evaluate(el=>{
    el.dataset.lvDeadline=new Date(Date.now()-60_000).toISOString();
    document.dispatchEvent(new Event('visibilitychange'));
   });
   await countdown.waitFor({state:'hidden'});
  }
 });
 await interaction('dedicated collection navigation and native product detail layout',async()=>{
  await open('collection',390);
  assert.ok(await page.locator('.lv-collection-overview h1').isVisible());
  const categories = page.locator('.lv-collection-overview__categories');
  assert.equal(await categories.locator('a').count(), 6);
  assert.equal(await categories.locator('img').count(), 6);
  assert.ok(await categories.locator('ul').evaluate(el => el.scrollWidth <= el.clientWidth));
  const tiles = await categories.locator('li').evaluateAll(items => items.map(item => item.offsetTop));
  assert.deepEqual(tiles.map(top => top === tiles[0]), [true, true, true, false, false, false]);
  assert.equal(await page.locator('.lv-page-catalog-shortcuts').count(), 0);
  await open('collection-brand',390);
  assert.equal((await page.locator('.lv-page-catalog-shortcuts a[aria-current="true"]').textContent()).trim(),'Cleansers');
  assert.match(await page.locator('.lv-page-catalog-shortcuts a').nth(1).getAttribute('href'),/filter\.p\.product_type=Serums/);
  await open('product-fixture',1440);
  assert.ok(await page.locator('.lv-page-pdp-grid').isVisible());
  const gallery=await page.locator('.lv-page-pdp-gallery').boundingBox();
  const details=await page.locator('.lv-page-pdp-grid .product-details').boundingBox();
  assert.ok(gallery&&details&&gallery.x<details.x);
  assert.ok(gallery.width>details.width);
  const compactUse=page.locator('details[data-lv-detail="use"]');
  await compactUse.locator('summary').click();
  assert.equal(await compactUse.evaluate(el=>el.open),true);
  await open('product-details-legacy',1440);
  const link=page.locator('[data-lv-disclosure-jump][href^="#LvUse-"]');
  await link.click();
  assert.equal(await page.locator('details[id^="LvUse-"]').evaluate(el=>el.open),true);
  await open('search',390);
  assert.equal(await page.locator('.lv-page-search-heading h1').textContent(),'Search results');
  assert.equal(await page.locator('.lv-search-head-background + .lv-breadcrumbs').isVisible(),false);
  assert.match(await page.locator('.lv-page-search-heading [data-lv-search-summary-text]').textContent(), /"lip colour"/i);
  assert.equal(await page.locator('.lv-page-search-field input[name=q]').inputValue(),'lip colour');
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
 });
 await interaction('Catalog keeps filters and the menu available as the navigation row folds',async()=>{
  try {
  for(const name of ['collection-facets','search-facets']) {
   for(const width of [390,1440]) {
    await page.emulateMedia({reducedMotion:width === 390 ? 'no-preference' : 'reduce'});
    await open(name,width);
    const toolbar = page.locator('results-list .lv-facet-toolbar');
    const menuTrigger = page.locator(width < 750 ? '.lv-mobile-bar [data-lv-dialog="lv-menu-dialog"]' : '#header-component .lv-mobile-menu-trigger button');
    await toolbar.waitFor();
    await page.locator('#ResultsList').evaluate(e => { e.style.minBlockSize = '300vh'; });
    const scroll = top => page.evaluate(top => (innerWidth >= 990 ? document.querySelector('.page-wrapper') : document.scrollingElement).scrollTo({top,behavior:'instant'}),top);
    const snapshot = () => toolbar.evaluate(e => {
     const header=document.querySelector('#header-component');
     const nav=header.querySelector('.lv-desktop-navigation');
     const scroller=innerWidth >= 990 ? document.querySelector('.page-wrapper') : document.scrollingElement;
     return {y:e.getBoundingClientRect().top, visible:getComputedStyle(e).opacity==='1', scroll:scroller.scrollTop, bottom:header.getBoundingClientRect().bottom, height:header.offsetHeight, folded:nav.inert, direction:header.dataset.scrollDirection};
    });
    const initial = await snapshot();
    assert.ok(initial.y > initial.bottom);
    await scroll(Math.ceil(initial.y)+340);
    await page.waitForFunction(() => Number(document.querySelector('#header-component').style.getPropertyValue('--lv-nav-reveal')) < .01);
    const down = await snapshot();
    assert.ok(down.folded && down.visible && down.height < initial.height - 20,JSON.stringify(down));
    assert.ok(Math.abs(down.y-down.bottom)<3,JSON.stringify(down));
    await scroll(down.scroll-5);
    await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
    assert.equal((await snapshot()).direction,'down');
    await scroll(down.scroll-110);
    await page.waitForFunction(() => !document.querySelector('#header-component .lv-desktop-navigation').inert);
    const up = await snapshot();
    assert.ok(up.visible && up.height > down.height+25,JSON.stringify(up));
    assert.ok(Math.abs(up.y-up.bottom)<3,JSON.stringify(up));
    await scroll(down.scroll+60);
    await page.waitForFunction(() => Number(document.querySelector('#header-component').style.getPropertyValue('--lv-nav-reveal')) < .01);
    await menuTrigger.click();
    await page.locator('#lv-menu-dialog[open]').waitFor();
    await page.keyboard.press('Escape');
    await page.locator('#lv-menu-dialog[open]').waitFor({state:'hidden'});
    assert.equal(await menuTrigger.evaluate(e=>e===document.activeElement),true);
    await toolbar.locator('.lv-facet-trigger').click();
    const filterDrawer = page.locator('#filters-drawer-panel[open]');
    await filterDrawer.waitFor();
    if (width === 390) {
     const panel = await settledBox(filterDrawer);
     assert.equal(Math.round(panel.width),width);
     assert.equal(Math.round(panel.x),0);
     await filterDrawer.getByRole('button',{name:'Close',exact:true}).click();
    } else {
     await page.keyboard.press('Escape');
    }
    await filterDrawer.waitFor({state:'hidden'});
    assert.ok((await snapshot()).visible);
   }
  }
  } finally { await page.emulateMedia({reducedMotion:'reduce'}); }
 });
 await interaction('Collection and search drawers apply filters on submit',async()=>{
  async function choose(scope, value) {
   const input = scope.locator(`input[type="checkbox"][value="${value}"]`);
   const id = await input.getAttribute('id');
   await scope.locator(`label[for="${id}"]`).click();
  }
  const results = page.locator('results-list');
  const cards = results.locator('.product-grid:not([product-grid-view="zoom-out"]) > [data-product-id]');
  const panel = results.locator('#filters-drawer-panel');
  await open('collection-facets',1440);
  await page.waitForFunction(() => customElements.get('facets-form-component') && document.querySelector('results-list[initialized]'));
  await page.evaluate(() => { window.lvFacetSameDocument = true; });
  await results.locator('.lv-facet-trigger').click();
  const drawer = await settledBox(panel);
  assert.ok(Math.abs(drawer.x + drawer.width - (1440-16)) < 2 && drawer.width===428);
  await choose(panel,'Cleansers');
  assert.equal(await cards.count(),8);
  await panel.getByRole('button',{name:'Show results'}).click();
  await page.waitForURL(url => url.searchParams.get('filter.p.product_type') === 'Cleansers');
  assert.equal(await cards.count(),3);
  assert.equal(await results.locator('.lv-facet-toolbar').evaluate(toolbar => getComputedStyle(toolbar).position),'sticky');
  assert.ok(await page.evaluate(() => window.lvFacetSameDocument));
  await page.goBack();
  await page.waitForFunction(() => document.querySelector('.product-grid:not([product-grid-view="zoom-out"])')?.children.length === 8);
  assert.ok(await page.evaluate(() => window.lvFacetSameDocument));

  await open('search-facets',390,844);
  await page.goto(origin + '/preview/search-facets.html?q=lip+colour', {waitUntil:'load'});
  await page.waitForFunction(() => customElements.get('theme-drawer') && document.querySelector('results-list[initialized]'));
  await results.locator('.lv-facet-trigger').click();
  await panel.waitFor();
  await choose(panel,'Serums');
  assert.equal(await cards.count(),8,'drawer keeps the current results until filters are applied');
  await panel.getByRole('button',{name:'Apply filters'}).click();
  await page.waitForURL(url => url.searchParams.get('filter.p.product_type') === 'Serums');
  await panel.waitFor({state:'hidden'});
  assert.equal(await cards.count(),3);
  assert.equal(new URL(page.url()).searchParams.get('q'),'lip colour');
 });
 await interaction('Product summary reserves its two lines before enhancement and expands by keyboard',async()=>{
  const hold=Promise.withResolvers();
  const summary=page.locator('.lv-pdp-pilot__summary').first();
  const longText='A long product summary with several sentences. '.repeat(15);
  await page.setViewportSize({width:390,height:844});
  await page.route('**/assets/lv-more-less.js',async route=>{await hold.promise;await route.continue()},{times:1});
  let before;
  try{
   await page.goto(origin+'/preview/product-fixture.html',{waitUntil:'commit'});
   const text=summary.locator('.lv-more-less__text');
   await text.waitFor({state:'attached'});
   await text.evaluate((el,value)=>el.textContent=value,longText);
   await page.waitForFunction(()=>[...document.querySelectorAll('link[rel="stylesheet"]')].every(link=>link.sheet));
   await page.evaluate(()=>document.fonts.ready.then(()=>{}));
   before=(await summary.boundingBox()).height;
   assert.ok(before>25 && before<60);
  }finally{hold.resolve()}
  const toggle=summary.getByRole('button');
  await toggle.waitFor();
  assert.ok(Math.abs((await summary.boundingBox()).height-before)<1);
  await toggle.press('Enter');
  assert.equal(await toggle.getAttribute('aria-expanded'),'true');
  assert.ok((await summary.boundingBox()).height>before*2);
  await toggle.press('Space');
  assert.ok(Math.abs((await summary.boundingBox()).height-before)<1);
 });
 await interaction('Mobile menu, filters and quick view follow the visual viewport',async()=>{
  for(const [name,opener,panel] of [
   ['navigation','.lv-mobile-bar [data-lv-dialog="lv-menu-dialog"]','#lv-menu-dialog'],
   ['collection-facets','.lv-facet-trigger','#filters-drawer-panel'],
   ['index','.lv-card__add[data-lv-quick-view]:visible','#lv-quick-view-dialog'],
  ]){
   await open(name,390,844);
   const trigger=page.locator(opener).first();
   await trigger.click();
   const dialog=page.locator(panel+'[open]');
   await dialog.waitFor();
   if(name==='index')await dialog.locator('.lv-quick-view-content').waitFor();
   const before=await settledBox(dialog);
   await page.evaluate(()=>{
    Object.defineProperties(visualViewport,{height:{configurable:true,value:395},offsetTop:{configurable:true,value:12}});
    visualViewport.dispatchEvent(new Event('resize'));
   });
   const visible=await settledBox(dialog);
   assert.ok(visible.y>=11 && visible.y+visible.height<=408,JSON.stringify({panel,visible}));
   await page.evaluate(()=>{
    delete visualViewport.height;delete visualViewport.offsetTop;
    visualViewport.dispatchEvent(new Event('resize'));
   });
   assert.deepEqual(await settledBox(dialog),before);
   await page.keyboard.press('Escape');
   await dialog.waitFor({state:'hidden'});
  }
 });
 await interaction('Search refinements follow filters and link to real Shopify suggestions',async()=>{
  const endpoint = '**/preview/related-searches.json?*';
  await page.route(endpoint, route => route.fulfill({
   json: { resources: { results: { queries: [
    { text: 'lip colour', url: '/preview/search-facets.html?q=lip+colour' },
    { text: 'Lip colour tint', url: '/preview/search-facets.html?q=lip+colour+tint&_psq=lip+colour' },
    { text: 'Lip colour balm', url: '/preview/search-facets.html?q=lip+colour+balm' },
    { text: 'LIP COLOUR TINT', url: '/preview/search-facets.html?q=lip+colour+tint' },
    { text: 'Off-site link', url: 'https://example.com/search?q=lip+colour' },
   ] } } },
  }));
  try {
   for (const width of [390,1440]) {
    await open('search-facets',width);
    const refinements = page.locator('.lv-page-search-field lv-search-refinements');
    await refinements.waitFor();
    assert.deepEqual(await refinements.getByRole('link').allTextContents(),['tint','balm']);
    assert.equal(await page.locator('.lv-search-results-query').innerText(),'lip colour');
    assert.match(await page.locator('.lv-search-results-total').innerText(),/^8 products$/i);
    assert.equal(await refinements.getByRole('link',{name:'Lip colour tint',exact:true}).count(),1);
    const destination = new URL(await refinements.getByRole('link').first().getAttribute('href'));
    assert.equal(destination.searchParams.get('type'),'product');
    assert.equal(destination.searchParams.get('sort_by'),'best-selling');
    assert.equal(destination.searchParams.get('_psq'),'lip colour');
    const [filters, field, row, count] = await Promise.all([
     page.locator('.lv-facet-tools--search .lv-facet-tools__filters').boundingBox(),
     page.locator('.lv-page-search-field input[name=q]').boundingBox(),
     refinements.boundingBox(),
     page.getByTestId('products-count').boundingBox(),
    ]);
    assert.ok(field.y + field.height <= row.y && row.y < Math.min(filters.y, count.y));
    assert.ok(filters.x + filters.width <= count.x,'Search count clears the filter button');
    assert.ok(Math.abs(filters.y + filters.height / 2 - count.y - count.height / 2) <= 2);

    const results = page.locator('results-list');
    const trigger = results.locator('.lv-facet-trigger');
    const panel = results.locator('#filters-drawer-panel');
    await trigger.click();
    const drawer = await settledBox(panel);
    assert.ok(Math.abs(drawer.x + drawer.width - (width >= 750 ? width-16 : width)) < 2);
    const id = await panel.locator('input[type=checkbox][value="Serums"]').getAttribute('id');
    await panel.locator(`label[for="${id}"]`).click();
    await panel.getByRole('button',{name:'Apply filters'}).click();
    await page.waitForURL(url => url.searchParams.get('filter.p.product_type') === 'Serums');
    await refinements.waitFor({state:'hidden'});
    await page.goBack();
    await refinements.waitFor({state:'visible'});
   }
  } finally {
   await page.unroute(endpoint);
  }
 });
 await interaction('Predictive search loading, keyboard, empty and fallback states',async()=>{
  let serveSlow;
  const slowResponse = new Promise(resolve=>{serveSlow=resolve});
  await page.route('**/search/suggest?*',async route=>{
   const query=new URL(route.request().url()).searchParams.get('q');
   if(query==='slow') await slowResponse;
   if(query==='offline'){await route.fulfill({status:503});return}
   const fixture=query==='unknown'?'search-empty.html':'search-matches.html';
   await route.fulfill({contentType:'text/html',body:await fs.readFile(path.join(root,'preview','fixtures',fixture),'utf8')});
  });
  await page.route('**/search?*',async route=>{
   const query=new URL(route.request().url()).searchParams;
   const body=query.has('section_id')?await fs.readFile(path.join(root,'preview','fixtures','search-recent.html'),'utf8'):'<!doctype html><title>Full search QA</title>';
   await route.fulfill({contentType:'text/html',body});
  });
  try{
   await open('search-overlay',1440);
   const inline = page.locator('[data-search-inline]');
   const inlineField = inline.getByRole('combobox');
   const popup = inline.locator('.lv-search-panel__popup');
   const sharedProducts = page.locator('template[data-lv-search-idle-products]');
   const countSharedProducts = () => sharedProducts.evaluate(node => node.content.querySelectorAll('.lv-page-search-result').length);
   assert.equal(await countSharedProducts(),4);
   assert.equal(await page.locator('template[data-lv-search-idle-template]').evaluateAll(nodes => nodes.every(node => !node.content.firstElementChild)),true);
   const fieldBox = await inlineField.boundingBox();
   await inlineField.click();
   await popup.waitFor();
   assert.equal(await popup.locator('.lv-search-panel__discovery').isVisible(),true);
   assert.equal(await popup.locator('[data-testid="products-list-default--inline"] .lv-page-search-result').count(),4);
   await inlineField.fill('serum');
   await inline.getByRole('option').first().waitFor();
   assert.deepEqual(await inlineField.boundingBox(),fieldBox);
   assert.equal(await page.locator('#search-modal-dialog').isVisible(),false);
   await inlineField.press('ArrowDown');
   assert.equal(await inlineField.getAttribute('aria-activedescendant'),'lv-search-option-0-inline');
   await page.keyboard.press('Control+k');
   assert.equal(await inlineField.inputValue(),'serum');
   await page.keyboard.press('Escape');
   await popup.waitFor({state:'hidden'});
   assert.equal(await inlineField.evaluate(element=>document.activeElement===element),true);
   assert.equal(await inlineField.inputValue(),'serum');

   await page.evaluate(()=>localStorage.setItem('viewedProducts','["9001"]'));
   const trigger=page.getByRole('button',{name:'Open fixture search'});
   const panel=page.locator('#search-modal-dialog');
   const field=panel.getByRole('combobox');
   const submit=panel.getByRole('button',{name:'See all results'});
   const state=name=>panel.locator(`[data-search-state="${name}"]`).waitFor();
   await trigger.click();
   await panel.waitFor();
   assert.equal(await field.evaluate(element=>document.activeElement===element),true);
   assert.equal(await panel.evaluate(element=>getComputedStyle(element).animationName),'none');
   assert.equal(await panel.locator('[data-testid="products-list-default--modal"] .lv-page-search-result').count(),4);
   assert.equal(await countSharedProducts(),4);
   await panel.getByRole('heading',{name:'Recently viewed'}).waitFor();
   await panel.locator('.recently-viewed-wrapper button').click();
   assert.equal(await page.evaluate(()=>localStorage.getItem('viewedProducts')),null);
   assert.equal(await field.evaluate(element=>document.activeElement===element),true);

   await field.fill('slow');
   await state('pending');
   assert.equal(await submit.isVisible(),true);
   await page.waitForFunction(()=>document.querySelector('#search-modal [role="status"]')?.textContent.includes('Searching'));
   await field.fill('serum');
   await state('results');
   serveSlow();
   assert.equal(await field.inputValue(),'serum');
   assert.equal(await field.getAttribute('aria-expanded'),'true');
   assert.equal(await panel.getByRole('option').count(),4);
   await field.press('ArrowDown');
   assert.equal(await field.getAttribute('aria-activedescendant'),'lv-search-option-0');
   await page.keyboard.press('Tab');
   assert.equal(await field.getAttribute('aria-activedescendant'),null);
   assert.equal(await panel.getByRole('button',{name:'Clear',exact:true}).evaluate(element=>document.activeElement===element),true);
   await page.keyboard.press('Escape');
   await panel.waitFor({state:'hidden'});
   assert.equal(await trigger.evaluate(element=>document.activeElement===element),true);

   await page.setViewportSize({width:390,height:844});
   await page.evaluate(()=>localStorage.setItem('viewedProducts','["9001"]'));
   await trigger.click();
   await panel.waitFor();
   assert.equal(await field.inputValue(),'');
   const drawerBox=await settledBox(panel);
   assert.equal(Math.round(drawerBox.width),390);
   assert.equal(Math.round(drawerBox.x),0);
   await panel.getByRole('heading',{name:'Recently viewed'}).waitFor();
   const idleGroups=panel.locator('.lv-search-panel__workspace .predictive-search-results__title, .lv-search-panel__workspace .lv-search-shortcuts__title');
   assert.deepEqual(await idleGroups.allTextContents().then(groups=>groups.map(label=>label.trim())),['You might like','Popular searches','Trending','Recently viewed']);
   const backgroundScroll=await page.evaluate(()=>window.scrollY);
   await page.mouse.move(200,650);
   await page.mouse.wheel(0,360);
   await page.waitForFunction(()=>document.querySelector('#search-modal-dialog .lv-search-panel__body').scrollTop>0);
   assert.equal(await page.evaluate(()=>window.scrollY),backgroundScroll);
   await panel.locator('.lv-search-panel__close').click();
   await panel.waitFor({state:'hidden'});
   assert.equal(await trigger.evaluate(element=>document.activeElement===element),true);
   await trigger.click();
   await panel.waitFor();
   await field.fill('serum');
   await state('results');
   const mobileCard = panel.locator('.lv-search-product-matches .resource-card').first();
   assert.equal(await mobileCard.evaluate(element=>getComputedStyle(element).display),'grid');
   assert.match(await panel.locator('.lv-search-product-matches .lv-page-search-vendor').first().innerText(),/^QA /i);
   await page.evaluate(()=>{
    Object.defineProperty(visualViewport,'height',{configurable:true,value:355});
    visualViewport.dispatchEvent(new Event('resize'));
   });
   assert.equal(await panel.getByRole('heading',{name:'Recently viewed'}).count(),0);
   assert.equal(await panel.locator('.lv-search-product-matches [data-lv-quick-view]').count(),0);
   await page.waitForFunction(()=>{
    const panel=document.querySelector('#search-modal-dialog');
    const item=panel.querySelector('.predictive-search-results__card--product .resource-card__title');
    const submit=panel.querySelector('.lv-search-panel__submit');
    const card=item?.closest('.resource-card');
    return card && getComputedStyle(card).display==='grid' &&
      submit.getBoundingClientRect().bottom<=visualViewport.height;
   });
   const footerBox = await submit.boundingBox();
   await panel.locator('.lv-search-panel__body').evaluate(element=>element.scrollTop=element.scrollHeight);
   assert.deepEqual(await submit.boundingBox(),footerBox);
   await page.evaluate(()=>{delete visualViewport.height;visualViewport.dispatchEvent(new Event('resize'))});
   await field.fill('unknown');
   await state('empty');
   const recovery=panel.locator('.predictive-search-results__no-results');
   assert.equal(await recovery.getByRole('heading').textContent(),'No results found for "unknown"');
   assert.equal(await recovery.getByRole('link',{name:'Shop skincare'}).getAttribute('href'),'/preview/collection.html');
   assert.equal(await recovery.getByRole('link',{name:'Shop all beauty',exact:true}).isVisible(),true);
   assert.equal(await field.inputValue(),'unknown');
   assert.equal(await submit.isVisible(),true);
   await field.fill('offline');
   await state('unavailable');
   await page.evaluate(()=>{
    Object.defineProperty(visualViewport,'height',{configurable:true,value:525});
    visualViewport.dispatchEvent(new Event('resize'));
   });
   await page.waitForFunction(()=>{
    const submit=document.querySelector('.lv-search-panel__submit');
    return submit.getBoundingClientRect().bottom<=visualViewport.height;
   });
   await page.evaluate(()=>{delete visualViewport.height;visualViewport.dispatchEvent(new Event('resize'))});
   assert.match(await panel.locator('.lv-search-panel__error').textContent(),/Suggestions are unavailable/);
   await submit.click();
   await page.waitForURL(url=>url.pathname==='/search'&&url.searchParams.get('q')==='offline');
   assert.equal(new URL(page.url()).searchParams.get('options[prefix]'),'last');
   assert.deepEqual(errors,[]);
  }finally{
   serveSlow();
   await page.unroute('**/search/suggest?*');
   await page.unroute('**/search?*');
  }
 });
 await interaction('Long search queries keep the results heading compact',async()=>{
  const query = 'Niacinamide 10 TXA 4 Serum for Brightening and Dark Spots';
  for (const width of [320, 1440]) {
   await open('search-long-query', width);
   const header = page.locator('.lv-page-search-head--results');
   assert.equal(await header.getByRole('heading', { name: 'Search results', exact: true }).count(), 1);
   assert.equal(await header.getByRole('searchbox').inputValue(), query);
   assert.ok((await header.boundingBox()).height < 170);
  }
 });
 await interaction('Search results recover from empty queries and active filters',async()=>{
  await open('search-no-matches',390);
  const recovery=page.locator('.lv-page-search-empty');
  assert.equal(await recovery.getByRole('heading').innerText(),'No results found for "lip & cheek"');
  assert.equal(await recovery.getByRole('link',{name:'Shop skincare'}).getAttribute('href'),'/preview/collection.html');
  assert.equal(await page.locator('main input[name="q"]').inputValue(),'lip & cheek');
  await open('search-filtered-empty',390);
  assert.equal(await recovery.getByRole('heading').innerText(),'No products match these filters');
  const clear=recovery.getByRole('link',{name:'Clear filters',exact:true});
  const reset=new URL(await clear.getAttribute('href'),origin);
  assert.equal(reset.pathname,'/search');
  assert.deepEqual(Object.fromEntries(reset.searchParams),{type:'product',q:'lip & cheek','options[prefix]':'last',sort_by:'price-ascending'});
 });
 await interaction('Desktop header search submits a native GET without JavaScript',async()=>{
  const plain = await browser.newPage({viewport:{width:1440,height:900},javaScriptEnabled:false});
  try{
   await plain.route('**/search?*',route=>route.fulfill({contentType:'text/html',body:'<!doctype html><title>Search QA</title>'}));
   await plain.goto(origin+'/preview/search-overlay.html');
   const field = plain.locator('#lv-header-search');
   await field.fill('lip colour');
   await field.press('Enter');
   await plain.waitForURL(url=>url.pathname==='/search'&&url.searchParams.get('q')==='lip colour');
   const params=new URL(plain.url()).searchParams;
   assert.equal(params.get('type'),'product');
   assert.equal(params.get('options[prefix]'),'last');
  }finally{
   await plain.close();
  }
 });
 await interaction('hero next/previous and reduced motion',async()=>{
  await open('carousel',390,844);
  const hero=page.locator('lv-hero').first();
  assert.ok(await hero.locator('[data-lv-hero-slide]').count()>=4);
  await hero.locator('[data-lv-hero-go="1"]').click();
  await page.waitForFunction(()=>document.querySelector('[data-lv-hero-go="1"]')?.getAttribute('aria-pressed')==='true');
  await hero.locator('[data-lv-hero-go="0"]').click();
  await page.waitForFunction(()=>document.querySelector('[data-lv-hero-go="0"]')?.getAttribute('aria-pressed')==='true');
 });
 await interaction('mega menu destinations are distinct and the department rail compacts on scroll',async()=>{
  for(const width of [390,1440]){
   await open('navigation',width,850);
   const header=page.locator('#header-component');
   const navigation=header.locator('.lv-desktop-navigation');
   const menuTrigger=page.locator(width < 750 ? '.lv-mobile-bar [data-lv-dialog="lv-menu-dialog"]' : '#header-component .lv-mobile-menu-trigger button');
   const menu=page.locator('#lv-menu-dialog[open]');
   const scrollTo=top=>page.evaluate(top=>{
    const target=innerWidth>=990?document.querySelector('.page-wrapper'):document.scrollingElement;
    target.scrollTop=top;
   },top);
   await navigation.waitFor();
   const expanded=(await header.boundingBox()).height;
   await scrollTo(320);
   await header.and(page.locator('[data-scroll-direction="down"]')).waitFor();
   await page.waitForFunction(()=>Number(document.querySelector('#header-component').style.getPropertyValue('--lv-nav-reveal')) < .01);
   assert.equal(await navigation.evaluate(e=>e.inert),true);
   const compactHeight=(await header.boundingBox()).height;
   assert.ok(compactHeight < expanded - 25);
   await menuTrigger.click();
   await menu.waitFor();
   await page.keyboard.press('Escape');
   await menu.waitFor({state:'hidden'});
   assert.equal(await menuTrigger.evaluate(e=>e===document.activeElement),true);
   await menuTrigger.blur();
   await scrollTo(210);
   await header.and(page.locator('[data-scroll-direction="up"]')).waitFor();
   await page.waitForFunction(()=>!document.querySelector('#header-component .lv-desktop-navigation').inert);
   assert.ok((await header.boundingBox()).height > compactHeight + 25);
   await scrollTo(0);
   if(width<992)continue;
   const more=navigation.getByText('More',{exact:true});
   await more.press('ArrowDown');
   const morePanel=navigation.locator('details[open] .lv-mega-shop');
   await morePanel.waitFor();
   const urls=await morePanel.locator('a[href]').evaluateAll(links=>links.map(link=>link.href));
   assert.equal(new Set(urls).size,urls.length);
   assert.equal(await morePanel.getByText('Skincare',{exact:true}).count(),0);
   assert.equal(await morePanel.getByText('Beauty Tools',{exact:true}).count(),0);
   assert.equal(await morePanel.getByText('New Arrivals',{exact:true}).count(),1);
   assert.match(await morePanel.locator('.lv-mega-tile img').first().getAttribute('src'),/product-4\.svg/);
   assert.equal(await morePanel.locator('.lv-mega-tile__media--pair img').count(),2);
   await page.keyboard.press('Escape');
   const skincare=navigation.locator('summary').filter({hasText:'Skincare'});
   await skincare.press('ArrowDown');
   const panel=navigation.locator('details[open] .lv-mega-department');
   const hrefs=await panel.locator('.lv-mega-department__links a[href]').evaluateAll(links=>links.map(link=>link.getAttribute('href')));
   assert.equal(new Set(hrefs).size,hrefs.length);
  }
 });
 await interaction('department panels and drawer-to-search handoff',async()=>{
  await open('navigation',1440,900);
  const skincare=page.locator('.lv-department-nav details > summary').filter({hasText:'Skincare'});
  const makeup=page.locator('.lv-department-nav details > summary').filter({hasText:'Makeup'});
  const header=page.locator('#header-component');
  const headerHeight=(await header.boundingBox()).height;
  await skincare.press('ArrowDown');
  const mega=page.locator('.lv-department-nav details[open] .lv-mega-department');
  await mega.waitFor();
  assert.equal(await mega.getByRole('link',{name:'All Skin Care',exact:true}).evaluate(el=>el===document.activeElement),true);
  await page.keyboard.press('Tab');
  assert.equal(await mega.getByRole('link',{name:'Cleansers'}).evaluate(el=>el===document.activeElement),true);
  assert.equal(await mega.getByRole('link',{name:'Dark Spots',exact:true}).count(),0);
  assert.equal(await mega.getByRole('link',{name:'Niacinamide',exact:true}).count(),0);
  assert.equal(await mega.getByRole('link',{name:'Ingredient Guide'}).count(),0);
  assert.equal(await mega.getByRole('link',{name:'Build Your Routine'}).count(),0);
  assert.equal(await mega.getByRole('link',{name:'Cleansing Oils',exact:true}).isVisible(),true);
  const sunscreen=mega.locator('.lv-mega-features').getByRole('link',{name:'Sunscreen',exact:true});
  assert.equal(await sunscreen.getAttribute('href'),'/collections/sunscreen');
  assert.match(await sunscreen.locator('img').getAttribute('src'),/product-2\.svg$/);
  assert.equal(await mega.locator('.lv-mega-features a').count(),1);
  assert.ok((await sunscreen.boundingBox()).width<=388);
  await mega.getByRole('link',{name:'Cleansing Oils',exact:true}).hover();
  assert.equal(await sunscreen.isVisible(),true);
  await page.keyboard.press('Escape');
  assert.equal(await skincare.evaluate(el=>el===document.activeElement),true);
  await makeup.hover();
  const blush=mega.locator('.lv-mega-features').getByRole('link',{name:'Blush',exact:true});
  await blush.waitFor();
  assert.equal(await blush.getAttribute('href'),'/collections/blush');
  assert.equal(await mega.getByRole('link',{name:'Find Your Shade',exact:true}).count(),0);
  assert.equal(await mega.locator('.lv-mega-features a').count(),1);
  assert.equal((await header.boundingBox()).height,headerHeight);
  await page.locator('#lv-header-search').focus();
  await mega.waitFor({state:'hidden'});
  for(const [label,child,path,featurePath] of [
   ['Hair & Body','Haircare','/preview/collection.html?category=Haircare','/collections/haircare'],
   ['Fragrance','Eau de Parfum','/search?type=product&q=title%3A%22eau+de+parfum%22','/collections/body-mist-accessories'],
   ['Shop by Concern','Dark Spots','/collections/dark-spot-skincare','/collections/dry-skin-skincare'],
   ['Ingredients','Niacinamide','/collections/niacinamide-skincare','/collections/niacinamide-skincare'],
  ]){
   const summary=page.locator('.lv-department-nav > li > details > summary').and(page.getByText(label,{exact:true}));
   await summary.press('ArrowDown');
   const popup=summary.locator('..').locator('.lv-mega-panel');
   const shortcut=popup.getByRole('link',{name:child,exact:true});
   const feature=popup.locator('.lv-mega-features a');
   assert.equal(await shortcut.getAttribute('href'),path);
   assert.equal(await feature.count(),1);
   assert.equal(await feature.getAttribute('href'),featurePath);
   assert.ok((await feature.boundingBox()).width<=388);
   await shortcut.hover();
   assert.equal(await feature.getAttribute('href'),featurePath);
   await page.keyboard.press('Escape');
  }
  const concernMenu=page.locator('.lv-department-nav summary').and(page.getByText('Shop by Concern',{exact:true}));
  await concernMenu.press('ArrowDown');
  assert.equal(await concernMenu.locator('..').getByRole('link',{name:'Skin Concern Guide'}).count(),0);
  await page.keyboard.press('Escape');
  await page.locator('.lv-department-nav summary').and(page.getByText('Brands',{exact:true})).press('ArrowDown');
  const brands=page.locator('.lv-department-nav details[open] .lv-mega-panel');
  assert.equal(new URL(await brands.getByRole('link',{name:'Purito',exact:true}).getAttribute('href'),origin).searchParams.get('q'),'Purito');
  assert.equal(await brands.getByRole('link',{name:'MAC',exact:true}).getAttribute('href'),'/collections/vendors?q=Mac');
  assert.equal(await brands.locator('.lv-mega-features a').getAttribute('href'),'/collections/vendors?q=Cerave');
  assert.ok(await brands.locator('.lv-mega-title[href="/preview/brands.html"]').isVisible());
  await page.keyboard.press('Escape');
  await open('navigation',390,844);
  await page.locator('.lv-mobile-bar [data-lv-dialog="lv-menu-dialog"]').click();
  const mobileMenu=page.locator('#lv-menu-dialog');
  const mobileRoot=mobileMenu.locator('#lv-sm-home');
  assert.equal(await mobileRoot.locator('[data-lv-sm-push][aria-expanded="true"]').count(),0);
  for(const [section,links] of [
   ['Skincare',['Cleansing Oils']],['Fragrance',['Eau de Parfum']],
   ['Shop by Concern',['Dryness']],['Ingredients',['Hyaluronic Acid']],
   ['Brands',['MAC']],['Beauty Tools',['Brush Sets']],['More ways to shop',['Digital Gift Card']],
  ]){
   for(const name of links) assert.equal(await mobileRoot.getByRole('link',{name,exact:true}).count(),0,name);
   await mobileRoot.getByRole('button',{name:section,exact:true}).click();
   for(const name of links) assert.equal(await mobileMenu.locator('[data-lv-sm-panel]:visible').getByRole('link',{name,exact:true}).isVisible(),true,name);
   await mobileMenu.locator('[data-lv-sm-back]').click();
  }
  const concernTrigger=mobileMenu.locator('#lv-sm-home').getByRole('button',{name:'Shop by Concern'});
  await concernTrigger.click();
  const concerns=mobileMenu.locator('#lv-sm-concerns');
  assert.equal(await concerns.getByRole('link',{name:'Acne',exact:true}).getAttribute('href'),'/collections/acne-prone-skincare');
  assert.equal(await concerns.getByRole('link',{name:'Skin Concern Guide'}).count(),0);
  assert.equal(await concerns.getByRole('link',{name:'Dryness',exact:true}).locator('img').count(),1);
  await mobileMenu.locator('[data-lv-sm-back]').click();
  assert.equal(await concernTrigger.evaluate(e=>e===document.activeElement),true);
  await mobileMenu.locator('#lv-sm-home').getByRole('button',{name:'Ingredients',exact:true}).click();
  assert.equal(await mobileMenu.locator('#lv-sm-ingredients').getByRole('link',{name:'Niacinamide',exact:true}).getAttribute('href'),'/collections/niacinamide-skincare');
  await mobileMenu.locator('[data-lv-sm-back]').click();
  await mobileMenu.locator('#lv-sm-home [data-lv-sm-push="lv-sm-cat-1"]').click();
  const mobileDepartment=mobileMenu.locator('#lv-sm-cat-1');
  assert.equal(await mobileDepartment.getByRole('link',{name:'Ingredient Guide'}).count(),0);
  assert.equal(await mobileDepartment.getByRole('link',{name:'Cleansing Oils',exact:true}).locator('img').count(),1);
  const mobileDepartmentArtwork=mobileDepartment.getByRole('link',{name:'Explore Skincare'}).locator('img');
  assert.equal(await mobileDepartmentArtwork.count(),1);
  assert.match(await mobileDepartmentArtwork.getAttribute('src'),/lv-category-skincare-editorial\.webp$/);
  assert.equal(await mobileDepartment.getByRole('link',{name:'Cleansers'}).count(),1);
  await mobileMenu.locator('[data-lv-sm-back]').click();
  await mobileMenu.locator('[data-lv-sm-search]').click();
  await mobileMenu.waitFor({state:'hidden'});
  await page.locator('#search-modal-dialog[open]').waitFor();
  assert.equal(await page.locator('#cmdk-input').evaluate(el=>el===document.activeElement),true);
  await page.keyboard.press('Escape');
  await page.locator('#search-modal-dialog').waitFor({state:'hidden'});
 });
 await interaction('More groups Shop, Gifts, and Explore with one featured banner',async()=>{
  async function verifyMore(panel) {
   const groups = [
    ['Shop', [['Best Sellers','/collections/best-sellers'],['Under ৳1,500','/collections/under-1500']]],
    ['Gifts', [['Gift Sets','/collections/gift-picks'],['Digital Gift Card','/products/lavishta-gift-card']]],
    ['Explore', [['Beauty Journal','/blogs/beauty-journal'],['Beauty Edits','/pages/campaigns']]],
   ];
   for (const [name, expected] of groups) {
    const heading=panel.getByRole('heading',{name,exact:true});
    await heading.waitFor();
    const links=heading.locator('..').getByRole('link');
    assert.deepEqual(await links.evaluateAll(items=>items.map(link=>[link.textContent.trim(),link.getAttribute('href')])),expected);
   }
   assert.equal(await panel.getByRole('link').count(),7);
   const banner=panel.getByRole('link',{name:'New Arrivals',exact:true});
   assert.equal(await banner.getAttribute('href'),'/preview/collection.html?department=new-arrivals');
   assert.match(await banner.locator('img').first().getAttribute('src'),/product-4\.svg/);
   assert.equal(await panel.getByRole('link').last().getAttribute('href'),await banner.getAttribute('href'));
  }
  await open('navigation',1440,900);
  const more=page.locator('.lv-department-nav summary').and(page.getByText('More',{exact:true}));
  await more.press('ArrowDown');
  await verifyMore(more.locator('..').locator('.lv-mega-shop'));
  await open('navigation',390,844);
  await page.locator('.lv-mobile-bar [data-lv-dialog="lv-menu-dialog"]').click();
  const mobileMenu=page.locator('#lv-menu-dialog');
  const moreMobile=mobileMenu.locator('#lv-sm-shop');
  await moreMobile.waitFor({state:'hidden'});
  await mobileMenu.locator('#lv-sm-home [data-lv-sm-push="lv-sm-shop"]').click();
  await verifyMore(moreMobile);
 });
 await interaction('side menu navigation, brand filter, keyboard and focus restoration',async()=>{
  await open('index',390,844);
  const trigger=page.locator('.lv-mobile-bar [data-lv-dialog="lv-menu-dialog"]');
  await trigger.click();
  const menu=page.locator('#lv-menu-dialog');
  await menu.waitFor();
  assert.equal(await menu.evaluate(el=>el.open),true);
  assert.equal(await trigger.getAttribute('aria-expanded'),'true');
  assert.equal(await menu.locator('[data-lv-sm-close]').evaluate(el=>el===document.activeElement),true);
  const shop=menu.locator('#lv-sm-home [data-lv-sm-push="lv-sm-shop"]');
  const collections=menu.locator('#lv-sm-home [data-lv-sm-push="lv-sm-collections"]');
  await collections.click();
  const skincare=menu.locator('#lv-sm-collections [data-lv-sm-push]').first();
  await skincare.click();
  assert.equal(await menu.locator('#lv-sm-fallback-1').isVisible(),true);
  assert.equal(await menu.locator('#lv-sm-collections').isVisible(),false);
  assert.equal(await menu.locator('#lv-sm-fallback-1 h2').evaluate(el=>el===document.activeElement),true);
  const escapeTo=async control=>{
   await page.keyboard.press('Escape');
   await control.and(page.locator(':focus')).waitFor({timeout:5000});
   assert.equal(await menu.evaluate(el=>el.open),true);
  };
  await escapeTo(skincare);
  await escapeTo(collections);
  await shop.click();
  await escapeTo(shop);
  const brands=menu.locator('#lv-sm-home [data-lv-sm-push="lv-sm-brands"]');
  assert.equal(await menu.locator('[data-lv-sm-brand]').count(),0,'Unopened brand panel should be inert');
  await brands.click();
  const brandList=menu.locator('#lv-sm-vendor-list');
  assert.ok(await brandList.locator('[data-lv-sm-brand]').count()>0,'Brand rows materialize on first open');
  await brandList.evaluate(list=>{
   const template=list.querySelector('[data-lv-sm-brand]');
   for(let index=0;index<34;index++){
    const row=template.cloneNode(true);
    row.dataset.lvSmBrand='QA test vendor '+index;
    row.querySelector('a').textContent=row.dataset.lvSmBrand;
    list.append(row);
   }
   list.closest('[data-lv-sm-scroll]').scrollTop=700;
  });
  const brandSearch=menu.locator('[data-lv-sm-brand-search]');
  const brandScroll=await brandSearch.evaluate(input=>{
   const scroller=input.closest('[data-lv-sm-scroll]');
   const controls=input.closest('.lv-sm-brand-controls');
   return {top:scroller.scrollTop,delta:controls.getBoundingClientRect().top-scroller.getBoundingClientRect().top,scrollHeight:scroller.scrollHeight,clientHeight:scroller.clientHeight,position:getComputedStyle(controls).position,padding:parseFloat(getComputedStyle(scroller).paddingBlockStart)};
  });
  assert.ok(brandScroll.top>500 && brandScroll.position==='sticky' && Math.abs(brandScroll.delta-brandScroll.padding)<=1, 'Sticky brand search remains at scrollport padding: '+JSON.stringify(brandScroll));
  await brandSearch.fill('QA Atelier');
  assert.equal(await brandSearch.evaluate(input=>input.closest('[data-lv-sm-scroll]').scrollTop),0);
  assert.equal(await menu.locator('[data-lv-sm-brand]:visible').count(),1);
  await menu.locator('[data-lv-sm-brand-search]').fill('no-such-brand-xyz');
  assert.equal(await menu.locator('[data-lv-sm-no-brands]').isVisible(),true);
  await menu.locator('[data-lv-sm-brand-search]').fill('');
  await menu.locator('[data-lv-sm-letter="E"]').click();
  assert.equal(await menu.locator('[data-lv-sm-brand]:visible').count(),1);
  await escapeTo(brands);
  await page.keyboard.press('Escape');
  await page.waitForFunction(()=>!document.querySelector('#lv-menu-dialog')?.open);
  assert.equal(await trigger.evaluate(el=>el===document.activeElement),true);
  assert.equal(await trigger.getAttribute('aria-expanded'),'false');
  await trigger.click();
  await shop.click();
  await page.setViewportSize({width:1440,height:900});
  // The compact sitewide header deliberately keeps the drawer available on
  // desktop. Resize closes it only when its original trigger becomes hidden.
  await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
  if(await trigger.isVisible() && await menu.evaluate(el=>el.open)){
   assert.equal(await trigger.getAttribute('aria-expanded'),'true');
   await page.keyboard.press('Escape'); // return from the child panel
   await page.keyboard.press('Escape'); // close the root drawer
   await menu.waitFor({state:'hidden'});
   assert.equal(await trigger.evaluate(el=>el===document.activeElement),true);
  }else{
   await menu.waitFor({state:'hidden'});
  }
  assert.equal(await trigger.getAttribute('aria-expanded'),'false');
  await open('index',1440,900);
  await page.emulateMedia({reducedMotion:'no-preference'});
  try {
   const desktop=page.locator('.lv-nav-list--desktop > li > .lv-nav-disclosure').first();
   const summary=desktop.locator(':scope > summary');
   const panel=desktop.locator('.lv-mega-panel');
   await summary.press('ArrowDown');
   await page.waitForFunction(()=>document.querySelector('.lv-mega-panel')?.contains(document.activeElement));
   const panelBox=await panel.locator('.lv-mega-shell').boundingBox();
   assert.ok(panelBox&&panelBox.width>=1320&&panelBox.width<=1342);
   await page.keyboard.press('Escape');
   await page.waitForFunction(()=>!document.querySelector('.lv-nav-list--desktop > li > .lv-nav-disclosure')?.open);
   assert.equal(await summary.evaluate(el=>el===document.activeElement),true);

   await summary.hover();
   await page.waitForFunction(()=>document.querySelector('.lv-nav-list--desktop > li > .lv-nav-disclosure')?.open);
   await page.setViewportSize({width:990,height:900});
   await page.waitForFunction(()=>!document.querySelector('.lv-nav-list--desktop > li > .lv-nav-disclosure')?.open);
   const tabletMenu = page.locator('#header-component .lv-mobile-menu-trigger button');
   assert.equal(await tabletMenu.evaluate(el=>el===document.activeElement),true);
   await page.mouse.move(700,550);
   await page.setViewportSize({width:1440,height:900});
   assert.equal(await panel.isVisible(),false);
  } finally {
   await page.emulateMedia({reducedMotion:'reduce'});
  }
 });
 await interaction('persistent mobile navigation switches panels and keeps one header bag',async()=>{
  await open('mobile-bar',390,844);
  const bar=page.locator('.lv-mobile-bar');
  const shop=bar.locator('[data-lv-dialog="lv-menu-dialog"]');
  const profile=bar.locator('[data-lv-dialog="lv-profile"]');
  assert.deepEqual(await bar.locator('a').allInnerTexts(),['Home','Shop','Ask Ai','Rewards','Profile']);
  assert.equal(await bar.locator('[data-lv-cart]').count(),0);
  assert.equal(await page.locator('#header-component .lv-mobile-menu-trigger').isVisible(),false);
  await shop.click();
  await page.locator('#lv-menu-dialog[open] [data-lv-sm-push]:visible').first().click();
  await shop.click();
  assert.equal(await page.locator('#lv-menu-dialog').isVisible(),false);
  await shop.click();
  await profile.click();
  await page.locator('#lv-profile[open]').waitFor();
  assert.equal(await bar.locator('[data-lv-rewards]').getAttribute('href'),'#casa-home');
  assert.equal(await page.locator('#lv-profile .lv-profile-rewards').getAttribute('href'),'/pages/lavishta-rewards');
  assert.equal(await page.locator('#lv-menu-dialog').isVisible(),false);
  await shop.click();
  assert.equal(await page.locator('#lv-profile').isVisible(),false);
  await page.keyboard.press('Escape');
  await page.locator('#lv-menu-dialog').waitFor({state:'hidden'});
  assert.equal(await bar.isVisible(),true);
  assert.ok(await bar.evaluate(el=>el.getBoundingClientRect().bottom===innerHeight));
  await page.setViewportSize({width:320,height:680});
  const label=page.locator('.lv-search-trigger-placeholder:visible');
  await page.evaluate(()=>document.fonts.ready);
  await settledBox(label);
  assert.ok(await label.evaluate(el=>el.scrollWidth<=el.clientWidth));
 });
 const installChatFixture=()=>{
   customElements.define('shopify-chat',class extends HTMLElement {
    constructor(){
     super();
     this.attachShadow({mode:'open'}).innerHTML='<div part="dialog" style="position:fixed;inset-inline:0"><input type="text"></div>';
    }
    show(){this.setAttribute('open','');this.shadowRoot.querySelector('input').focus();}
    close(){this.removeAttribute('open');}
   });
 };
 await interaction('Rewards toggles the existing Casa popup and switches directly to other tabs',async()=>{
  await open('mobile-bar',360,800);
  await page.evaluate(installChatFixture);
  await page.evaluate(()=>{
   const root=document.getElementById('casa-widget');
   root.innerHTML='<div class="casa_popup-cover"></div><div class="casa_page"><button aria-haspopup="dialog">Rewards</button></div>';
   const cover=root.firstElementChild;
   const style=document.createElement('style');
   style.textContent='.casa_popup-open{position:fixed;inset:0;height:580px!important;max-height:unset!important;z-index:2147483000}';
   document.head.append(style);
   root.querySelector('button').onclick=()=>{
    cover.classList.add('open');
    cover.innerHTML='<div class="casa_popup-open" role="dialog"></div>';
   };
   cover.onclick=()=>{cover.classList.remove('open');cover.replaceChildren();};
  });
  const bar=page.locator('.lv-mobile-bar');
  const rewards=bar.locator('[data-lv-rewards]');
  const popup=page.locator('.casa_popup-open');
  assert.equal(await page.locator('#casa-widget button').isVisible(),false);
  for(const target of ['[data-lv-rewards]','[data-lv-chat]','[data-lv-dialog="lv-menu-dialog"]','[data-lv-dialog="lv-profile"]']){
   if(target==='[data-lv-chat]')await page.setViewportSize({width:320,height:568});
   await rewards.click();
   await popup.waitFor({timeout:3000});
   assert.equal(await rewards.getAttribute('aria-expanded'),'true');
   assert.equal((await popup.boundingBox()).height,(await bar.boundingBox()).y);
   await bar.locator(target).click();
   assert.equal(await popup.count(),0);
   assert.equal(await rewards.getAttribute('aria-expanded'),'false');
   if(target!=='[data-lv-rewards]')assert.equal(await bar.locator(target).getAttribute('aria-expanded'),'true');
  }
  assert.equal(new URL(page.url()).hash,'');
 });
 await interaction('Tabs stay pinned during scrolling, hide for typing and return after keyboard dismissal',async()=>{
  await open('mobile-bar',320,690);
  await page.evaluate(installChatFixture);
  const nav=page.locator('.lv-mobile-bar');
  const ai=nav.locator('[data-lv-chat]');
  const shop=nav.locator('[data-lv-dialog="lv-menu-dialog"]');
  const profile=nav.locator('[data-lv-dialog="lv-profile"]');
  await ai.press('Enter');
  await page.evaluate(()=>{
   Object.defineProperties(visualViewport,{height:{configurable:true,value:630},offsetTop:{configurable:true,value:8}});
   visualViewport.dispatchEvent(new Event('resize'));
   visualViewport.dispatchEvent(new Event('scroll'));
  });
  const pinned=await settledBox(nav);
  assert.equal(pinned.y+pinned.height,690);
  await page.evaluate(()=>{
   Object.defineProperties(visualViewport,{height:{configurable:true,value:350},offsetTop:{configurable:true,value:16}});
   visualViewport.dispatchEvent(new Event('resize'));
  });
  await page.locator('body[data-lv-keyboard-open]').waitFor();
  assert.equal(await ai.getAttribute('aria-expanded'),'true');
  const chat=await page.locator('shopify-chat [part=dialog]').boundingBox();
  assert.equal(await nav.isVisible(),false);
  assert.ok(chat.y>=16 && chat.y+chat.height<=366 && chat.height>330);
  await page.evaluate(()=>{
   delete visualViewport.height;delete visualViewport.offsetTop;
   visualViewport.dispatchEvent(new Event('resize'));
  });
  await nav.waitFor({timeout:3000});
  assert.ok(await nav.locator('a').evaluateAll(links=>links.length===5 && links.every(a=>{
   const r=a.getBoundingClientRect();
   return r.width>=44 && r.height>=44 && a.contains(document.elementFromPoint(r.x+r.width/2,r.y+r.height/2));
  })));
  await shop.click();
  await page.locator('#lv-menu-dialog[open]').waitFor();
  assert.equal(await ai.getAttribute('aria-expanded'),'false');
  await ai.click();
  assert.equal(await page.locator('#lv-menu-dialog').isVisible(),false);
  await profile.click();
  await page.locator('#lv-profile[open]').waitFor();
  assert.equal(await ai.getAttribute('aria-expanded'),'false');
  await ai.click();
  await ai.click();
  assert.equal(await ai.getAttribute('aria-expanded'),'false');
  const after=await settledBox(nav);
  assert.equal(after.y+after.height,690);
  await shop.click();
  await page.locator('[data-lv-sm-push="lv-sm-brands"]').click();
  await page.locator('#lv-sm-brand-search').focus();
  await page.setViewportSize({width:320,height:395});
  await page.locator('body[data-lv-keyboard-open]').waitFor({timeout:3000});
  await page.setViewportSize({width:320,height:690});
  await nav.waitFor({timeout:3000});
  assert.equal(await page.locator('#lv-sm-brand-search').isVisible(),true);
 });
 await interaction('sticky purchase keeps long names and shades within the row above all five tabs',async()=>{
  await open('product-fixture',320,680);
  const dock=page.locator('.sticky-add-to-cart__bar');
  await dock.evaluate(el=>{
   el.dataset.stuck='true';
   el.inert=false;
   el.querySelector('.sticky-add-to-cart__title').textContent='LongName'.repeat(35);
   const variant=el.querySelector('.sticky-add-to-cart__variant');
   variant.style.display='';
   variant.textContent='ExtraLongShade'.repeat(18);
  });
  for(const width of [320,360,430]){
   await page.setViewportSize({width,height:680});
   const bar=await page.locator('.lv-mobile-bar').boundingBox();
   const row=await dock.boundingBox();
   const button=await dock.locator('[ref="addToCartButton"]').boundingBox();
   assert.ok(bar.height>=59 && row.height<=46 && Math.abs(row.y+row.height-bar.y)<1);
   assert.ok(button.height>=44 && button.x+button.width<=width);
   assert.equal(await dock.locator('.sticky-add-to-cart__price').isVisible(),false);
   assert.ok(await dock.locator('.sticky-add-to-cart__info > button').evaluateAll(items=>items.length===2&&items.every(e=>e.clientWidth>0&&e.scrollWidth>e.clientWidth&&getComputedStyle(e).textOverflow==='ellipsis')));
  }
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
 await interaction('confirmed plain cart removal can be undone once through the Ajax Cart API',async()=>{
  const mutations=[];
  await page.route('**/cart/add.js',async route=>{
   mutations.push({method:route.request().method(),body:route.request().postDataJSON()});
   await route.fulfill({json:{items:[{id:900100,quantity:2,product_title:'QA product',url:'/products/qa-product'}]}});
  });
  await page.route('**/preview/cart.js',route=>route.fulfill({json:{item_count:2,items:[{id:900100,quantity:2}]}}));
  try {
  await open('cart',390,844);
  await page.evaluate(()=>{
    const host=document.createElement('cart-items-component');host.dataset.sectionId='qa-cart-undo';document.querySelector('main').append(host);
    document.addEventListener('shopify:cart:lines-update',event=>{
      window.__qaUndoCart=event.promise.then(({cart})=>cart.totalQuantity);
    },{once:true});
    document.dispatchEvent(new CustomEvent('lv:cart-removed',{detail:{id:'900100',quantity:2,sectionId:'qa-cart-undo'}}));
  });
  const button=page.locator('.lv-cart-undo button').first();
  await button.click();
  await page.waitForFunction(()=>window.__qaUndoCart);
  assert.equal(await page.evaluate(()=>window.__qaUndoCart),2);
  assert.equal(mutations.length,1);
  assert.equal(mutations[0].method,'POST');
  assert.deepEqual(mutations[0].body.items,[{id:'900100',quantity:2}]);
  await page.waitForFunction(()=>!document.querySelector('.lv-cart-undo'));
  } finally {
   await page.unroute('**/cart/add.js');
   await page.unroute('**/preview/cart.js');
  }
 });
 await interaction('mobile quick view is reachable and closes back to the shopping rail',async()=>{
  await open('index',390,844);
  await page.locator('.lv-card__add[data-lv-quick-view]:visible').first().click({timeout:10000});
  const dialog=page.locator('#lv-quick-view-dialog');
  await dialog.locator('.lv-quick-view-content').waitFor();
  assert.equal(await dialog.evaluate(el=>el.open),true);
  assert.ok(await dialog.evaluate(el=>{
   const {left,right,bottom,top} = el.getBoundingClientRect();
   return Math.abs(left)<1 && Math.abs(right-innerWidth)<1 && top>0 && Math.abs(bottom-innerHeight)<1;
  }), 'Mobile Quick View fits the viewport and opens against the bottom edge');
  const layout = await dialog.evaluate(el=>{
   const image = el.querySelector('.lv-quick-image').getBoundingClientRect();
   const title = el.querySelector('.lv-quick-view-details h3').getBoundingClientRect();
   const buy = el.querySelector('.lv-quick-form [type="submit"]').getBoundingClientRect();
   return {imageWidth:image.width, sideBySide:title.left > image.right && title.top < image.bottom, buyBottom:buy.bottom};
  });
  assert.ok(layout.sideBySide && layout.imageWidth <= 110 && layout.buyBottom <= 844, 'Product summary and Add to bag fit in mobile Quick View');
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
  const card=page.locator('.lv-card:visible')
   .filter({has:page.locator('.lv-card__add[data-lv-quick-view]')}).first();
  const trigger=card.locator('.lv-card__add[data-lv-quick-view]');
  await card.locator('.lv-card__image').first().hover();
  await trigger.click({timeout:10000});
  const dialog=page.locator('#lv-quick-view-dialog');
  await dialog.locator('.lv-quick-view-content').waitFor();
  assert.equal(await dialog.evaluate(el=>el.open),true);
  await dialog.locator('[data-lv-close]').click();
  await page.waitForFunction(()=>!document.querySelector('#lv-quick-view-dialog')?.open);
 });
 await interaction('FAQ search and clear',async()=>{
  await open('faq',390,844);
  const input=page.locator('[data-lv-faq-input]');
  const results=page.locator('.lv-faq-results');
  const resultTop=()=>results.evaluate(el=>el.getBoundingClientRect().top-el.closest('lv-faq-search').getBoundingClientRect().top);
  const before=await resultTop();
  await input.fill('no-such-faq-xyz');
  await page.locator('[data-lv-faq-empty]').waitFor();
  assert.equal(await resultTop(),before,'The result count reserves its space when empty');
  assert.equal(await page.locator('[data-lv-faq-question]:visible').count(),0);
  await page.locator('[data-lv-faq-clear]').click();
  assert.ok(await page.locator('[data-lv-faq-question]:visible').count()>0);
 });
 await interaction('Delayed Brand and FAQ controls preserve the result layout',async()=>{
  for(const [name,asset,controls,results] of [
   ['brands','lavishta-beauty.js','[data-lv-brand-controls]','.lv-brand-list'],
   ['faq','lavishta-support.js','[data-lv-faq-tools]','.lv-faq-results'],
  ])for(const width of [390,1440]){
   await page.setViewportSize({width,height:844});
   const release=Promise.withResolvers();
   await page.route('**/assets/'+asset,async route=>{await release.promise;await route.continue();},{times:1});
   const geometry=()=>page.locator(results).evaluate(el=>{
    const rect=el.getBoundingClientRect();
    const scope=el.closest('lv-brand-directory, lv-faq-search').getBoundingClientRect();
    return [rect.x-scope.x,rect.y-scope.y,rect.width];
   });
   let before;
   try{
    await page.goto(origin+'/preview/'+name+'.html',{waitUntil:'commit'});
    await page.locator(controls+'[inert]').waitFor({state:'attached'});
    await page.waitForFunction(()=>[...document.querySelectorAll('link[rel="stylesheet"]')].every(link=>link.sheet));
    await page.evaluate(()=>document.fonts.ready.then(()=>{}));
    before=await geometry();
   }finally{release.resolve();}
   await page.locator(controls+':not([inert])').waitFor();
   assert.deepEqual(await geometry(),before,`${name} at ${width}px`);
  }
 });
 await interaction('Featured brand images keep their size before decoding',async()=>{
  for(const width of [390,1440]){
   await page.setViewportSize({width,height:844});
   const release=Promise.withResolvers();
   const image=page.locator('.lv-featured-brand__logo img').first();
   const geometry=()=>page.locator('.lv-featured-brand__logo').evaluateAll(media=>media.map(el=>{
    const {width,height}=el.getBoundingClientRect();
    return [width,height];
   }));
   const holdLogo=async route=>{await release.promise;await route.continue();};
   await page.route('**/assets/lv-brand-logo-*',holdLogo);
   let before;
   try{
    await page.goto(origin+'/preview/brands.html',{waitUntil:'commit'});
    await image.waitFor({state:'attached'});
    await image.scrollIntoViewIfNeeded();
    await page.waitForFunction(()=>[...document.querySelectorAll('link[rel="stylesheet"]')].every(link=>link.sheet));
    await page.evaluate(()=>document.fonts.ready.then(()=>{}));
    assert.equal(await image.evaluate(el=>el.complete),false);
    before=await geometry();
   }finally{
    release.resolve();
    await page.unroute('**/assets/lv-brand-logo-*',holdLogo);
   }
   await image.evaluate(el=>el.decode());
   assert.deepEqual(await geometry(),before,`Featured brand media at ${width}px`);
  }
 });
 await interaction('Delayed Finder filters preserve context placement',async()=>{
  const release=Promise.withResolvers();
  await page.route('**/preview/index.html?section_id=lv-finder',async route=>{
   await release.promise;
   await route.fulfill({contentType:'text/html',body:`<div class="lv-finder__fields">
    <label class="lv-finder-field"><span>Product type</span><select name="filter.p.product_type"><option value="">Any</option><option>Serum</option></select></label>
    <label class="lv-finder-field"><span>Brand</span><select name="filter.p.vendor"><option value="">Any</option><option>QA Atelier</option></select></label>
   </div>`});
  },{times:1});
  let before;
  const collection=page.locator('.lv-page-finder-context');
  try{
   await open('beauty-finder',390,844);
   await page.locator('[data-lv-finder-loading]').waitFor();
   await page.evaluate(()=>document.fonts.ready.then(()=>{}));
   before=(await collection.boundingBox()).y;
   assert.equal(await page.locator('[data-lv-finder-fallback]').isVisible(),true);
  }finally{release.resolve();}
  await page.locator('.lv-finder__fields select').first().waitFor();
  assert.equal((await collection.boundingBox()).y,before);
 });
 await interaction('Collection directory shows categories first and preserves optional carousel controls',async()=>{
  await open('list-collections',390,844);
  assert.equal(await page.locator('lv-catalog-carousel').count(),0);
  assert.ok(await page.locator('.lv-directory-finder .lv-directory-category').count() > 0);
  await open('list-collections-carousel',390,844);
  const position=page.locator('lv-catalog-carousel [data-lv-catalog-position]');
  await position.waitFor();
  const railHeight=()=>position.evaluate(el=>el.closest('lv-catalog-carousel').getBoundingClientRect().height);
  const before=await railHeight();
  await position.evaluate(el=>{el.hidden=true});
  assert.equal(await railHeight(),before);
 });
 await interaction('comparison mode discloses card actions without losing wishlist',async()=>{
  await open('index',1440); const card = page.locator('.lv-card:visible').first();
  assert.equal(await card.locator('.lv-card-compare').isVisible(),false);
  assert.equal(await card.locator('[data-lv-save]').isVisible(),true);
  await page.evaluate(()=>{const b=document.createElement('button');b.dataset.lvCompareMode='';b.textContent='Compare';b.setAttribute('aria-pressed','false');document.querySelector('main .lv-home-collection-shelf').before(b)});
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
 await interaction('Homepage concern cards and the ingredient guide link to dedicated collections',async()=>{
  await open('index',390,844);
  const concerns=page.getByRole('region',{name:'Shop by skin concern'});
  const ingredients=page.getByRole('region',{name:'Shop by ingredient',exact:true});
  const ingredientPaths=[
   '/collections/niacinamide-skincare','/collections/centella-skincare','/collections/ceramide-skincare',
   '/collections/hyaluronic-acid-skincare','/collections/vitamin-c-skincare','/collections/retinol-skincare',
  ];
  assert.deepEqual(await concerns.locator('li a').evaluateAll(links=>links.map(link=>link.pathname)),[
   '/collections/acne-prone-skincare','/collections/dark-spot-skincare','/collections/dry-skin-skincare','/collections/sensitive-skin-skincare',
   '/collections/oil-control-skincare','/collections/skin-barrier-skincare','/collections/dull-skin-skincare','/collections/pigmentation-skincare',
  ]);
  assert.deepEqual(await ingredients.locator('li a').evaluateAll(links=>links.map(link=>link.pathname)),ingredientPaths);
  assert.equal(await ingredients.getByRole('link',{name:'Ingredient guide'}).getAttribute('href'),'/preview/ingredients.html');
  assert.equal(await concerns.getByRole('link',{name:'Skin concern guide'}).getAttribute('href'),'/preview/skin-concerns.html');
  assert.equal(await concerns.locator('img.lv-home-skin__art').count(),8);
  assert.equal(await ingredients.locator('img.lv-home-skin__art').count(),6);
  await page.setViewportSize({width:1440,height:900});
  const concernRow=await concerns.boundingBox();
  const ingredientRow=await ingredients.boundingBox();
  assert.ok(ingredientRow.y>=concernRow.y+concernRow.height);
  assert.equal(ingredientRow.width,concernRow.width);
  await open('ingredients',390,844);
  assert.deepEqual(await page.locator('.lv-page-ingredient-grid .lv-ingredient__shop').evaluateAll(links=>links.map(link=>link.pathname)),ingredientPaths);
  assert.equal(await page.locator('.lv-ingredient__image--artwork').count(),6);
  await open('skin-concerns',390,844);
  const directory=page.getByRole('region',{name:'Shop by concern',exact:true});
  assert.equal(await directory.locator('.lv-ingredient__image--artwork').count(),8);
  assert.equal(await directory.getByRole('link',{name:'Uneven tone',exact:true}).getAttribute('href'),'/collections/pigmentation-skincare');
  await page.getByRole('navigation',{name:'Jump to a skin concern'}).getByRole('link',{name:'Dry skin'}).press('Enter');
  assert.equal(await directory.locator('article:target').evaluate(el=>el===document.activeElement),true);
 });
 await interaction('Brand and ingredient directories provide direct keyboard navigation',async()=>{
  await open('brands',390,844);
  const input=page.locator('[data-lv-brand-search]');
  const start=page.url();
  await input.press('Enter');
  assert.ok(await page.locator('[data-lv-brand-letter="all"]').evaluate(el=>document.activeElement===el));
  await input.fill('QA Atelier');
  await input.press('Escape');
  assert.equal(await input.inputValue(),'');
  assert.equal(page.url(),start);
  assert.equal(await page.locator('a[href^="#BrandDirectory-"]').count(),0);
  await open('ingredients',390,844);
  const index=page.getByRole('navigation',{name:'Jump to an ingredient'});
  await index.getByRole('link',{name:'Niacinamide'}).press('Enter');
  const card=page.locator('.lv-page-ingredient-grid > article:target');
  await card.waitFor();
  assert.equal(await card.evaluate(el=>document.activeElement===el),true);
  await card.getByRole('link',{name:/Ingredient guide/}).click();
  await page.waitForURL('**/ingredient-detail.html');
  await page.locator('.lv-ingredient-detail-content').getByRole('heading',{name:'QA ingredient guide'}).waitFor();
  assert.equal(await page.getByRole('link',{name:'Shop this ingredient'}).getAttribute('href'),'/preview/index.html');
  await page.getByRole('link',{name:'All ingredients'}).click();
  await page.waitForURL('**/ingredients.html');
 });
 await interaction('session search history and differences-only comparison',async()=>{
  await open('interactions',1440);
  await page.evaluate(()=>{
   localStorage.setItem('lavishta:v1:compare','["qa-beauty-0","qa-beauty-1"]');
   sessionStorage.setItem('lavishta:session:search-history:v1','["serum"]');
  });
  await open('interactions',1440);
  const searchHistory=page.locator('main lv-search-history');
  await searchHistory.getByRole('link',{name:'serum',exact:true}).waitFor();
  await searchHistory.locator('[data-lv-clear-history]').click();
  assert.equal(await page.evaluate(()=>sessionStorage.getItem('lavishta:session:search-history:v1')),null);
  const toggle=page.locator('.lv-comparison-toggle');
  await toggle.waitFor();
  const before=await page.locator('.lv-comparison-table tbody tr:visible').count();
  await toggle.click();
  const after=await page.locator('.lv-comparison-table tbody tr:visible').count();
  assert.ok(after>0&&after<before);
  await toggle.click();assert.equal(await page.locator('.lv-comparison-table tbody tr:visible').count(),before);
 });
 await interaction('Back restores scroll before the cross-page transition and respects reduced motion', async()=>{
  for (const reducedMotion of ['no-preference', 'reduce']) {
   const navigationContext = await browser.newContext({viewport:{width:1280,height:720}, reducedMotion});
   try {
    // Exercise navigation motion even on CI runners with few virtual CPUs.
    await navigationContext.addInitScript(() => {
     Object.defineProperty(navigator, 'hardwareConcurrency', {value: 8});
     Object.defineProperty(navigator, 'deviceMemory', {value: 8});
    });
    const navigationPage = await navigationContext.newPage();
    const source = origin + '/preview/navigation-source.html';
    const destination = origin + '/preview/navigation-destination.html';
    const expectedTop = 640;
    await navigationPage.goto(source);
    await navigationPage.locator('.page-wrapper').evaluate((wrapper, top) => wrapper.scrollTo({top, behavior:'instant'}), expectedTop);
    const followLink = async () => {
     await navigationPage.evaluate(() => window.qaNavigationFinished);
     await navigationPage.getByRole('link', {name:'Open next page'}).evaluate(link => link.focus({preventScroll:true}));
     await navigationPage.keyboard.press('Enter');
     await navigationPage.waitForURL(destination);
    };
    const snapshot = () => navigationPage.waitForFunction(() => window.qaNavigationSnapshot).then(handle => handle.jsonValue());
    await followLink();
    const types = reducedMotion === 'reduce' ? [] : ['page-navigation'];
    assert.deepEqual(await snapshot(), {types, scrollTop:0});
    await navigationPage.goBack({waitUntil:'domcontentloaded'});
    await navigationPage.waitForURL(source,{waitUntil:'domcontentloaded'});
    assert.equal(navigationPage.url(), source);
    if (reducedMotion === 'no-preference') assert.deepEqual(await snapshot(), {types, scrollTop:expectedTop});
    else assert.deepEqual((await snapshot()).types, types);
    await navigationPage.waitForFunction(top => document.querySelector('.page-wrapper').scrollTop === top, expectedTop);
    if (reducedMotion === 'reduce') continue;

    await followLink();
    await navigationPage.setViewportSize({width:390,height:720});
    for (let visit = 0; visit < 2; visit++) {
     await navigationPage.goBack({waitUntil:'domcontentloaded'});
     await navigationPage.waitForURL(source,{waitUntil:'domcontentloaded'});
     assert.equal((await snapshot()).scrollTop, expectedTop);
     if (visit === 0) await followLink();
    }
   } finally {
    await navigationContext.close();
   }
  }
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
    await mobile.locator('.lv-mobile-bar [data-lv-dialog="lv-menu-dialog"]').tap();
    await menu.waitFor();
    assert.ok(await menu.evaluate(el=>el.open));
    assert.ok(await mobile.evaluate(()=>window.lvQATouchStarts>0),'Menu tap must deliver a touch event');
    await menu.locator('#lv-sm-home [data-lv-sm-push="lv-sm-collections"]').tap({timeout:6000});
    await menu.locator('[data-lv-sm-back]').tap();
    assert.equal(await menu.locator('#lv-sm-home').isVisible(),true);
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
    await mobile.goto(origin+'/preview/mobile-bar.html',{waitUntil:'load'});
    await mobile.evaluate(installChatFixture);
    await mobile.locator('[data-lv-chat]').tap();
    await mobile.locator('shopify-chat[open] [part=dialog]').waitFor({timeout:6000});
    await mobile.evaluate(()=>{
     Object.defineProperty(visualViewport,'height',{configurable:true,value:390});
     visualViewport.dispatchEvent(new Event('resize'));
    });
    await mobile.locator('body[data-lv-keyboard-open]').waitFor();
    assert.equal(await mobile.locator('.lv-mobile-bar').isVisible(),false);
    await mobile.evaluate(()=>{
     delete visualViewport.height;
     visualViewport.dispatchEvent(new Event('resize'));
    });
    await mobile.locator('.lv-mobile-bar').waitFor({timeout:3000});
    await mobile.locator('.lv-mobile-bar [data-lv-dialog="lv-profile"]').tap();
    await mobile.locator('#lv-profile[open]').waitFor({timeout:6000});
    assert.equal(await mobile.locator('shopify-chat[open]').count(),0);
    assert.deepEqual(pageErrors,[]);
    await mobileContext.close();
   }finally{await mobileBrowser.close();}
  });
 }
}catch(error){report.failures.push(error.stack||error.message)}
finally{await browser?.close();await new Promise(resolve=>server.close(resolve));await fs.writeFile(path.join(output,'report.json'),JSON.stringify(report,null,2)+'\n')}
console.log(JSON.stringify({pages:report.pages.length,interactions:report.interactions,deviceChecks:report.deviceChecks,accessibilityFindings:report.pages.reduce((n,p)=>n+p.accessibility.length,0),accessibilityRules:[...new Set(report.pages.flatMap(p=>p.accessibility.map(v=>v.id)))],performance:report.performance,accessibilityExamples:[...new Map(report.pages.flatMap(p=>p.accessibility.map(v=>[v.id+JSON.stringify(v.nodes),{page:p.name,id:v.id,nodes:v.nodes}]))).values()].slice(0,12),failures:report.failures},null,2));
assert.equal(report.failures.length,0,'Browser fixture regressions; see preview/browser-report/report.json');
