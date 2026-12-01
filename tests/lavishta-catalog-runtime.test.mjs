import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { JSDOM } from 'jsdom';

let runtimeCase=0;
const dataURL = (source) => `data:text/javascript,${encodeURIComponent(source)}`;

async function loadAsset(name, redirects) {
  let source = await readFile(new URL(`../assets/${name}.js`, import.meta.url), 'utf8');
  for (const [from, to] of Object.entries(redirects)) source = source.replace(`'${from}'`, JSON.stringify(to));
  source=source.replace("'./lavishta-fragment-cache.js'",JSON.stringify(new URL('../assets/lavishta-fragment-cache.js',import.meta.url).href));
  return import(dataURL(source+'\n// runtime case '+(++runtimeCase)));
}

async function withGlobals(values, testBody) {
  const originals = new Map(Object.keys(values).map(key => [key, Object.getOwnPropertyDescriptor(globalThis, key)]));
  try {
    for (const [key, value] of Object.entries(values)) {
      Object.defineProperty(globalThis, key, { value, configurable: true, writable: true });
    }
    await testBody();
  } finally {
    for (const [key, descriptor] of originals) {
      if (descriptor) Object.defineProperty(globalThis, key, descriptor);
      else delete globalThis[key];
    }
  }
}

test('a rejected section response is fetched again before a successful response can be cached', async () => {
  let attempts = 0;
  await withGlobals({
    window: { addEventListener() {} },
    fetch: async () => {
      attempts++;
      return attempts === 1
        ? new Response('Temporary error', { status: 503 })
        : new Response('<section id="shopify-section-fixture">Recovered</section>');
    },
  }, async () => {
    const { sectionRenderer } = await loadAsset('section-renderer', {
      '@theme/morph': dataURL('export const MORPH_OPTIONS={}; export function morph(){}'),
    });
    const url = new URL('https://lavishta.test/collections/all?sort_by=price-descending');
    await assert.rejects(sectionRenderer.getSectionHTML('fixture', true, new URL(url)), /503/);
    assert.match(await sectionRenderer.getSectionHTML('fixture', true, new URL(url)), /Recovered/);
    assert.match(await sectionRenderer.getSectionHTML('fixture', true, new URL(url)), /Recovered/);
    assert.equal(attempts, 2);
  });
});

test('facet updates preserve search type, native option values and in-drawer focus', async () => {
  const dom = new JSDOM(`
    <button id="outside">Outside</button>
    <results-list section-id="fixture">
    <theme-drawer id="filters-drawer" open><dialog open>
    <facets-form-component section-id="fixture" data-page-type="search" data-currency="BDT">
      <form ref="facetsForm">
        <details>
          <facet-status-component><span ref="facetStatus"></span></facet-status-component>
          <facet-inputs-component>
            <input type="checkbox" name="filter.v.availability" value="In stock" checked>
            <input type="checkbox" name="filter.v.availability" id="out-of-stock" value="Out of stock">
            <facet-clear-component><button ref="clearButton">Clear</button></facet-clear-component>
          </facet-inputs-component>
        </details>
        <price-facet-component>
          <input type="text" name="filter.v.price.gte" ref="minInput">
          <input type="text" name="filter.v.price.lte" ref="maxInput">
        </price-facet-component>
      </form>
    </facets-form-component>
    </dialog></theme-drawer>
    <ul class="product-grid"><li data-product-id="123"></li><li data-product-id="234"></li></ul>
    </results-list>
  `, { url: 'https://lavishta.test/search?q=blush&type=product&options%5Bprefix%5D=last' });
  const { window } = dom;
  window.matchMedia = () => ({ matches: true });
  window.HTMLElement.prototype.getClientRects = () => [{ width: 1, height: 1 }];
  const globals = Object.fromEntries(
    ['Element', 'HTMLElement', 'HTMLInputElement', 'FormData', 'customElements', 'document', 'history', 'getComputedStyle', 'KeyboardEvent', 'CustomEvent'].map(key => [key, window[key]])
  );
  const revealed = [];
  window.document.addEventListener('lavishta:filter-results-rendered', (event) => {
    revealed.push(event.detail.map(card => card.dataset.productId));
  });
  let finishRender;
  let renderedUrl;
  const render = (_id, { shouldRender, url }) => new Promise((resolve) => {
    renderedUrl = url;
    finishRender = () => {
      if (shouldRender()) {
        const current = window.document.getElementById('out-of-stock');
        current.replaceWith(current.cloneNode(true));
        window.document.querySelector('.product-grid > :first-child').dataset.productId = '456';
      }
      resolve();
    };
  });
  try {
    await withGlobals({ window, ...globals, CSS: { escape: value => value }, __lvCatalogRender: render }, async () => {
      await loadAsset('facets', {
        '@theme/section-renderer': dataURL('export const sectionRenderer={renderSection:globalThis.__lvCatalogRender};'),
        '@theme/component': dataURL(`
          export class Component extends HTMLElement {
            get refs() { return Object.fromEntries([...this.querySelectorAll('[ref]')].map(node => [node.getAttribute('ref'), node])); }
            connectedCallback() {}
            disconnectedCallback() {}
          }
        `),
        '@theme/utilities': dataURL('export const mediaQueryLarge = {addEventListener(){},removeEventListener(){}}; export const debounce=fn=>fn;'),
        '@theme/money-formatting': new URL('../assets/money-formatting.js', import.meta.url).href,
        '@shopify/events': dataURL(`
          export const StandardEvents={collectionUpdate:'shopify:collection:update',searchUpdate:'shopify:search:update'};
          export class SearchUpdateEvent extends window.CustomEvent {
            constructor(detail) { super(StandardEvents.searchUpdate, {detail,bubbles:true}); }
            static createPromise() { return Promise.withResolvers(); }
            static parseProductFilters() {}
            static getSortKey() {}
          }
          export class CollectionUpdateEvent extends SearchUpdateEvent {}
        `),
      });
      const form = window.document.querySelector('facets-form-component');
      assert.equal(form.createURLParameters().get('type'), 'product');
      assert.equal(form.createURLParameters().get('q'), 'blush');

      let updates = 0;
      const updateFilters = form.updateFilters;
      form.updateFilters = () => updates++;
      form.querySelector('facet-clear-component').clearFilter({ target: form.querySelector('button') });
      const [inStock, outOfStock] = form.querySelectorAll('[name="filter.v.availability"]');
      assert.deepEqual([inStock.checked, inStock.value, outOfStock.value], [false, 'In stock', 'Out of stock']);
      assert.equal(updates, 1);
      outOfStock.checked = true;
      assert.equal(form.createURLParameters().get('filter.v.availability'), 'Out of stock');

      const lowerPrice = form.querySelector('[ref="minInput"]');
      const upperPrice = form.querySelector('[ref="maxInput"]');
      lowerPrice.value = '1,250.50';
      upperPrice.value = '3.500,75';
      const priceParameters = form.createURLParameters();
      assert.equal(priceParameters.get('filter.v.price.gte'), '1250.5');
      assert.equal(priceParameters.get('filter.v.price.lte'), '3500.75');
      lowerPrice.value = '.50';
      upperPrice.value = ',75';
      const subunitParameters = form.createURLParameters();
      assert.equal(subunitParameters.get('filter.v.price.gte'), '0.5');
      assert.equal(subunitParameters.get('filter.v.price.lte'), '0.75');
      lowerPrice.value = '0';
      upperPrice.value = ' ';
      assert.equal(form.createURLParameters().get('filter.v.price.gte'), '0');
      assert.equal(form.createURLParameters().has('filter.v.price.lte'), false);
      const selectAll = new window.KeyboardEvent('keydown', { key: 'a', ctrlKey: true, bubbles: true, cancelable: true });
      assert.equal(lowerPrice.dispatchEvent(selectAll), true);
      const text = new window.KeyboardEvent('keydown', { key: 'a', bubbles: true, cancelable: true });
      assert.equal(lowerPrice.dispatchEvent(text), false);

      form.updateFilters = updateFilters;
      outOfStock.focus();
      form.updateFilters();
      finishRender();
      await new Promise(resolve => setImmediate(resolve));
      const replacement = window.document.getElementById('out-of-stock');
      assert.equal(outOfStock.isConnected, false);
      assert.equal(window.document.activeElement, replacement);
      assert.deepEqual(revealed, [['456']]);

      form.updateFilters();
      const outside = window.document.getElementById('outside');
      outside.focus();
      finishRender();
      await new Promise(resolve => setImmediate(resolve));
      assert.equal(window.document.activeElement, outside);
      assert.deepEqual(revealed, [['456']]);

      assert.equal(form.createURLParameters().has('view'), false);
      window.history.replaceState(null, '', '/collections/skincare?view=editorial&sort_by=price-descending&page=2');
      form.dataset.pageType = 'collection';
      form.updateFilters();
      assert.equal(renderedUrl.searchParams.get('view'), 'editorial');
      assert.equal(renderedUrl.searchParams.has('page'), false);
      finishRender();
      await new Promise(resolve => setImmediate(resolve));
      assert.equal(new URL(window.location.href).searchParams.get('view'), 'editorial');

      const clearSameCollection = form.updateFiltersByURL('/collections/skincare');
      assert.equal(renderedUrl.searchParams.get('view'), 'editorial');
      finishRender();
      await clearSameCollection;

      const linkToAnotherCollection = form.updateFiltersByURL('/collections/suncare');
      assert.equal(renderedUrl.searchParams.has('view'), false);
      finishRender();
      await linkToAnotherCollection;
    });
  } finally {
    window.close();
  }
});

test('native section reads have an LRU bound and explicit fresh requests bypass cache', async () => {
  let attempts = 0;
  await withGlobals({window:{addEventListener(){}},fetch:async()=>new Response('response '+(++attempts))},async()=>{
    const {sectionRenderer}=await loadAsset('section-renderer',{'@theme/morph':dataURL('export const MORPH_OPTIONS={}; export function morph(){}')});
    const url=i=>new URL('https://lavishta.test/collections/all?page='+i);
    for(let i=0;i<33;i++) await sectionRenderer.getSectionHTML('fixture',true,url(i));
    assert.equal(await sectionRenderer.getSectionHTML('fixture',true,url(0)),'response 34');
    assert.equal(await sectionRenderer.getSectionHTML('fixture',false,url(32)),'response 35');
    assert.equal(await sectionRenderer.getSectionHTML('fixture',true,url(32)),'response 33');
  });
});

test('concurrent section reads share the request without sharing caller cancellation',async()=>{
  let calls=0,finish,networkSignal;
  await withGlobals({window:{addEventListener(){}},fetch:async(_url,{signal})=>{
    calls++;networkSignal=signal;return new Promise(resolve=>{finish=()=>resolve(new Response('Section HTML'))});
  }},async()=>{
    const {sectionRenderer}=await loadAsset('section-renderer',{'@theme/morph':dataURL('export const MORPH_OPTIONS={}; export function morph(){}')});
    const a=new AbortController(),b=new AbortController();
    const url=()=>new URL('https://lavishta.test/collections/all?page=5');
    const first=sectionRenderer.getSectionHTML('shared',true,url(),a.signal);
    const second=sectionRenderer.getSectionHTML('shared',true,url(),b.signal);
    assert.equal(calls,1);
    a.abort();await assert.rejects(first,{name:'AbortError'});
    assert.equal(networkSignal.aborted,false);
    finish();assert.equal(await second,'Section HTML');
    assert.equal(await sectionRenderer.getSectionHTML('shared',true,url()),'Section HTML');
    assert.equal(calls,1);
  });
});
