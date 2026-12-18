import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { parse } from 'jsonc-parser';
import { Liquid } from 'liquidjs';

const read = file => readFile(new URL('../' + file, import.meta.url), 'utf8');
const queries = [
  'title:"cleansing oil"', 'title:"setting powder"', 'mascara',
  'shampoo', 'conditioner', 'title:"hair mask"', 'body wash',
  'body lotion', 'title:"eau de parfum"', 'fragrance gift set', 'title:"brush set"'
];

test('menu artwork uses unique editable settings seeded with existing Shopify Files', async () => {
  const schema = JSON.parse(await read('config/settings_schema.json'));
  const ids = schema.flatMap(group => (group.settings ?? []).map(item => item.id).filter(Boolean));
  assert.equal(new Set(ids).size, ids.length);
  const controls = schema.find(group => group.name === 'Lavishta menu artwork').settings;
  const search = controls.filter(item => item.id?.startsWith('lv_drawer_search_'));
  assert.equal(search.length, queries.length);
  const { current } = parse(await read('config/settings_data.json'));
  for (const item of search) {
    assert.equal(item.type, 'image_picker');
    assert.equal(item.default, undefined);
    assert.match(current[item.id], /^shopify:\/\/shop_images\/.+\.(jpg|png|webp)$/);
  }
  assert.equal(controls.find(item => item.id === 'lv_drawer_hair_body_product').type, 'product');
  assert.ok(current.lv_drawer_hair_body_product);
});

test('side menu preserves search and K-beauty artwork while honoring editor selections', async () => {
  const source = (await read('snippets/lv-side-menu-row.liquid')).replace(/{% doc %}[\s\S]*?{% enddoc %}/g, '');
  const engine = new Liquid();
  engine.registerFilter('handleize', value => value.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, ''));
  engine.registerFilter('image_url', source => source);
  engine.registerFilter('image_tag', source => `<img src="${source}">`);
  engine.registerFilter('asset_url', name => '/assets/' + name);
  const settings = parse(await read('config/settings_data.json')).current;
  const search = (query, settings) => engine.parseAndRender(source, {
    title: 'Search shortcut',
    with_art: true,
    url: '/search?type=product&q=' + encodeURIComponent(query).replaceAll('%20', '+'),
    settings
  });
  const seen = new Set();
  for (const query of queries) {
    const html = await search(query, settings);
    assert.match(html, /lv-page-nav-art--packshot/);
    const image = html.match(/src="(shopify:\/\/shop_images\/[^"]+)"/)?.[1];
    assert.ok(image, query);
    seen.add(image);
  }
  assert.equal(seen.size, queries.length);
  assert.match(await search('shampoo', { ...settings, lv_drawer_search_shampoo: '/merchant-image' }), /src="\/merchant-image"/);
  assert.doesNotMatch(await search('unknown', settings), /lv-page-nav-art/);
  assert.doesNotMatch(await search('shampoo', { ...settings, lv_drawer_images: false }), /lv-page-nav-art/);

  const kBeauty = settings => engine.parseAndRender(source, {
    title: 'K-beauty',
    with_art: true,
    url: '/collections/k-beauty',
    menu_collection: { handle: 'k-beauty' },
    settings
  });
  assert.match(await kBeauty(settings), /src="\/assets\/lv-category-k-beauty-editorial-w240\.webp"/);
  assert.match(await kBeauty({ ...settings, lv_drawer_k_beauty_image: '/new-k-beauty' }), /src="\/new-k-beauty"/);
});
