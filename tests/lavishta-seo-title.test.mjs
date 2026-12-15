import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { JSDOM } from 'jsdom';
import { Liquid } from 'liquidjs';

const snippet = readFileSync(new URL('../snippets/meta-tags.liquid', import.meta.url), 'utf8');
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
const renderTitle = async (page_title, overrides = {}) => (await liquid.parseAndRender(template, { page_title, current_page: 1, ...overrides })).replace(/<\/?title>/g, '').trim();

async function renderMetadata(pageType, pageTitle, product) {
  const html = await liquid.parseAndRender(stripDocs(snippet), {
    request: { page_type: pageType },
    settings: { lv_card_vendor: true },
    shop: { name: 'Lavishta' },
    current_page: 1,
    page_title: pageTitle,
    product,
  });
  const { document } = new JSDOM(html).window;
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
  assert.deepEqual(await renderMetadata('collection', title), { seo: title, openGraph: title, twitter: title });
});
