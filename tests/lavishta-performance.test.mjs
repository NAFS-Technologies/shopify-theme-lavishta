import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile, readdir } from 'node:fs/promises';
import { Liquid } from 'liquidjs';
import { createFragmentCache } from '../assets/lavishta-fragment-cache.js';
import { frameTask } from '../assets/lavishta-frame.js';
import { commonStyles, commonBundle, buildCommonStyles, compactCss } from '../scripts/build-style-bundle.mjs';

test('common CSS is reproducible, retains every source in order, and is loaded once', async () => {
  const assets = new URL('../assets/', import.meta.url);
  const sources = new Map(await Promise.all(commonStyles.map(async name => [name, await readFile(new URL(name, assets), 'utf8')])));
  const bundle = await readFile(new URL(commonBundle, assets), 'utf8');
  assert.equal(bundle, buildCommonStyles(name => sources.get(name)));
  assert.ok(Buffer.byteLength(bundle) < [...sources.values()].reduce((sum, source) => sum + Buffer.byteLength(source), 0));
  const layout = await readFile(new URL('../layout/theme.liquid', import.meta.url), 'utf8');
  assert.equal(layout.split("render 'lv-shared-styles'").length,2);
  assert.ok(!layout.includes(commonBundle));
  for (const name of commonStyles) assert.ok(!layout.includes("'" + name + "'"), name);
  assert.equal(compactCss('.x  { content: "a   b"; }'), '.x { content: "a   b"; }');
});
test('relative Lavishta module imports resolve to current Shopify asset versions', async () => {
  const assets = new URL('../assets/', import.meta.url);
  const names = (await readdir(assets)).filter(name => name.endsWith('.js'));
  const sources = await Promise.all(names.map(name => readFile(new URL(name, assets), 'utf8')));
  const modules = new Set(sources.flatMap(source =>
    [...source.matchAll(/from ['"]\.\/(lavishta-[a-z-]+\.js)['"]/g)].map(match => match[1])
  ));
  assert.ok(modules.has('lavishta-refinement-model.js'));
  assert.ok(modules.has('lavishta-frame.js'));

  const source = await readFile(new URL('../snippets/scripts.liquid', import.meta.url), 'utf8');
  const template = source.slice(source.indexOf('{%- comment'), source.indexOf('</script>') + 9);
  const engine = new Liquid();
  const assetURL = name => '//example.myshopify.com/cdn/shop/t/8/assets/' + name + '?v=20261201';
  engine.registerFilter('asset_url', assetURL);
  engine.registerFilter('json', value => JSON.stringify(value));
  const html = await engine.parseAndRender(template);
  const map = JSON.parse(html.match(/<script type="importmap">([\s\S]*?)<\/script>/)[1]);
  for (const name of modules) assert.equal(map.imports[assetURL(name).split('?')[0]], assetURL(name), name);
});

test('fragment cache shares inflight work and retains the request for remaining readers', async () => {
  const cache = createFragmentCache();
  let resolve, requestSignal, calls = 0;
  const load = signal => { calls++; requestSignal = signal; return new Promise(done => { resolve = done; }); };
  const first = new AbortController(), second = new AbortController();
  const a = cache.read('serum', load, { signal: first.signal });
  const b = cache.read('serum', load, { signal: second.signal });
  assert.equal(calls, 1);
  first.abort();
  await assert.rejects(a, { name: 'AbortError' });
  assert.equal(requestSignal.aborted, false);
  resolve('fragment');
  assert.equal(await b, 'fragment');
  assert.equal(await cache.read('serum', load), 'fragment');
  assert.equal(calls, 1);
});
test('last reader cancels the network and a late response cannot populate the cache', async () => {
  const cache = createFragmentCache();
  let signal, resolve;
  const controller = new AbortController();
  const reading = cache.read('serum', s => { signal = s; return new Promise(done => { resolve = done; }); }, { signal: controller.signal });
  controller.abort();
  await assert.rejects(reading, { name: 'AbortError' });
  assert.equal(signal.aborted, true);
  resolve('stale');
  await new Promise(done => setImmediate(done));
  assert.equal(cache.peek('serum'), undefined);
  assert.equal(await cache.read('serum', async () => 'fresh'), 'fresh');
});
test('fragment cache expires aliases, bounds its entries and bypasses saved-list data for purchase', async () => {
  let clock = 0, calls = 0;
  const cache = createFragmentCache({ ttlMs: 100, maxEntries: 3, now: () => clock, aliases: value => [value.handle] });
  const load = async () => ({ handle: 'canonical', version: ++calls });
  await cache.read('old', load);
  assert.equal(cache.peek('canonical').version, 1);
  clock = 50;
  assert.equal((await cache.read('old', load)).version, 1);
  clock = 101;
  assert.equal(cache.peek('canonical'), undefined);
  assert.equal((await cache.read('old', load)).version, 2);
  assert.equal((await cache.read('old', load, { fresh: true })).version, 3);
  assert.equal(cache.peek('canonical'), undefined);
  for (const handle of ['a','b','c','d']) await cache.read(handle, async () => ({handle}));
  assert.equal(cache.peek('a'), undefined);
  assert.equal(cache.peek('d').handle, 'd');
});
test('frame task runs once for a burst of events and cancels pending work', () => {
  let callback, calls = 0, requested = 0, cancelled = 0;
  const task = frameTask(() => calls++, { request: fn => { callback = fn; return ++requested; }, cancel: () => cancelled++ });
  task(); task(); task();
  assert.equal(requested, 1);
  callback();
  assert.equal(calls, 1);
  task(); task.cancel();
  assert.equal(cancelled, 1);
  task(); callback();
  assert.equal(calls, 2);
});

test('campaign scheduling wakes only at valid eligibility boundaries', async () => {
  const { nextCampaignDelay } = await import('../assets/lavishta-refinement-model.js');
  const now = Date.parse('2026-12-01T12:00:00Z');
  assert.equal(nextCampaignDelay([{start:'',end:''}], now), null);
  assert.equal(nextCampaignDelay([{start:'invalid',end:'2026-12-01T12:01:00Z'}],now),null);
  assert.equal(nextCampaignDelay([{start:'2026-12-01T12:01:00Z',end:'2026-12-01T12:02:00Z'}],now),60000);
  assert.equal(nextCampaignDelay([{start:'',end:'2026-12-01T12:00:00Z'}],now),null);
  assert.equal(nextCampaignDelay([{start:'2030-01-01T00:00:00Z'}],now),2147483647);
});

test('inactive tab panels and the fullscreen product viewer are inert until activated', async () => {
  const [tabs, collections, home, gallery, viewer] = await Promise.all([
    'sections/lv-product-tabs.liquid','sections/lv-home-collection-tabs.liquid','assets/lavishta-home.js','snippets/product-media-gallery-content.liquid','assets/zoom-dialog.js'
  ].map(name => readFile(new URL('../'+name,import.meta.url),'utf8')));
  for (const source of [tabs,collections]) {
    assert.match(source,/template data-lv-tab-template/);
    assert.match(source,/data-lv-tab-fallback/);
  }
  assert.match(home,/deferred\.replaceWith\(deferred\.content\)/);
  assert.match(gallery,/template data-lv-viewer-template/);
  assert.match(viewer,/#ensureViewer\(\)/);
});

test('optional component loading is presence-based and deduplicated', async () => {
  const {createComponentLoader} = await import('../assets/lavishta-component-loader.js');
  const calls=[];
  const loader=createComponentLoader([{selector:'lv-discovery-finder',url:'discovery.js'},{selector:'video-background-component',url:'video.js'}],async url=>calls.push(url));
  const root={querySelector: selector=>selector==='lv-discovery-finder'?{}:null};
  await Promise.all([loader.prepare(root),loader.prepare(root)]);
  assert.deepEqual(calls,['discovery.js']);
  await loader.prepare({matches: selector=>selector==='video-background-component'});
  assert.deepEqual(calls,['discovery.js','video.js']);
});
test('rail monitor shares one geometry read and one scroll subscription', async () => {
  const {createRailMonitor} = await import('../assets/lavishta-frame.js');
  let subscribeCount=0,unsubscribed=0,scroll,reads=0,a=0,b=0;
  const rail={children:[],get clientWidth(){reads++;return 100},scrollWidth:300,scrollLeft:30,addEventListener(type,callback){subscribeCount++;scroll=callback},removeEventListener(){unsubscribed++}};
  const frame=callback=>{const schedule=()=>callback();schedule.cancel=()=>{};return schedule};
  const monitor=createRailMonitor({Resize:null,frame});
  const offA=monitor.subscribe(rail,()=>a++);
  const offB=monitor.subscribe(rail,()=>b++);
  assert.equal(subscribeCount,1);
  const before=reads;scroll();
  assert.equal(reads-before,1);assert.equal(a,2);assert.equal(b,2);
  offA();assert.equal(unsubscribed,0);offB();assert.equal(unsubscribed,1);
});
test('route CSS variants retain unrestricted rules and exclude only verified exclusive selectors', async () => {
  const {optimizeStylesheet,routeNames,routeBundleName}=await import('../scripts/route-styles.mjs');
  const source=".x { color: red; } body[data-lv-page='index'] .hero { color: blue; } .lv-home-faq__answer { color: green; } .x:not(.lv-home-faq) { color: black; } .lv-page-bag-drawer { color: pink; } @media (min-width: 750px) { .lv-page-bag { display: grid; } .x { display: block; } }";
  const cart=optimizeStylesheet(source,'cart');
  assert.match(cart,/\.x\{color:red/);
  assert.doesNotMatch(cart,/data-lv-page='index'/);
  assert.doesNotMatch(cart,/\.lv-home-faq__answer/);
  assert.match(cart,/\.x:not\(\.lv-home-faq\)/);
  assert.match(cart,/\.lv-page-bag-drawer/);
  assert.match(cart,/\.lv-page-bag\{display:grid/);
  assert.doesNotMatch(optimizeStylesheet(source,'index'),/\.lv-page-bag\{display:grid/);
  const {planSharedStyles,stylesForRoute,renderStyleLoader}=await import('../scripts/shared-styles.mjs');
  const plan=planSharedStyles(await readFile(new URL('../assets/'+commonBundle,import.meta.url),'utf8'));
  const manifest=JSON.parse(await readFile(new URL('../scripts/style-manifest.json',import.meta.url),'utf8'));
  assert.deepEqual(manifest,plan.chunks.map(({asset,routes})=>({asset,routes})));
  assert.equal(await readFile(new URL('../snippets/lv-shared-styles.liquid',import.meta.url),'utf8'),renderStyleLoader(manifest));
  for(const chunk of plan.chunks) assert.equal(await readFile(new URL('../assets/'+chunk.asset,import.meta.url),'utf8'),chunk.css);
  assert.ok(plan.duplicateRules>0);
  assert.ok(plan.chunks.length<=7);
  assert.deepEqual(stylesForRoute(manifest,'unknown'),manifest.map(chunk=>chunk.asset));
  const home=stylesForRoute(manifest,'index'), product=stylesForRoute(manifest,'product');
  assert.ok(home.some(asset=>product.includes(asset)));
  assert.ok(new Set([...home,...product]).size<home.length+product.length);
  assert.deepEqual(stylesForRoute(manifest,'index',true),manifest.map(chunk=>chunk.asset));
});

test('native quick shop preview snapshots expire and share a bounded document cache',async()=>{
  const {createPreviewCache}=await import('../assets/lavishta-fragment-cache.js');
  let now=0;
  const cache=createPreviewCache({ttlMs:15,maxEntries:2,now:()=>now});
  cache.set('a','old');cache.set('b','second');
  assert.equal(cache.get('a'),'old');cache.set('c','third');
  assert.equal(cache.get('b'),undefined);
  now=16;assert.equal(cache.get('a'),undefined);
  cache.set('c','fresh');cache.clear();assert.equal(cache.get('c'),undefined);
});

test('rail monitor observes asynchronously inserted children and releases removed ones',async()=>{
  const {createRailMonitor}=await import('../assets/lavishta-frame.js');
  let changed,seen=[],removed=[],updates=0,disconnected=false;
  const rail={children:[],clientWidth:100,scrollWidth:100,scrollLeft:0,addEventListener(){},removeEventListener(){}};
  const first={},second={};
  const monitor=createRailMonitor({Resize:class{observe(target){seen.push(target)}unobserve(target){removed.push(target)}},Mutate:class{constructor(fn){changed=fn}observe(){}disconnect(){disconnected=true}},frame:fn=>Object.assign(()=>fn(),{cancel(){}})});
  const off=monitor.subscribe(rail,()=>updates++,{children:true});
  rail.children=[first];rail.scrollWidth=240;changed();
  assert.ok(seen.includes(first));assert.equal(updates,2);
  rail.children=[second];changed();assert.ok(removed.includes(first));assert.ok(seen.includes(second));
  off();assert.equal(disconnected,true);assert.ok(removed.includes(second));
});
test('fragment byte ceiling, invalidation and stale in-flight reads remain bounded',async()=>{
  const cache=createFragmentCache({maxEntries:20,maxBytes:12,sizeOf:s=>s.length});
  await cache.read('a',async()=> '12345678');await cache.read('b',async()=> '12345678');
  assert.equal(cache.peek('a'),undefined);assert.equal(cache.peek('b'),'12345678');
  await cache.read('large',async()=> '0123456789012345');assert.equal(cache.peek('large'),undefined);
  let resolve;const pending=cache.read('stale',()=>new Promise(done=>resolve=done));
  cache.clear();resolve('old');await pending;
  assert.equal(cache.peek('stale'),undefined);assert.equal(cache.peek('b'),undefined);
});

test('source consolidation removes repeated identical declarations without discarding fallback values',async()=>{
  const {planSharedStyles}=await import('../scripts/shared-styles.mjs');
  const source='.item{color:red;padding:2px;} .item{color:blue;} .item{color:red;margin:1px;} @media(min-width:750px){.item{color:red;}}';
  const plan=planSharedStyles(source),css=plan.chunks.map(c=>c.css).join('');
  assert.equal(plan.duplicateDeclarations,1);
  assert.match(css,/\.item\{padding:2px;/);
  assert.match(css,/color:blue/);assert.match(css,/color:red;margin:1px/);
  assert.match(css,/@media\(min-width:750px\)/);
});

test('head graph respects inline and route conditions and resolves module aliases',async()=>{
  const {headAssetGraph}=await import('../scripts/asset-graph.mjs');
  const {fileURLToPath}=await import('node:url');
  const root=fileURLToPath(new URL('../assets/',import.meta.url));
  const scriptSource="{% if request.page_type == 'product' %}<script src=\"{{ 'lavishta-fragment-cache.js' | asset_url }}\"></script>{% endif %}";
  const layout="<head>{% if request.design_mode %}<script src=\"{{ 'lavishta-home.js' | asset_url }}\"></script>{% endif %}<script src=\"{{ 'lavishta-frame.js' | asset_url }}\"></script></head>";
  assert.deepEqual(headAssetGraph(root,scriptSource,layout,'index').entries,['lavishta-frame.js']);
  assert.deepEqual(headAssetGraph(root,scriptSource,layout,'product').entries,['lavishta-fragment-cache.js','lavishta-frame.js']);
});
