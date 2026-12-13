import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { JSDOM } from 'jsdom';
import { Liquid } from 'liquidjs';

const read = (name) => readFile(new URL(`../${name}`, import.meta.url), 'utf8');
const attribute = 'Lavishta district code';

async function district(form, saved = '') {
  const template = (await read('snippets/lv-cart-district.liquid'))
    .replace(/{% doc %}[\s\S]*?{% enddoc %}/, '')
    .replace(/{% stylesheet %}[\s\S]*?{% endstylesheet %}/, '');
  const liquid = new Liquid();
  liquid.registerFilter('t', (key) => key);
  liquid.registerFilter('asset_url', (key) => key);
  return liquid.parseAndRender(template, { form_id: form, cart: { attributes: { [attribute]: saved } } });
}

async function makeCart(t, saved) {
  const dom = new JSDOM(`
    <form id="cart-form" action="/bn/cart" method="post"></form>
    ${await district('cart-form', saved)}
    <form id="cart-drawer-form" action="/bn/cart" method="post"></form>
    ${await district('cart-drawer-form', saved)}
  `, { url: 'https://shop.example/bn/cart', runScripts: 'outside-only' });
  t.after(() => dom.window.close());
  return dom.window;
}

test('both cart controls offer the full district list and submit only their own selection', async (t) => {
  const window = await makeCart(t, 'BD-13');
  const [page, drawer] = window.document.querySelectorAll('select');
  assert.equal(page.value, 'BD-13');
  assert.equal(drawer.value, 'BD-13');
  assert.notEqual(page.id, drawer.id);
  assert.deepEqual([...page.options].map((option) => option.value).sort(), [
    '', ...Array.from({ length: 64 }, (_, index) => `BD-${String(index + 1).padStart(2, '0')}`)
  ]);
  assert.equal(page.selectedOptions[0].textContent.trim(), 'Dhaka');
  assert.equal([...page.options].find((option) => option.value === 'BD-64').textContent.trim(), 'Thakurgaon');
  assert.ok(page.required && drawer.required);
  drawer.value = 'BD-64';
  assert.deepEqual([...new window.FormData(page.form)], [[`attributes[${attribute}]`, 'BD-13']]);
  assert.deepEqual([...new window.FormData(drawer.form)], [[`attributes[${attribute}]`, 'BD-64']]);
  drawer.value = '';
  assert.equal(drawer.form.checkValidity(), false);
});

test('checkout waits for the latest canonical selection and both surfaces reflect native readback', async (t) => {
  const window = await makeCart(t);
  const responses = [];
  window.Theme = { routes: { cart_update_url: '/bn/cart/update.js' } };
  window.fetch = (url, init) => {
    const deferred = Promise.withResolvers();
    responses.push({ url, init, ...deferred });
    return deferred.promise;
  };
  const source = (await read('assets/lv-cart-district.js')).replace(/^import[^;]*;\n/gm, '');
  window.eval(`
    class Component extends HTMLElement {
      connectedCallback() {}
      disconnectedCallback() {}
      updatedCallback() {}
    }
    const fetchConfig = (_, options) => options;
    let cartLock = Promise.resolve();
    const withCartMutationLock = (mutate) => cartLock = cartLock.then(mutate);
    ${source}
  `);
  const [page, drawer] = window.document.querySelectorAll('lv-cart-district');
  const [pageSelect, drawerSelect] = window.document.querySelectorAll('select');
  const change = (select, value) => {
    select.value = value;
    select.dispatchEvent(new window.Event('change', { bubbles: true }));
  };
  change(pageSelect, 'BD-13');
  await Promise.resolve();
  const first = responses[0];
  assert.equal(first.url, '/bn/cart/update.js');
  assert.deepEqual(JSON.parse(first.init.body), { attributes: { [attribute]: 'BD-13' } });
  assert.equal(drawerSelect.value, 'BD-13');
  assert.equal(drawer.dataset.savedDistrict, '');
  change(drawerSelect, 'BD-64');
  const checkout = page.prepareCheckout();
  assert.ok(checkout);
  first.resolve({ ok: true, json: async () => ({ attributes: { [attribute]: 'BD-13' } }) });
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(pageSelect.value, 'BD-64');
  assert.equal(page.dataset.savedDistrict, 'BD-13');
  assert.equal(page.getAttribute('aria-busy'), 'true');
  responses[1].resolve({ ok: true, json: async () => ({ attributes: { [attribute]: 'BD-64' } }) });
  assert.equal(await checkout, false);
  assert.equal(page.prepareCheckout(), null);
  assert.equal(page.dataset.savedDistrict, 'BD-64');
  assert.equal(drawer.dataset.savedDistrict, 'BD-64');
  assert.equal(pageSelect.value, 'BD-64');
  assert.equal(drawerSelect.value, 'BD-64');

  change(pageSelect, 'BD-13');
  await new Promise(resolve => setImmediate(resolve));
  const rejected = page.prepareCheckout();
  responses[2].resolve({ ok: true, json: async () => ({ attributes: { [attribute]: 'BD-64' } }) });
  assert.equal(await rejected, true);
  assert.equal(pageSelect.value, 'BD-64');
  assert.equal(page.querySelector('[role="alert"]').hidden, false);
});

test('district setting defaults off and gates both Shopify cart and product accelerated buttons', async () => {
  const schema = JSON.parse(await read('config/settings_schema.json'));
  const districtSetting = schema.flatMap((group) => group.settings || []).find((item) => item.id === 'lv_checkout_district');
  assert.equal(districtSetting?.default, false);
  const summary = await read('snippets/cart-summary.liquid');
  assert.match(summary, /settings\.lv_checkout_district and cart\.requires_shipping/);
  assert.match(summary, /render 'lv-cart-district', form_id: cart_form_id/);
  const product = await read('blocks/accelerated-checkout.liquid');
  assert.match(product, /unless settings\.lv_checkout_district/);
});

test('district module loads before an empty drawer receives its first item', async () => {
  const scripts = await read('snippets/scripts.liquid');
  assert.match(scripts, /{% if settings\.lv_checkout_district %}\s*<script src="{{ 'lv-cart-district\.js' \| asset_url }}"/);
  const selector = await read('snippets/lv-cart-district.liquid');
  assert.doesNotMatch(selector, /<script/);
});
