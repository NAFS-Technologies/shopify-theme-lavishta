import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';
import { Liquid } from 'liquidjs';

const read = path => readFile(new URL(`../${path}`, import.meta.url), 'utf8');
const liquid = new Liquid();
liquid.registerFilter('asset_url', name => `/cdn/assets/${name}?v=123`);
liquid.registerFilter('font_url', font => font.url);
liquid.registerFilter('preload_tag', (url, ...args) =>
  `<link ${args.map(([key, value]) => `${key}="${value}"`).join(' ')} href="${url}" rel="preload">`
);
liquid.registerFilter('image_url', image => image.url);
liquid.registerFilter('image_tag', (url, ...args) =>
  `<img src="${url}" ${args.map(([key, value]) => `${key}="${value}"`).join(' ')}>`
);
liquid.registerTag('render', { render: () => '' });

test('head discovers responsive images and the critical font before the transition script', async () => {
  const layout = await read('layout/theme.liquid');
  const transition = layout.indexOf("render 'view-transition-opt-in'");
  const metadata = layout.indexOf("render 'meta-tags'");
  const viewport = layout.indexOf('name="viewport"');
  assert.ok(viewport > layout.indexOf('<meta charset="utf-8">') && metadata > viewport);
  for (const name of ['lv-critical-product-image', 'lv-critical-catalog-image', 'lv-critical-fonts']) {
    const hint = layout.indexOf(`render '${name}'`);
    assert.ok(hint > viewport && hint < transition, name);
    if (name !== 'lv-critical-fonts') assert.ok(hint < metadata, name);
  }
});

test('catalog font hints use the configured WOFF2 URL and skip system fonts', async () => {
  const source = await read('snippets/lv-critical-fonts.liquid');
  const fontURL = '/cdn/fonts/subheading.woff2';
  const render = (page_type, systemFont) => liquid.parseAndRender(source, {
    request: { page_type },
    settings: { type_subheading_font: { url: fontURL, 'system?': systemFont } },
  });
  for (const route of ['collection', 'search']) {
    const html = await render(route, false);
    assert.equal(html.split(fontURL).length, 2, route);
    assert.match(html, /as="font" type="font\/woff2" crossorigin="anonymous" href="\/cdn\/fonts\/subheading\.woff2"/);
  }
  assert.doesNotMatch(await render('collection', true), /subheading\.woff2/);
  const product = await render('product', false);
  assert.doesNotMatch(product, /subheading\.woff2/);
  assert.match(product, /lv-instrument-sans\.woff2/);
  assert.match(product, /lv-epilogue\.woff2/);
  assert.doesNotMatch(await render('index', false), /subheading\.woff2/);
});

test('the built-in campaign artwork preloads at high priority only when first', async () => {
  const source = (await read('sections/lv-home-campaign-gallery.liquid')).split('{% schema %}')[0];
  const render = (index, image) => liquid.parseAndRender(source, {
    section: { index, blocks: [{ type: 'brand_hero', settings: { image } }] },
  });
  const html = await render(1);
  const hint = html.match(/<link [^>]+>/)?.[0];
  const image = html.match(/<img [^>]+>/)?.[0];
  assert.match(hint, /fetchpriority="high"/);
  assert.match(image, /loading="eager" fetchpriority="high"/);
  assert.equal(hint.match(/href="([^"]+)"/)[1], image.match(/src="([^"]+)"/)[1]);
  assert.doesNotMatch(await render(2), /rel="preload"/);
  const replacement = await render(1, { url: '/merchant-art.jpg' });
  assert.match(replacement, /src="\/merchant-art\.jpg"/);
  assert.doesNotMatch(replacement, /lv-authenticity-message/);
});

test('campaign links expose their complete visible copy as the accessible name', async () => {
  const source = (await read('sections/lv-home-campaign-gallery.liquid')).split('{% schema %}')[0];
  const settings = {heading:'Makeup edit', cta:'Shop makeup', link:'/collections/makeup'};
  const html = await liquid.parseAndRender(source, {section:{blocks:[{type:'campaign', settings}]}});
  const surface = html.match(/<a class="lv-campaign-tile__surface"[^>]*>[\s\S]*?<\/a>/)?.[0];
  assert.ok(surface);
  assert.match(surface, /Makeup edit[\s\S]+Shop makeup/);
  assert.doesNotMatch(surface, /aria-label(?:ledby)?=/);
});

test('lazy campaign photos use layout widths and a reordered lead campaign keeps its responsive preload', async () => {
  const source = (await read('sections/lv-home-campaign-gallery.liquid')).split('{% schema %}')[0];
  const product = handle => ({ handle, featured_image: { url: `/${handle}.jpg` } });
  const campaign = {
    type: 'campaign',
    settings: { lead: product('lead'), partner: product('partner'), third: product('third') },
  };
  const html = await liquid.parseAndRender(source, { section: { blocks: [campaign, campaign] } });
  const photos = html.match(/<img [^>]+>/g);
  assert.equal(photos.length, 6);
  const [partner, third, lead, ...lazyPhotos] = photos;
  for (const photo of [partner, third, lead]) {
    assert.match(photo, /sizes="\(min-width: 1100px\)/);
    assert.match(photo, /loading="eager"/);
  }
  assert.match(third, /fetchpriority="high" preload="true"/);
  assert.equal(photos.filter(photo => photo.includes('preload="true"')).length, 1);
  for (const photo of lazyPhotos) {
    assert.match(photo, /widths="96, 144, 180, 224, 280,/);
    assert.match(photo, /sizes="auto, \(min-width: 1100px\)/);
    assert.match(photo, /alt="" loading="lazy" fetchpriority="low"/);
  }
});

test('skin discovery artwork lets the lazy image use its grid width', async () => {
  const source = (await read('sections/lv-home-skin-discovery.liquid')).split('{% stylesheet %}')[0];
  const collection = { image: { url: '/art.jpg' }, url: '/collections/skincare' };
  const html = await liquid.parseAndRender(source, {
    section: { blocks: ['concern', 'ingredient'].map(type => ({ type, settings: { collection } })) },
  });
  const photos = html.match(/<img [^>]+>/g);
  assert.equal(photos.length, 2);
  assert.match(photos[0], /sizes="auto, \(min-width: 1200px\) min\(12.5vw, 174px\)/);
  assert.match(photos[1], /sizes="auto, \(min-width: 1200px\) min\(16.67vw, 234px\)/);
  for (const photo of photos) assert.match(photo, /loading="lazy" alt=""/);
});
