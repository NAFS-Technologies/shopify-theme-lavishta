import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { Liquid } from 'liquidjs';

const markup = (await readFile(new URL('../snippets/lv-card-sale-ribbon.liquid', import.meta.url), 'utf8'))
  .replace(/{%-?\s*doc\s*-?%}[\s\S]*?{%-?\s*enddoc\s*-?%}/, '');
const liquid = new Liquid({ jsTruthy: false });
const yesterday = new Date(Date.now() - 86_400_000).toISOString();
const tomorrow = new Date(Date.now() + 86_400_000).toISOString();
const followingDay = new Date(Date.now() + 172_800_000).toISOString();

function renderRibbon({ enabled = true, available = true, label = 'Sale & savings', start = yesterday, end = tomorrow } = {}) {
  return liquid.parseAndRender(markup, {
    settings: { lv_card_sale_ribbon: enabled },
    product: {
      available,
      metafields: {
        lavishta: {
          flash_sale_label: { value: label },
          flash_sale_starts_at: { value: start },
          flash_sale_ends_at: { value: end },
        },
      },
    },
  });
}

test('card sale ribbon renders only approved, active labels on available products', async () => {
  const active = await renderRibbon();
  assert.match(active, /<lv-card-sale-ribbon[^>]+data-expires="\d+"/);
  assert.match(active, /class="visually-hidden">Sale &amp; savings/);
  assert.match(active, /class="lv-card-sale-ribbon__track" aria-hidden="true"/);
  assert.match(await renderRibbon({ start: null }), /<lv-card-sale-ribbon/);

  for (const blocked of [
    { available: false },
    { enabled: false },
    { label: '  ' },
    { end: yesterday },
    { end: null },
    { start: tomorrow, end: followingDay },
  ]) {
    assert.equal((await renderRibbon(blocked)).trim(), '');
  }
});

test('product cards show an exact saving or a sold-out badge in their respective slots', async () => {
  const badge = (await readFile(new URL('../snippets/lv-card-badge.liquid', import.meta.url), 'utf8'))
    .replace(/{%-?\s*doc\s*-?%}[\s\S]*?{%-?\s*enddoc\s*-?%}/, '');
  liquid.registerFilter('t', key => key);
  const product = { available: true, price: 215000, compare_at_price: 242000, price_varies: false, compare_at_price_varies: false };
  const render = (kind, changes = {}) => liquid.parseAndRender(badge, {
    kind, product: { ...product, ...changes }, settings: { lv_card_sale_percent: true },
  });
  assert.match(await render('sale'), /−11%/);
  assert.equal((await render('sold_out')).trim(), '');
  for (const state of [{ available: false }, { price_varies: true }, { compare_at_price_varies: true }, { price: 242000 }]) {
    assert.equal((await render('sale', state)).trim(), '');
  }
  assert.match(await render('sold_out', { available: false }), /lavishta\.shopping\.sold_out/);
});
