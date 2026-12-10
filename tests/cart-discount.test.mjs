import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { JSDOM } from 'jsdom';

test('discount failure keeps the action and entered state available for a retry', async () => {
  const dom = new JSDOM(`
    <main><cart-items-component></cart-items-component><cart-discount-component data-section-id="cart">
      <form><input name="discount" required><button>Apply</button></form>
      <div id="discount-error" role="alert" class="hidden" ref="cartDiscountError">
        <small class="hidden" ref="cartDiscountErrorDiscountCode">Invalid discount</small>
        <small class="hidden" ref="cartDiscountErrorShipping">Shipping discount</small>
        <small class="hidden" ref="cartDiscountErrorService">Try again</small>
      </div>
      <ul><li class="cart-discount__pill" data-discount-code="EXISTING"><button>Remove</button></li></ul>
    </cart-discount-component></main>
  `, { runScripts: 'outside-only' });
  const { window } = dom;
  const { document } = window;
  const imports = `
    const CartItemsComponent = { get pendingQuantityUpdates() { return window.pendingQuantityUpdates; } };
    const sectionRenderer = {
      abortRender() {},
      async renderSection() { window.refreshes++; throw new TypeError('Offline'); },
    };
    const fetchConfig = (_, config) => config;
    const cartPerformance = { measureFromEvent() {} };
    function requestIdleCallback(callback) { callback(); }
    class CartErrorEvent extends Event { constructor() { super('cart-error'); } }
    class CartDiscountUpdateEvent extends Event {
      constructor() { super('cart-discount-update'); }
      static createPromise() {
        const deferred = Promise.withResolvers();
        deferred.promise.catch(() => {});
        return deferred;
      }
      static createCartFromAjaxResponse(data) { return data; }
    }
  `;
  const [component, discount] = await Promise.all(['component.js', 'cart-discount.js'].map((name) =>
    readFile(new URL(`../assets/${name}`, import.meta.url), 'utf8')
  ));
  const script = [component, discount].join('\n').replace(/^import .*\n/gm, '').replace(/^export /gm, '');

  try {
    window.Theme = { routes: { cart_update_url: '/cart/update.js' } };
    window.refreshes = 0;
    window.pendingQuantityUpdates = [];
    window.eval(imports + script);

    const control = document.querySelector('cart-discount-component');
    const input = control.querySelector('input');
    const form = input.form;
    const removeButton = control.querySelector('.cart-discount__pill button');
    const submit = () => control.applyDiscount({ target: form, preventDefault() {}, stopPropagation() {} });
    const remove = () => {
      const click = new window.MouseEvent('click');
      Object.defineProperty(click, 'target', { value: removeButton });
      return control.removeDiscount(click);
    };
    const alert = () => control.querySelector('[role=alert]:not(.hidden) small:not(.hidden)')?.textContent;
    const writes = [];
    let response = () => { throw new window.TypeError('Offline'); };
    window.fetch = async (_, options) => {
      writes.push(JSON.parse(options.body).discount);
      return response();
    };

    input.value = 'NEW';
    input.focus();
    await submit();
    assert.equal(alert(), 'Try again');
    assert.equal(input.hasAttribute('aria-invalid'), false);
    assert.equal(input.getAttribute('aria-describedby'), 'discount-error');
    assert.equal(input.value, 'NEW');
    assert.equal(document.activeElement, input);
    assert.equal(input.readOnly, false);
    assert.deepEqual(writes, ['EXISTING,NEW']);

    response = () => ({ ok: true, json: async () => ({ discount_codes: [{ code: 'NEW', applicable: false }] }) });
    const quantityUpdate = Promise.withResolvers();
    const items = document.querySelector('cart-items-component');
    items.flushQuantityChanges = () => {
      window.pendingQuantityUpdates = [quantityUpdate.promise];
      items.flushQuantityChanges = () => {};
    };
    const applying = submit();
    await Promise.resolve();
    assert.deepEqual(writes, ['EXISTING,NEW']);
    window.pendingQuantityUpdates = [];
    quantityUpdate.resolve();
    await applying;
    assert.equal(alert(), 'Invalid discount');
    assert.equal(input.getAttribute('aria-invalid'), 'true');
    assert.equal(input.getAttribute('aria-describedby'), 'discount-error');
    control.clearDiscountError();
    assert.equal(input.hasAttribute('aria-invalid'), false);
    assert.equal(input.hasAttribute('aria-describedby'), false);
    assert.equal(alert(), undefined);
    assert.equal(input.value, 'NEW');
    assert.equal(document.activeElement, input);

    response = () => ({ ok: false, status: 503 });
    removeButton.focus();
    await remove();
    assert.equal(alert(), 'Try again');
    assert.equal(document.activeElement, removeButton);
    assert.equal(removeButton.hasAttribute('aria-disabled'), false);
    assert.equal(removeButton.closest('li').dataset.discountCode, 'EXISTING');

    response = () => ({ ok: true, json: async () => ({ discount_codes: [] }) });
    await remove();
    await remove();
    assert.equal(alert(), 'Try again');
    assert.deepEqual(writes, ['EXISTING,NEW', 'EXISTING,NEW', '', '']);
    assert.equal(window.refreshes, 2);
  } finally {
    window.close();
  }
});
