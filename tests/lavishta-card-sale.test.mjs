import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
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

test('cards without flash sale labels skip schedule processing', async () => {
  const engine = new Liquid({ jsTruthy: false });
  let dateCalls = 0;
  engine.registerFilter('date', () => ++dateCalls);
  const product = { available: true, metafields: { lavishta: { flash_sale_label: { value: ' ' } } } };
  assert.equal(await engine.parseAndRender(markup, {
    product, settings: { lv_card_sale_ribbon: true },
  }), '');
  assert.equal(dateCalls, 0);
});

test('product cards show an exact saving or a sold-out badge in their respective slots', async () => {
  const badge = (await readFile(new URL('../snippets/lv-card-badge.liquid', import.meta.url), 'utf8'))
    .replace(/{%-?\s*doc\s*-?%}[\s\S]*?{%-?\s*enddoc\s*-?%}/, '');
  liquid.registerFilter('t', key => key);
  const product = { available: true, price: 215000, compare_at_price: 242000, price_varies: false, compare_at_price_varies: false };
  const render = (kind, changes = {}, showPercent = true) => liquid.parseAndRender(badge, {
    kind, product: { ...product, ...changes }, settings: { lv_card_sale_percent: showPercent },
  });
  assert.match(await render('sale'), /−11%/);
  assert.match(await render('sale', {}, false), /lavishta\.shopping\.sale/);
  assert.match(await render('sale', { price: 241950 }), /lavishta\.shopping\.sale/);
  assert.equal((await render('sold_out')).trim(), '');
  for (const state of [{ available: false }, { price_varies: true }, { compare_at_price_varies: true }, { price: 242000 }]) {
    assert.equal((await render('sale', state)).trim(), '');
  }
  assert.match(await render('sold_out', { available: false }), /lavishta\.shopping\.sold_out/);
});

test('native rating fallbacks honor review settings and existing card block markup', async () => {
  const rating = (await readFile(new URL('../snippets/lv-card-rating.liquid', import.meta.url), 'utf8'))
    .replace(/{%-?\s*doc\s*-?%}[\s\S]*?{%-?\s*enddoc\s*-?%}/, '');
  const render = (reviews, { enabled = true, children } = {}) => liquid.parseAndRender(rating, {
    card_children: children,
    product: { metafields: { reviews } },
    settings: { lv_card_rating: enabled },
  });
  const reviews = { rating_count: { value: 27 }, rating: { value: { rating: 4.63, scale_max: 5 } } };
  assert.match(await render(reviews), /4\.6 \/ 5 <span>\(27\)/);
  assert.equal((await render(reviews, { enabled: false })).trim(), '');
  assert.equal((await render({ ...reviews, rating_count: { value: 0 } })).trim(), '');
  for (const className of ['lv-card__rating', 'rating-count', 'rating-wrapper']) {
    assert.equal((await render(reviews, { children: `<p class="${className}">` })).trim(), '');
  }
});

test('card details prioritize shades and keep merchant volume fallback', async () => {
  const shade = (await readFile(new URL('../snippets/lv-card-shade.liquid', import.meta.url), 'utf8'))
    .replace(/{%-?\s*doc\s*-?%}[\s\S]*?{%-?\s*enddoc\s*-?%}/, '');
  const root = fileURLToPath(new URL('../snippets/', import.meta.url));
  const engine = new Liquid({ root, extname: '.liquid', jsTruthy: false });
  engine.options.fs = { ...engine.options.fs, readFile: async file => readFileSync(file, 'utf8').replace(/{% doc %}[\s\S]*?{% enddoc %}/g, '') };
  engine.registerFilter('t', key => key);
  const option = (name, ...values) => ({ name, values: values.map(name => ({ name })) });
  let typeReads = 0;
  const product = {
    get type() { typeReads++; return 'Matte Lipstick'; },
    metafields: { lavishta: { display_title: { value: 'Matte' }, volume: { value: '10 ml & 5 ml' } } },
  };
  const render = async options => {
    product.options_with_values = options;
    return engine.parseAndRender(shade, { product });
  };
  assert.equal(await render([option('Title', 'Default Title')]), '10 ml &amp; 5 ml');
  assert.equal(await render([option('Size', '10 ml'), option('Colour', 'Plum & red')]), 'Plum &amp; red');
  assert.equal(typeReads, 0);
  assert.equal(await render([option('Size', '10 ml', '20 ml')]), 'lavishta.shopping.option_count');
  assert.equal(typeReads, 1);
  assert.equal(await render([option('Color', '100g', '50gm')]), 'lavishta.shopping.option_count');
  assert.equal(await render([option('Color', '02 Plum', '10 Gold')]), 'lavishta.shopping.shade_count');
});

test('shared card prices keep shelf and native pricing and purchase semantics', async () => {
  const root = fileURLToPath(new URL('../snippets/', import.meta.url));
  const engine = new Liquid({ root, extname: '.liquid', jsTruthy: false });
  const fixtureSnippets = {
    'price-styles.liquid': '',
    'lv-card-motion-styles.liquid': '',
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
  let priceRangeReads = 0;
  const standard = await native({
    ...item,
    compare_at_price: 8000,
    selected_or_first_available_variant: { ...variant, compare_at_price: 8000 },
    get price_min() { return ++priceRangeReads; },
    get price_max() { return ++priceRangeReads; },
  });
  assert.match(standard, /৳80/);
  assert.doesNotMatch(standard, /lv-card__amounts|lv-card__saving/);
  assert.equal(priceRangeReads, 0);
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
    "{% render 'lv-card-price-amounts', product: item, amounts: amounts %}{% render 'unit-price', price: '৳4', measurement: measurement, shelf: true %}",
    { ...ctx, amounts: '<span>৳80</span>', measurement: variant.unit_price_measurement, ...flags },
  );
  assert.match(await shelf({ item }), /class="lv-card__amounts"><span>৳80<\/span><\/div><span class="lv-card__saving">−20%/);
  assert.match(await shelf({ item }), /class="lv-card__unit-price">৳4 \/ ml/);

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

  // The grid modifier must reflect the actual controls, including unavailable
  // products, without requiring a relational selector on every child.
  const cardSource = source(root + 'product-card.liquid');
  const actionCapture = cardSource.slice(cardSource.indexOf('  if product != blank\n    capture card_purchase'), cardSource.indexOf('  assign catalog_list_card'));
  const contentClass = cardSource.match(/product-card__content[^\n]*/)[0];
  for (const [product, settings, expected] of [
    [item, {}, false],
    [item, { quick_add: true }, true],
    [item, { lv_quick_view: true }, true],
    [{ ...item, available: false }, {}, true],
    [null, { quick_add: true }, false],
  ]) {
    const output = await render(`{% liquid\n${actionCapture}\n%}${contentClass}{{ card_purchase }}`, { product, settings });
    assert.equal(output.includes('lv-card-with-action'), expected);
    assert.equal(output.includes('lv-v6-native-action'), expected);
  }

  engine.registerFilter('image_url', image => image.src);
  engine.registerFilter('image_tag', url => `<img src="${url}">`);
  const image = (id, src) => ({ id, src, width: 480, height: 480 });
  const featured = image(1, '/featured.jpg');
  const rollover = image(2, '/rollover.jpg');
  let laterImageReads = 0;
  const later = { ...image(3, '/later.jpg'), get id() { return ++laterImageReads + 2; } };
  const merchandise = compact => render(
    "{% render 'lv-product-card', product: item, compact: compact %}",
    {
      ...ctx,
      compact,
      item: { ...item, featured_image: featured, images: [featured, rollover, later] },
      settings: { ...ctx.settings, show_second_image_on_hover: true },
    },
  );
  const standardCard = await merchandise(false);
  assert.match(standardCard, /data-srcset="\/rollover\.jpg 180w/);
  assert.match(standardCard, /lv-card__saving">−20%/);
  assert.equal(laterImageReads, 0);
  assert.doesNotMatch(await merchandise(true), /lv-retail-card__rollover|lv-card__saving|lv-card__amounts|regular_price/);
});

test('a filter-selected shade still requires a choice and a single SKU stays one tap', async () => {
  const source = readFileSync(new URL('../snippets/quick-add.liquid', import.meta.url), 'utf8');
  const engine = new Liquid({ jsTruthy: false });
  engine.registerFilter('t', key => key);
  const rules = source.slice(source.indexOf('{% liquid'), source.indexOf("{% render 'fly-to-cart-styles'"));
  for (const [variants_count, expected] of [[43, 'choose/true/false'], [2, 'choose/true/false'], [1, 'add/false/true']]) {
    const selected = { id: '12', available: true };
    const product = { variants_count, selected_variant: selected, selected_or_first_available_variant: selected,
      options: ['Color'], options_with_values: [{ values: [{ name: 'Mint' }, { name: 'Beige' }] }] };
    const rendered = await engine.parseAndRender(rules + '{{ initial_button }}/{{ render_choose }}/{{ render_add }}', { product });
    assert.equal(rendered.trim(), expected);
  }
});
