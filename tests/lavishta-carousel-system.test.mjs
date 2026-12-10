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
    'sections/lv-saved-products.liquid', 'layout/theme.liquid', 'scripts/render-preview.mjs'
  ].map(read));
  assert.match(css, /\.section--page-width > \.resource-list\.resource-list__carousel\s*\{\s*grid-column: 2/);
  assert.match(css, /--full-page-grid-central-column-width: var\(--lv-pdp-stage-width\)/);
  assert.match(native, /assign slideshow_gutters = null/);
  assert.match(saved, /lv-saved-grid.*lv-recent-rail lv-product-rail/);
  assert.match(layout, /lavishta-carousel-system\.css/);
  assert.match(preview, /lavishta-carousel-system\.css/);
});

test('More/Less is a native accessible disclosure without extra global JS', async () => {
  const [snippet, css, heading] = await Promise.all(['snippets/lv-more-less.liquid', 'assets/lavishta-carousel-system.css', 'snippets/lv-pdp-pilot-heading.liquid'].map(read));
  assert.match(snippet, /<details class="lv-more-less__disclosure">/);
  assert.match(snippet, /<summary class="lv-more-less__button">/);
  assert.match(snippet, /words \| slice: word_limit, words.size/);
  assert.match(css, /min-block-size: 44px/);
  assert.match(css, /lv-more-less__disclosure\[open\]/);
  assert.doesNotMatch(heading, /truncatewords/);
  assert.match(heading, /render 'lv-more-less'/);
});
