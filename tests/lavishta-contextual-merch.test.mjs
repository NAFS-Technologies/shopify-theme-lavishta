import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { JSDOM } from 'jsdom';
const read = name => readFile(new URL('../' + name, import.meta.url), 'utf8');

test('contextual preview follows keyboard focus and resets when menu closes', async () => {
  const source = await read('assets/lavishta.js');
  const dom = new JSDOM('<details class="lv-nav-disclosure" open><summary>Skincare</summary><div class="lv-mega-department"><ul class="lv-mega-department__categories"><li><a href="/collections/sunscreen">Sunscreen</a><template data-lv-category-preview><a href="/collections/sunscreen"><img src="/spf.webp" alt="">Explore Sunscreen</a></template></li><li><a href="/collections/serums">Serums</a><template data-lv-category-preview><a href="/collections/serums">Explore Serums</a></template></li></ul><div data-lv-category-feature><a href="/collections/skincare">Explore Skincare</a></div><template data-lv-category-default><a href="/collections/skincare">Explore Skincare</a></template></div></details>', { runScripts: 'outside-only' });
  const { document } = dom.window;
  dom.window.matchMedia = () => ({ matches: true });
  dom.window.eval('const desktopMenuMedia = { matches: true };' + source.slice(source.indexOf('const categoryPreviewSelection =')));
  const links = document.querySelectorAll('.lv-mega-department__categories > li > a');
  const feature = document.querySelector('[data-lv-category-feature]');
  assert.equal(document.querySelectorAll('img').length, 0);
  links[0].focus();
  assert.equal(feature.querySelector('a').getAttribute('href'), '/collections/sunscreen');
  assert.equal(feature.querySelector('img').getAttribute('src'), '/spf.webp');
  links[1].focus();
  assert.equal(feature.querySelector('a').getAttribute('href'), '/collections/serums');
  const details = document.querySelector('details');
  details.open = false;
  details.dispatchEvent(new dom.window.Event('toggle'));
  assert.equal(feature.querySelector('a').getAttribute('href'), '/collections/skincare');
  dom.window.close();
});
test('drawer uses collection thumbnails and brand gallery retains accessible fallback', async () => {
  const [drawer, row, brands, reels] = await Promise.all(['snippets/lv-side-menu-links.liquid', 'snippets/lv-side-menu-row.liquid', 'sections/lv-brands.liquid', 'sections/lv-vizup-reels.liquid'].map(read));
  assert.match(drawer, /current: child.current, with_art: true/);
  assert.match(row, /menu_collection.products.first.featured_image/);
  assert.match(brands, /alt: block.settings.label/);
  const home = await read('assets/lavishta-editorial-home.css');
  assert.match(home, /\.lv-v6-brand-grid\s*\{\s*grid-template-columns: repeat\(3, minmax\(0, 1fr\)\)/);
  assert.match(home, /\.lv-v6-brand-mark\s*\{[^}]*background: transparent/);
  assert.match(reels, /justify-content: flex-start/);
  assert.match(reels, /flex: 0 0 var\(--lv-carousel-size/);
  assert.match(reels, /min-height: 44px/);
});
