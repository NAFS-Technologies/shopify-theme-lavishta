import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { JSDOM } from 'jsdom';

const commercePath = new URL('../assets/lavishta-commerce.js', import.meta.url);
const modelURL = new URL('../assets/lavishta-commerce-model.js', import.meta.url).href;
let caseNumber = 0;
const tick = () => new Promise((resolve) => setImmediate(resolve));

async function mount(markup = '', options = {}) {
  const dom = new JSDOM(`<!doctype html><html><body><div data-lv-commerce-config data-root="/bn/" data-cart="/bn/cart" data-add="${options.addRoute ?? '/bn/cart/add'}" data-wishlist="true" data-compare="true" data-recent="true"></div><main id="MainContent">${markup}</main><div data-lv-notice><span role="status"></span><a data-lv-notice-cart href="/bn/cart" hidden>View cart</a></div></body></html>`, { url: 'https://lavishta.test/bn/' });
  const originals = new Map();
  const install = (key, value) => {
    originals.set(key, Object.getOwnPropertyDescriptor(globalThis, key));
    Object.defineProperty(globalThis, key, { value, configurable: true, writable: true });
  };
  for (const key of ['window', 'document', 'location', 'HTMLElement', 'HTMLFormElement', 'Element', 'Node', 'Event', 'CustomEvent', 'MutationObserver', 'DOMParser', 'FormData', 'customElements', 'AbortController']) {
    install(key, key === 'window' ? dom.window : dom.window[key]);
  }
  install('__lvLocks', new Set());
  install('fetch', options.fetch || (async () => { throw new Error('Unexpected fetch'); }));
  const timers = [];
  const nativeTimeout = globalThis.setTimeout;
  install('setTimeout', (...args) => { const id = nativeTimeout(...args); timers.push(id); return id; });
  dom.window.Shopify = { actions: options.actions || {} };
  if (options.intersectionObserver) dom.window.IntersectionObserver = options.intersectionObserver;
  if (options.storage) for (const [key, value] of Object.entries(options.storage)) dom.window.localStorage.setItem(key, value);
  dom.window.HTMLDialogElement.prototype.showModal = function () { this.open = true; };
  dom.window.HTMLDialogElement.prototype.close = function () { this.open = false; this.dispatchEvent(new dom.window.Event('close')); };
  let source = await readFile(commercePath, 'utf8');
  source = source.replace("'./lavishta-frame.js'", JSON.stringify(new URL('../assets/lavishta-frame.js', import.meta.url).href));
  source = source.replace("'./lavishta-commerce-model.js'", JSON.stringify(modelURL));
  source = source.replace("'./lavishta-premium-model.js'", JSON.stringify(new URL('../assets/lavishta-premium-model.js', import.meta.url).href));
  source = source.replace("'./lavishta-fragment-cache.js'", JSON.stringify(new URL('../assets/lavishta-fragment-cache.js', import.meta.url).href));
  source = source.replace("'./lavishta-quick-options.js'", JSON.stringify(new URL('../assets/lavishta-quick-options.js', import.meta.url).href));
  source = source.replace("'./lavishta-compare-preview.js'", JSON.stringify(new URL('../assets/lavishta-compare-preview.js', import.meta.url).href));
  // Keep the actual runtime and model. Only Horizon's shared scroll owner dependency is isolated.
  const utilityURL = `data:text/javascript,${encodeURIComponent('export const lockScroll = owner => globalThis.__lvLocks.add(owner); export const unlockScroll = owner => globalThis.__lvLocks.delete(owner);')}`;
  const helper = (await readFile(new URL('../assets/lavishta-dialog.js', import.meta.url), 'utf8'))
    .replace("'@theme/utilities'", JSON.stringify(utilityURL));
  const helperURL = `data:text/javascript;base64,${Buffer.from(helper).toString('base64')}`;
  source = source.replace("'./lavishta-dialog.js'", JSON.stringify(helperURL));
  const containerURL = `data:text/javascript,${encodeURIComponent('export const scrollContainerMediaQuery = new window.EventTarget(); export const getIntersectionRoot = () => document.querySelector(".page-wrapper"); // mount ' + caseNumber)}`;
  source = source.replace("'@theme/scroll-container'", JSON.stringify(containerURL));
  const eventsURL = `data:text/javascript,${encodeURIComponent(`
    export class CartLinesUpdateEvent extends CustomEvent {
      static createPromise() { return Promise.withResolvers(); }
      static createCartFromAjaxResponse(cart) { return { totalQuantity: cart.item_count }; }
      constructor({ action, context, lines, promise, detail }) {
        super('shopify:cart:lines-update', { detail, bubbles: true });
        Object.assign(this, { action, context, lines, promise });
      }
    }
    export class CartErrorEvent extends CustomEvent {
      constructor({ error, code, detail }) {
        super('shopify:cart:error', { detail, bubbles: true });
        Object.assign(this, { error, code });
      }
    }
    // Event constructors are bound to the current JSDOM window (${caseNumber}).
  `)}`;
  await import(eventsURL);
  source = source.replace("'@shopify/events'", JSON.stringify(eventsURL));
  source = source.replace("'./lavishta-bundle.js'", JSON.stringify(new URL('../assets/lavishta-bundle.js', import.meta.url).href));
  const runtime = await import(`data:text/javascript;base64,${Buffer.from(`${source}\n// runtime case ${++caseNumber}`).toString('base64')}`);
  await runtime.initialBundleReady;
  await tick();
  return {
    window: dom.window,
    document: dom.window.document,
    scrollContainerMediaQuery: (await import(containerURL)).scrollContainerMediaQuery,
    async dispose() {
      await tick();
      for (const timer of timers) clearTimeout(timer);
      dom.window.close();
      for (const [key, descriptor] of originals) {
        if (descriptor) Object.defineProperty(globalThis, key, descriptor);
        else delete globalThis[key];
      }
    },
  };
}

const productForm = '<form data-lv-product-form><input name="id" value="42"><input name="quantity" value="2"><button type="submit">Add to bag</button><p data-lv-form-error hidden></p></form>';
const jsonResponse = (data, ok = true) => ({ ok, json: async () => data });
const addPath = '/bn/cart/add.js';
const cartPath = '/bn/cart.js';

test('a double submit produces exactly one native cart addition and offers the cart without forcing it open', async () => {
  const requests = [];
  let resolveAdd;
  let actionCalls = 0;
  const formMarkup = productForm.replace('<button', '<input name="selling_plan" value="123"><input name="properties[Note]" value="Gift"><button');
  const item = { id: '42', quantity: 2, selling_plan: '123', properties: { Note: 'Gift' } };
  const page = await mount(`${formMarkup}<cart-items-component data-section-id="cart-drawer"></cart-items-component>`, {
    actions: { updateCart: async () => { actionCalls++; }, openCart: async () => { actionCalls++; } },
    fetch: (url, options) => {
      requests.push({ url, options });
      if (url === addPath) return new Promise((resolve) => { resolveAdd = resolve; });
      assert.equal(url, cartPath);
      return Promise.resolve(jsonResponse({ items: [item], item_count: 2 }));
    },
  });
  try {
    const form = page.document.querySelector('form');
    const events = [];
    const nativeSubmissions = [];
    page.document.addEventListener('shopify:cart:lines-update', (event) => events.push(event));
    form.addEventListener('submit', (event) => nativeSubmissions.push(event.defaultPrevented));
    form.dispatchEvent(new page.window.Event('submit', { bubbles: true, cancelable: true }));
    form.dispatchEvent(new page.window.Event('submit', { bubbles: true, cancelable: true }));
    assert.deepEqual(nativeSubmissions, [true, true]);
    assert.equal(form.querySelector('button').disabled, true);
    await tick();
    assert.equal(requests.length, 1);
    assert.equal(requests[0].url, addPath);
    assert.equal(requests[0].options.method, 'POST');
    assert.equal(requests[0].options.credentials, 'same-origin');
    assert.deepEqual(JSON.parse(requests[0].options.body), { items: [item], sections: 'cart-drawer', sections_url: '/bn/' });
    assert.equal(events.length, 1);
    assert.equal(events[0].target, form);
    assert.equal(events[0].context, 'product');
    assert.equal(events[0].action, 'add');
    const sections = { 'cart-drawer': '<div>Cart drawer</div>' };
    resolveAdd(jsonResponse({ items: [item], sections }));
    assert.deepEqual(await events[0].promise, {
      cart: { totalQuantity: 2 },
      detail: { items: [item], sections, source: 'lavishta-commerce', didError: false, cartFeedbackShown: true },
    });
    await tick();
    assert.deepEqual(requests.map(({ url }) => url), [addPath, cartPath]);
    assert.equal(actionCalls, 0);
    assert.equal(page.document.querySelector('[data-lv-notice-cart]').hidden, false);
    assert.equal(form.hasAttribute('aria-busy'), false);
    assert.equal(form.querySelector('button').disabled, false);
  } finally { await page.dispose(); }
});

test('rejected additions display the server error, recover controls and never retry automatically', async () => {
  const requests = [];
  const page = await mount(productForm, { addRoute: addPath, fetch: async (url) => {
    requests.push(url);
    return jsonResponse({ status: 422, description: 'Only one is available.' }, false);
  } });
  try {
    const form = page.document.querySelector('form');
    const events = [];
    page.document.addEventListener('shopify:cart:error', (event) => events.push(event));
    form.dispatchEvent(new page.window.Event('submit', { bubbles: true, cancelable: true }));
    await tick();
    assert.deepEqual(requests, [addPath]);
    assert.equal(events.length, 1);
    assert.equal(events[0].error, 'Only one is available.');
    assert.equal(form.querySelector('[data-lv-form-error]').textContent, 'Only one is available.');
    assert.equal(form.querySelector('[data-lv-form-error]').hidden, false);
    assert.equal(form.querySelector('button').disabled, false);
    assert.equal(form.querySelector('button').textContent, 'Add to bag');
  } finally { await page.dispose(); }
});

test('a bundle validates the existing bag before issuing a single combined addition', async () => {
  const calls = [];
  const fetches = [];
  const markup = `<lv-beauty-bundle><fieldset data-lv-bundle-row data-product-title="Serum"><input type="checkbox" data-lv-include checked><select data-lv-variant><option value="42" data-min="2" data-increment="2" data-max="4">Serum</option></select><input data-lv-quantity value="2"></fieldset><button data-lv-bundle-add hidden>Add</button><p data-lv-bundle-error hidden tabindex="-1"></p></lv-beauty-bundle>`;
  let existingQuantity = 4;
  const page = await mount(markup, {
    fetch: async (url, options) => {
      fetches.push(url);
      if (url === addPath) {
        calls.push(JSON.parse(options.body));
        return jsonResponse({ items: calls.at(-1).items });
      }
      return jsonResponse({ items: [{ variant_id: 42, quantity: existingQuantity }] });
    },
  });
  try {
    const bundle = page.document.querySelector('lv-beauty-bundle');
    const button = bundle.querySelector('button');
    assert.equal(button.hidden, false);
    button.click();
    await tick();
    assert.equal(calls.length, 0);
    assert.match(bundle.querySelector('[data-lv-bundle-error]').textContent, /up to 4/);
    assert.equal(button.disabled, false);
    existingQuantity = 2;
    button.click();
    await tick();
    assert.equal(calls.length, 1);
    assert.deepEqual(calls[0].items, [{ id: '42', quantity: 2 }]);
    assert.deepEqual(fetches, [cartPath, cartPath, addPath, cartPath]);
  } finally { await page.dispose(); }
});

test('newly morphed product cards receive saved state without another click', async () => {
  const page = await mount('', { storage: { 'lavishta:v1:wishlist': '["serum"]' } });
  try {
    const card = page.document.createElement('article');
    card.innerHTML = '<button data-lv-save="serum" aria-pressed="false" aria-label="Save Serum to wishlist">Save</button>';
    page.document.querySelector('main').append(card);
    await tick();
    assert.equal(card.querySelector('button').getAttribute('aria-pressed'), 'true');
    assert.equal(card.querySelector('button').getAttribute('aria-label'), 'Remove Serum from wishlist');
  } finally { await page.dispose(); }
});

test('wishlist mounts on the first action, balances scroll ownership and restores trigger focus', async () => {
  const page = await mount('<button data-lv-open="wishlist">Wishlist</button><dialog id="lv-wishlist-dialog" class="lv-commerce-dialog"><template data-lv-commerce-dialog-content><button data-lv-close>Close</button></template></dialog>');
  try {
    const opener = page.document.querySelector('[data-lv-open]');
    const dialog = page.document.querySelector('dialog');
    const unrelated = page.document.createElement('div');
    globalThis.__lvLocks.add(unrelated);
    assert.equal(dialog.querySelector('button'), null);
    opener.click();
    assert.equal(dialog.open, true);
    assert.equal(dialog.querySelector('template'), null);
    assert.equal(globalThis.__lvLocks.has(dialog), true);
    dialog.querySelector('button').click();
    assert.equal(dialog.open, false);
    assert.equal(globalThis.__lvLocks.has(dialog), false);
    assert.equal(globalThis.__lvLocks.has(unrelated), true);
    assert.equal(page.document.activeElement, opener);
    const close = dialog.querySelector('button');
    opener.click();
    assert.equal(dialog.querySelector('button'), close);
    close.click();
  } finally { await page.dispose(); }
});

test('saved fragment forms have distinct IDs across wishlist and recent sections', async () => {
  const widget = (mode) => `<lv-saved-products data-mode="${mode}"><p data-lv-list-status></p><div data-lv-list-content></div><div data-lv-list-empty hidden></div></lv-saved-products>`;
  const fragment = '<div data-lv-product-fragment data-handle="serum"><div data-lv-product-card><article><form id="lv-card-42" data-lv-product-form><label for="qty-42">Quantity</label><input id="qty-42" name="quantity" value="1"><button form="lv-card-42">Add</button></form></article></div></div>';
  const page = await mount(widget('wishlist') + widget('recent'), {
    storage: { 'lavishta:v1:wishlist': '["serum"]', 'lavishta:v1:recent': '["serum"]' },
    fetch: async () => ({ ok: true, text: async () => fragment }),
  });
  try {
    await tick();
    const forms = [...page.document.querySelectorAll('form')];
    assert.equal(forms.length, 2);
    assert.notEqual(forms[0].id, forms[1].id);
    for (const form of forms) {
      assert.equal(form.querySelector('button').getAttribute('form'), form.id);
      assert.equal(form.querySelector('label').htmlFor, form.querySelector('input').id);
    }
  } finally { await page.dispose(); }
});

test('deferred recently viewed reserves its card rows before the shopper reaches it', async () => {
  const delayed = Promise.withResolvers();
  const requests = [];
  const observations = [];
  const page = await mount(
    '<div class="page-wrapper"><section data-lv-saved-section><lv-saved-products data-mode="recent" data-limit="2" data-lv-defer-recent data-hide-empty><p data-lv-list-status role="status"></p><div class="lv-saved-grid" data-lv-list-content></div><div data-lv-list-empty hidden></div></lv-saved-products></section></div>',
    {
      storage: { 'lavishta:v1:recent': '["serum","cream","balm"]' },
      intersectionObserver: class {
        constructor(callback, options) { observations.push({ reveal: () => callback([{ isIntersecting: true }]), options }); }
        observe() {}
        disconnect() {}
      },
      fetch: async (url) => {
        const handle = new URL(url).pathname.split('/').at(-1);
        requests.push(handle);
        await delayed.promise;
        return { ok: true, text: async () => `<div data-lv-product-fragment data-handle="${handle}"><div data-lv-product-card><article>${handle}</article></div></div>` };
      },
    },
  );
  try {
    const content = page.document.querySelector('[data-lv-list-content]');
    const status = page.document.querySelector('[data-lv-list-status]');
    assert.deepEqual(requests, []);
    assert.equal(content.querySelectorAll('.lv-saved-placeholder[aria-hidden="true"]').length, 2);
    const wrapper = page.document.querySelector('.page-wrapper');
    assert.equal(observations[0].options.root, wrapper);
    wrapper.classList.remove('page-wrapper');
    page.scrollContainerMediaQuery.dispatchEvent(new page.window.Event('change'));
    assert.equal(observations[1].options.root, null);
    observations[0].reveal();
    assert.deepEqual(requests, []);
    observations[1].reveal();
    assert.equal(content.getAttribute('aria-busy'), 'true');
    assert.equal(status.classList.contains('visually-hidden'), true);
    delayed.resolve();
    await tick();
    assert.deepEqual(requests, ['serum', 'cream']);
    assert.equal(content.querySelectorAll('.lv-saved-placeholder').length, 0);
    assert.equal(content.querySelectorAll('article').length, 2);
    assert.equal(content.hasAttribute('aria-busy'), false);
    assert.equal(status.textContent, '');
  } finally { await page.dispose(); }
});

test('removing saved or compared products keeps keyboard focus in the list', async () => {
  for (const mode of ['wishlist', 'compare']) {
    const control = mode === 'wishlist' ? 'data-lv-save' : 'data-lv-compare';
    const page = await mount(
      `<lv-saved-products data-mode="${mode}"><p data-lv-list-status></p><div data-lv-list-content></div><div data-lv-list-empty hidden><a href="/collections/all">Shop all</a></div></lv-saved-products>`,
      {
        storage: { ['lavishta:v1:' + mode]: '["serum","cream","balm"]' },
        fetch: async (url) => {
          const handle = new URL(url).pathname.split('/').at(-1);
          const button = `<button ${control}="${handle}">Remove</button>`;
          const card = `<div data-lv-product-card><article>${button}</article></div>`;
          const compare = `<template data-lv-comparison><div data-lv-product-heading>${button}</div></template>`;
          return { ok: true, text: async () => `<div data-lv-product-fragment data-handle="${handle}">${card}${compare}</div>` };
        },
      },
    );
    try {
      const remove = async (handle) => {
        const button = page.document.querySelector(`[${control}="${handle}"]`);
        button.focus();
        button.click();
        await tick();
      };
      await remove('cream');
      assert.equal(page.document.activeElement.getAttribute(control), 'balm');
      await remove('balm');
      assert.equal(page.document.activeElement.getAttribute(control), 'serum');
      await remove('serum');
      assert.equal(page.document.activeElement, page.document.querySelector('[data-lv-list-empty] a'));
    } finally { await page.dispose(); }
  }
});

test('comparison preview stays closed when a delayed product resolves and clears only comparison', async () => {
  const delayed = Promise.withResolvers();
  const fragment = (handle) => `<div data-lv-product-fragment data-handle="${handle}"><template data-lv-comparison><a class="lv-comparison-product" href="/products/${handle}"><img src="/${handle}.jpg" alt=""><span>${handle}</span></a></template></div>`;
  const controls = '<lv-compare-preview hidden><button data-lv-compare-preview-close>Close</button><button data-lv-compare-preview-toggle>Toggle</button><p data-lv-compare-preview-status></p><ul data-lv-compare-preview-products></ul><button class="lv-compare-preview__open" data-lv-open="compare" disabled>Compare</button><button data-lv-compare-preview-clear disabled>Clear</button></lv-compare-preview>';
  let pendingSignal;
  const page = await mount(controls, {
    storage: { 'lavishta:v1:compare': '["serum","cream"]', 'lavishta:v1:wishlist': '["cream"]' },
    fetch: async (url, { signal }) => {
      const handle = new URL(url).pathname.split('/').at(-1);
      if (handle === 'serum') {
        pendingSignal = signal;
        await delayed.promise;
      }
      return { ok: true, text: async () => fragment(handle) };
    },
  });
  try {
    const preview = page.document.querySelector('lv-compare-preview');
    const compareMode = (value) => {
      page.document.body.toggleAttribute('data-lv-comparing', value);
      page.document.dispatchEvent(new page.window.Event('lv:compare-mode-change'));
    };
    compareMode(true);
    await page.window.customElements.whenDefined('lv-compare-preview');
    await tick();
    assert.equal(preview.hidden, false);
    assert.equal(preview.querySelector('[data-lv-open]').disabled, false);
    compareMode(false);
    assert.ok(pendingSignal.aborted);
    delayed.resolve();
    await tick();
    assert.equal(preview.hidden, true);
    assert.equal(preview.querySelectorAll('img').length, 0);
    compareMode(true);
    await tick();
    assert.equal(preview.querySelectorAll('img').length, 2);
    preview.querySelector('[data-lv-compare-preview-clear]').click();
    assert.equal(preview.querySelector('[data-lv-open]').disabled, true);
    assert.equal(preview.querySelectorAll('li[aria-hidden]').length, 4);
    assert.equal(page.window.localStorage.getItem('lavishta:v1:compare'), '[]');
    assert.equal(page.window.localStorage.getItem('lavishta:v1:wishlist'), '["cream"]');
  } finally {
    delayed.resolve();
    await page.dispose();
  }
});

test('localized product redirects keep saved products and canonical button state', async () => {
  const urls = [];
  const fragment = '<div data-lv-product-fragment data-handle="localized-serum"><div data-lv-product-card><article><a href="/bn/products/localized-serum">Serum</a><button data-lv-save="localized-serum" aria-pressed="false">Save</button></article></div></div>';
  const page = await mount('<lv-saved-products data-mode="wishlist"><p data-lv-list-status></p><div data-lv-list-content></div><div data-lv-list-empty hidden></div></lv-saved-products>', {
    storage: { 'lavishta:v1:wishlist': '["original-serum"]' },
    fetch: async (url) => { urls.push(String(url)); return { ok: true, url: 'https://lavishta.test/bn/products/localized-serum?section_id=lv-product-fragment', text: async () => fragment }; },
  });
  try {
    await tick();
    assert.match(urls[0], /^https:\/\/lavishta\.test\/bn\/products\/original-serum\?section_id=lv-product-card-fragment$/);
    assert.equal(page.document.querySelector('[data-lv-save]').getAttribute('aria-pressed'), 'true');
    assert.equal(page.document.querySelector('article a').pathname, '/bn/products/localized-serum');
    assert.deepEqual(JSON.parse(page.window.localStorage.getItem('lavishta:v1:wishlist')), ['localized-serum']);
    page.document.querySelector('[data-lv-save]').click();
    await tick();
    assert.deepEqual(JSON.parse(page.window.localStorage.getItem('lavishta:v1:wishlist')), []);
  } finally { await page.dispose(); }
});

const quickMarkup = '<article><a href="/bn/products/serum" data-lv-quick-view="serum">Quick view</a></article><dialog id="lv-quick-view-dialog" class="lv-commerce-dialog"><template data-lv-commerce-dialog-content><button data-lv-close>Close</button><p data-lv-quick-status role="status"></p><div data-lv-quick-body></div></template></dialog>';
const quickFragment = '<div data-lv-product-fragment data-handle="serum"><template data-lv-quick-content><div><p data-lv-quick-price>100</p><form data-lv-product-form id="quick-form"><label for="variant">Option</label><select id="variant" name="id" data-lv-quick-variant><option value="42" data-price="100" data-min="1" data-step="1">Small</option><option value="43" data-price="250" data-min="2" data-step="2" data-max="6">Large</option><option value="44" disabled>Unavailable</option></select><input name="quantity" type="number" value="1"><button type="submit">Add</button><p data-lv-form-error hidden></p></form></div></template></div>';
test('quick view fetches fresh localized product data, updates variant quantity rules and adds once', async () => {
  const requests = [], adds = [];
  let opens = 0, navigations = 0;
  const page = await mount(quickMarkup, {
    fetch: async (url, options) => {
      if (url === addPath) {
        adds.push(JSON.parse(options.body));
        return jsonResponse({ items: adds.at(-1).items });
      }
      if (url === cartPath) return jsonResponse({ items: adds.at(-1).items, item_count: 2 });
      requests.push(String(url));
      return { ok: true, text: async () => quickFragment };
    },
    actions: { openCart: async () => { opens++; } },
  });
  try {
    const opener = page.document.querySelector('[data-lv-quick-view]');
    const dialog = page.document.querySelector('dialog');
    page.document.querySelector('article').addEventListener('click', () => { navigations++; });
    opener.click();
    await tick();
    assert.equal(navigations, 0);
    assert.equal(dialog.open, true);
    assert.equal(globalThis.__lvLocks.has(dialog), true);
    assert.equal(requests[0], 'https://lavishta.test/bn/products/serum?section_id=lv-product-quick-fragment');
    const select = dialog.querySelector('select');
    const quantity = dialog.querySelector('input');
    assert.equal(dialog.querySelector('label').htmlFor, select.id);
    select.value = '43';
    select.dispatchEvent(new page.window.Event('change', { bubbles: true }));
    assert.equal(dialog.querySelector('[data-lv-quick-price]').textContent, '250');
    assert.equal(quantity.value, '2');
    assert.equal(quantity.min, '2');
    assert.equal(quantity.step, '2');
    assert.equal(quantity.max, '6');
    dialog.querySelector('form').dispatchEvent(new page.window.Event('submit', { bubbles: true, cancelable: true }));
    await tick();
    assert.deepEqual(adds[0].items, [{ id: '43', quantity: 2 }]);
    assert.equal(adds.length, 1);
    assert.equal(opens, 0);
    assert.equal(page.document.querySelector('[data-lv-notice-cart]').hidden, false);
    assert.equal(dialog.open, false);
    assert.equal(globalThis.__lvLocks.has(dialog), false);
    opener.click();
    await tick();
    assert.equal(requests.length, 2, 'quick view must not use a stale cached fragment');
    dialog.querySelector('[data-lv-close]').click();
    assert.equal(page.document.activeElement, opener);
  } finally { await page.dispose(); }
});
test('quick view preserves valid quantities and locks the chosen variant while adding', async () => {
  const fragment = quickFragment.replace('<select id="variant"', '<button type="button" data-lv-quick-choice="42">Small</button><select id="variant"');
  const adds = [];
  let finishAdd;
  const page = await mount(quickMarkup, {
    fetch: async (url, options) => {
      if (url === addPath) {
        adds.push(JSON.parse(options.body));
        return new Promise(resolve => { finishAdd = resolve; });
      }
      return { ok: true, text: async () => fragment };
    },
  });
  try {
    page.document.querySelector('[data-lv-quick-view]').click();
    await tick();
    const form = page.document.querySelector('[data-lv-product-form]');
    const quantity = form.querySelector('[name="quantity"]');
    const select = form.querySelector('[data-lv-quick-variant]');
    const shade = form.querySelector('[data-lv-quick-choice]');
    const add = form.querySelector('[type="submit"]');
    const error = form.querySelector('[data-lv-form-error]');
    quantity.value = '4';
    select.value = '43';
    select.dispatchEvent(new page.window.Event('change', { bubbles: true }));
    assert.equal(quantity.value, '4');
    form.dispatchEvent(new page.window.Event('submit', { bubbles: true, cancelable: true }));
    assert.ok(add.disabled && shade.disabled && select.disabled && quantity.disabled);
    shade.click();
    form.dispatchEvent(new page.window.Event('submit', { bubbles: true, cancelable: true }));
    await tick();
    assert.equal(adds.length, 1);
    assert.deepEqual(adds[0].items, [{ id: '43', quantity: 4 }]);
    finishAdd(jsonResponse({ status: 422, description: 'Only one left' }, false));
    await tick();
    assert.ok(!add.disabled && !shade.disabled && !select.disabled && !quantity.disabled);
    assert.equal(error.hidden, false);
    shade.click();
    assert.equal(error.hidden, true);
    assert.equal(quantity.value, '4');
  } finally { await page.dispose(); }
});

test('Quick View picker handles search, sold-out options and keyboard navigation without search', async () => {
  const fragment = quickFragment.replace('<select id="variant"', '<lv-quick-options class="lv-quick-picker"><select id="variant"')
    .replace('>Small</option>', '>GC42 Fair</option>')
    .replace('>Large</option>', '>GC43 Tawny</option>')
    .replace('>Unavailable</option>', '>GC44 Ivory — Sold out</option>')
    .replace('</select>', `</select>
      <button type="button" data-lv-picker-toggle aria-expanded="false"><span data-lv-picker-value>GC42 Fair</span></button>
      <div data-lv-picker-panel hidden><input type="search" data-lv-picker-search>
        <div data-lv-picker-results></div><p class="lv-quick-picker__empty" hidden>No results found</p>
      </div>
    </lv-quick-options>`);
  const page = await mount(quickMarkup, { fetch: async () => ({ ok: true, text: async () => fragment }) });
  try {
    page.document.querySelector('[data-lv-quick-view]').click();
    await tick();
    const dialog = page.document.querySelector('dialog');
    const picker = dialog.querySelector('lv-quick-options');
    const toggle = picker.querySelector('[data-lv-picker-toggle]');
    const panel = picker.querySelector('[data-lv-picker-panel]');
    const search = panel.querySelector('[data-lv-picker-search]');
    const setSearch = value => {
      search.value = value;
      search.dispatchEvent(new page.window.Event('input', { bubbles: true }));
    };
    const key = name => search.dispatchEvent(new page.window.KeyboardEvent('keydown', { key: name, bubbles: true, cancelable: true }));

    toggle.click();
    assert.equal(panel.hidden, false);
    assert.equal(page.document.activeElement, search);
    setSearch('ivory');
    const soldOut = panel.querySelector('[data-lv-picker-choice]:not([hidden])');
    assert.equal(soldOut.disabled, true);
    assert.equal(key('Enter'), false);
    assert.equal(picker.querySelector('select').value, '42');
    setSearch('no match');
    assert.equal(panel.querySelector('.lv-quick-picker__empty').hidden, false);
    key('Escape');
    assert.equal(panel.hidden, true);
    assert.equal(dialog.open, true);
    assert.equal(page.document.activeElement, toggle);
    toggle.click();
    setSearch('tawny gc43');
    dialog.dispatchEvent(new page.window.FocusEvent('focusin', { bubbles: true, relatedTarget: search }));
    assert.equal(panel.hidden, false);
    key('Enter');
    assert.equal(picker.querySelector('select').value, '43');
    assert.equal(toggle.textContent.trim(), 'GC43 Tawny');
    assert.equal(dialog.querySelector('[data-lv-quick-price]').textContent, '250');
    assert.equal(toggle.getAttribute('aria-expanded'), 'false');

    search.hidden = true;
    toggle.click();
    assert.equal(page.document.activeElement, toggle);
    toggle.dispatchEvent(new page.window.KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true, cancelable: true }));
    assert.equal(page.document.activeElement.textContent, 'GC42 Fair');
    page.document.activeElement.dispatchEvent(new page.window.KeyboardEvent('keydown', { key: 'ArrowUp', bubbles: true, cancelable: true }));
    assert.equal(page.document.activeElement, toggle);
    const closeDialog = dialog.querySelector('[data-lv-close]');
    closeDialog.focus();
    assert.equal(panel.hidden, true);
    assert.equal(page.document.activeElement, closeDialog);
    toggle.click();
    closeDialog.dispatchEvent(new page.window.Event('pointerdown', { bubbles: true }));
    assert.equal(toggle.getAttribute('aria-expanded'), 'false');
    assert.equal(dialog.open, true);
  } finally { await page.dispose(); }
});

test('quick view failure leaves a real product link and restores focus', async () => {
  const page = await mount(quickMarkup, { fetch: async () => ({ ok: false, status: 404 }) });
  try {
    const opener = page.document.querySelector('[data-lv-quick-view]');
    opener.click();
    await tick();
    const dialog = page.document.querySelector('dialog');
    assert.match(dialog.querySelector('[data-lv-quick-status]').textContent, /Could not load/);
    assert.equal(dialog.querySelector('[data-lv-quick-body] a').pathname, '/bn/products/serum');
    dialog.querySelector('[data-lv-close]').click();
    assert.equal(page.document.activeElement, opener);
  } finally { await page.dispose(); }
});

test('comparison differences switch keeps only distinct displayed values and is reversible',async()=>{
  const fragment=(handle,price)=>`<div data-lv-product-fragment data-handle="${handle}"><template data-lv-comparison><div data-lv-product-heading>${handle}</div><span data-lv-field="Brand">Same brand</span><span data-lv-field="Price">${price}</span></template></div>`;
  const page=await mount('<lv-saved-products data-mode="compare"><p data-lv-list-status></p><div data-lv-list-content></div><div data-lv-list-empty hidden></div></lv-saved-products>',{storage:{'lavishta:v1:compare':'["serum","cream"]'},fetch:async url=>({ok:true,text:async()=>String(url).includes('/serum?')?fragment('serum','100'):fragment('cream','200')})});
  try{await tick();const button=page.document.querySelector('.lv-comparison-toggle');assert.ok(button);const rows=[...page.document.querySelectorAll('tbody tr')];assert.deepEqual(rows.map(row=>row.firstElementChild.textContent),['Brand','Price']);button.click();assert.equal(button.getAttribute('aria-pressed'),'true');assert.deepEqual(rows.filter(row=>!row.hidden).map(row=>row.firstElementChild.textContent),['Price']);button.click();assert.equal(rows.filter(row=>!row.hidden).length,2);}finally{await page.dispose()}
});
test('quick view updates actual compare price and selected detail link',async()=>{
 const fragment=quickFragment.replace('<p data-lv-quick-price>100</p>','<p data-lv-quick-price>100</p><span data-lv-quick-original hidden><s></s></span><a data-lv-quick-detail href="/bn/products/serum">Details</a>').replace('data-price="250"','data-price="250" data-compare-price="300"');
 const page=await mount(quickMarkup,{fetch:async()=>({ok:true,text:async()=>fragment})});
 try{page.document.querySelector('[data-lv-quick-view]').click();await tick();const dialog=page.document.querySelector('dialog');const select=dialog.querySelector('select');select.value='43';select.dispatchEvent(new page.window.Event('change',{bubbles:true}));assert.equal(dialog.querySelector('[data-lv-quick-original]').hidden,false);assert.equal(dialog.querySelector('s').textContent,'300');assert.match(dialog.querySelector('[data-lv-quick-detail]').href,/variant=43/);select.value='42';select.dispatchEvent(new page.window.Event('change',{bubbles:true}));assert.equal(dialog.querySelector('[data-lv-quick-original]').hidden,true);}finally{await page.dispose()}
});

test('mix and match validates minimum picks and shows selected subtotal before discounts',async()=>{
 const row=(id,price)=>`<fieldset data-lv-bundle-row data-product-title="Product"><input type="checkbox" data-lv-include><select data-lv-variant><option value="${id}" data-price="${price}" data-min="1">Option</option></select><input type="number" data-lv-quantity value="1" min="1"></fieldset>`;
 const markup='<lv-beauty-bundle data-min-picks="2" data-max-picks="2" data-currency="BDT">'+row(42,10000)+row(43,20000)+'<div data-lv-bundle-subtotal hidden><strong></strong></div><p data-lv-bundle-hint></p><button data-lv-bundle-add hidden>Add</button><p data-lv-bundle-error hidden></p></lv-beauty-bundle>';
 const calls=[];const page=await mount(markup,{fetch:async(url,options)=>{
   if(url===addPath) calls.push(JSON.parse(options.body));
   return jsonResponse({items:[]});
 }});
 try{const button=page.document.querySelector('[data-lv-bundle-add]');const choices=page.document.querySelectorAll('[data-lv-include]');assert.equal(button.disabled,true);choices[0].click();assert.equal(button.disabled,true);choices[1].click();assert.equal(button.disabled,false);assert.equal(page.document.querySelector('[data-lv-bundle-subtotal]').hidden,false);assert.match(page.document.querySelector('[data-lv-bundle-subtotal] strong').textContent,/300/);button.click();await tick();assert.equal(calls.length,1);assert.deepEqual(calls[0].items,[{id:'42',quantity:1},{id:'43',quantity:1}]);}finally{await page.dispose()}
});
test('sample picker does not add another sample already in the current cart',async()=>{
 const markup='<lv-beauty-bundle data-min-picks="1" data-max-picks="1" data-lv-sample-products="10,11"><fieldset data-lv-bundle-row data-product-title="Sample"><input type="checkbox" data-lv-include checked><select data-lv-variant><option value="42" data-min="1">Sample</option></select><input type="number" data-lv-quantity value="1"></fieldset><button data-lv-bundle-add hidden>Add</button><p data-lv-bundle-error hidden tabindex="-1"></p></lv-beauty-bundle>';
 const requests=[];const page=await mount(markup,{fetch:async url=>{
   requests.push(url);
   return jsonResponse({items:[{product_id:11,variant_id:99,quantity:1}]});
 }});
 try{page.document.querySelector('[data-lv-bundle-add]').click();await tick();assert.deepEqual(requests,[cartPath]);assert.match(page.document.querySelector('[data-lv-bundle-error]').textContent,/already in your bag/);}finally{await page.dispose()}
});


test('confirmed cart updates batch read-only suggestion sections into one request', async () => {
  const requests = [];
  const markup = '<div data-lv-cart-recommendations="recommendations">Old picks</div><div data-lv-cart-samples="samples">Old samples</div>';
  const page = await mount(markup, { fetch: async url => {
    requests.push(new URL(url));
    return { ok: true, json: async () => ({ recommendations: '<div data-lv-cart-recommendations="recommendations">New picks</div>', samples: '<div data-lv-cart-samples="samples">New samples</div>' }) };
  } });
  try {
    const event = new page.window.Event('shopify:cart:lines-update');
    event.promise = Promise.resolve({});
    page.document.dispatchEvent(event);
    await new Promise(resolve => setTimeout(resolve, 260));
    assert.equal(requests.length, 1);
    assert.equal(requests[0].searchParams.get('sections'), 'recommendations,samples');
    assert.equal(page.document.querySelector('[data-lv-cart-recommendations]').textContent, 'New picks');
    assert.equal(page.document.querySelector('[data-lv-cart-samples]').textContent, 'New samples');
  } finally { await page.dispose(); }
});

test('quick-view variant changes retain responsive image candidates', async () => {
  const fragment=quickFragment.replace('<p data-lv-quick-price>100</p>','<img class="lv-quick-image" src="/small.jpg" srcset="/small-200.jpg 200w, /small.jpg 900w" sizes="100vw"><p data-lv-quick-price>100</p>').replace('data-price="100"','data-image="/small.jpg" data-price="100"').replace('data-price="250"','data-image="/large.jpg" data-image-srcset="/large-200.jpg 200w, /large.jpg 900w" data-image-width="900" data-image-height="1200" data-price="250"');
  const page=await mount(quickMarkup,{fetch:async()=>({ok:true,text:async()=>fragment})});
  try{
    page.document.querySelector('[data-lv-quick-view]').click();await tick();
    const image=page.document.querySelector('.lv-quick-image');
    assert.match(image.srcset,/small-200/);
    const select=page.document.querySelector('[data-lv-quick-variant]');select.value='43';select.dispatchEvent(new page.window.Event('change',{bubbles:true}));
    assert.equal(image.srcset,'/large-200.jpg 200w, /large.jpg 900w');
    assert.equal(image.getAttribute('sizes'),'100vw');assert.equal(image.width,900);assert.equal(image.height,1200);
  }finally{await page.dispose();}
});

test('confirmed cart updates reuse bundled sections and fetch only missing suggestions',async()=>{
  const requests=[];
  const page=await mount('<div data-lv-cart-recommendations="rec">Old</div><div data-lv-cart-samples="sample">Old sample</div>',{
    fetch:async url=>{requests.push(new URL(url));return {ok:true,json:async()=>({sample:'<div data-lv-cart-samples="sample">Fresh sample</div>'})}}
  });
  try{
    const event=new page.window.Event('shopify:cart:lines-update');
    event.promise=Promise.resolve({detail:{sections:{rec:'<div data-lv-cart-recommendations="rec">Bundled picks</div>'}}});
    page.document.dispatchEvent(event);
    await new Promise(resolve=>setTimeout(resolve,260));
    assert.equal(requests.length,1);
    assert.equal(requests[0].searchParams.get('sections'),'sample');
    assert.equal(page.document.querySelector('[data-lv-cart-recommendations]').textContent,'Bundled picks');
    assert.equal(page.document.querySelector('[data-lv-cart-samples]').textContent,'Fresh sample');
  }finally{await page.dispose()}
});
