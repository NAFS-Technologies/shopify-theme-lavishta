import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { Liquid } from 'liquidjs';

const read = (name) => readFileSync(new URL('../' + name, import.meta.url), 'utf8');
const schema = JSON.parse(read('config/settings_schema.json')).find(group => group.name === 'Cart buttons');
const defaults = Object.fromEntries(schema.settings.filter(s => s.id).map(s => [s.id, s.default]));
const liquid = new Liquid();
const template = liquid.parse(read('snippets/lv-cart-button-style.liquid').split('{%- enddoc -%}')[1]);
const render = (action, changes = {}) => liquid.renderSync(template, { action, settings: { ...defaults, ...changes } })
  .split(';').filter(s => s.trim()).map(s => s.trim());

test('cart checkout and Apply share colors by default and keep individual radii', () => {
  const overrides = { lv_checkout_bg: '#123456', lv_checkout_text: '#ABCDEF', lv_checkout_radius: 0 };
  const checkout = render('checkout', overrides);
  const apply = render('apply', overrides);
  assert.deepEqual(checkout.slice(0, 5), apply.slice(0, 5));
  assert.deepEqual(checkout, ['--lv-cart-bg: #123456', '--lv-cart-text: #ABCDEF', '--lv-cart-hover: #C5004F',
    '--lv-cart-pressed: #A60042', '--lv-cart-disabled: #765963', 'border-radius: 0px']);
  assert.equal(apply.at(-1), 'border-radius: 8px');
});

test('independent Apply colors do not change checkout or require custom CSS', () => {
  const settings = { lv_apply_match: false, lv_apply_bg: '#112233', lv_apply_text: '#eeeeee', lv_apply_hover: '#223344',
    lv_apply_pressed: '#051525', lv_apply_disabled: '#ffffff', lv_apply_radius: 11 };
  assert.deepEqual(render('apply', settings), ['--lv-cart-bg: #112233', '--lv-cart-text: #eeeeee', '--lv-cart-hover: #223344',
    '--lv-cart-pressed: #051525', '--lv-cart-disabled: #ffffff', 'border-radius: 11px']);
  assert.deepEqual(render('checkout', settings), render('checkout'));
  const data = read('config/settings_data.json');
  const custom = JSON.parse(data.slice(data.indexOf('{'))).platform_customizations?.custom_css || [];
  assert.doesNotMatch(custom.join(''), /cart__checkout-button|cart-discount__button/);
});
