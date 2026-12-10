import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { parse } from 'jsonc-parser';
import { Liquid } from 'liquidjs';
import { campaignActive } from '../assets/lavishta-refinement-model.js';

const clean = (source) => source
  .replace(/{%-?\s*(doc|schema|stylesheet)\s*-?%}[\s\S]*?{%-?\s*end\1\s*-?%}/g, '');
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
  assert.deepEqual(purchase.block_order.slice(0, 5), [
    'price_tVjtKg', 'variant_picker_R3rGDr', 'lv_product_inventory', 'lv_pdp_policies', 'buy_buttons_eYQEYi',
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

test('catalog disclosures preserve product content and use populated category facts', async () => {
  const item = {
    ...product({ scent_family: field('Gourmand') }),
    type: 'Perfume',
    description: '<p>Travel spray.</p><h3>Scent notes</h3><p>Vanilla &amp; amber.</p><h3>How to Use</h3><p>See the <a href="/pages/directions">directions</a>.</p>',
  };
  const path = 'snippets/lv-product-detail-rows.liquid';
  const options = { detail_id: 'catalog', show_description: true, split_description: true };
  const html = await render(path, { ...options, product: item });
  assert.match(html, /<summary>Scent notes</);
  assert.match(html, /<summary>How to Use</);
  assert.match(html, /Vanilla &amp; amber/);
  assert.match(html, /href="\/pages\/directions"/);
  assert.match(html, /<dt>Scent family<\/dt>[\s\S]*Gourmand/);
  assert.doesNotMatch(html, /Coverage|Skin type|<dt>Material<\/dt>/);

  const wrapped = '<div><h3>Directions</h3><p>Rinse thoroughly.</p></div>';
  const preserved = await render(path, { ...options, product: { ...item, description: wrapped } });
  assert.ok(preserved.includes(wrapped));
  assert.doesNotMatch(preserved, /<summary>Directions</);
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
