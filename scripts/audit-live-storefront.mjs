import fs from 'node:fs/promises';
import path from 'node:path';
import { chromium, devices } from 'playwright';

const url=new URL(process.argv[2]||'https://lavishta-com-j0ytmxdw.myshopify.com/');
if(url.protocol!=='https:'||url.username||url.password||!['lavishta-com-j0ytmxdw.myshopify.com','lavishta.com','www.lavishta.com'].includes(url.hostname))throw Error('Only the approved public Lavishta storefront can be audited');
url.search='';url.hash='';
const output=path.resolve(import.meta.dirname,'../preview/browser-report');
await fs.mkdir(output,{recursive:true});
const report={scope:'Anonymous read-only public storefront observations; may be a different deployed revision. No account, checkout, customer or cart interaction.',pages:[],blocked:false};
const browser=await chromium.launch({headless:true});
try{
  const context=await browser.newContext({...devices['Pixel 7'],reducedMotion:'no-preference'});
  await context.addInitScript(()=>{
    window.lvLiveAudit={lcp:0,cls:0,longTaskMs:0,shifts:[]};
    let first=0,last=0,score=0;
    for(const type of ['largest-contentful-paint','layout-shift','longtask']){
      try{new PerformanceObserver(list=>{for(const e of list.getEntries()){
        const a=window.lvLiveAudit;
        if(type==='largest-contentful-paint')a.lcp=e.startTime;
        if(type==='longtask')a.longTaskMs+=e.duration;
        if(type==='layout-shift'&&!e.hadRecentInput){
          if(e.startTime-last>1000||e.startTime-first>5000){first=e.startTime;score=0}
          last=e.startTime;score+=e.value;a.cls=Math.max(a.cls,score);
          if(a.shifts.length<30)a.shifts.push({value:e.value,sources:(e.sources||[]).map(s=>({tag:s.node?.nodeName,app:Boolean(s.node?.closest?.('.vizup-app,.jdgm-widget,.lv-vizup-reels'))}))});
        }
      }}).observe({type,buffered:true})}catch{}
    }
  });
  // No HTTP write requests: prevent tracking POSTs, cart writes and other
  // state changes; disclose that this is a constrained performance probe.
  await context.route('**/*',route=>{
    const request=route.request();
    if(!['GET','HEAD','OPTIONS'].includes(request.method()))return route.abort();
    return route.continue();
  });
  const page=await context.newPage();
  const visit=async(target,kind)=>{
    const response=await page.goto(target,{waitUntil:'domcontentloaded',timeout:60000});
    await page.waitForTimeout(3000);
    const result=await page.evaluate(()=>{
      const domains={};
      for(const e of performance.getEntriesByType('resource')){
        const parsed=new URL(e.name);if(!/^https?:$/.test(parsed.protocol))continue;
        const key=parsed.hostname;const row=domains[key]??={requests:0,reportedTransferBytes:0,reportedDecodedBytes:0,scripts:0,media:0,durationMs:0};
        row.requests++;row.reportedTransferBytes+=e.transferSize;row.reportedDecodedBytes+=e.decodedBodySize;row.scripts+=Number(e.initiatorType==='script');row.media+=Number(['video','audio'].includes(e.initiatorType)||/\.(mp4|webm|m3u8)$/.test(parsed.pathname));row.durationMs+=e.duration;
      }
      return {password:location.pathname==='/password'||Boolean(document.querySelector('form[action*="/password"]')),dom:document.querySelectorAll('*').length,app:{vizupRoots:document.querySelectorAll('.vizup-app').length,videoThumbnails:document.querySelectorAll('.viz-video-thumbnail').length,reviewWidgets:document.querySelectorAll('.jdgm-widget').length},domains,metrics:window.lvLiveAudit};
    });
    report.pages.push({kind,status:response?.status(),host:new URL(page.url()).hostname,...result});
    return result;
  };
  const home=await visit(url.href,'homepage');
  if(home.password){report.blocked=true;report.reason='Password-protected storefront; no authentication attempted'}
  else{
    const product=await page.locator('a[href*="/products/"]').evaluateAll(links=>links.map(a=>new URL(a.href,location.href)).find(u=>u.origin===location.origin&&/\/products\/[^/]+$/.test(u.pathname))?.href||null);
    if(product)await visit(product,'product');
    else report.note='No same-origin product link available in the public homepage.';
  }
}catch(error){report.blocked=true;report.reason=String(error.message).split('\n')[0].slice(0,240)}
finally{await browser.close()}
await fs.writeFile(path.join(output,'live-app-audit.json'),JSON.stringify(report,null,2));
console.log(JSON.stringify(report,null,2));
