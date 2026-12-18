import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
const read = path => readFile(new URL('../' + path, import.meta.url), 'utf8');

test('content rail system establishes exact partial-card sizing and excludes static brand grid', async () => {
  const css = await read('assets/lavishta-carousel-system.css');
  assert.match(css, /--lv-carousel-count: 1\.25;/);
  assert.match(css, /--lv-carousel-count: 4\.25;/);
  assert.match(css, /--lv-carousel-gap-count: 4;/);
  assert.match(css, /--lv-carousel-gap-count: 1;/);
  assert.match(css, /\(100% - var\(--lv-carousel-gap-count\) \* var\(--lv-carousel-gap\)\) \/ var\(--lv-carousel-count\)/);
  assert.match(css, /\.lv-brands__rail:not\(\.lv-v6-brand-grid\)/);
  assert.match(css, /\.resource-list__carousel > slideshow-container > slideshow-slides > \.resource-list__slide/);
  assert.doesNotMatch(css, /\.lv-hero__track|\.lv-page-pdp-gallery/);
});
test('native rails share heading grid and recent rail keeps its original saved-product data hook', async () => {
  const [css, native, saved, layout, preview] = await Promise.all([
    'assets/lavishta-carousel-system.css', 'snippets/resource-list-carousel.liquid',
    'sections/lv-saved-products.liquid', 'snippets/lv-route-styles.liquid', 'scripts/render-preview.mjs'
  ].map(read));
  assert.match(css, /\.section--page-width > \.resource-list\.resource-list__carousel\s*\{\s*grid-column: 2/);
  assert.match(css, /--full-page-grid-central-column-width: var\(--lv-pdp-stage-width\)/);
  assert.match(native, /assign slideshow_gutters = null/);
  assert.match(saved, /lv-saved-grid.*lv-recent-rail lv-product-rail/);
  assert.match(layout, /lavishta-interactions\.bundle\.css/);
  assert.match(preview, /renderFixture\('lv-route-styles'/);
  const { styleGroups } = await import('../scripts/build-style-bundle.mjs');
  assert.equal(styleGroups['lavishta-interactions.bundle.css'].at(-1), 'lavishta-carousel-system.css');
});

test('More/Less keeps all text and only loads behavior when the component is present', async () => {
  const [snippet, css, heading, scripts, component] = await Promise.all([
    'snippets/lv-more-less.liquid', 'assets/lavishta-carousel-system.css', 'snippets/lv-pdp-pilot-heading.liquid',
    'snippets/scripts.liquid', 'assets/lv-more-less.js'
  ].map(read));
  assert.match(snippet, /<lv-more-less class=/);
  assert.match(snippet, /{{ html }}.*{{ text \| escape_once }}/);
  assert.match(snippet, /<button[^>]+aria-expanded="false" hidden>/);
  assert.match(css, /min-block-size: 44px/);
  assert.match(css, /mask-image: linear-gradient/);
  assert.match(component, /setAttribute\('aria-expanded'/);
  assert.match(scripts, /"selector":"lv-more-less","url":{{ 'lv-more-less\.js' \| asset_url \| json }}/);
  assert.doesNotMatch(heading, /truncatewords/);
  assert.match(heading, /render 'lv-more-less'/);
});
