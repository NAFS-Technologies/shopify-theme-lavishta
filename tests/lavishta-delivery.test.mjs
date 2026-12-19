import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { Liquid } from 'liquidjs';
import { JSDOM } from 'jsdom';
import { createComponentLoader } from '../assets/lavishta-component-loader.js';

test('optional upgrades skip unrelated app mutations and upgrade later inserted content', async () => {
  const dom = new JSDOM('<main><section><span>review</span></section></main>');
  try {
    const root = dom.window.document.querySelector('main');
    const calls = [];
    const loader = createComponentLoader([
      {selector:'deferred-media,product-model',url:'media.js'},
      {selector:'accordion-custom',url:'accordion-custom.js'},
      {selector:'anchored-popover-component',url:'anchored-popover.js'},
    ], async name => calls.push(name));
    let scans = 0;
    for (const method of ['querySelector', 'querySelectorAll']) {
      const query = root[method].bind(root);
      root[method] = selector => { scans++; return query(selector); };
    }
    await loader.prepare(root);
    assert.equal(scans, 1);
    assert.deepEqual(calls, []);
    root.innerHTML = '<div><product-model></product-model></div><accordion-custom></accordion-custom>';
    await loader.prepare(root);
    await loader.prepare(root);
    const popover = dom.window.document.createElement('anchored-popover-component');
    await loader.prepare(popover);
    assert.deepEqual(calls, ['media.js','accordion-custom.js','anchored-popover.js']);
    scans = 0;
    await loader.prepare(root);
    assert.equal(scans, 0);
  } finally { dom.window.close(); }
});

test('merch rails fill available slots in order and stop checking stock at capacity', async () => {
  const engine = new Liquid();
  const source = readFileSync(new URL('../sections/lv-merch-rail.liquid', import.meta.url), 'utf8')
    .split('{% if shown > 0 or')[0]
    .replace(/render 'lv-product-card'.*/, "echo product.handle | append: '!'") + '{{ cards }}';
  async function render(products, product_limit, discounted_only = false) {
    const result = await engine.parseAndRender(source, {section:{settings:{products,product_limit,discounted_only}}});
    return [...result.matchAll(/(\w+)!/g)].map(m => m[1]);
  }
  const stock = (handle,available,price=30) => ({handle,available,price,compare_at_price:30,price_varies:false,compare_at_price_varies:false});
  const products = [stock('one',false),stock('two',true),stock('three',false),stock('four',true,25)];
  assert.deepEqual(await render(products,3),['two','four','one']);
  assert.deepEqual(await render(products,5),['two','four','one','three']);
  assert.deepEqual(await render(products,3,true),['four']);
  assert.deepEqual(await render(products.slice(0,1),3,true),[]);
  let read = 0;
  const tail = {handle:'other', get available(){read++;return true;}};
  assert.deepEqual(await render([...products,tail],2),['two','four']);
  assert.equal(read,0);
});
