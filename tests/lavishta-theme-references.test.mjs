import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { posix } from 'node:path';
import { toLiquidHtmlAST, walk } from '@shopify/liquid-html-parser';
import { parse } from 'jsonc-parser';
import { Liquid } from 'liquidjs';
import { JSDOM } from 'jsdom';
import { sourceOnly } from '../scripts/build-style-bundle.mjs';
import { insertedRoots } from '../assets/lavishta-frame.js';
import { createComponentLoader } from '../assets/lavishta-component-loader.js';

const root = new URL('../', import.meta.url);
const files = dir => readdirSync(new URL(dir, root), {recursive: true});
const read = path => readFileSync(new URL(path, root), 'utf8');
const liquid = path => read(path).replace(/{%-?\s*(doc|comment)\s*-?%}[\s\S]*?{%-?\s*end\1\s*-?%}/g, '');

const themeFiles = ['assets', 'blocks', 'config', 'layout', 'locales', 'sections', 'snippets', 'templates']
  .flatMap(dir => files(dir).map(name => dir + '/' + name));
const packageFiles = new Set(themeFiles.filter(path => !path.startsWith('assets/') || !sourceOnly.includes(posix.basename(path))));
const isolatedLayout = 'templates/gift_card.liquid';
const trees = new Map(themeFiles.filter(path => path.endsWith('.liquid')).map(path => [path, toLiquidHtmlAST(read(path))]));

function stringValue(node) {
  return node?.type === 'String' ? node.value : undefined;
}

function checkReferences(references) {
  const missing = [...references].flatMap(([from, destinations]) =>
    [...destinations].filter(to => !packageFiles.has(to)).map(to => from + ' → ' + to));
  assert.deepEqual(missing, []);
}

function addReference(references, from, to) {
  if (!references.has(from)) references.set(from, new Set());
  references.get(from).add(to);
}

function attribute(node, name) {
  return node.attributes.find(attr => attr.name?.[0]?.value === name)?.value;
}

test('Liquid references resolve against shipping files and custom settings are defined', () => {
  const references = new Map();
  const settingIds = new Set(parse(read('config/settings_schema.json')).flatMap(group => (group.settings || []).map(setting => setting.id)));
  const missingSettings = [];
  for (const [path, tree] of trees) {
    walk(tree, node => {
      const add = (directory, name, extension) => {
        if (name) addReference(references, path, directory + '/' + name + extension);
      };
      if (node.type === 'LiquidTag') {
        const { name, markup } = node;
        if (name === 'render' || name === 'include') add('snippets', stringValue(markup.snippet), '.liquid');
        if (name === 'section') add('sections', stringValue(markup.name), '.liquid');
        if (name === 'sections') add('sections', stringValue(markup), '.json');
        if (name === 'layout') add('layout', stringValue(markup), '.liquid');
        if (name === 'content_for' && stringValue(markup.contentForType) === 'block') {
          add('blocks', stringValue(markup.args.find(arg => arg.name === 'type')?.value), '.liquid');
        }
      }
      if (node.type === 'LiquidVariable' && ['asset_url', 'asset_img_url', 'inline_asset_content'].includes(node.filters[0]?.name)) {
        add('assets', stringValue(node.expression), '');
      }
      if (node.type === 'VariableLookup' && node.name === 'settings') {
        const id = stringValue(node.lookups[0]);
        if (id?.startsWith('lv_') && !settingIds.has(id)) missingSettings.push(path + ' → ' + id);
      }
    });
  }
  checkReferences(references);
  assert.deepEqual(missingSettings, []);

  // Sections and blocks may be added in the editor. A snippet requires a Liquid
  // inclusion path from a shipping entry point. Merely rendering itself does not count.
  const reachable = new Set(themeFiles.filter(path => !path.startsWith('snippets/')));
  for (const path of reachable) {
    for (const target of references.get(path) || []) reachable.add(target);
  }
  assert.deepEqual(themeFiles.filter(path => path.startsWith('snippets/lv-') && !reachable.has(path)), []);
});

function runtimeCode(source) {
  return source.replace(/\/\*[\s\S]*?\*\/|^\s*\/\/[^\n]*/gm, '');
}

function runtimeModuleImports(source) {
  const code = runtimeCode(source);
  return [
    ...Array.from(code.matchAll(/^\s*(?:import|export)\s+(?:[^'";]*?\bfrom\s+)?(['"])([^'"\n]+)\1/gm), match => match[2]),
    ...Array.from(code.matchAll(/\bimport\(\s*(?:[\w.]+\s*\|\|\s*)?(['"])([^'"\n]+)\1/g), match => match[2]),
  ];
}

test('relative imports and Shopify import maps resolve to shipping modules', () => {
  const engine = new Liquid();
  engine.registerFilter('asset_url', name => '/assets/' + name + '?v=test');
  const maps = new Map();
  const references = new Map();
  const giftCardModules = new Set();
  const themeModules = new Set();
  for (const [path, tree] of trees) {
    const entries = path === isolatedLayout ? giftCardModules : themeModules;
    walk(tree, node => {
      if (node.type === 'LiquidVariable' && node.filters[0]?.name === 'asset_url') {
        const name = stringValue(node.expression);
        if (name?.endsWith('.js')) entries.add('assets/' + name);
      }
      if (node.type !== 'HtmlRawNode' || node.name !== 'script') return;
      const type = attribute(node, 'type')?.[0]?.value;
      if (type === 'importmap') {
        const imports = JSON.parse(engine.parseAndRenderSync(node.body.value)).imports;
        maps.set(path, imports);
        for (const url of Object.values(imports)) {
          if (url.startsWith('/assets/')) addReference(references, path, url.split('?')[0].slice(1));
        }
      }
    });
  }

  const modules = new Map([...packageFiles].filter(path => /^assets\/.*\.js$/.test(path))
    .map(path => [path, runtimeModuleImports(read(path))]));
  const standardImports = maps.get('snippets/scripts.liquid');
  const giftCardImports = maps.get(isolatedLayout);
  assert.ok(standardImports && giftCardImports, 'Theme and gift card import maps must exist');
  const missingAliases = [];

  function resolve(path, name, imports) {
    if (name.startsWith('.')) return posix.normalize(posix.join(posix.dirname(path), name.split(/[?#]/)[0]));
    if (/^https?:\/\//.test(name)) return;
    const url = imports[name];
    if (!url) {
      missingAliases.push(path + ' → unmapped module ' + name);
      return;
    }
    return url.startsWith('/assets/') ? url.split('?')[0].slice(1) : undefined;
  }

  function walkModuleGraph(entries, imports) {
    for (const path of entries) {
      for (const name of modules.get(path) || []) {
        const target = resolve(path, name, imports);
        if (!target) continue;
        addReference(references, path, target);
        entries.add(target);
      }
    }
  }
  walkModuleGraph(giftCardModules, giftCardImports);
  // Check unreferenced files too. Standalone gift card modules only have access
  // to their own map, and shared modules must work in both environments.
  for (const path of modules.keys()) if (!giftCardModules.has(path)) themeModules.add(path);
  walkModuleGraph(themeModules, standardImports);
  checkReferences(references);
  assert.deepEqual(missingAliases, []);
});

test('section requests have shipping Liquid endpoints', () => {
  const references = new Map();
  for (const path of packageFiles) {
    if (!/^assets\/.*\.js$/.test(path)) continue;
    const source = runtimeCode(read(path));
    const constants = new Map(Array.from(source.matchAll(/\bconst\s+([A-Z][A-Z_0-9]*)\s*=\s*['"]([\w-]+)['"]/g), m => m.slice(1, 3)));
    for (const [, literal, constant] of source.matchAll(/\.searchParams\.set\(\s*['"]section_id['"]\s*,\s*(?:['"]([\w-]+)['"]|([A-Z][A-Z_0-9]*))\s*\)/g)) {
      const id = literal || constants.get(constant);
      if (id) addReference(references, path, 'sections/' + id + '.liquid');
    }
    // Shopify's standalone variant and quick-add sections are referenced by
    // literal IDs in lookup tables as well as in section_id query setters.
    for (const [, id] of source.matchAll(/['"](section-rendering-[\w-]+)['"]/g)) {
      addReference(references, path, 'sections/' + id + '.liquid');
    }
  }

  for (const [path, tree] of trees) {
    walk(tree, node => {
      if (!node.type.startsWith('Attr') || node.name?.[0]?.value !== 'data-lv-tab-section') return;
      for (const part of node.value) {
        walk(part, child => {
          if (child.type === 'TextNode' && child.value.trim()) {
            addReference(references, path, 'sections/' + child.value.trim() + '.liquid');
          }
        });
      }
    });
  }

  // The saved-products runtime computes these IDs from its three request types.
  // Runtime tests also exercise their request URLs and the HTML response contract.
  for (const [kind, payload] of Object.entries({card: 'data-lv-product-card', compare: "render 'lv-comparison-fragment'", quick: 'data-lv-quick-content'})) {
    const path = 'sections/lv-product-' + kind + '-fragment.liquid';
    assert.ok(packageFiles.has(path), path);
    const source = liquid(path);
    assert.ok(source.includes('data-lv-product-fragment') && source.includes(payload), path);
  }

  checkReferences(references);
});

test('bundled images computed from category and storefront data include both sizes', () => {
  const references = new Map();
  const categories = 'sections/lv-categories.liquid';
  const guides = 'sections/lv-discovery-links.liquid';
  const shelf = 'sections/lv-merch-rail.liquid';
  const schema = parse(read(categories).match(/{%\s*schema\s*%}([\s\S]+?){%\s*endschema\s*%}/)[1]);
  const subjects = schema.blocks.find(block => block.type === 'category').settings.find(setting => setting.id === 'icon').options;
  const addImagePair = (from, stem, width) => {
    addReference(references, from, 'assets/' + stem + '.webp');
    addReference(references, from, 'assets/' + stem + '-w' + width + '.webp');
  };
  for (const {value} of subjects) addImagePair(categories, 'lv-category-' + value + '-editorial', 240);
  let guidesFound = 0;
  let shelfFound = 0;
  walk(trees.get(guides), node => {
    if (node.type !== 'LiquidBranch' || node.name !== 'when') return;
    if (!node.children?.some(child => child.markup?.name === 'guide_photo')) return;
    for (const choice of node.markup) {
      const handle = stringValue(choice);
      if (!handle) continue;
      addImagePair(guides, 'lv-guide-' + handle, 320);
      guidesFound++;
    }
  });
  walk(trees.get(shelf), node => {
    if (node.type !== 'LiquidTag' || node.name !== 'assign' || node.markup?.name !== 'shelf_packshots') return;
    for (const handle of stringValue(node.markup.value.expression).split(',')) {
      addImagePair(shelf, 'lv-shelf-' + handle, 500);
      shelfFound++;
    }
  });
  assert.ok(guidesFound && shelfFound, 'Find the computed image inputs in Liquid before checking image files');
  checkReferences(references);
});

test('route styles load once, preserve the final facets layer and cover the editor', () => {
  const engine = new Liquid();
  engine.registerFilter('asset_url', name => name);
  engine.registerFilter('stylesheet_tag', name => name + '\n');
  engine.registerFilter('preload_tag', () => '');
  const base = engine.parse(liquid('snippets/stylesheets.liquid'));
  const shared = engine.parse(liquid('snippets/lv-shared-styles.liquid'));
  const route = engine.parse(liquid('snippets/lv-route-styles.liquid'));
  function links(page_type, design_mode = false) {
    const data = {request:{page_type,design_mode},settings:{lv_custom_navigation:true}};
    const result = [engine.renderSync(base,data),engine.renderSync(shared,data),engine.renderSync(route,data),
      engine.renderSync(route,{...data,after_header:true})].join(' ').trim().split(/\s+/);
    assert.deepEqual(result,[...new Set(result)]);
    return result;
  }
  const editor = links('index',true);
  const routes = ['index','collection','search','product','cart','page','404'];
  for (const page of routes) {
    const styles = links(page);
    assert.equal(styles[0], 'lavishta-base.bundle.css');
    for (const style of styles) assert.ok(editor.includes(style),style);
    assert.equal(styles.at(-1) === 'lavishta-native-facets.css',['collection','search'].includes(page));
    assert.equal(styles.includes('lv-collection-overview.css'),page === 'collection');
    assert.equal(styles.includes('lavishta-editorial-search.css'),page === 'search');
    assert.equal(styles.includes('lavishta-product.bundle.css'),page === 'product');
    assert.equal(styles.includes('lavishta-cart-page.css'),page === 'cart');
    assert.equal(styles.includes('lavishta-cart-controls.css'),page === 'cart');
    assert.equal(styles.includes('lavishta-catalog.bundle.css'),['collection','search'].includes(page));
    assert.equal(styles.includes('lavishta-page.bundle.css'),page === 'page');
  }
});

test('cart controls load with the initial drawer and survive cart section refreshes', () => {
  const engine = new Liquid();
  engine.registerFilter('asset_url', name => name);
  const source = liquid('snippets/cart-drawer.liquid');
  const head = engine.parse(source.slice(0,source.indexOf('<script')) + '{% endif %}');
  function links(cart_type, name, render_wrapper = true, design_mode = false) {
    return engine.renderSync(head, {render_wrapper, settings:{cart_type}, template:{name}, request:{design_mode}});
  }
  assert.match(links('drawer','product'), /rel="stylesheet" href="lavishta-cart-controls.css" fetchpriority="low"/);
  for (const html of [links('page','product'), links('drawer','cart'), links('drawer','index',false), links('drawer','index',true,true)]) {
    assert.doesNotMatch(html, /lavishta-cart-controls/);
  }
  const css = read('assets/lavishta-cart-controls.css');
  for (const selector of ['.cart-disclosure-tooltip', '.cart-drawer__inner', '.cart-items-component', '.cart-items__table-row', '.cart-totals']) {
    assert.ok(css.includes(selector), selector);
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
