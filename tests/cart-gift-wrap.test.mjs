import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { JSDOM } from 'jsdom';

const scripts = await Promise.all(['component-cart-items.js', 'lv-cart-gift-wrap.js']
  .map((file) => readFile(new URL(`../assets/${file}`, import.meta.url), 'utf8')));
const source = scripts.join('\n').replace(/^import[^;]*;\n/gm, '').replace(/^export /gm, '');

function runCart(t) {
  const dom = new JSDOM(`
    <cart-items-component data-section-id="cart">
    <table><tbody>
      <tr data-key="regular"><td><cart-quantity-selector-component><input value="2"></cart-quantity-selector-component></td></tr>
      <tr data-key="ordinary"><td><cart-quantity-selector-component><input value="1"></cart-quantity-selector-component></td></tr>
    </tbody></table>
    <lv-cart-gift-wrap data-variant="12" data-wrapped="false" data-section-id="cart"
      data-wrap-error="Wrapping could not be updated" data-message-error="Message could not be saved">
      <input data-gift-toggle type="checkbox">
      <label data-gift-message hidden><textarea data-gift-note></textarea></label>
      <p data-gift-error hidden></p>
    </lv-cart-gift-wrap>
    </cart-items-component>
  `, { url: 'https://store.example/en/products/item', runScripts: 'outside-only' });
  t.after(() => dom.window.close());
  const { window } = dom;
  const requests = [];
  const cart = {
    items: [
      { key: 'regular', variant_id: 10, quantity: 2 },
      { key: 'ordinary', variant_id: 12, quantity: 1 },
    ],
    attributes: { 'Delivery instructions': 'Call when near' },
  };
  let loseAddResponse = false;
  let rejectQuantity = false;
  let addGate = null;
  const mutations = () => requests.filter((request) => request.body);
  const addWrappingLine = () => {
    cart.items.push({ key: 'wrapping', variant_id: 12, quantity: 1, properties: { _lv_gift_wrap: '1' } });
  };
  window.Theme = {
    routes: {
      cart_url: '/en/cart', cart_add_url: '/en/cart/add.js',
      cart_update_url: '/en/cart/update.js', cart_change_url: '/en/cart/change.js',
    },
  };
  window.fetch = async (url, options) => {
    const body = options.body ? JSON.parse(options.body) : null;
    requests.push({ url, body });
    if (url.endsWith('/add.js')) {
      await addGate?.promise;
      addWrappingLine();
      if (loseAddResponse) throw new TypeError('Connection dropped after cart changed');
    } else if (url.endsWith('/change.js')) {
      if (rejectQuantity) return { ok: false, text: async () => '{"errors":"Out of stock"}' };
      for (const line of cart.items) if (line.key === body.id) line.quantity = body.quantity;
      cart.items = cart.items.filter((line) => line.quantity);
    } else if (url.endsWith('/update.js')) {
      for (const line of cart.items) if (line.key in (body.updates ?? {})) line.quantity = body.updates[line.key];
      cart.items = cart.items.filter((line) => line.quantity);
      for (const [id, quantity] of Object.entries(body.updates ?? {})) {
        if (/^\d+$/.test(id) && quantity > 0) cart.items.push({ key: id + ':new', variant_id: Number(id), quantity });
      }
      Object.assign(cart.attributes, body.attributes);
    }
    const data = { ...structuredClone(cart), item_count: cart.items.length, sections: { cart: '<div></div>' } };
    return { ok: true, json: async () => data, text: async () => JSON.stringify(data) };
  };
  window.eval(`
    class Component extends HTMLElement {
      connectedCallback() {}
      disconnectedCallback() {}
      get refs() { return { cartItemRows: [...this.querySelectorAll('tr[data-key]')] }; }
    }
    const createViewEventElement = (base) => base;
    const StandardEvents = {
      cartLinesUpdate: 'cart-lines-update',
      cartDiscountUpdate: 'discount-update',
      cartNoteUpdate: 'note-update',
    };
    const ThemeEvents = { quantitySelectorUpdate: 'quantity-selector-update' };
    const cartPerformance = { createStartingMarker() {}, measureFromMarker() {} };
    const sectionRenderer = { abortRender() {}, renderSection() {} };
    const morphSection = () => {};
    const resetShimmer = () => {};
    const prefersReducedMotion = () => true;
    const debounce = (func) => Object.assign(func, { flush() {} });
    const fetchConfig = (_, config) => config;
    class CartErrorEvent extends Event { constructor() { super('cart-error'); } }
    class CartLinesUpdateEvent extends Event {
      constructor({ promise }) { super('cart-lines-update', { bubbles: true }); this.promise = promise; }
      static createCartFromAjaxResponse(data) { return data; }
      static createPromise() {
        const pending = Promise.withResolvers();
        pending.promise.catch(() => {});
        return pending;
      }
    }
    ${source}
  `);
  const widget = window.document.querySelector('lv-cart-gift-wrap');
  const checkbox = widget.querySelector('input');
  const textarea = widget.querySelector('textarea');
  async function setWrap(checked) {
    checkbox.checked = checked;
    checkbox.dispatchEvent(new window.Event('change', { bubbles: true }));
    return widget.prepareCheckout();
  }

  return {
    cart, mutations, widget, checkbox, textarea, setWrap, window,
    items: window.document.querySelector('cart-items-component'),
    loseAddResponse() { loseAddResponse = true; },
    rejectQuantity() { rejectQuantity = true; },
    pauseAdd() {
      addGate = Promise.withResolvers();
      return addGate.resolve;
    },
  };
}

test('checkout waits for a paid wrapping line and its note, and removal preserves ordinary purchases and attributes', async (t) => {
  const { cart, mutations, widget, checkbox, textarea, setWrap } = runCart(t);

  assert.equal(await setWrap(true), false);
  assert.equal(checkbox.checked, true);
  assert.equal(textarea.parentElement.hidden, false);
  assert.deepEqual(mutations()[0].body.items, [{ id: '12', quantity: 1, properties: { _lv_gift_wrap: '1' } }]);
  assert.equal(await setWrap(true), false);
  assert.equal(mutations().length, 1);

  textarea.value = 'Happy birthday!';
  assert.equal(await widget.prepareCheckout(), false);
  assert.equal(cart.attributes['Gift message'], 'Happy birthday!');
  assert.equal(widget.prepareCheckout(), null);

  assert.equal(await setWrap(false), false);
  assert.equal(checkbox.checked, false);
  assert.equal(textarea.parentElement.hidden, true);
  assert.equal(textarea.value, '');
  assert.deepEqual(mutations().at(-1).body.updates, { wrapping: 0 });
  assert.deepEqual(cart.items.map((line) => line.key), ['regular', 'ordinary']);
  assert.equal(cart.attributes['Gift message'], '');
  assert.equal(cart.attributes['Delivery instructions'], 'Call when near');
});

test('an uncertain add is reconciled from the Shopify cart without a duplicate charge', async (t) => {
  const { mutations, widget, checkbox, setWrap, loseAddResponse } = runCart(t);
  loseAddResponse();

  assert.equal(await setWrap(true), false);
  assert.equal(checkbox.checked, true);
  assert.equal(widget.querySelector('[data-gift-error]').hidden, true);
  assert.equal(mutations().length, 1);
});

test('checkout normalizes duplicated wrapping lines to one without reducing other quantities', async (t) => {
  const { cart, mutations, widget } = runCart(t);
  cart.items.push(
    { key: 'wrapping', variant_id: 12, quantity: 2, properties: { _lv_gift_wrap: '1' } },
    { key: 'wrapping-discount-split', variant_id: 12, quantity: 1, properties: { _lv_gift_wrap: '1' } },
  );
  widget.dataset.wrapped = 'true';
  widget.dataset.wrapQuantity = '3';

  assert.equal(await widget.prepareCheckout(), false);
  assert.deepEqual(mutations()[0].body.updates, { wrapping: 1, 'wrapping-discount-split': 0 });
  assert.deepEqual(cart.items.map(({ key, quantity }) => [key, quantity]), [['regular', 2], ['ordinary', 1], ['wrapping', 1]]);
  assert.equal(widget.prepareCheckout(), null);
});

test('last-item removal waits for an in-flight wrapping add and clears any unseen wrapping line', async (t) => {
  const { cart, items, mutations, widget, setWrap, pauseAdd } = runCart(t);
  cart.items.pop();
  items.querySelector('[data-key="ordinary"]').remove();

  const release = pauseAdd();
  const add = setWrap(true);
  const remove = items.updateQuantity({ line: 1, quantity: 0, action: 'clear' });
  await new Promise((resolve) => setImmediate(resolve));
  assert.deepEqual(mutations().map(({ url }) => url), ['/en/cart/add.js']);
  assert.equal(widget.hasAttribute('data-gift-checkout-held'), true);
  release();

  assert.equal(await add, false);
  const finalCart = await remove;
  assert.deepEqual(finalCart.items, []);
  assert.deepEqual(cart.items, []);
  assert.deepEqual(mutations().map(({ url }) => url), ['/en/cart/add.js', '/en/cart/change.js', '/en/cart/update.js']);
  assert.deepEqual(mutations().at(-1).body.updates, { wrapping: 0 });
});

test('accelerated checkout remains gated while a gift message is dirty or saving', async (t) => {
  const { widget, textarea, window, setWrap } = runCart(t);
  assert.equal(await setWrap(true), false);
  assert.equal(widget.hasAttribute('data-gift-checkout-held'), false);

  textarea.value = 'Enjoy!';
  textarea.dispatchEvent(new window.Event('input', { bubbles: true }));
  assert.equal(widget.hasAttribute('data-gift-checkout-held'), true);
  widget.removeAttribute('data-gift-checkout-held');
  assert.equal(widget.hasAttribute('data-gift-checkout-held'), true);

  const save = widget.prepareCheckout();
  assert.equal(widget.hasAttribute('data-gift-checkout-held'), true);
  assert.equal(await save, false);
  assert.equal(widget.hasAttribute('data-gift-checkout-held'), false);
});

test('a rejected quantity change restores the field in its line when a wrap row precedes it', async (t) => {
  const { items, rejectQuantity } = runCart(t);
  const ordinary = items.querySelector('[data-key="ordinary"]');
  ordinary.insertAdjacentHTML('beforebegin', '<tr data-key="wrap" data-lv-gift-wrap-line><td></td></tr>');
  const firstInput = items.querySelector('[data-key="regular"] input');
  const changedInput = ordinary.querySelector('input');
  firstInput.value = '9';
  changedInput.value = '8';
  rejectQuantity();

  assert.equal(await items.updateQuantity({ line: 3, quantity: 8, action: 'change' }), undefined);
  assert.equal(firstInput.value, '9');
  assert.equal(changedInput.value, '1');
});

test('a wrapping add cleans up the paid line when outside code removed the final product', async (t) => {
  const { cart, checkbox, mutations, setWrap, pauseAdd } = runCart(t);
  const release = pauseAdd();
  const add = setWrap(true);
  await new Promise((resolve) => setImmediate(resolve));
  cart.items = [];
  release();

  assert.equal(await add, true);
  assert.deepEqual(cart.items, []);
  assert.equal(checkbox.checked, false);
  assert.deepEqual(mutations().map(({ url }) => url), ['/en/cart/add.js', '/en/cart/update.js']);
});

test('changing a shade replaces only that line and keeps its quantity in one request', async t => {
  const { items, cart, mutations, window } = runCart(t);
  const row = items.querySelector('[data-key="regular"]');
  row.dataset.lvUndoVariant = '10';
  row.dataset.lvUndoQuantity = '2';
  row.querySelector('td').insertAdjacentHTML('beforeend',
    '<details class="lv-cart-choice" open><select><option value="15">Warm Sand</option></select><button data-lv-change-option>Update</button></details>');
  const confirmed = new Promise(resolve => items.addEventListener('cart-lines-update', event => resolve(event.promise), {once:true}));
  const button = row.querySelector('button');
  button.click();
  button.click();
  await confirmed;
  await new Promise(resolve => window.setTimeout(resolve, 1));
  assert.equal(mutations().length, 1);
  assert.equal(mutations()[0].url, '/en/cart/update.js');
  assert.deepEqual(mutations()[0].body.updates, { regular: 0, 15: 2 });
  assert.deepEqual(cart.items.map(item => [item.variant_id, item.quantity]), [[12,1], [15,2]]);
  assert.equal(button.disabled, false);
});

test('a stale or already present replacement must not overwrite another cart line', async t => {
  const { items, cart, mutations } = runCart(t);
  await items.updateQuantity({ line: 1, quantity: 2, action: 'change', variant: '12' });
  await items.updateQuantity({ line: 1, quantity: 3, action: 'change', variant: '15' });
  assert.equal(mutations().length, 0);
  assert.deepEqual(cart.items.map(item => item.quantity), [2,1]);
});
