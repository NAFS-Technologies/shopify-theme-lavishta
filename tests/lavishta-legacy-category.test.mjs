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

async function recoveryFor(address, status = 200) {
  const location = new URL(address);
  let destination;
  const requests = [];
  location.replace = (next) => { destination = next; };
  async function fetch(url, { method, redirect }) {
    requests.push({ url, method, redirect });
    if (status instanceof Error) throw status;
    return { ok: status === 200 };
  }
  await runInNewContext(script, { window: { location }, URL, fetch });
  return { destination, requests };
}

test('maps a paid legacy category on the current storefront host', async () => {
  for (const host of ['lavishta.com', 'shop.lavishta.com']) {
    const query = '?utm_source=meta&fbclid=click-01#products';
    const result = await recoveryFor(`https://${host}/shop/skin-care/${query}`);
    assert.equal(result.destination, `https://${host}/collections/skincare${query}`);
    assert.deepEqual(result.requests, [{
      url: `https://${host}/collections/skincare`,
      method: 'HEAD',
      redirect: 'error',
    }]);
  }
});

test('maps the exact nested route with or without the trailing slash', async () => {
  for (const suffix of ['', '/']) {
    assert.equal(
      (await recoveryFor(`https://lavishta.com/shop/face/blush${suffix}`)).destination,
      'https://lavishta.com/collections/blush',
    );
  }
});

test('leaves unrelated and unmapped URLs on their normal route', async () => {
  for (const path of ['/shop/', '/shop/face/blush/new', '/shop/face/missing', '/collections/blush', '/__proto__']) {
    assert.deepEqual(await recoveryFor(`https://lavishta.com${path}`), { destination: undefined, requests: [] });
  }
});

test('recovers a newly mapped category only if its collection loads', async () => {
  const legacy = 'https://lavishta.com/shop/face/contour/?utm_source=legacy#products';
  assert.equal(
    (await recoveryFor(legacy)).destination,
    'https://lavishta.com/collections/contour-makeup?utm_source=legacy#products',
  );
  for (const failure of [404, 429, 503, new Error('network error')]) {
    const result = await recoveryFor(legacy, failure);
    assert.equal(result.destination, undefined);
    assert.equal(result.requests[0].url, 'https://lavishta.com/collections/contour-makeup');
  }
});
