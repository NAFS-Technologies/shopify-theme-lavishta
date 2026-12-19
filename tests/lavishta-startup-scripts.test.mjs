import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { JSDOM } from 'jsdom';
import { Liquid } from 'liquidjs';
import { createComponentLoader } from '../assets/lavishta-component-loader.js';

const scripts = readFileSync(new URL('../snippets/scripts.liquid', import.meta.url), 'utf8')
  .replace(/{% doc %}[\s\S]*?{% enddoc %}/, '');
const liquid = new Liquid({ jsTruthy: false });
liquid.registerFilter('asset_url', name => `/assets/${name}?v=test`);
liquid.registerFilter('inline_asset_content', () => '');
liquid.registerFilter('t', key => key);

function renderScripts(route, designMode = false) {
  return liquid.parseAndRenderSync(scripts, {
    template: { name: route },
    request: { page_type: route, design_mode: designMode },
    settings: { lv_custom_navigation: true },
  });
}

test('outside-click dismissal loads eagerly for catalog facets and the theme editor', () => {
  const script = /<script\s+src="\/assets\/auto-close-details\.js\?v=test"\s+defer="defer"/;
  for (const route of ['collection', 'search']) assert.match(renderScripts(route), script);
  for (const route of ['index', 'product', 'cart', 'page']) assert.doesNotMatch(renderScripts(route), script);
  assert.match(renderScripts('index', true), script);
});

test('rich-text formatting loads for present and inserted rich-text tables', async t => {
  const { window } = new JSDOM(renderScripts('page') + `
    <main>
      <rte-formatter><p>Rich text without a table.</p></rte-formatter>
      <table><tr><td>Table outside rich text</td></tr></table>
    </main>`);
  t.after(() => window.close());
  const { document } = window;
  const rules = JSON.parse(document.getElementById('lv-component-modules').textContent);
  const importModule = t.mock.fn(async () => {});
  const loader = createComponentLoader(rules, importModule);
  await loader.prepare(document);
  assert.equal(importModule.mock.callCount(), 0);

  const table = document.createElement('table');
  document.querySelector('rte-formatter').append(table);
  await loader.prepare(table);
  assert.equal(importModule.mock.callCount(), 1);
  assert.deepEqual(importModule.mock.calls[0].arguments, ['/assets/rte-formatter.js?v=test']);

  const sectionImport = t.mock.fn(async () => {});
  const sectionLoader = createComponentLoader(rules, sectionImport);
  const section = document.createElement('section');
  section.innerHTML = '<rte-formatter><table><tr><td>New rich text table</td></tr></table></rte-formatter>';
  await sectionLoader.prepare(section);
  assert.equal(sectionImport.mock.callCount(), 1);
  assert.deepEqual(sectionImport.mock.calls[0].arguments, ['/assets/rte-formatter.js?v=test']);
});
