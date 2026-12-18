import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { Liquid } from 'liquidjs';
import { JSDOM } from 'jsdom';
import { sourceOnly } from '../scripts/build-style-bundle.mjs';
import { insertedRoots } from '../assets/lavishta-frame.js';
import { createComponentLoader } from '../assets/lavishta-component-loader.js';

const root = new URL('../', import.meta.url);
const files = dir => readdirSync(new URL(dir, root), {recursive: true});
const read = path => readFileSync(new URL(path, root), 'utf8');
const liquid = path => read(path).replace(/{%-?\s*(doc|comment)\s*-?%}[\s\S]*?{%-?\s*end\1\s*-?%}/g, '');

test('static Liquid references and relative script imports resolve in the package', () => {
  const assets = new Set(files('assets').filter(name => !sourceOnly.includes(name)));
  const snippets = new Set(files('snippets'));
  const used = new Set();
  const missing = [];
  for (const dir of ['blocks','layout','sections','snippets','templates']) {
    for (const name of files(dir).filter(name => name.endsWith('.liquid'))) {
      const path = dir + '/' + name;
      const source = liquid(path);
      for (const [, key] of source.matchAll(/(?:{%-?\s*|^\s*)(?:include|render)\s+['"]([\w-]+)['"]/gm)) {
        used.add(key + '.liquid');
        if (!snippets.has(key + '.liquid')) missing.push([path, key]);
      }
      // Require a literal base value. Appended image sizes are only URL fragments.
      for (const [, key] of source.matchAll(/(?:{{-?\s*|\b(?:assign\s+\w+\s*=|echo)\s*)['"]([\w.-]+)['"]\s*\|\s*(?:asset_url|inline_asset_content)\b/g)) {
        if (!assets.has(key)) missing.push([path, key]);
      }
    }
  }
  for (const name of assets) {
    if (!name.endsWith('.js')) continue;
    for (const [, key] of read('assets/' + name).matchAll(/\b(?:from|import\s*\(?)\s*['"]\.\/([\w.-]+\.js)['"]/g)) {
      if (!assets.has(key)) missing.push([name, key]);
    }
  }
  assert.deepEqual(missing, []);
  assert.deepEqual([...snippets].filter(name => name.startsWith('lv-') && !used.has(name)), []);
});

test('route styles load once, preserve the final facets layer and cover the editor', () => {
  const engine = new Liquid();
  engine.registerFilter('asset_url', name => name);
  engine.registerFilter('stylesheet_tag', name => name + '\n');
  const shared = engine.parse(liquid('snippets/lv-shared-styles.liquid'));
  const route = engine.parse(liquid('snippets/lv-route-styles.liquid'));
  function links(page_type, design_mode = false) {
    const data = {request:{page_type,design_mode},settings:{lv_custom_navigation:true}};
    const result = [engine.renderSync(shared,data),engine.renderSync(route,data),
      engine.renderSync(route,{...data,after_header:true})].join(' ').trim().split(/\s+/);
    assert.deepEqual(result,[...new Set(result)]);
    return result;
  }
  const editor = links('index',true);
  const routes = ['index','collection','search','product','cart','page','404'];
  for (const page of routes) {
    const styles = links(page);
    for (const style of styles) assert.ok(editor.includes(style),style);
    assert.equal(styles.at(-1) === 'lavishta-native-facets.css',['collection','search'].includes(page));
    assert.equal(styles.includes('lv-collection-overview.css'),page === 'collection');
    assert.equal(styles.includes('lavishta-editorial-search.css'),page === 'search');
    assert.equal(styles.includes('lavishta-product.bundle.css'),page === 'product');
    assert.equal(styles.includes('lavishta-cart-page.css'),page === 'cart');
  }
});

test('mutation batches skip detached, nested and repeated insertions', () => {
  const dom = new JSDOM('<main><div><span></span></div></main><aside></aside>');
  try {
    const doc = dom.window.document;
    const [main,div,span,aside] = doc.body.querySelectorAll('*');
    assert.deepEqual([...insertedRoots([
      {addedNodes:[span,div,doc.createElement('a')]},
      {addedNodes:[main,aside,main,doc.body.appendChild(doc.createTextNode('text'))]}
    ])], [main,aside]);
  } finally { dom.window.close(); }
});

test('failed module imports can retry, loaded components stop scanning', async t => {
  t.mock.method(console,'warn',()=>{});
  let count = 0;
  const loader = createComponentLoader([{selector:'lv-more-less',url:'more.js'}],async()=>{
    if (++count === 1) throw Error('offline');
  });
  const root = {matches:()=>true};
  await Promise.all([loader.prepare(root),loader.prepare(root)]);
  assert.equal(count,1);
  await loader.prepare(root);
  await loader.prepare({matches:()=>assert.fail('already registered')});
  assert.equal(count,2);
});
