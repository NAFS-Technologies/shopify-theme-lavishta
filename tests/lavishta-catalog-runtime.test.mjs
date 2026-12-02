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

test('section morph refreshes references on the retained result grid component', async () => {
  const dom = new JSDOM('<section><grid-component><ul></ul></grid-component></section>');
  const { window } = dom;
  const globals = Object.fromEntries(
    ['Node', 'Element', 'HTMLElement', 'HTMLDetailsElement', 'HTMLDialogElement', 'HTMLInputElement', 'HTMLOptionElement', 'HTMLTemplateElement', 'HTMLTextAreaElement', 'document', 'DOMParser', 'customElements'].map(key => [key, window[key]])
  );
  try {
    await withGlobals(globals, async () => {
      const componentURL = dataURL(`
        export class Component extends HTMLElement {
          updatedCallback() { this.grid = this.querySelector('ul'); }
        }
      `);
      const { Component } = await import(componentURL);
      customElements.define('grid-component', Component);
      const { morph } = await loadAsset('morph', { '@theme/component': componentURL });
      const section = document.querySelector('section');
      const liveComponent = section.firstElementChild;
      morph(section, '<section><grid-component><ul id="updated-grid"></ul></grid-component></section>');
      await new Promise(queueMicrotask);
      assert.equal(section.firstElementChild, liveComponent);
      assert.equal(liveComponent.grid?.id, 'updated-grid');
    });
  } finally {
    window.close();
  }
});

test('prepending an earlier result page anchors the first visible card past the inline layout script', async () => {
  const dom = new JSDOM(`
    <div class="page-wrapper">
    <results-list section-id="fixture">
      <span ref="viewMorePrevious"></span>
      <ul ref="grid" data-last-page="2"><script></script><li ref="cards[]" data-page="2"></li></ul>
    </results-list>
    </div>
  `, { url: 'https://lavishta.test/collections/all?page=2' });
  const { window } = dom;
  const globals = Object.fromEntries(
    ['HTMLElement', 'DOMParser', 'document', 'customElements'].map(key => [key, window[key]])
  );
  const observers = [];
  class IntersectionObserver {
    constructor(callback, options) {
      this.intersect = (entries) => callback(entries, this);
      this.options = options;
      observers.push(this);
    }
    observe() {}
    disconnect() { this.disconnected = true; }
  }
  window.scrollPosition = 500;
  const earlierPage = '<ul ref="grid"><li id="previous-card" ref="cards[]" data-page="1"></li></ul>';
  const list = window.document.querySelector('results-list');
  const wrapper = list.parentElement;
  Object.defineProperty(wrapper, 'clientHeight', { value: 900 });
  window.paginationRoot = wrapper;
  window.paginationBreakpoint = new window.EventTarget();
  const currentCard = list.querySelector('li');
  currentCard.getBoundingClientRect = () => ({ top: list.querySelector('#previous-card') ? 540 : 200 });
  try {
    await withGlobals({ ...globals, window, IntersectionObserver, earlierPage }, async () => {
      const { default: PaginatedList } = await loadAsset('paginated-list', {
        '@theme/component': dataURL(`
          export class Component extends HTMLElement {
            get refs() {
              return {
                grid: this.querySelector('ul'),
                cards: [...this.querySelectorAll('li')],
                viewMorePrevious: this.querySelector('span'),
              };
            }
            connectedCallback() {}
            disconnectedCallback() {}
          }
        `),
        '@theme/section-renderer': dataURL('export const sectionRenderer = { getSectionHTML: async () => globalThis.earlierPage };'),
        '@theme/utilities': dataURL('export const viewTransition = {}; export const requestIdleCallback = callback => callback(); export const yieldToMainThread = async () => {};'),
        '@theme/paginated-list-aspect-ratio': dataURL('export class PaginatedListAspectRatioHelper {}'),
        '@shopify/events': dataURL("export const StandardEvents = { searchUpdate: 'search:update', collectionUpdate: 'collection:update' };"),
        '@theme/scroll-container': dataURL(`
          export const getIntersectionRoot = () => window.paginationRoot;
          export const scrollContainerMediaQuery = window.paginationBreakpoint;
          export const getScrollTop = () => window.scrollPosition;
          export const scrollTo = ({ top }) => { window.scrollPosition = top; };
        `),
      });
      customElements.define('results-list', PaginatedList);
      list.pages.set(1, earlierPage);
      const [desktop] = observers;
      assert.deepEqual(desktop.options, { root: wrapper, rootMargin: '100px 0px 900px' });
      window.paginationRoot = null;
      window.paginationBreakpoint.dispatchEvent(new window.Event('change'));
      assert.equal(desktop.disconnected, true);
      const [, mobile] = observers;
      assert.deepEqual(mobile.options, { root: null, rootMargin: '100px 0px 100px' });
      const entries = [{ target: list.querySelector('span'), isIntersecting: true }];
      await desktop.intersect(entries);
      assert.equal(list.querySelector('#previous-card'), null, 'The previous scroll root cannot append cards');
      await mobile.intersect(entries);
      assert.ok(list.querySelector('#previous-card'));
      assert.equal(window.scrollPosition, 840);
    });
  } finally {
    window.close();
  }
});

test('facet updates preserve search type, native option values and in-drawer focus', async () => {
  const dom = new JSDOM(`
    <button id="outside">Outside</button>
    <results-list section-id="fixture">
    <div class="lv-facet-toolbar">
      <facets-form-component section-id="fixture" data-page-type="search" id="toolbar">
        <form ref="facetsForm">
          <input type="radio" name="sort_by" value="relevance" checked>
          <input id="price-sort" type="radio" name="sort_by" value="price-ascending">
          <input type="checkbox" name="filter.v.availability" value="In stock" checked>
          <input id="low-stock" type="checkbox" name="filter.v.availability" value="Low stock">
        </form>
      </facets-form-component>
    </div>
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
  `, { url: 'https://lavishta.test/search?q=blush&type=product&options%5Bprefix%5D=last&filter.v.availability=In+stock' });
  const { window } = dom;
  window.matchMedia = () => ({ matches: true });
  window.HTMLElement.prototype.getClientRects = () => [{ width: 1, height: 1 }];
  const globals = Object.fromEntries(
    ['Element', 'HTMLElement', 'HTMLAnchorElement', 'HTMLInputElement', 'FormData', 'customElements', 'document', 'history', 'getComputedStyle', 'KeyboardEvent', 'CustomEvent'].map(key => [key, window[key]])
  );
  const drawer = window.document.getElementById('filters-drawer');
  drawer.close = () => drawer.removeAttribute('open');
  let finishRender;
  let renderedUrl;
  let attempts = 0;
  const render = (_id, { shouldRender, url }) => new Promise((resolve) => {
    attempts++;
    renderedUrl = url;
    finishRender = () => {
      if (shouldRender()) {
        const current = window.document.getElementById('out-of-stock');
        current.replaceWith(current.cloneNode(true));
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
        '@theme/scroll-container': dataURL(`
          export const getScrollTop = () => 240;
          export const pushScrollState = (state, url, previous) => {
            history.replaceState({ scrollTop: previous }, '');
            history.pushState(state, '', url);
          };
          export const restoreSavedScrollTop = (top) => { window.restoredFacetScroll = top; };
        `),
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
      const form = drawer.querySelector('facets-form-component');
      const toolbar = window.document.getElementById('toolbar');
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
      toolbar.updateFilters();
      form.updateFilters(outOfStock);
      assert.equal(attempts, 1, 'Drawer edits wait for Apply');
      finishRender();
      await new Promise(resolve => setImmediate(resolve));
      const replacement = window.document.getElementById('out-of-stock');
      assert.equal(outOfStock.isConnected, false);
      assert.equal(window.document.activeElement, replacement);
      assert.equal(replacement.checked, true, 'An inline response preserves the drawer draft');

      drawer.dispatchEvent(new window.CustomEvent('theme-drawer:open', { bubbles: true }));
      assert.equal(replacement.checked, false, 'Opening again after dismissal drops the draft');

      const sort = window.document.getElementById('price-sort');
      sort.checked = true;
      toolbar.updateFilters(sort);
      const finishStaleRender = finishRender;
      const lowStock = window.document.getElementById('low-stock');
      lowStock.checked = true;
      toolbar.updateFilters(lowStock);
      const finishSecondStaleRender = finishRender;
      replacement.checked = true;
      form.updateFilters(replacement);
      form.submitFilters({ preventDefault() {} });
      assert.equal(drawer.hasAttribute('open'), false);
      assert.equal(attempts, 4);
      assert.equal(renderedUrl.searchParams.get('sort_by'), 'price-ascending');
      assert.deepEqual(renderedUrl.searchParams.getAll('filter.v.availability'), ['In stock', 'Low stock', 'Out of stock']);
      finishStaleRender();
      finishSecondStaleRender();
      await new Promise(resolve => setImmediate(resolve));
      assert.equal(window.document.getElementById('out-of-stock'), replacement, 'The stale response skips the morph');
      finishRender();
      await new Promise(resolve => setImmediate(resolve));
      assert.equal(new URL(window.location.href).searchParams.get('sort_by'), 'price-ascending');

      toolbar.updateFilters();
      const outside = window.document.getElementById('outside');
      outside.focus();
      finishRender();
      await new Promise(resolve => setImmediate(resolve));
      assert.equal(window.document.activeElement, outside);

      assert.equal(form.createURLParameters().has('view'), false);
      window.history.replaceState({ scrollTop: 880 }, '', '/collections/skincare?view=editorial&sort_by=price-descending&page=2');
      toolbar.dataset.pageType = 'collection';
      toolbar.restoreFiltersFromHistory(window.location.href);
      finishRender();
      await new Promise(resolve => setImmediate(resolve));
      assert.equal(window.restoredFacetScroll, 880);

      toolbar.updateFilters();
      assert.equal(renderedUrl.searchParams.get('view'), 'editorial');
      assert.equal(renderedUrl.searchParams.has('page'), false);
      finishRender();
      await new Promise(resolve => setImmediate(resolve));
      assert.equal(new URL(window.location.href).searchParams.get('view'), 'editorial');

      const clearSameCollection = form.updateFiltersByURL('/collections/skincare');
      assert.equal(renderedUrl.searchParams.get('view'), 'editorial');
      finishRender();
      await clearSameCollection;

      window.history.replaceState(null, '', '/collections/skincare?view=editorial&sort_by=price-ascending&filter.p.vendor=One&filter.p.vendor=Two');
      const removeFirst = toolbar.updateFiltersByURL('/collections/skincare?filter.p.vendor=Two');
      const finishFirstRemoval = finishRender;
      const removeSecond = toolbar.updateFiltersByURL('/collections/skincare?filter.p.vendor=One');
      assert.equal(renderedUrl.searchParams.has('filter.p.vendor'), false);
      assert.equal(renderedUrl.searchParams.get('view'), 'editorial');
      assert.equal(renderedUrl.searchParams.get('sort_by'), 'price-ascending');
      finishFirstRemoval();
      finishRender();
      await Promise.all([removeFirst, removeSecond]);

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
