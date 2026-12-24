import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { JSDOM } from 'jsdom';
import { parse as parseJsonc } from 'jsonc-parser';
import { Liquid } from 'liquidjs';

const snippet = readFileSync(new URL('../snippets/meta-tags.liquid', import.meta.url), 'utf8');
const locale = parseJsonc(readFileSync(new URL('../locales/en.default.json', import.meta.url), 'utf8'));
const template = snippet.match(/<title>[\s\S]*?<\/title>/)[0];
const stripDocs = (source) => source.replace(/{%-?\s*doc\s*-?%}[\s\S]*?{%-?\s*enddoc\s*-?%}/g, '');
const fs = new Liquid().options.fs;
const liquid = new Liquid({
  root: fileURLToPath(new URL('../snippets/', import.meta.url)),
  extname: '.liquid',
  jsTruthy: false,
  fs: {
    ...fs,
    async readFile(path) { return stripDocs(await fs.readFile(path)); },
  },
});
liquid.registerFilter('t', (key) => key.split('.').reduce((value, part) => value?.[part], locale));
const renderTitle = async (page_title, overrides = {}) => (await liquid.parseAndRender(template, { page_title, current_page: 1, ...overrides })).replace(/<\/?title>/g, '').trim();

async function renderMetadataDocument(pageType, pageTitle, overrides = {}) {
  const html = await liquid.parseAndRender(stripDocs(snippet), {
    request: { page_type: pageType },
    settings: { lv_card_vendor: true },
    shop: { name: 'Lavishta' },
    current_page: 1,
    page_title: pageTitle,
    ...overrides,
  });
  return new JSDOM(html).window.document;
}

async function renderMetadata(pageType, pageTitle, product) {
  const document = await renderMetadataDocument(pageType, pageTitle, { product });
  return {
    seo: document.title,
    openGraph: document.querySelector('meta[property="og:title"]').content,
    twitter: document.querySelector('meta[name="twitter:title"]').content,
  };
}

test('keeps a title containing Lavishta without repeating the store name', async () => {
  assert.equal(await renderTitle('COSRX Snail Essence | Lavishta'), 'COSRX Snail Essence | Lavishta');
  assert.equal(await renderTitle('Shop lavishta skin care'), 'Shop lavishta skin care');
});

test('uses concise branding for short titles only', async () => {
  assert.equal(await renderTitle('COSRX Snail Essence'), 'COSRX Snail Essence | Lavishta');
  let title = 'A'.repeat(60);
  assert.equal(await renderTitle(title), title);
});

test('escapes titles and retains pagination', async () => {
  assert.equal(await renderTitle('Makeup & Skin Care', { current_page: 2 }), 'Makeup &amp; Skin Care &ndash; Page 2 | Lavishta');
});

test('uses the gift card product name in both social tags while retaining its SEO title', async () => {
  const seo = 'Digital Gift Card for Makeup & Skincare Price in Bangladesh';
  const name = 'Lavishta Digital Gift Card';
  assert.deepEqual(await renderMetadata('product', seo, { title: name, vendor: 'Lavishta' }), {
    seo: `${seo} | Lavishta`,
    openGraph: name,
    twitter: name,
  });
});

test('uses the storefront display title and escapes it once for previews', async () => {
  const seo = 'Eye & Lip Set Price in Bangladesh | Lavishta';
  const name = '"Glow" Eye & Lip Set';
  const product = {
    title: 'Original Set Name',
    metafields: { lavishta: { display_title: { value: name } } },
  };
  assert.deepEqual(await renderMetadata('product', seo, product), { seo, openGraph: name, twitter: name });
});

test('retains the page title in previews for non-product pages', async () => {
  const title = 'Makeup & Skincare | Lavishta';
  assert.deepEqual(await renderMetadata('collection', title), { seo: 'Makeup & Skincare Price in Bangladesh | Lavishta', openGraph: title, twitter: title });
});

test('uses store-specific page descriptions as fallbacks for missing merchant descriptions', async () => {
  const page = { handle: 'store' };
  const fallback = await renderMetadataDocument('page', 'Visit Lavishta', { page });
  const configured = await renderMetadataDocument('page', 'Visit Lavishta', {
    page,
    page_description: 'Plan your visit & get directions.',
  });
  assert.match(fallback.querySelector('meta[name="description"]').content, /Experience Zone in Gulshan, Dhaka/);
  assert.equal(configured.querySelector('meta[name="description"]').content, 'Plan your visit & get directions.');
});

test('publishes the selected variant price in major currency units without a thousands separator', async () => {
  const document = await renderMetadataDocument('product', 'Lip Tint', {
    product: { title: 'Lip Tint', price: 99900, selected_or_first_available_variant: { price: 125050 } },
    cart: { currency: { iso_code: 'BDT' } },
  });
  assert.equal(document.querySelector('meta[property="og:price:amount"]').content, '1250.5');
  assert.equal(document.querySelector('meta[property="og:price:currency"]').content, 'BDT');
});

test('keeps catalog pages indexable while leaving storefront utilities out of search', async () => {
  for (const suffix of ['wishlist', 'compare']) {
    const utility = await renderMetadataDocument('page', 'Saved products', { template: { suffix } });
    const product = await renderMetadataDocument('product', 'Lip Tint', {
      template: { suffix },
      product: { title: 'Lip Tint' },
    });
    assert.equal(utility.querySelector('meta[name="robots"]').content, 'noindex');
    assert.equal(product.querySelector('meta[name="robots"]'), null);
  }
  for (const pageType of ['search', 'cart']) {
    const utility = await renderMetadataDocument(pageType, 'Shop');
    assert.equal(utility.querySelector('meta[name="robots"]').content, 'noindex');
  }
});

test('normalizes saved and default catalog titles once', async () => {
  const cases = [
    ['Anua Heartleaf Pore Control Cleansing Oil Bangladesh | Lavishta', {}, 'Anua Heartleaf Pore Control Cleansing Oil Price in Bangladesh'],
    ['Anua -  Cleanser 150ml', { product: { title: 'Anua -  Cleanser 150ml' } }, 'Anua Cleanser 150ml Price in Bangladesh | Lavishta'],
    ['Tint PRICE IN BD Price in Bangladesh | Lavishta | LAVISHTA', {}, 'Tint Price in Bangladesh | Lavishta'],
    ['Sunscreen in Bangladesh | Lavishta', { collection: {} }, 'Sunscreen Price in Bangladesh | Lavishta'],
    ['COSRX at Lavishta', { collection: { title: 'COSRX at Lavishta' } }, 'COSRX Products & Prices in Bangladesh | Lavishta'],
    ['Beauty Of Joseon Products & Prices in Bangladesh | Lavishta', { collection: {} }, 'Beauty Of Joseon Products & Prices in Bangladesh | Lavishta'],
    ['Acme Products in Bangladesh', { collection: { handle: 'brand-acme' } }, 'Acme Products & Prices in Bangladesh | Lavishta'],
    ['Acme', { collection: {}, template: { suffix: 'brand' } }, 'Acme Products & Prices in Bangladesh | Lavishta'],
    ['A'.repeat(55), {}, 'A'.repeat(55) + ' Price in BD'],
    ['Tint', { product: { metafields: { lavishta: { seo_title: { value: 'Custom | Lavishta' } } } } }, 'Custom | Lavishta'],
  ];
  for (const [title, context, expected] of cases) {
    const type = context.collection ? 'collection' : 'product';
    assert.equal(await renderTitle(title, { request: { page_type: type }, ...context }), expected.replaceAll('&', '&amp;'));
  }
});

test('renders Shopify-encoded names and brand suffixes exactly once', async () => {
  for (const [type, stored, expected] of [
    ['collection', 'COSRX Products &amp; Prices in Bangladesh | Lavishta', 'COSRX Products & Prices in Bangladesh | Lavishta'],
    ['collection', 'A &amp; B Products &#38; Prices in Bangladesh', 'A & B Products & Prices in Bangladesh | Lavishta'],
    ['collection', 'Bath &amp; Body in Bangladesh', 'Bath & Body Price in Bangladesh | Lavishta'],
    ['product', 'Eye &amp; Lip &quot;Glow&quot; Set', 'Eye & Lip "Glow" Set Price in Bangladesh | Lavishta'],
  ]) {
    const context = stored.startsWith('COSRX') ? { collection: { title: 'COSRX at Lavishta' } } : {};
    const doc = await renderMetadataDocument(type, stored, context);
    assert.equal(doc.title, expected);
    assert.equal(doc.querySelectorAll('title').length, 1);
  }
});
