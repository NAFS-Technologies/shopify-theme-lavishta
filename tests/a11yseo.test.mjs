import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { JSDOM } from 'jsdom';
import { parse } from 'jsonc-parser';
import { Liquid } from 'liquidjs';

const read = (name) => readFileSync(new URL('../' + name, import.meta.url), 'utf8');
const adapted = (liquid) => liquid
  .replace(/{%-?\s*(doc|schema|stylesheet|javascript|style)\s*-?%}[\s\S]*?{%-?\s*end\1\s*-?%}/g, '')
  .replace(/^\s*# .+$/gm, '');

function liquidFor(language = 'en.default') {
  const locale = parse(read('locales/' + language + '.json'));
  const fs = new Liquid().options.fs;
  const engine = new Liquid({
    root: fileURLToPath(new URL('../snippets/', import.meta.url)),
    extname: '.liquid',
    jsTruthy: false,
    fs: { ...fs, async readFile(path) { return adapted(await fs.readFile(path)); } },
  });
  engine.registerFilter('t', (key, ...args) => {
    const translation = key.split('.').reduce((object, property) => object[property], locale);
    const values = Object.fromEntries(args);
    return translation.replace(/{{ (\w+) }}/g, (_, name) => values[name]);
  });
  engine.registerTag('content_for', {
    parse(token) { this.isHeading = token.args.includes("type: '_heading'"); },
    render(context) { return this.isHeading ? context.getSync(['heading_text']) : ''; },
  });
  return engine;
}

const collection = { id: 1, handle: 'all', title: 'Products' };
const product = { id: 2, title: 'Brown Rice Toner', url: '/products/brown-rice-toner' };

async function descriptions({ language, pageType = 'collection', ...options } = {}) {
  const engine = liquidFor(language);
  const html = await engine.renderFile('meta-tags', {
    request: { page_type: pageType },
    current_page: 1,
    collection,
    shop: { name: 'Lavishta' },
    ...options,
  });
  const { document } = new JSDOM(html).window;
  return ['meta[name="description"]', 'meta[property="og:description"]', 'meta[name="twitter:description"]']
    .map(selector => document.querySelector(selector)?.content);
}

test('collection descriptions preserve merchant SEO copy and use the translated fallback for all products', async () => {
  const authored = 'Shop "Daily Essentials" & more.';
  assert.deepEqual(await descriptions({ page_description: authored }), Array(3).fill(authored));

  for (const language of ['en.default', 'bn', 'fr']) {
    const fallback = parse(read('locales/' + language + '.json')).lavishta.catalog.all_products_meta_description;
    assert.deepEqual(await descriptions({ language, page_description: '' }), Array(3).fill(fallback));
  }
});

test('collection descriptions use plain collection copy before falling back to the collection title', async () => {
  const richText = '<p>Selected skincare &amp; makeup.</p>';
  assert.deepEqual(
    await descriptions({ collection: { ...collection, description: richText } }),
    Array(3).fill('Selected skincare & makeup.'),
  );
  const title = 'Lips & Cheeks';
  const fallback = 'Explore Lips & Cheeks at Lavishta Bangladesh. Browse products and compare prices.';
  assert.deepEqual(await descriptions({ collection: { title, handle: 'lips-cheeks' } }), Array(3).fill(fallback));
  assert.equal((await descriptions({ pageType: 'page' }))[0], undefined);
});

test('collection and search introduce the grid at level 2 before the native card title', async () => {
  const engine = liquidFor();
  const products = [product];
  const section = { id: 'main', settings: { layout_type: 'grid' } };
  for (const [pageType, title, expectedHeading] of [
    ['collection', undefined, 'Products'],
    ['search', undefined, 'Products'],
    ['search', 'Featured beauty', 'Featured beauty'],
  ]) {
    const request = { page_type: pageType };
    const context = { request, collection, section, settings: {} };
    const cardTitle = await engine.parseAndRender(adapted(read('blocks/product-title.liquid')), {
      ...context, closest: { product }, block: { id: 'card-title', settings: { type_preset: 'paragraph' } },
    });
    const grid = await engine.renderFile('product-grid', { ...context, title, products, children: '<li>' + cardTitle + '</li>' });
    const heading = pageType === 'collection'
      ? await engine.renderFile('lv-collection-overview', context)
      : await engine.parseAndRender(adapted(read('sections/search-header.liquid')), {
          ...context, search: { performed: !title },
        });
    const { document } = new JSDOM('<main>' + heading + grid + '</main>').window;
    const headings = [...document.querySelectorAll('main :is(h1, h2, h3, h4, [role="heading"])')];
    const levels = headings.map(node => Number(node.getAttribute('aria-level') || node.tagName[1]));
    assert.deepEqual(levels, title ? [1, 2, 2, 3] : [1, 2, 3]);
    const list = document.querySelector('[data-testid="product-grid"]');
    assert.equal(list.previousElementSibling, headings.at(-2));
    assert.equal(list.previousElementSibling.textContent.trim(), expectedHeading);
    assert.equal(list.previousElementSibling.classList.contains('visually-hidden'), !title);
    assert.ok(list.contains(headings.at(-1)));
    assert.equal(headings.at(-1).textContent.trim(), product.title);
  }
});

test('the configured product card price accent meets 4.5:1 contrast on catalog surfaces', () => {
  const css = read('assets/lavishta-editorial-cards.css');
  const rule = css.match(/\.lv-card__amounts > span:first-child,\s*[^{}]+\.lv-card__amounts > \.price\s*\{\s*color:\s*color-mix\(in srgb, var\(--lv-store-accent\) (\d+)%/);
  assert.ok(rule);
  const settings = parse(read('config/settings_data.json')).current;
  const rgb = (hex) => [1, 3, 5].map(index => Number.parseInt(hex.slice(index, index + 2), 16) / 255);
  const weight = Number(rule[1]) / 100;
  const ink = rgb(settings.color_palette.foreground);
  const sale = rgb(settings.lv_accent).map((component, index) => component * weight + ink[index] * (1 - weight));
  const luminance = (color) => color.reduce((sum, value, index) => {
    const linear = value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
    return sum + [0.2126, 0.7152, 0.0722][index] * linear;
  }, 0);
  const tonal = read('assets/lavishta-page-experiences.css').match(/--lv-rosewash:\s*(#[a-f0-9]{6})/i)[1];
  for (const background of [settings.color_palette.background, tonal]) {
    const ratio = (luminance(rgb(background)) + 0.05) / (luminance(sale) + 0.05);
    assert.ok(ratio >= 4.5, background + ' price contrast: ' + ratio.toFixed(2));
  }
});
