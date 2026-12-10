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
  assert.match(row, /link.object.products.first.featured_image/);
  assert.match(brands, /alt: block.settings.label/);
  assert.match(brands, /repeat\(3, minmax\(0, 1fr\)\)/);
  assert.match(brands, /background: transparent/);
  assert.match(reels, /justify-content: safe center/);
  assert.match(reels, /min-height: 44px/);
});

test('hidden account component stays inert until desktop header is available', async () => {
  const src = await read('snippets/header-actions.liquid');
  const code = src.match(/<script>\s*(\(\(\) => \{[\s\S]*?\}\)\(\);)\s*<\/script>/)[1];
  let callback;
  const query = { matches: false, addEventListener(_event, fn) { callback=fn; }, removeEventListener() {} };
  const markup = '<div><template data-lv-desktop-account><shopify-account></shopify-account></template><script>'+code+'</script></div>';
  const mobile = new JSDOM(markup, {runScripts:'dangerously', beforeParse(win){win.matchMedia=()=>query;}});
  assert.equal(mobile.window.document.querySelector('shopify-account'), null);
  query.matches=true;
  callback();
  assert.equal(mobile.window.document.querySelectorAll('shopify-account').length, 1);
  mobile.window.close();
  const desktop = new JSDOM(markup, {runScripts:'dangerously', beforeParse(win){win.matchMedia=()=>query;}});
  assert.equal(desktop.window.document.querySelectorAll('shopify-account').length,1);
  desktop.window.close();
});

test('mobile merchandising derivatives exist and preserve original fallback', async () => {
  const {readdir} = await import('node:fs/promises');
  const filenames = await readdir(new URL('../assets/', import.meta.url));
  for (const [stem, width] of [['lv-category-',240],['lv-guide-',320],['lv-shelf-',500]]) {
    const originals=filenames.filter(n=>n.startsWith(stem)&&n.endsWith('.webp')&&(stem!=='lv-category-'||n.endsWith('-editorial.webp'))&&!/-w\d+\.webp$/.test(n));
    assert.ok(originals.length>0);
    for (const filename of originals) assert.ok(filenames.includes(filename.replace('.webp','-w'+width+'.webp')),filename);
  }
  const hero = await read('sections/lv-home-campaign-gallery.liquid');
  assert.match(hero, /third_image \| image_url:[^\n]+fetchpriority: priority, preload: forloop.first/);
});
