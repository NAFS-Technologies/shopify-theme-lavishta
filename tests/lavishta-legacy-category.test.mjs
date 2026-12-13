import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { runInNewContext } from 'node:vm';
import { Liquid } from 'liquidjs';

const script = readFileSync(new URL('../assets/lavishta-legacy-category.js', import.meta.url), 'utf8');

test('the 404 section skips recovery inside the theme editor', async () => {
  const section = readFileSync(new URL('../sections/main-404.liquid', import.meta.url), 'utf8');
  const recovery = section.match(/{% unless request\.design_mode %}[\s\S]*?{% endunless %}/)[0];
  const liquid = new Liquid();
  liquid.registerFilter('asset_url', (asset) => `/assets/${asset}`);
  const publicHtml = await liquid.parseAndRender(recovery, { request: { design_mode: false } });
  const editorHtml = await liquid.parseAndRender(recovery, { request: { design_mode: true } });
  assert.match(publicHtml, /type="module" src="\/assets\/lavishta-legacy-category\.js"/);
  assert.equal(editorHtml.trim(), '');
});

function destinationFor(address) {
  const location = new URL(address);
  let destination;
  location.replace = (next) => { destination = next; };
  runInNewContext(script, { window: { location }, URL });
  return destination;
}

test('maps a paid legacy category on the current storefront host', () => {
  for (const host of ['lavishta.com', 'shop.lavishta.com']) {
    const query = '?utm_source=meta&fbclid=click-01#products';
    assert.equal(
      destinationFor(`https://${host}/shop/skin-care/${query}`),
      `https://${host}/collections/skincare${query}`,
    );
  }
});

test('maps the exact nested route with or without the trailing slash', () => {
  for (const suffix of ['', '/']) {
    assert.equal(
      destinationFor(`https://lavishta.com/shop/face/blush${suffix}`),
      'https://lavishta.com/collections/blush',
    );
  }
});

test('leaves unrelated and unmapped URLs on their normal route', () => {
  for (const path of ['/shop/', '/shop/face/blush/new', '/shop/face/missing', '/collections/blush', '/__proto__']) {
    assert.equal(destinationFor(`https://lavishta.com${path}`), undefined);
  }
});
