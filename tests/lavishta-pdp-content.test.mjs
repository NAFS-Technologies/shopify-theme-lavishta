import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { parse } from 'jsonc-parser';
import { Liquid } from 'liquidjs';
import { JSDOM } from 'jsdom';
import { campaignActive } from '../assets/lavishta-refinement-model.js';

const clean = (source) => source
  .replace(/{%-?\s*#.*?%}/g, '')
  .replace(/{%\s*form\b[^%]*%}/g, '<form>')
  .replace(/{%\s*endform\s*%}/g, '</form>')
  .replace(/{%-?\s*(doc|schema|stylesheet|style)\s*-?%}[\s\S]*?{%-?\s*end\1\s*-?%}/g, '');
const fs = new Liquid().options.fs;
const root = new URL('../', import.meta.url);
const liquid = new Liquid({
  root: fileURLToPath(new URL('snippets/', root)),
  extname: '.liquid',
  jsTruthy: false,
  fs: {
    ...fs,
    async readFile(path) { return clean(await fs.readFile(path)); },
  },
});
liquid.registerFilter('t', (key) => key.split('.').at(-1));
liquid.registerFilter('image_url', (image) => image?.src);
liquid.registerFilter('image_tag', (url) => '<img src="' + url + '" alt="">');
liquid.registerFilter('metafield_tag', (field) => field?.value);
liquid.registerFilter('asset_url', (name) => '/assets/' + name);

const field = (value) => ({ value });
const product = (beauty = {}, id = 7) => ({
  id,
  description: '<p>Catalog description.</p>',
  available: true,
  featured_image: { src: '/products/photo-a.jpg' },
  images: [{ src: '/products/photo-a.jpg' }, { src: '/products/photo-b.jpg' }],
  metafields: { lavishta: beauty },
});
const section = (settings = {}, blocks = []) => ({ id: 'test', settings, blocks });
const block = (id, settings = {}) => ({ id, settings, shopify_attributes: 'data-editor-block="' + id + '"' });
const render = async (path, context) => liquid.parseAndRender(clean(await readFile(new URL(path, root), 'utf8')), {
  request: { design_mode: false, locale: { iso_code: 'en' } },
  section: section(),
  ...context,
});

test('the catalog default uses the pilot purchase order and a single native product form', async () => {
  const { sections, order } = parse(await readFile(new URL('templates/product.json', root), 'utf8'));
  const purchase = sections.main.blocks['product-details'];
  assert.deepEqual(purchase.block_order.slice(0, 6), [
    'price_tVjtKg', 'variant_picker_R3rGDr', 'lv_product_inventory', 'buy_buttons_eYQEYi', 'lv_pdp_policies', 'lv_category_facts',
  ]);
  assert.equal(Object.values(purchase.blocks).filter((item) => item.type === 'buy-buttons').length, 1);
  assert.equal(sections.beauty_details.settings.show_product_information, true);
  assert.equal(sections.beauty_details.settings.split_description, true);
  assert.ok(order.indexOf('beauty_details') < order.indexOf('lv_product_apps'));
  assert.ok(order.indexOf('lv_product_apps') < order.indexOf('lv_complementary'));

  const gift = parse(await readFile(new URL('templates/product.gift-card.json', root), 'utf8'));
  const giftPurchase = gift.sections.main.blocks['product-details'].blocks;
  assert.equal(giftPurchase.buy.settings.gift_card_form, true);
  assert.equal(giftPurchase.value.type, 'variant-picker');
});

test('category details merge tool specifications and preserve published guidance', async () => {
  const item = {
    ...product(),
    title: 'Remington On The Go Travel Hair Dryer D1500',
    vendor: 'Remington',
    type: 'Hair Dryer',
    category: { id: 'hb-3-10-12-6', ancestors: [{ id: 'hb-3-10' }, { id: 'hb-3-10-12' }] },
    description: '<p>Travel dryer.</p><h3>How to Use</h3><p>Use the <a href="/pages/directions">directions</a>.</p><h3>Key Specs</h3><ul><li>Brand: Remington</li><li>Product type: Travel hair dryer</li><li>Model: D1500</li></ul><h3>The finer details</h3><ul><li>SKU: L04038</li></ul><h3>Good to Know</h3><p>Let it cool before packing.</p>',
  };
  const html = await render('sections/lv-beauty-details.liquid', {
    product: item,
    section: section({ heading: 'Product details', show_product_information: true, show_description: true, split_description: true }),
  });
  assert.match(html, /data-lv-detail-category="tools"/);
  assert.deepEqual([...html.matchAll(/data-lv-detail="([^"]+)"/g)].map(m => m[1]), ['specs', 'use', 'care']);
  assert.match(html, /data-lv-detail="specs" open/);
  assert.match(html, /Model: D1500/);
  assert.match(html, /SKU: L04038/);
  assert.match(html, /href="\/pages\/directions"/);
  assert.doesNotMatch(html, /Brand: Remington|Product type: Travel hair dryer|The finer details/);
});

test('category buying facts use structured values and keep extra details on the page', async () => {
  const item = {
    ...product({ scent_family: field('Gourmand'), scent_notes: { value: ['Vanilla', 'Amber'], type: 'list.single_line_text_field' } }),
    type: 'Body Mist',
    description: '<div><h3>Directions</h3><p>Follow the label.</p></div>',
  };
  const buying = await render('snippets/lv-pdp-decision-specs.liquid', { product: item, category: 'fragrance', purchase: true });
  assert.match(buying, /Gourmand/);
  assert.match(buying, /Vanilla, Amber/);
  assert.doesNotMatch(buying, /Coverage|Skin type|Material/);
  const details = await render('snippets/lv-pdp-category-details.liquid', { product: item, category: 'fragrance', show_description: true });
  assert.ok(details.includes(item.description));
  assert.doesNotMatch(details, /Gourmand|Vanilla|<summary>Directions</);
});

test('curated usage and ingredient rows stay ahead of general skincare specs', async () => {
  const item = { ...product({ material: field('Glass') }), type: 'Face Serum' };
  const details = await render('sections/lv-beauty-details.liquid', {
    product: item,
    section: section({ heading: 'Product details', show_product_information: true, show_description: true, split_description: true }, [
      { ...block('use', { heading: 'How to use', content: '<p>Apply as directed.</p>', pilot_product: { id: 7 } }), type: 'detail' },
      { ...block('ingredients', { heading: 'Ingredients', content: '<p>See the product label.</p>' }), type: 'detail' },
      { ...block('other', { heading: 'Ingredients', content: '<p>Other product.</p>', pilot_product: { id: 8 } }), type: 'detail' },
    ]),
  });
  assert.deepEqual([...details.matchAll(/data-lv-detail="([^"]+)"/g)].map(m => m[1]), ['use', 'ingredients', 'specs']);
  assert.doesNotMatch(details, /Other product/);
});

test('product information tabs link to exactly the populated, product-scoped panels', async () => {
  const html = await render('sections/lv-product-information-tabs.liquid', {
    product: product({ how_to_use: field('<p>Apply once.</p>') }),
    section: section({}, [
      block('overview', { source: 'overview' }),
      block('use', { source: 'usage' }),
      block('ingredients', { source: 'ingredients' }),
      block('custom', { source: 'custom', heading: 'Custom claim', content: '<p>For a different item.</p>', product: { id: 8 } }),
    ]),
  });
  assert.deepEqual([...html.matchAll(/aria-controls="ProductInfoPanel-test-([^"]+)"/g)].map((match) => match[1]), ['overview', 'use']);
  assert.match(html, /id="ProductInfoPanel-test-use"[^>]*role="tabpanel"[^>]*aria-labelledby="ProductInfoTab-test-use"/);
  assert.match(html, /<p>Apply once\.<\/p>/);
  assert.doesNotMatch(html, /different item|ProductInfoPanel-test-ingredients/);
});

test('benefit tiles use approved product text and preserve distinct product images', async () => {
  const html = await render('sections/lv-product-highlights.liquid', {
    product: product({ benefits: field(['Smooth finish', 'Soft feel']) }),
    section: section({ show_product_image: true, product: { id: 8 } }, [block('other', { heading: 'Unrelated benefit' })]),
  });
  assert.match(html, /photo-a\.jpg[\s\S]*Smooth finish[\s\S]*photo-b\.jpg[\s\S]*Soft feel/);
  assert.doesNotMatch(html, /Unrelated benefit/);
});

test('ingredient carousel omits profiles with missing photos and renders multiple editable cards', async () => {
  const path = 'sections/lv-product-ingredient-carousel.liquid';
  const apple = { title: field('Apple'), image: field({ src: '/apple.jpg' }) };
  const pear = { title: field('Pear'), image: field({ src: '/pear.jpg' }) };
  const missingImage = { title: field('Incomplete') };
  const html = await render(path, { product: product({ ingredient_profiles: field([apple, pear, missingImage]) }) });
  assert.match(html, /data-ingredient-controls hidden/);
  assert.match(html, /data-ingredient-track[^>]*aria-labelledby="ProductIngredients-test"/);
  assert.match(html, /apple\.jpg[\s\S]*Apple[\s\S]*pear\.jpg[\s\S]*Pear/);
  assert.doesNotMatch(html, /Incomplete/);
  assert.equal((await render(path, { product: product() })).trim(), '');
});

test('study results require a source, method and product-specific complete result', async () => {
  const path = 'sections/lv-product-study-results.liquid';
  const results = [block('valid', { statement: 'Measured response', percent: 75 }), block('bad', { statement: 'Invalid percentage', percent: 123 }), block('empty', { statement: 'Missing percentage' }), block('zero', { statement: 'Valid zero', percent: 0 })];
  const settings = { product: { id: 7 }, heading: 'Study A results', source: 'Study A', source_url: 'https://example.test/study-a', methodology: 'Source details' };
  const html = await render(path, { product: product(), section: section(settings, results) });
  assert.match(html, /<h2[^>]*>Study A results<\/h2>/);
  assert.match(html, /<strong>75%<\/strong>[\s\S]*Measured response[\s\S]*>Study A<\/a>[\s\S]*Source details/);
  assert.match(html, /<strong>0%<\/strong>[\s\S]*Valid zero/);
  assert.doesNotMatch(html, /Invalid percentage|Missing percentage/);
  assert.equal((await render(path, { product: product(), section: section({ ...settings, methodology: '' }, results) })).trim(), '');
  assert.equal((await render(path, { product: product({}, 8), section: section(settings, results) })).trim(), '');
  const second = field({
    title: field('Study B results'),
    source: field('Study B'),
    methodology: field('Study B source details'),
    results: field([{ statement: field('Observed result'), percent: field(50) }]),
  });
  const other = await render(path, { product: product({ consumer_study: second }, 8), section: section(settings, results) });
  assert.match(other, /<h2[^>]*>Study B results<\/h2>/);
  assert.doesNotMatch(other, /Study A/);
});

test('purchase-panel countdown renders an active sale before scripts run', async () => {
  const path = 'blocks/lv-pdp-sale-countdown.liquid';
  const at = (days) => new Date(Date.now() + days * 86_400_000).toISOString();
  const renderOffer = (start, end, available = true) => render(path, {
    closest: { product: { ...product({ flash_sale_starts_at: field(start), flash_sale_ends_at: field(end) }), available } },
    block: block('sale'),
  });
  for (const [start, end, expected] of [[-1, 1, true], [1, 2, false], [-2, -1, false]]) {
    const html = await renderOffer(at(start), at(end));
    const window = html.match(/data-lv-deadline-start="([^"]+)" data-lv-deadline="([^"]+)"( hidden)?/);
    assert.ok(window);
    assert.ok(Math.abs(Date.parse(window[2]) - Date.parse(at(end))) < 2000);
    assert.equal(campaignActive(window[1], window[2], Date.now()), expected);
    assert.equal(!window[3], expected);
    const units = [...html.matchAll(/data-lv-deadline-unit>(\d+)</g)];
    assert.equal(units.length, 4);
    if (expected) assert.ok(units.some((unit) => Number(unit[1]) > 0));
  }
  assert.match(await renderOffer('invalid date', at(1)), /data-lv-deadline-clock hidden/);
  for (const html of await Promise.all([
    renderOffer(at(-2), null),
    renderOffer(at(-1), at(1), false),
  ])) assert.equal(html.trim(), '');
});

test('product pages and both Quick View paths share shade search, real visuals and stock states', async () => {
  const image = { src: '/products/nude.jpg' };
  for (const count of [2, 9]) {
    const variants = [
      { id: 11, title: 'Black', option1: 'Black', available: false },
      { id: 12, title: 'Nude', option1: 'Nude', available: true, featured_image: image },
      ...Array.from({ length: count - 2 }, (_, index) => ({ id: 20 + index, title: `Shade ${index}`, available: true })),
    ];
    const shadeProduct = {
      ...product(),
      options: ['Color'],
      options_with_values: [{
        name: 'Color',
        position: 1,
        selected_value: 'Nude',
        values: variants.map((variant) => ({
          id: variant.id,
          name: variant.title,
          available: variant.available,
          selected: variant.id === 12,
          swatch: variant.id === 11 ? { color: { rgb: '0 0 0' } } : null,
          variant: {
            ...variant,
            featured_media: variant.featured_image ? { preview_image: variant.featured_image } : null,
          },
        })),
      }],
      variants,
      variants_count: variants.length,
      selected_or_first_available_variant: variants[1],
      requires_selling_plan: false,
      selling_plan_groups: [],
      'gift_card?': false,
    };
    const context = {
      product: shadeProduct,
      product_resource: shadeProduct,
      settings: { lv_shade_images: true },
      block: block('variants', { variant_style: 'buttons', show_swatches: true }),
    };

    const native = await render('snippets/variant-main-picker.liquid', {
      ...context,
      request: { page_type: 'product', locale: { iso_code: 'en' } },
      section: section({ enable_sticky_add_to_cart: true }),
    });
    const pickerViews = [
      { html: native, selectedValue: 'data-variant-id', restockSelectable: true },
      {
        html: await render('snippets/variant-main-picker.liquid', { ...context, lv_quick_shop: true }),
        selectedValue: 'data-variant-id',
      },
      {
        html: await render('snippets/lv-quick-view.liquid', context),
        selectedValue: 'value',
      },
    ];
    for (const { html, selectedValue, restockSelectable = false } of pickerViews) {
      const { document } = new JSDOM(html).window;
      const picker = document.querySelector('lv-quick-options');
      assert.equal(picker.querySelector('label').textContent.trim(), 'Color');
      assert.equal(picker.querySelector('[data-lv-picker-value]').textContent.trim(), 'Nude');
      assert.equal(picker.querySelector('[data-lv-picker-search]').hidden, count <= 8);
      assert.equal(picker.querySelectorAll('option').length, count);
      assert.equal(picker.querySelectorAll('option[data-lv-picker-image]').length, 1, picker.querySelector('select').outerHTML);
      const black = picker.querySelector(`option[${selectedValue}="11"]`);
      assert.match(black.textContent.trim(), /^Black — sold_out$/);
      assert.equal(black.disabled, !restockSelectable);
      assert.equal(black.hasAttribute('data-lv-restock-option'), restockSelectable);
      assert.equal(black.dataset.lvPickerColor, 'rgb(0 0 0)');
      assert.equal(picker.querySelector('option:checked').getAttribute(selectedValue), '12');
    }
  }
});

test('gift page uses one purchase action and native theme accordions for buyer help', async () => {
  const template = parse(await readFile(new URL('templates/product.gift-card.json', root), 'utf8'));
  const { blocks, block_order } = template.sections.main.blocks['product-details'];
  assert.deepEqual(template.order, ['main']);
  assert.deepEqual(block_order.filter(key => !blocks[key].disabled), ['value', 'buy', 'guide']);
  assert.equal(blocks.buy.blocks.quantity.disabled, true);
  assert.equal(blocks.buy.blocks['accelerated-checkout'].disabled, true);
  assert.equal(blocks.buy.settings.gift_card_form, true);
  assert.equal(blocks.guide.type, 'accordion');
  const guide = blocks.guide.blocks;
  assert.equal(guide.redeem.type, '_accordion-row');
  assert.match(guide.redeem.blocks.copy.settings.text, /gift card field and select <strong>Apply/);
  assert.match(guide.balance.blocks.copy.settings.text, /৳300 left/);
  assert.match(guide.delivery.blocks.copy.settings.text, /email your gift card/);
  const heading = await liquid.renderFile('lv-pdp-pilot-heading', {
    product: { id: 15528683438253, title: 'Lavishta Gift Card', vendor: 'Shop', 'gift_card?': true }, template: { suffix: 'gift-card' }
  });
  assert.match(heading, /Delivered by email · Online payment only/);
  const otherCard = await liquid.renderFile('lv-pdp-pilot-heading', {
    product: { id: 42, title: 'Other card', 'gift_card?': true }, template: { suffix: 'gift-card' }
  });
  assert.doesNotMatch(otherCard, /Online payment only/);
  assert.doesNotMatch(heading, /gift-suggestion|Gift note preview|lv-gift-guide/);
  const regular = await liquid.renderFile('lv-pdp-pilot-heading', { product: { title: 'Serum', vendor: 'Skin' } });
  assert.match(regular, /lv-pdp-pilot__vendor/);
  assert.doesNotMatch(regular, /lv-gift/);
});

test('gift details stay optional and personal data is excluded from self delivery', async () => {
  const html = await liquid.renderFile('gift-card-recipient-form', {
    block: block('gift'), template: { suffix: 'gift-card' }, section: section(), form: {}
  });
  const { window } = new JSDOM('<form>' + html + '</form>', { runScripts: 'outside-only' });
  const { document } = window;
  const script = (await readFile(new URL('assets/gift-card-recipient-form.js', root), 'utf8')).replace(/^import .*$/gm, '');
  window.eval(`
    class Component extends HTMLElement {
      connectedCallback() { this.refs = Object.fromEntries([...this.querySelectorAll('[ref]')].map(e => [e.getAttribute('ref'),e])); }
      disconnectedCallback() {}
    }
    const StandardEvents = { cartError: 'cartError', cartLinesUpdate: 'cartLinesUpdate' }, Theme = {};
    ${script}
  `);
  const recipient = document.querySelector('gift-card-recipient-form');
  const form = document.querySelector('form');
  const values = () => Object.fromEntries(new window.FormData(form));
  const { recipientEmail, recipientMessage, recipientSendOn, characterCount } = recipient.refs;
  assert.equal(recipientEmail.required, true);
  assert.equal(form.checkValidity(), false);
  assert.equal(recipient.querySelectorAll('details:not([open])').length, 2);
  assert.equal(document.querySelectorAll('[placeholder]').length, 0);
  assert.equal(recipientSendOn.value, '');
  assert.equal((Date.parse(recipientSendOn.max) - Date.parse(recipientSendOn.min)) / 86400000, 90);
  recipientEmail.value = 'gift@example.com';
  assert.equal(form.checkValidity(), true);
  recipientSendOn.value = recipientSendOn.max;
  recipientMessage.value = 'For you';
  recipientMessage.dispatchEvent(new window.Event('input'));
  assert.equal(characterCount.textContent, '7/200');
  assert.equal(values()['properties[__shopify_send_gift_card_to_recipient]'], 'on');
  recipient.toggleRecipientForm('self');
  assert.deepEqual(Object.keys(values()).filter(k => k.startsWith('properties[')), []);
  assert.equal(form.checkValidity(), true);
  recipient.toggleRecipientForm('recipient_form');
  assert.equal(values()['properties[Message]'], 'For you');
  assert.equal(values()['properties[Send on]'], recipientSendOn.max);
  assert.equal(values()['properties[Recipient email]'], 'gift@example.com');
  assert.equal(recipient.querySelectorAll('[name="properties[__shopify_send_gift_card_to_recipient]"]').length, 1);
  window.close();
});

test('gift recipients see the copy action and guidance only with spendable balance', async () => {
  const source = clean(await readFile(new URL('templates/gift_card.liquid',root),'utf8'));
  const fragment = source.slice(source.indexOf('<main'), source.indexOf('</main>'));
  const renderCard = data => liquid.parseAndRender(fragment, { gift_card: { enabled: true, balance: 100000, code: 'TEST', ...data } });
  const active = await renderCard({pass_url:'https://example.test/pass'});
  assert.match(active, /text-to-copy="TEST"/);
  assert.match(active, /order summary/);
  assert.match(active, /Apple Wallet/);
  for (const data of [{enabled:false},{expired:true},{balance:0}]) {
    assert.doesNotMatch(await renderCard(data), /text-to-copy|Shop at Lavishta/);
  }
});
