import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';import { readFileSync } from 'node:fs';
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

test('shared card prices keep shelf and native pricing and purchase semantics', async () => {
  const root = new URL('../snippets/', import.meta.url).pathname;
  const engine = new Liquid({ root, extname: '.liquid', jsTruthy: false });
  const fixtureSnippets = {
    'price-styles.liquid': '',
    'quick-add.liquid': '<quick-add-component data-product-id="{{ product.id }}"></quick-add-component>',
  };
  const source = file => (fixtureSnippets[file.split('/').at(-1)] ?? readFileSync(file, 'utf8'))
    .replace(/{%-?\s*doc\s*-?%}[\s\S]*?{%-?\s*enddoc\s*-?%}/g, '');
  engine.options.fs = { ...engine.options.fs, readFile: async file => source(file) };
  engine.registerFilter('t', key => key);
  engine.registerFilter('money', amount => `BDT ${amount / 100}.00`);
  engine.registerFilter('money_without_trailing_zeros', amount => `৳${amount / 100}`);
  engine.registerFilter('money_with_currency', amount => `৳${amount / 100} BDT`);
  engine.registerFilter('unit_price_with_measurement', (price, measurement) => `${price}/${measurement.reference_unit}`);
  engine.registerFilter('inline_asset_content', () => '<svg></svg>');
  const variant = { price: 8000, compare_at_price: 10000, unit_price: 400, unit_price_measurement: { reference_value: 1, reference_unit: 'ml' } };
  const item = {
    id: 87, title: 'Serum & oil', handle: 'serum', url: '/products/serum',
    available: true, selected_or_first_available_variant: variant,
    price: 8000, price_min: 8000, price_max: 14000,
    compare_at_price: 10000, price_varies: false, compare_at_price_varies: false,
  };
  const ctx = {
    template: { name: 'collection' },
    settings: { lv_card_sale_percent: true, lv_compact_bdt: true },
    cart: { currency: { iso_code: 'BDT' } },
  };
  const render = (source, scope) => engine.parseAndRender(source, scope, { globals: scope });
  const native = (product, flags = {}, settings = {}) => render(
    "{% render 'price', product_resource: item, show_unit_price: true, show_card_saving: true, show_selected_variant_price: selected %}",
    { ...ctx, item: product, ...flags, settings: { ...ctx.settings, ...settings } },
  );
  const sale = await native(item);
  assert.match(sale, /ref="priceContainer"/);
  assert.match(sale, /class="lv-card__amounts"[\s\S]+৳80[\s\S]+৳100[\s\S]+lv-card__saving">−20%/);
  assert.match(sale, /class="unit-price"[\s\S]+৳4\/ml/);
  assert.match(await native(item, {}, { currency_code_enabled_product_cards: true }), /৳80 BDT/);
  const variable = { ...item, price_varies: true };
  const from = await native(variable);
  assert.match(from, /lavishta.shopping.from[\s\S]+৳80/);
  assert.doesNotMatch(from, /compare-at-price|lv-card__saving|class="unit-price"/);
  assert.match(await native(variable, { selected: true }), /class="price-item__group price"/);
  const volume = await native({ ...variable, 'quantity_price_breaks_configured?': true });
  assert.match(volume, /৳80 - ৳140/);
  assert.match(volume, /ref="volumePricingNote"/);
  assert.doesNotMatch(volume, /lv-card__saving/);

  const shelf = flags => render(
    "{% render 'lv-card-price-amounts', product: item, amounts: amounts, hide_saving: compact %}{% render 'unit-price', price: '৳4', measurement: measurement, shelf: true %}",
    { ...ctx, amounts: '<span>৳80</span>', measurement: variant.unit_price_measurement, ...flags },
  );
  assert.match(await shelf({ item }), /class="lv-card__amounts"><span>৳80<\/span><\/div><span class="lv-card__saving">−20%/);
  assert.match(await shelf({ item }), /class="lv-card__unit-price">৳4 \/ ml/);
  assert.doesNotMatch(await shelf({ item, compact: true }), /lv-card__saving|lv-card__amounts/);

  const action = (flags, settings = {}) => render(
    "{% render 'lv-card-purchase', product: item, section_id: 'main', index: 2, catalog: catalog, compact: compact, direct_add: direct_add, variant: variant %}",
    { ...ctx, item, ...flags, settings },
  );
  // Render the real Shopify form's children so the variant payload can be verified.
  engine.registerTag('form', {
    parse(_token, tokens) {
      this.children = [];
      while (tokens.length) {
        const child = tokens.shift();
        if (child.name === 'endform') return;
        this.children.push(this.liquid.parser.parseToken(child, tokens));
      }
    },
    *render(ctx, emitter) {
      emitter.write('<form>');
      yield this.liquid.renderer.renderTemplates(this.children, ctx, emitter);
      emitter.write('</form>');
    },
  });
  assert.match(await action({ catalog: true }, { quick_add: true, mobile_quick_add: false }), /data-mobile-enabled="false"><quick-add-component data-product-id="87">/);
  assert.equal((await action({ catalog: true })).trim(), '');
  const fallback = await action({});
  assert.match(fallback, /href="\/products\/serum"/);
  assert.match(fallback, /aria-label="lavishta.shopping.choose_options: Serum &amp; oil"/);
  assert.doesNotMatch(fallback, /data-lv-quick-view|aria-haspopup/);
  assert.match(await action({ catalog: true }, { lv_quick_view: true }), /lv-native-preview lv-v6-native-action[\s\S]+data-lv-quick-view="serum" aria-haspopup="dialog"/);
  const direct = await action({ direct_add: true, variant: { id: 88, quantity_rule: { min: 3 } } });
  assert.match(direct, /<form>[\s\S]+name="id" value="88"[\s\S]+name="quantity" value="3"[\s\S]+type="submit"/);
  assert.match(await action({ item: { ...item, available: false }, compact: true }), /lv-home-preview-card__stock/);
  assert.match(await action({ item: { ...item, available: false }, catalog: true }), /lv-v6-native-action" disabled/);
});
