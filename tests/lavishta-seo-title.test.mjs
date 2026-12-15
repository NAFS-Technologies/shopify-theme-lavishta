import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { Liquid } from 'liquidjs';

const snippet = readFileSync(new URL('../snippets/meta-tags.liquid', import.meta.url), 'utf8');
const template = snippet.match(/<title>[\s\S]*?<\/title>/)[0];
const liquid = new Liquid();
const renderTitle = async (page_title, overrides = {}) => (await liquid.parseAndRender(template, { page_title, current_page: 1, ...overrides })).replace(/<\/?title>/g, '').trim();

test('keeps a title containing Lavishta without repeating the store name', async () => {
  assert.equal(await renderTitle('COSRX Snail Essence | Lavishta'), 'COSRX Snail Essence | Lavishta');
  assert.equal(await renderTitle('Shop lavishta skin care'), 'Shop lavishta skin care');
});

test('uses concise branding for short titles only', async () => {
  assert.equal(await renderTitle('COSRX Snail Essence'), 'COSRX Snail Essence | Lavishta');
  let title = 'A'.repeat(60);
  assert.equal(await renderTitle(title), title);
});

test('escapes titles and retains pagination', async () => {
  assert.equal(await renderTitle('Makeup & Skin Care', { current_page: 2 }), 'Makeup &amp; Skin Care &ndash; Page 2 | Lavishta');
});

test('adds noindex only on the staging hostname and preserves the canonical link', async () => {
  const metaTags = snippet.replace(/^{% doc %}[\s\S]*?{% enddoc %}/, '');
  for (const host of ['shop.lavishta.com', 'lavishta.com', 'www.lavishta.com']) {
    const canonical = `https://${host}/pages/delivery`;
    const rendered = await liquid.parseAndRender(metaTags, {
      request: { host, page_type: 'page' },
      current_page: 1,
      page_title: 'Delivery',
      canonical_url: canonical,
      shop: { name: 'Lavishta' },
    });
    assert.equal(rendered.includes('<meta name="robots" content="noindex">'), host === 'shop.lavishta.com');
    assert.ok(rendered.includes(`href="${canonical}"`));
  }
});

test('sets the homepage sharing image when Shopify has no preferred image', async () => {
  const engine = new Liquid();
  engine.registerFilter('image_url', (image, ...options) => {
    const query = new URLSearchParams(options);
    return query.size ? `${image.src}?${query}` : image.src;
  });
  const metaTags = snippet.replace(/^{% doc %}[\s\S]*?{% enddoc %}/, '');
  const imageName = 'lavishta-homepage-hero.jpg';
  const context = {
    request: { page_type: 'index' },
    images: { [imageName]: { src: `//cdn.example/${imageName}` } },
    current_page: 1,
    shop: { name: 'Lavishta' },
  };
  const render = overrides => engine.parseAndRender(metaTags, { ...context, ...overrides });
  const index = await render();
  const tags = /(?:property="og:image"|name="twitter:image")\s+content="([^"]+)"/g;
  const urls = [...index.matchAll(tags)].map(match => match[1]);
  const expected = `https://cdn.example/${imageName}?width=1200&amp;height=630&amp;crop=center`;
  assert.deepEqual(urls, [expected, expected]);
  assert.match(index, /property="og:image:width" content="1200"/);
  assert.match(index, /property="og:image:height" content="630"/);
  const preferred = await render({ page_image: { src: '//cdn.example/preferred.jpg' } });
  assert.match(preferred, /property="og:image"\s+content="http:\/\/cdn.example\/preferred.jpg"/);
  assert.doesNotMatch(preferred, /lavishta-homepage-hero/);
  assert.doesNotMatch(await render({ request: { page_type: 'page' } }), /property="og:image"/);
  assert.doesNotMatch(await render({ images: {} }), /property="og:image"/);
});
