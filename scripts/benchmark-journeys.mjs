/** Comparable fixture-only shopping-journey benchmark.
 * Separate from axe/screenshot tests; local cache headers and codec are
 * controlled identically for baseline and candidate. No live customer data.
 */
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import { createServer } from 'node:http';
import { gzipSync } from 'node:zlib';
import { chromium, devices } from 'playwright';

const current=path.resolve(import.meta.dirname,'..');
const baseline=process.argv[2] ? path.resolve(process.argv[2]) : null;
if(!baseline)throw Error('Pass a rendered baseline repository directory');
const output=path.join(current,'preview','browser-report');
await fs.mkdir(output,{recursive:true});
const mime={'.html':'text/html; charset=utf-8','.css':'text/css; charset=utf-8','.js':'text/javascript; charset=utf-8','.svg':'image/svg+xml','.woff2':'font/woff2','.webp':'image/webp','.png':'image/png','.jpg':'image/jpeg','.jpeg':'image/jpeg'};
async function serve(root){
  const cache=new Map();
  const server=createServer(async(req,res)=>{
    try{
      const url=new URL(req.url,'http://localhost');
      if(req.method!=='GET'||!/^\/(assets|preview)\//.test(url.pathname)){res.writeHead(404);res.end();return}
      let file=path.resolve(root,'.'+decodeURIComponent(url.pathname));
      if(!file.startsWith(root+path.sep))throw Error('Invalid path');
      const id=url.searchParams.get('section_id');
      if(/^lv-tab-(card|available|editorial)-fragment(?:-[248])?$/.test(id||''))file=path.join(root,'preview','fixtures',id+'.html');
      if((await fs.stat(file)).isDirectory())file=path.join(file,/^lv-product-(card|compare|quick)-fragment$/.test(id||'')?id+'.html':'index.html');
      let entry=cache.get(file);
      if(!entry){const data=await fs.readFile(file),ext=path.extname(file);entry={data,ext,zip:['.css','.js','.html','.svg'].includes(ext)?gzipSync(data):null};cache.set(file,entry)}
      const {data,ext,zip}=entry;
      res.setHeader('Content-Type',mime[ext]||'application/octet-stream');
      res.setHeader('Cache-Control',ext==='.html'?'no-store':'public,max-age=31536000,immutable');
      // Avoid route interception: Playwright routing disables HTTP cache.
      // Limit the fixture to local assets and prevent real external requests.
      res.setHeader('Content-Security-Policy',"default-src 'self' data: blob:; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; font-src 'self' data:; connect-src 'self'; frame-src 'none'");
      const compressed=zip&&/\bgzip\b/.test(req.headers['accept-encoding']||'');
      if(compressed)res.setHeader('Content-Encoding','gzip');
      res.setHeader('Vary','Accept-Encoding');
      res.end(compressed?zip:data);
    }catch{res.writeHead(404);res.end()}
  });
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  return {origin:'http://127.0.0.1:'+server.address().port,close:()=>new Promise(resolve=>server.close(resolve))};
}
function observe(){
  window.lvBench={longTasks:[],lcp:0,cls:0,layoutShifts:[],sessionStart:0,lastShift:0,sessionValue:0};
  for(const type of ['longtask','largest-contentful-paint','layout-shift']){
    try{new PerformanceObserver(list=>{for(const e of list.getEntries()){
      if(type==='longtask')window.lvBench.longTasks.push(e.duration);
      if(type==='largest-contentful-paint')window.lvBench.lcp=e.startTime;
      if(type==='layout-shift'&&!e.hadRecentInput){
        const s=window.lvBench;
        if(e.startTime-s.lastShift>1000||e.startTime-s.sessionStart>5000){s.sessionStart=e.startTime;s.sessionValue=0}
        s.sessionValue+=e.value;s.lastShift=e.startTime;s.cls=Math.max(s.cls,s.sessionValue);
        if(s.layoutShifts.length<40)s.layoutShifts.push({time:e.startTime,value:e.value,sources:(e.sources||[]).map(source=>({tag:source.node?.nodeName,classes:typeof source.node?.className==='string'?source.node.className.slice(0,160):undefined}))});
      }
    }}).observe({type,buffered:true})}catch{}
  }
}
async function snapshot(page){
  return page.evaluate(()=>{
    const nav=performance.getEntriesByType('navigation')[0];
    const entries=performance.getEntriesByType('resource').filter(e=>{const url=new URL(e.name);return url.origin===location.origin&&/\.(css|js|woff2)$/.test(url.pathname)}).map(e=>({path:new URL(e.name).pathname,transfer:e.transferSize,decoded:e.decodedBodySize,encoded:e.encodedBodySize}));
    return {dom:document.querySelectorAll('*').length,htmlBytes:nav.decodedBodySize,htmlTransfer:nav.transferSize,load:nav.loadEventEnd,ttfb:nav.responseStart,fcp:performance.getEntriesByName('first-contentful-paint')[0]?.startTime??null,lcp:window.lvBench.lcp,cls:window.lvBench.cls,layoutShifts:window.lvBench.layoutShifts,longTasks:window.lvBench.longTasks.length,longTaskMs:window.lvBench.longTasks.reduce((s,v)=>s+v,0),entries};
  });
}
async function run(browser,origin,desktop=false){
  const context=await browser.newContext(desktop?{viewport:{width:1440,height:900},reducedMotion:'reduce'}:{...devices['Pixel 7'],reducedMotion:'reduce'});
  try{
    await context.addInitScript(observe);
    const page=await context.newPage(),errors=[];
    page.on('pageerror',error=>errors.push(error.message));
    const pages=[];
    for(const name of ['index','collection','product-fixture','search','cart','index']){
      await page.goto(origin+'/preview/'+name+'.html',{waitUntil:'load',timeout:90000});
      await page.waitForFunction(()=>document.documentElement.classList.contains('lv-commerce-ready'));
      await page.evaluate(()=>document.fonts.ready);
      // Sample in the same bounded quiet window, before any QA instrumentation.
      await page.waitForTimeout(500);
      pages.push({name,...await snapshot(page)});
    }
    assert.deepEqual(errors,[],'Fixture page errors during benchmark');
    const journey=pages.slice(0,3);
    const resources=new Map();
    for(const item of journey)for(const entry of item.entries)if(entry.path.endsWith('.css'))resources.set(entry.path,entry.decoded);
    const summary={uniqueCssBytes:[...resources.values()].reduce((a,b)=>a+b,0),uniqueCssUrls:resources.size,cssTransfer:journey.flatMap(p=>p.entries).filter(e=>e.path.endsWith('.css')).reduce((a,e)=>a+e.transfer,0),warmHomeTransfer:pages.at(-1).entries.reduce((a,e)=>a+e.transfer,0)};
    return {summary,pages};
  }finally{await context.close()}
}
async function slow(browser,origin){
  const context=await browser.newContext({...devices['Pixel 7'],reducedMotion:'no-preference'});
  try{
    await context.addInitScript(observe);
    const page=await context.newPage();
    const session=await context.newCDPSession(page);
    await session.send('Emulation.setCPUThrottlingRate',{rate:4});
    await session.send('Network.emulateNetworkConditions',{offline:false,latency:150,downloadThroughput:200000,uploadThroughput:100000});
    await page.goto(origin+'/preview/index-motion.html',{waitUntil:'load',timeout:90000});
    await page.waitForFunction(()=>document.documentElement.classList.contains('lv-commerce-ready'));
    await page.waitForTimeout(250);
    return await snapshot(page);
  }finally{await context.close()}
}
async function coverage(browser,origin){
  const page=await browser.newPage({...devices['Pixel 7'],reducedMotion:'reduce'});
  try{
    await page.coverage.startCSSCoverage({resetOnNavigation:false});
    await page.coverage.startJSCoverage({resetOnNavigation:false});
    await page.goto(origin+'/preview/index.html',{waitUntil:'load'});
    await page.waitForFunction(()=>document.documentElement.classList.contains('lv-commerce-ready'));
    const css=await page.coverage.stopCSSCoverage(),js=await page.coverage.stopJSCoverage();
    // CSS coverage supplies `ranges`; JS coverage supplies V8 function
    // ranges with execution counts, including nested uncovered blocks.
    const measure=entries=>entries.filter(e=>e.url.startsWith(origin+'/assets/')).map(e=>{
      const source=(e.text??e.source??'').length;
      const ranges=e.ranges?.map(r=>({start:r.start,end:r.end,count:1}))??
        (e.functions??[]).flatMap(f=>f.ranges.map(r=>({start:r.startOffset,end:r.endOffset,count:r.count})));
      const edges=[...new Set(ranges.flatMap(r=>[r.start,r.end]))].sort((a,b)=>a-b);
      let used=0;
      for(let i=1;i<edges.length;i++){
        const start=edges[i-1],end=edges[i];
        // V8 nested ranges override their enclosing function/block count.
        const inner=ranges.filter(r=>r.start<=start&&r.end>=end)
          .sort((a,b)=>(a.end-a.start)-(b.end-b.start)||b.count-a.count)[0];
        if(inner?.count>0)used+=end-start;
      }
      return {path:new URL(e.url).pathname,source,used};
    });
    return {css:measure(css),js:measure(js),note:'One fixture and state only. Not sufficient evidence to purge merchant CSS.'};
  }finally{await page.close()}
}
async function payloads(root){
  const read=async(file)=>{try{const data=await fs.readFile(path.join(root,'preview',file));return {bytes:data.length,gzip:gzipSync(data).length}}catch{return null}};
  const names=['index.html','product-fixture.html','products/qa-beauty-1/index.html','products/qa-beauty-1/lv-product-card-fragment.html','products/qa-beauty-1/lv-product-compare-fragment.html','products/qa-beauty-1/lv-product-quick-fragment.html','fixtures/lv-tab-card-fragment.html','fixtures/lv-tab-editorial-fragment.html'];
  return Object.fromEntries(await Promise.all(names.map(async n=>[n,await read(n)])));
}
const browser=await chromium.launch({headless:true});
const report={scope:'Same-run local Shopify-adapted fixtures; not production CWV. Timings are observations, not field claims.'};
try{
  for(const [name,root] of [['baseline',baseline],['candidate',current]]){
    const server=await serve(root);
    try{report[name]={mobile:await run(browser,server.origin),desktop:await run(browser,server.origin,true),throttled:await slow(browser,server.origin),coverage:await coverage(browser,server.origin),payloads:await payloads(root)}}finally{await server.close()}
  }
  await fs.writeFile(path.join(output,'journey-performance.json'),JSON.stringify(report,null,2));
  const compact=version=>({mobile:version.mobile.summary,desktop:version.desktop.summary,homepage:version.mobile.pages[0],pageMetrics:version.mobile.pages.map(p=>({name:p.name,dom:p.dom,htmlBytes:p.htmlBytes,lcp:p.lcp,cls:p.cls,longTaskMs:p.longTaskMs,layoutShifts:p.layoutShifts})),slowLoad:version.throttled.load,payloads:version.payloads});
  console.log(JSON.stringify({scope:report.scope,baseline:compact(report.baseline),candidate:compact(report.candidate)},null,2));
  const domCaps={index:2500,collection:1450,'product-fixture':1600,search:1450,cart:1100};
  for(const mode of ['mobile','desktop']){
    const base=report.baseline[mode],candidate=report.candidate[mode];
    assert.ok(candidate.summary.uniqueCssBytes<=base.summary.uniqueCssBytes*1.01,mode+' cross-page CSS must not regress');
    assert.ok(candidate.summary.cssTransfer<=base.summary.cssTransfer*1.05,mode+' cross-page CSS transfer regression');
    for(const page of candidate.pages){
      const previous=base.pages.find(p=>p.name===page.name);
      assert.ok(page.dom<=domCaps[page.name],mode+' '+page.name+' DOM budget: '+page.dom);
      // Guard material regressions rather than flaky differences of milliseconds
      // in shared runners. These are local fixtures, not field CWV.
      assert.ok(page.cls<=0.1,mode+' '+page.name+' CLS '+page.cls+' '+JSON.stringify(page.layoutShifts));
      assert.ok(page.lcp<=Math.max(2500,previous.lcp*1.5),mode+' '+page.name+' fixture LCP regression');
      assert.ok(page.longTaskMs<=Math.max(1800,previous.longTaskMs*1.75),mode+' '+page.name+' fixture long-task regression');
      const bytes=(page,type)=>page.entries.filter(e=>e.path.endsWith(type)).reduce((sum,e)=>sum+e.decoded,0);
      assert.ok(bytes(page,'.js')<=bytes(previous,'.js')*1.1+2000,mode+' '+page.name+' JS regression');
    }
  }
  assert.ok(report.candidate.throttled.load<=Math.max(6000,report.baseline.throttled.load*1.3),'Throttled mobile fixture load regressed');
}finally{await browser.close()}
