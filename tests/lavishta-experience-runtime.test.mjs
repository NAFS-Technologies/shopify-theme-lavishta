import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { JSDOM } from 'jsdom';
let serial = 0;
const tick = () => new Promise(resolve => setImmediate(resolve));

async function mount(markup, reduced = false, language = 'en') {
  const dom = new JSDOM('<!doctype html><html lang="'+language+'"><body>'+markup+'</body></html>',{url:'https://lavishta.test/bn/',pretendToBeVisual:true});
  const originals = new Map();
  for (const key of ['window','document','HTMLElement','customElements','MutationObserver','AbortController','Event','FormData','location','sessionStorage']) {
    originals.set(key,Object.getOwnPropertyDescriptor(globalThis,key));
    Object.defineProperty(globalThis,key,{value:key==='window'?dom.window:dom.window[key],configurable:true,writable:true});
  }
  dom.window.Shopify = {designMode:false};
  dom.window.matchMedia = () => ({matches:reduced,addEventListener(){}});
  for(const asset of ['lavishta-experience.js','lv-facet-search.js','lavishta-campaign-promotions.js','lavishta-discovery.js']){
    let source=await readFile(new URL('../assets/'+asset,import.meta.url),'utf8');
    for (const name of ['lavishta-experience-model.js','lavishta-refinement-model.js']) source=source.replace("'./"+name+"'",JSON.stringify(new URL('../assets/'+name,import.meta.url).href));
    await import('data:text/javascript;base64,'+Buffer.from(source+'\n// runtime case '+(++serial)).toString('base64'));
  }
  await tick();
  return {window:dom.window,document:dom.window.document,async dispose(){
    dom.window.document.body.replaceChildren();
    await tick();
    dom.window.close();
    for (const [key,desc] of originals) { if(desc)Object.defineProperty(globalThis,key,desc);else delete globalThis[key]; }
  }};
}
test('native filter search only hides unmatched options, preserves selections and handles new options',async()=>{
  const p=await mount('<facet-inputs-component><lv-facet-search hidden><input><span data-lv-facet-count></span></lv-facet-search><div data-lv-facet-label="CeraVe"><input type="checkbox" checked></div><div data-lv-facet-label="COSRX"><input type="checkbox"></div></facet-inputs-component>');
  try {
    const panel=p.document.querySelector('facet-inputs-component'), input=panel.querySelector('lv-facet-search input'), rows=panel.querySelectorAll('[data-lv-facet-label]');
    let changes=0;panel.addEventListener('input',()=>changes++);
    input.value='cerave';input.dispatchEvent(new p.window.Event('input',{bubbles:true}));
    assert.equal(changes,0);assert.equal(rows[0].dataset.lvFacetMatch,'true');assert.equal(rows[1].dataset.lvFacetMatch,'false');assert.equal(rows[0].querySelector('input').checked,true);
    panel.insertAdjacentHTML('beforeend','<div data-lv-facet-label="CeraVe Hydrating"></div>');await tick();
    assert.equal(panel.querySelector('[data-lv-facet-count]').textContent,'2 options');
    input.value='';input.dispatchEvent(new p.window.Event('input',{bubbles:true}));
    assert.equal(panel.classList.contains('lv-facet-searching'),false);assert.equal(panel.querySelectorAll('[data-lv-facet-match]').length,0);
  }finally{await p.dispose()}
});
test('budget shortcuts update actual price input, and reset clears active shortcut',async()=>{
  const p=await mount('<lv-discovery-finder><form action="/bn/collections/all"><input type="number" data-lv-budget-input name="filter.v.price.lte"><div class="lv-finder__budgets" hidden><button type="button" data-lv-budget="500">500</button><button type="button" data-lv-budget="1000">1000</button></div><button type="reset">Reset</button></form></lv-discovery-finder>');
  try{const input=p.document.querySelector('[data-lv-budget-input]'), buttons=p.document.querySelectorAll('[data-lv-budget]');buttons[1].click();assert.equal(input.value,'1000');assert.equal(buttons[1].getAttribute('aria-pressed'),'true');input.value='750';input.dispatchEvent(new p.window.Event('input',{bubbles:true}));assert.equal(buttons[1].getAttribute('aria-pressed'),'false');buttons[0].click();p.document.querySelector('form').reset();await tick();assert.equal(input.value,'');assert.equal(buttons[0].getAttribute('aria-pressed'),'false');}finally{await p.dispose()}
});

test('routine links announce Bengali steps and reveal focused headings while retaining choices', async () => {
  const p = await mount(`
    <lv-routine-flow>
      <nav><a href="#cleanse" data-lv-step-jump>Cleanse</a><a href="#hydrate" data-lv-step-jump>Hydrate</a></nav>
      <div id="cleanse" data-lv-step><h3>Cleanse</h3><input type="checkbox" checked></div>
      <div id="hydrate" data-lv-step><h3>Hydrate</h3></div>
      <div data-lv-steps-nav hidden>
        <p data-lv-steps-progress></p><button data-lv-step-back>Back</button>
        <button data-lv-step-next>Next</button><button data-lv-step-all>View all steps</button>
      </div>
    </lv-routine-flow>
  `, false, 'bn');
  try {
    const links = [...p.document.querySelectorAll('[data-lv-step-jump]')];
    const [cleanse, hydrate] = [...p.document.querySelectorAll('[data-lv-step]')];
    const heading = hydrate.querySelector('h3');
    let scrolled;
    heading.getBoundingClientRect = () => ({ top: -120, bottom: -90 });
    heading.scrollIntoView = options => { scrolled = options; };
    assert.equal(links[0].getAttribute('aria-current'), 'step');
    assert.equal(p.document.querySelector('[data-lv-steps-progress]').textContent, 'ধাপ ১ / ২');
    links[1].click();
    assert.equal(links[1].getAttribute('aria-current'), 'step');
    assert.equal(p.document.activeElement, heading);
    assert.deepEqual(scrolled, { block: 'center', inline: 'nearest', behavior: 'instant' });
    assert.equal(p.document.querySelector('[data-lv-steps-progress]').textContent, 'ধাপ ২ / ২');
    assert.equal(cleanse.hidden, true);
    assert.equal(hydrate.hasAttribute('data-lv-step-enter'), true);
    p.document.querySelector('[data-lv-step-all]').click();
    assert.equal(links[1].hasAttribute('aria-current'), false);
    assert.equal(cleanse.hidden, false);
    assert.equal(cleanse.querySelector('input').checked, true);
    links[0].click();
    assert.equal(hydrate.hidden, true);
    assert.equal(hydrate.hasAttribute('data-lv-step-enter'), false);
  } finally {
    await p.dispose();
  }
});
test('announcements respect real schedules, manual navigation and reduced motion',async()=>{
  const p=await mount('<lv-campaign-bar data-autoplay="true"><button data-lv-bar-prev></button><div data-lv-bar-message data-start="" data-end="">First</div><div data-lv-bar-message data-start="" data-end="2000-01-01T00:00:00Z">Expired</div><div data-lv-bar-message data-start="" data-end="">Second</div><button data-lv-bar-next></button><button data-lv-bar-pause data-play-label="Play" data-pause-label="Pause"><span></span></button></lv-campaign-bar>',true);
  try{const messages=p.document.querySelectorAll('[data-lv-bar-message]');assert.equal(messages[0].hidden,false);assert.equal(messages[1].hidden,true);assert.equal(p.document.querySelector('[data-lv-bar-pause]').hidden,true);p.document.querySelector('[data-lv-bar-next]').click();assert.equal(messages[0].hidden,true);assert.equal(messages[2].hidden,false);p.document.querySelector('[data-lv-bar-prev]').click();assert.equal(messages[0].hidden,false);}finally{await p.dispose()}
});
test('scheduled promotion grids hide expired, malformed and not yet active offers',async()=>{
  const p=await mount('<lv-scheduled-promotions><article data-lv-promo-tile data-lv-promo-start="" data-lv-promo-end="">Unscheduled</article><article data-lv-promo-tile data-lv-promo-start="" data-lv-promo-end="bad">Invalid</article><article data-lv-promo-tile data-lv-promo-start="" data-lv-promo-end="2000-01-01T00:00:00Z">Expired</article><article data-lv-promo-tile data-lv-promo-start="2999-01-01T00:00:00Z" data-lv-promo-end="">Future</article></lv-scheduled-promotions><lv-scheduled-promotions><article data-lv-promo-tile data-lv-promo-end="bad">Invalid</article></lv-scheduled-promotions>');
  try{const groups=p.document.querySelectorAll('lv-scheduled-promotions'),tiles=groups[0].querySelectorAll('article');assert.equal(groups[0].hidden,false);assert.equal(tiles[0].hidden,false);for(const tile of [...tiles].slice(1))assert.equal(tile.hidden,true);assert.equal(groups[1].hidden,true);}finally{await p.dispose()}
});
test('search shortcuts follow the search query and campaign shortcuts dismiss for the session',async()=>{
  const p=await mount('<form><input type="search"><lv-search-shortcuts hidden><a href="/collections/all">Explore</a></lv-search-shortcuts></form><lv-campaign-shortcut data-key="offer" hidden><a href="/pages/offers">Offers</a><button>Dismiss</button></lv-campaign-shortcut>');
  try{const input=p.document.querySelector('input'), shortcuts=p.document.querySelector('lv-search-shortcuts'), campaign=p.document.querySelector('lv-campaign-shortcut');assert.equal(shortcuts.hidden,false);input.value='serum';input.dispatchEvent(new p.window.Event('input',{bubbles:true}));assert.equal(shortcuts.hidden,true);input.value='';input.dispatchEvent(new p.window.Event('input',{bubbles:true}));assert.equal(shortcuts.hidden,false);assert.equal(campaign.hidden,false);campaign.querySelector('button').click();assert.equal(campaign.hidden,true);assert.equal(p.window.sessionStorage.getItem('lv-shortcut:offer'),'dismissed');}finally{await p.dispose()}
});

test('single announcement mode shows one eligible message and no navigation controls', async()=>{
 const p=await mount('<lv-campaign-bar data-single-message="true" data-autoplay="true"><button data-lv-bar-prev></button><div data-lv-bar-message data-start="" data-end="">First</div><div data-lv-bar-message data-start="" data-end="2000-01-01T00:00:00Z">Expired</div><div data-lv-bar-message data-start="" data-end="">Second</div><button data-lv-bar-next></button><button data-lv-bar-pause data-play-label="Play" data-pause-label="Pause"><span></span></button></lv-campaign-bar>');
 try {const messages=p.document.querySelectorAll('[data-lv-bar-message]');assert.equal(messages[0].hidden,false);assert.equal(messages[1].hidden,true);assert.equal(messages[2].hidden,true);for(const button of p.document.querySelectorAll('button'))assert.equal(button.hidden,true);p.document.querySelector('[data-lv-bar-next]').click();assert.equal(messages[0].hidden,false);}finally{await p.dispose()}
});

test('single announcement mode switches to the earliest newly eligible campaign',async()=>{
 const p=await mount('<lv-campaign-bar data-single-message="true"><div data-lv-bar-message data-start="2999-01-01T00:00:00Z">Scheduled</div><div data-lv-bar-message>Evergreen</div></lv-campaign-bar>');
 try{const bar=p.document.querySelector('lv-campaign-bar'), messages=bar.querySelectorAll('[data-lv-bar-message]');assert.equal(messages[0].hidden,true);assert.equal(messages[1].hidden,false);messages[0].dataset.start='2000-01-01T00:00:00Z';bar.refresh(false);assert.equal(messages[0].hidden,false);assert.equal(messages[1].hidden,true);}finally{await p.dispose()}
});

test('search refinements recover a submitted search with no facet toolbar', async () => {
  const page = await mount(`
    <main><lv-search-refinements hidden data-query="serm"
      data-suggestions-url="/search/suggest.json" data-search-url="/search"
      data-search-types="product,page"><ul></ul></lv-search-refinements></main>
  `);
  const originalFetch = globalThis.fetch;
  try {
    page.window.history.replaceState(null, '', '/search?q=serm&sort_by=price-ascending');
    globalThis.fetch = async (url) => {
      assert.equal(url.searchParams.get('q'), 'serm');
      return {
        ok: true,
        json: async () => ({ resources: { results: { queries: [
          { text: 'serum', url: '/search?q=serum' },
          { text: 'face serum', url: 'https://example.com/search?q=face+serum' },
        ] } } }),
      };
    };
    let source = await readFile(new URL('../assets/lv-search-refinements.js', import.meta.url), 'utf8');
    source = source
      .replace("import { StandardEvents } from '@shopify/events';", "const StandardEvents = { searchUpdate: 'shopify:search:update' };")
      .replace("'./lavishta-fragment-cache.js'", JSON.stringify(new URL('../assets/lavishta-fragment-cache.js', import.meta.url).href));
    await import('data:text/javascript;base64,'+Buffer.from(source).toString('base64'));
    await tick();

    const refinements = page.document.querySelector('lv-search-refinements');
    assert.equal(refinements.hidden, false);
    const links = refinements.querySelectorAll('a');
    assert.equal(links.length, 1);
    const destination = new URL(links[0].href);
    assert.equal(destination.searchParams.get('q'), 'serum');
    assert.equal(destination.searchParams.get('type'), 'product,page');
    assert.equal(destination.searchParams.get('sort_by'), 'price-ascending');

    page.window.history.pushState(null, '', '/search?q=serm&filter.v.availability=1');
    page.window.dispatchEvent(new page.window.PopStateEvent('popstate'));
    assert.equal(refinements.hidden, true);
  } finally {
    globalThis.fetch = originalFetch;
    await page.dispose();
  }
});
