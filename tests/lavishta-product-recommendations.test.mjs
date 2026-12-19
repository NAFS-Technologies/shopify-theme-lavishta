import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';
import { JSDOM } from 'jsdom';
import { Liquid } from 'liquidjs';

const source = (await readFile(new URL('../assets/product-recommendations.js', import.meta.url), 'utf8'))
  .replace(/^import .*;$/gm, '');

function mount(t, loadEarly = false, intent = 'related') {
  const { window } = new JSDOM(`
    <main>
      <product-recommendations data-url="/en/recommendations/products?limit=4"
        data-product-id="101" data-section-id="results" data-intent="${intent}" ${loadEarly ? 'data-lv-load-early' : ''}>
      </product-recommendations>
    </main>
  `, { runScripts: 'outside-only' });
  t.after(() => window.close());
  const requests = [];
  const observers = [];
  const rendered = [];
  const main = window.document.querySelector('main');
  Object.assign(window, {
    Component: class extends window.HTMLElement { connectedCallback() {} disconnectedCallback() {} },
    getIntersectionRoot: () => main,
    scrollContainerMediaQuery: new window.EventTarget(),
    IntersectionObserver: class {
      constructor(onIntersect, options) { observers.push({ onIntersect, options, instance: this }); }
      observe() {}
      disconnect() {}
    },
    fetch(url, options) {
      const response = Promise.withResolvers();
      requests.push({ url, options, response });
      return response.promise;
    },
    morphSection(section, html) { rendered.push({ section, html }); },
  });
  window.eval(source);
  return { requests, observers, rendered, main, recommendations: main.querySelector('product-recommendations') };
}

test('inline product blocks start early without raising the purchase media request priority', (t) => {
  const { requests, observers, recommendations } = mount(t, true);
  assert.equal(observers.length, 0);
  assert.equal(requests.length, 1);
  assert.match(requests[0].url, /^\/en\/recommendations\/products\?limit=4&product_id=101/);
  assert.equal(requests[0].options.priority, 'low');
  recommendations.remove();
  assert.equal(requests[0].options.signal.aborted, true);
});

test('deferred shelves observe the desktop scroll root and ignore stale responses', async (t) => {
  const { requests, observers, rendered, main, recommendations } = mount(t);
  assert.equal(requests.length, 0);
  assert.equal(observers[0].options.root, main);
  const { onIntersect, instance } = observers[0];
  onIntersect([{ isIntersecting: true }], instance);
  assert.equal(requests.length, 1);

  recommendations.dataset.productId = '202';
  await Promise.resolve();
  assert.equal(requests.length, 2);
  assert.equal(requests[0].options.signal.aborted, true);
  requests[1].response.resolve({ ok: true, text: () => 'current recommendations' });
  requests[0].response.resolve({ ok: false, status: 500 });
  await new Promise(setImmediate);
  assert.deepEqual(rendered, [{ section: 'results', html: 'current recommendations' }]);
  assert.equal(recommendations.classList.contains('hidden'), false);
});

test('loading placeholders follow carousel and hybrid grid settings', async () => {
  const liquid = new Liquid();
  liquid.registerFilter('t', (key) => key);
  const placeholder = (await readFile(new URL('../snippets/product-recommendations-placeholder.liquid', import.meta.url), 'utf8'))
    .replace(/{%-?\s*doc\s*-?%}[\s\S]*?{%-?\s*enddoc\s*-?%}/, '');
  const render = (settings) => liquid.parseAndRender(placeholder, { settings: { max_products: 4, ...settings } });
  const carousel = await render({ layout_type: 'carousel', section_width: 'page-width' });
  assert.match(carousel, /skeleton-track--gutters/);
  assert.doesNotMatch(carousel, /resource-list--grid|hidden--desktop/);
  assert.equal((carousel.match(/skeleton-item/g) || []).length, 4);

  const hybrid = await render({ layout_type: 'grid', carousel_on_mobile: true });
  assert.match(hybrid, /resource-list--grid hidden--mobile/);
  assert.match(hybrid, /force-full-width hidden--desktop/);
});

test('below-fold complementary sections wait for proximity and fetch once', async (t) => {
  const section = await readFile(new URL('../sections/product-recommendations.liquid', import.meta.url), 'utf8');
  assert.doesNotMatch(section, /data-lv-load-early/);
  const { observers, requests } = mount(t, false, 'complementary');
  const { onIntersect, instance, options } = observers[0];
  assert.equal(options.rootMargin, '560px 0px');
  onIntersect([{ isIntersecting: false }], instance);
  assert.equal(requests.length, 0);
  onIntersect([{ isIntersecting: true }], instance);
  onIntersect([{ isIntersecting: true }], instance);
  assert.equal(requests.length, 1);
  assert.match(requests[0].url, /intent=complementary/);
  assert.equal(requests[0].options.priority, 'low');
});

test('related products stay deferred beyond the mobile margin and rebind on desktop', (t) => {
  const { observers, recommendations, requests } = mount(t);
  assert.equal(observers[0].options.rootMargin, '440px 0px');
  const { defaultView } = recommendations.ownerDocument;
  defaultView.scrollContainerMediaQuery.matches = true;
  defaultView.scrollContainerMediaQuery.dispatchEvent(new defaultView.Event('change'));
  assert.equal(observers[1].options.rootMargin, '700px 0px');
  observers[1].onIntersect([{ isIntersecting: false }], observers[1].instance);
  assert.equal(requests.length, 0);
  observers[1].onIntersect([{ isIntersecting: true }], observers[1].instance);
  assert.equal(requests.length, 1);
});
