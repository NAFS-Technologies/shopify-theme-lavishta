import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile, readdir } from 'node:fs/promises';
import { Liquid } from 'liquidjs';
import { JSDOM } from 'jsdom';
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
  assert.equal(compactCss('.\\31  a  { content: "a /* b"; }'), '.\\31  a { content: "a /* b"; }');
  assert.equal(compactCss('/* detail */ .x/**/a { background: url(data:a;/*b*/c); }'), '.x/**/a { background: url(data:a;/*b*/c); }');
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
    assert.match(source,/<a\b[^>]+href="\{\{ block\.settings\.collection\.url/);
  }
  assert.match(home,/deferred\.replaceWith\(deferred\.content\)/);
  assert.match(gallery,/template data-lv-viewer-template/);
  assert.match(gallery, /data-lv-drag-module="{{ lv_drag_module }}"/);
  assert.match(viewer, /#ensureViewer\(\) \{[^}]+import\(module\)/);
  assert.match(viewer, /await this\.#dragReady/);
  assert.match(viewer, /this\.refs\.dialog\.open && target === this\.#currentZoom/);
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
  const {optimizeStylesheet,routeNames}=await import('../scripts/route-styles.mjs');
  const source=".x { color: red; } body[data-lv-page='index'] .hero { color: blue; } .lv-home-faq__answer { color: green; } .x:not(.lv-home-faq) { color: black; } .lv-page-bag-drawer { color: pink; } @media (min-width: 750px) { .lv-page-bag { display: grid; } .x { display: block; } }";
  const cart=optimizeStylesheet(source,'cart');
  assert.match(cart,/\.x\{color:red/);
  assert.doesNotMatch(cart,/data-lv-page='index'/);
  assert.doesNotMatch(cart,/\.lv-home-faq__answer/);
  assert.match(cart,/\.x:not\(\.lv-home-faq\)/);
  assert.match(cart,/\.lv-page-bag-drawer/);
  assert.match(cart,/\.lv-page-bag\{display:grid/);
  assert.doesNotMatch(optimizeStylesheet(source,'index'),/\.lv-page-bag\{display:grid/);
  const uncertain = `.x[data-example="body[data-lv-page='index']"] { color: red; } .domain[data-template='index'] { color: blue; } main[data-template^='pro'] { color: green; }`;
  assert.equal(optimizeStylesheet(uncertain, 'cart'), optimizeStylesheet(uncertain));
  const {planSharedStyles,stylesForRoute,renderStyleLoader}=await import('../scripts/shared-styles.mjs');
  const plan=planSharedStyles(await readFile(new URL('../assets/'+commonBundle,import.meta.url),'utf8'));
  const manifest=JSON.parse(await readFile(new URL('../scripts/style-manifest.json',import.meta.url),'utf8'));
  assert.deepEqual(manifest,plan.chunks.map(({asset,routes})=>({asset,routes})));
  assert.equal(await readFile(new URL('../snippets/lv-shared-styles.liquid',import.meta.url),'utf8'),renderStyleLoader(manifest));
  for(const chunk of plan.chunks) assert.equal(await readFile(new URL('../assets/'+chunk.asset,import.meta.url),'utf8'),chunk.css);
  assert.equal(plan.duplicateRules, 0, 'Authored styles should not contain duplicate rules');
  const sample = planSharedStyles('.x{color:red}.x{color:blue}.x{color:red}@media (hover:hover){.x{color:red}}');
  assert.equal(sample.duplicateRules, 1);
  assert.equal(sample.chunks.map(item=>item.css).join('').replace(/\s+/g,''), '.x{color:blue}.x{color:red}@media(hover:hover){.x{color:red}}');
  assert.ok(plan.chunks.length<=7);
  assert.deepEqual(stylesForRoute(manifest,'unknown'),manifest.map(chunk=>chunk.asset));
  for (const route of ['blog','article','404','list-collections','policy']) {
    assert.deepEqual(stylesForRoute(manifest,route),manifest.filter(chunk => !chunk.routes).map(chunk=>chunk.asset));
  }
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

test('browsing a product card prefetches only when its Choose Options button gets intent', async (t) => {
  const source = await readFile(new URL('../assets/product-card.js', import.meta.url), 'utf8');
  const { window } = new JSDOM(`
    <product-card>
      <a ref="productCardLink" href="/products/lipstick">Lipstick</a>
      <quick-add-component ref="quickAdd" data-quick-add-button="choose">
        <button class="quick-add__button--choose" aria-haspopup="dialog"><span>Choose Options</span></button>
      </quick-add-component>
    </product-card>`, { runScripts: 'outside-only', url: 'https://lavishta.test/' });
  t.after(() => window.close());
  window.eval(`
    const StandardEvents = { productSelect: 'product-select' };
    const SlideshowSelectEvent = { eventName: 'slideshow-select' };
    const mediaQueryLarge = new EventTarget();
    const isDesktopBreakpoint = () => true;
    const debounce = (callback) => callback;
    class ProductComponent extends HTMLElement {
      get refs() { return Object.fromEntries([...this.querySelectorAll('[ref]')].map(el => [el.getAttribute('ref'), el])); }
      connectedCallback() {}
      disconnectedCallback() {}
    }
    class VariantPicker extends HTMLElement {}
    ${source.replace(/^import .*\n/gm, '').replace(/^export /gm, '')}
  `);
  const link = window.document.querySelector('a');
  const quickAdd = window.document.querySelector('quick-add-component');
  const button = quickAdd.querySelector('button');
  const warm = t.mock.fn();
  quickAdd.prefetchQuickShop = warm;
  link.dispatchEvent(new window.PointerEvent('pointerover', { bubbles: true, pointerType: 'mouse' }));
  link.focus();
  button.dispatchEvent(new window.PointerEvent('pointerover', { bubbles: true, pointerType: 'touch' }));
  assert.equal(warm.mock.callCount(), 0);

  button.focus();
  button.querySelector('span').dispatchEvent(new window.PointerEvent('pointerover', {
    bubbles: true, pointerType: 'mouse', relatedTarget: button,
  }));
  assert.deepEqual(warm.mock.calls.map(call => call.arguments[0]), ['https://lavishta.test/products/lipstick']);
});

test('rail geometry batches all reads before visual writes and cancels removed subscribers', async () => {
  const {createRailMonitor}=await import('../assets/lavishta-frame.js');
  let scheduled,cancelled=0;
  const calls=[];
  const queue=callback=>{const task=()=>{scheduled=callback};task.cancel=()=>{scheduled=null;cancelled++};return task};
  const rail=name=>({children:[],get clientWidth(){calls.push('read '+name);return 100},scrollWidth:300,scrollLeft:0,addEventListener(){},removeEventListener(){}});
  const monitor=createRailMonitor({Resize:null,frame:queue,deferInitial:true});
  const a=monitor.subscribe(rail('a'),()=>calls.push('write a'));
  const b=monitor.subscribe(rail('b'),()=>calls.push('write b'));
  assert.deepEqual(calls,[]);
  scheduled();
  assert.deepEqual(calls,['read a','read b','write a','write b']);
  a.refresh();a();b();
  assert.equal(scheduled,null);
  assert.ok(cancelled);
});
test('native catalog rules are isolated to catalog routes and the PDP preloads a responsive image', async () => {
  const [layout,filters,list,asset,preload,gallery,campaign]=await Promise.all([
    'layout/theme.liquid','blocks/filters.liquid','snippets/list-filter.liquid','assets/lavishta-native-facets.css',
    'snippets/lv-critical-product-image.liquid','snippets/product-media-gallery-content.liquid','sections/lv-home-campaign-gallery.liquid'
  ].map(name=>readFile(new URL('../'+name,import.meta.url),'utf8')));
  assert.doesNotMatch(filters,/{% stylesheet %}/);
  assert.doesNotMatch(list,/{% stylesheet %}/);
  assert.ok(asset.includes('.facets'));
  const routeStyles = await readFile(new URL('../snippets/lv-route-styles.liquid', import.meta.url), 'utf8');
  assert.ok(layout.indexOf("render 'lv-route-styles', after_header: true") > layout.indexOf('content_for_header'));
  assert.match(routeStyles,/if request.design_mode or request.page_type == 'collection' or request.page_type == 'search' %}\s*{{ 'lavishta-native-facets.css'/);
  assert.ok(layout.indexOf("render 'lv-critical-product-image'") < layout.indexOf("render 'stylesheets'"));
  assert.match(preload,/media="\(max-width: 749px\)"[^>]+imagesizes=/);
  assert.match(preload,/selected_or_first_available_variant.featured_media/);
  assert.match(gallery,/240, 320, 352, 480, 640, 832, 960, 1080, 1200, 1600, 1920, 2560, 3840/);
  assert.match(campaign,/fetchpriority: partner_priority, preload: preload_partner/);
});

test('critical catalog preloads are bounded to the first page and the active empty cart', async () => {
  const [layout,source,card,cart,home]=await Promise.all([
    'layout/theme.liquid','snippets/lv-critical-catalog-image.liquid','blocks/_product-card.liquid',
    'snippets/lv-cart-collection-cards.liquid','sections/lv-home-campaign-gallery.liquid'
  ].map(name=>readFile(new URL('../'+name,import.meta.url),'utf8')));
  assert.ok(layout.indexOf("render 'lv-critical-catalog-image'") < layout.indexOf("render 'stylesheets'"));
  assert.match(source,/lv_first_page == 1/);
  assert.match(source,/collection\.handle != 'skincare'/);
  assert.match(source,/search\.results \| where: 'object_type', 'product' \| first/);
  assert.match(source,/request\.page_type == 'cart' and cart\.empty\?/);
  assert.match(card,/replace_first: 'sizes="auto, ', 'sizes="'/);
  assert.match(cart,/card_count == 0/);
  assert.match(cart,/loading: card_loading, fetchpriority: card_priority/);
  assert.match(home,/if third_image != blank\s+assign third_priority = 'high'/);
});

test('drawer artwork reads products only when the preferred images are missing', async () => {
  const source = await readFile(new URL('../snippets/lv-side-menu-row.liquid', import.meta.url), 'utf8');
  const artwork = source.match(/{% liquid[\s\S]*?%}/)[0] + '{{ menu_art }}';
  const liquid = new Liquid();
  let reads = 0;
  const menu_collection = {
    handle: 'makeup',
    image: 'collection',
    metafields: { custom: { lavishta_collection_artwork: { value: { image: { value: 'merchant' } } } } },
    get products() { reads++; return [{ featured_image: 'product' }]; },
  };
  const render = art => liquid.parseAndRender(artwork, { with_art: true, settings: {}, menu_collection, art });
  assert.equal(await render('override'), 'override');
  assert.equal(await render(), 'merchant');
  menu_collection.metafields = {};
  assert.equal(await render(), 'collection');
  assert.equal(reads, 0);
  menu_collection.image = null;
  assert.equal(await render(), 'product');
  assert.ok(reads > 0);
});

test('related shelves use responsive lazy images even without a section index', async () => {
  const source = await readFile(new URL('../snippets/card-gallery.liquid', import.meta.url), 'utf8');
  const logic = source.match(/assign featured_media_loading = 'lazy'[\s\S]*?endunless/)[0];
  const render = recommendation_type => new Liquid().parseAndRender(
    '{% liquid\n' + logic + '\n%}{{ featured_media_loading }} {{ featured_media_sizes }}',
    { section: { settings: { recommendation_type } }, image_sizes: '100vw' }
  );
  assert.equal(await render('related'), 'lazy auto, 100vw');
  assert.equal(await render('complementary'), 'lazy auto, 100vw');
  assert.equal(await render(''), 'eager 100vw');
});
