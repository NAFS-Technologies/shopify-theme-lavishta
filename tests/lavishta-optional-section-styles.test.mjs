import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { Liquid } from 'liquidjs';

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');
const liquid = new Liquid();
liquid.registerFilter('asset_url', (name) => `/assets/${name}`);
liquid.registerFilter('stylesheet_tag', (url) => `<link rel="stylesheet" href="${url}">`);
for (const tag of ['render', 'content_for']) liquid.registerTag(tag, { render: () => '' });

const sections = [
  { name: 'hero', asset: 'hero.css', marker: 'id="Hero-' },
  { name: 'media-with-content', asset: 'media-with-content.css', marker: 'data-testid="media-with-content"' },
  { name: 'collection-links', asset: 'collection-links.css', marker: '<collection-links-component' },
  { name: 'slideshow', asset: 'slideshow-section.css', marker: 'class="slideshow-section' },
  { name: 'lv-promo-grid', asset: 'lv-promo-grid.css', marker: '<lv-scheduled-promotions' },
];

function renderSection(name, request, blocks = []) {
  const source = read(`sections/${name}.liquid`).split('{% schema %}')[0];
  return liquid.parseAndRenderSync(source, {
    request,
    template: { suffix: 'offers' },
    section: { id: 'fixture', settings: {}, blocks },
  });
}

test('optional sections load their own styles before their storefront and editor markup', () => {
  const blocks = [{ settings: { link: '/collections/all' } }];
  for (const { name, asset, marker } of sections) {
    for (const design_mode of [false, true]) {
      const html = renderSection(name, { page_type: 'page', design_mode }, design_mode ? [] : blocks);
      const link = `<link rel="stylesheet" href="/assets/${asset}">`;
      assert.equal(html.split(link).length, 2, name);
      assert.ok(html.indexOf(marker) > html.indexOf(link), name);
    }
  }
});

test('an unconfigured storefront promo grid does not load its styles', () => {
  const html = renderSection('lv-promo-grid', { page_type: 'page', design_mode: false });
  assert.doesNotMatch(html, /lv-promo-grid\.css|<lv-scheduled-promotions/);
});

test('collection links styles travel with both the collection links section and its private block', () => {
  const css = read('assets/collection-links.css');
  assert.match(css, /collection-links-component\s*\{/);
  assert.match(css, /\.collection-links__link\s*\{/);
  assert.doesNotMatch(read('blocks/_collection-link.liquid'), /{%\s*stylesheet\s*%}/);
});
