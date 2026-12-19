import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { Liquid } from 'liquidjs';
import { parse } from 'jsonc-parser';
import { JSDOM } from 'jsdom';
import { brandMatches } from '../assets/lavishta-side-menu-model.js';

const root = new URL('../', import.meta.url);
const read = path => readFile(new URL(path, root), 'utf8');
const clean = source => source.replace(/{%-?\s*(doc|stylesheet|style)\s*-?%}[\s\S]*?{%-?\s*end\1\s*-?%}/g, '');
const fs = new Liquid().options.fs;
const liquid = new Liquid({root: fileURLToPath(new URL('snippets/', root)), extname: '.liquid', jsTruthy: false,
  fs: {...fs, async readFile(path) { return clean(await fs.readFile(path)); }}});
const translations = parse(await read('locales/en.default.json'));
liquid.registerFilter('t', (key, ...args) => {
  let value = key.split('.').reduce((obj, part) => obj?.[part], translations) ?? key;
  for (const [name, replacement] of args.filter(Array.isArray)) value = value.replaceAll('{{ ' + name + ' }}', replacement);
  return value;
});
liquid.registerFilter('url_for_vendor', name => '/collections/vendors?q=' + encodeURIComponent(name));
liquid.registerFilter('asset_url', name => '/assets/' + name);
liquid.registerFilter('inline_asset_content', () => '<svg aria-hidden="true"></svg>');
const department = (handle, title, links = [{title: 'Child', url: '/collections/child', links: []}]) => ({title, url: '/collections/' + handle, type: 'collection_link', links, object: {handle}});
const pages = Object.fromEntries(['ingredients', 'skin-concerns', 'brands', 'campaigns'].map(handle => [handle, {url: '/pages/' + handle, handle}]));
const context = {
  request: {locale: {iso_code: 'en'}, page_type: 'product'}, pages,
  blogs: {'beauty-journal': {url: '/blogs/beauty-journal', handle: 'beauty-journal'}},
  routes: {collections_url: '/collections', all_products_collection_url: '/collections/all'},
  settings: {
    lv_department_menu: {links: [
      department('skincare', 'Skincare'), department('makeup', 'Makeup'), department('hair-and-body', 'Hair & Body'),
      department('fragrance', 'Fragrance'), department('tools', 'Tools'), department('gift-picks', 'Gift Sets', []),
      department('under-1500', 'Under ৳1,500', []), { title: 'Campaigns', type: 'page_link', url: '/pages/campaigns' },
    ]},
    lv_drawer_shortcuts: {links: [{ title: 'Digital Gift Card', url: '/products/lavishta-gift-card' }]},
    lv_brands_page: pages.brands,
  },
  collections: Object.fromEntries(['acne-prone-skincare', 'niacinamide-skincare', 'best-sellers'].map(handle => [handle, {url: '/collections/' + handle, handle, title: handle, all_products_count: 1}])),
  shop: {vendors: ['Purito']},
};

liquid.options.globals = context;

test('desktop departments keep their destinations and More groups direct shopping and editorial links', async t => {
  const html = await liquid.parseAndRender(clean(await read('snippets/lv-navigation-links.liquid')), context);
  const dom = new JSDOM(html); t.after(() => dom.window.close());
  const headings = [...dom.window.document.querySelectorAll('a.lv-mega-title')].map(a => [a.textContent.trim(), a.getAttribute('href')]);
  assert.deepEqual(headings, [['All Skin Care', '/collections/skincare'], ['All Makeup', '/collections/makeup'], ['All Hair & Body', '/collections/hair-and-body'], ['All Fragrance', '/collections/fragrance'], ['All Brands', '/pages/brands']]);
  assert.equal(dom.window.document.querySelectorAll('.lv-mega-department__categories a[href^="/pages/"]').length,0);
  const more = dom.window.document.querySelector('.lv-mega-shop');
  assert.deepEqual([...more.querySelectorAll('h2')].map(heading => [
    heading.textContent, [...heading.parentElement.querySelectorAll('a')].map(a => a.getAttribute('href')),
  ]), [
    ['Shop', ['/collections/best-sellers', '/collections/under-1500']],
    ['Gifts', ['/collections/gift-picks', '/products/lavishta-gift-card']],
    ['Explore', ['/blogs/beauty-journal', '/pages/campaigns']],
  ]);
});

test('mobile department panels retain a linked All heading', async t => {
  const html = await liquid.parseAndRender(clean(await read('snippets/lv-side-menu-links.liquid')), {...context, menu: context.settings.lv_department_menu, mode: 'panels', prefix: 'test', with_features: true});
  const dom = new JSDOM(html); t.after(() => dom.window.close());
  assert.equal(dom.window.document.querySelector('.lv-sm-view-all').textContent.trim().replace(/\s*→$/, ''), 'All Skin Care');
});

for (const quickView of [false, true]) test('native picker geometry stays stable: ' + (quickView ? 'Quick View' : 'product page'), async t => {
  const markup = await liquid.parseAndRender(clean(await read('snippets/lv-quick-option-picker.liquid')), {...context, select_id: 'color', option_label: 'Color', selected_label: '100g', options_markup: '<select id="color" ' + (quickView ? 'data-lv-quick-variant' : 'class="variant-option__select"') + '><option>100g</option></select>'});
  const early = await read('assets/lavishta-editorial-cards.css') + (await read('snippets/lv-quick-option-picker.liquid')).match(/{% stylesheet %}([\s\S]*?){% endstylesheet %}/)[1];
  const dom = new JSDOM('<body class="lv-purevea"><style>' + early + '</style>' + (quickView ? '<div class="lv-quick-view-dialog"><form class="lv-quick-form">' + markup + '</form></div>' : markup)); t.after(() => dom.window.close());
  const {window} = dom;
  const select = window.document.querySelector('select');
  const button = window.document.querySelector('button');
  const geometry = element => {
    const css = window.getComputedStyle(element);
    return [css.borderRadius, css.minBlockSize, css.paddingBlock, css.paddingInline.split(' ')[0], css.boxSizing];
  };
  assert.equal(window.getComputedStyle(select).borderRadius, '999px');
  assert.deepEqual(geometry(select), geometry(button));
  assert.equal(window.getComputedStyle(window.document.querySelector('.lv-quick-picker__enhancement')).display, 'none');
  window.customElements.define('lv-quick-options', class extends window.HTMLElement {});
  window.document.querySelector('style').textContent += '\n';
  assert.equal(window.getComputedStyle(select).display, 'none');
  assert.notEqual(window.getComputedStyle(button.parentElement).display, 'none');
});

test('mobile flat Fragrance retains its linked All heading', async t => {
  const source = clean(await read('snippets/lv-side-menu.liquid')).replace(/{%\s*form\b[^%]*%}/g, '<form>').replace(/{%\s*endform\s*%}/g, '</form>');
  const fixture = {...context, settings: {...context.settings, lv_drawer_menu: {links: [department('fragrance', 'Fragrance', [])]}}, localization: {available_languages: []}};
  const dom = new JSDOM(await liquid.parseAndRender(source, fixture)); t.after(() => dom.window.close());
  const link = dom.window.document.querySelector('#lv-sm-fragrance .lv-sm-view-all');
  assert.equal(link?.getAttribute('href'), '/collections/fragrance');
  assert.equal(link.textContent.trim().replace(/\s*→$/, ''), 'All Fragrance');
});

test('translated menu titles escape an ampersand only once', async t => {
  const html = await liquid.parseAndRender(clean(await read('snippets/lv-menu-all-title.liquid')), {link: department('hair-and-body', 'Hair &amp; Body')});
  const dom = new JSDOM(html); t.after(() => dom.window.close());
  assert.equal(dom.window.document.body.textContent, 'All Hair & Body');
});
test('product drawer mounts its submenus once on first open and preserves the nested brand template', async t => {
  const source = clean(await read('snippets/lv-side-menu.liquid')).replace(/{%\s*form\b[^%]*%}/g, '<form>').replace(/{%\s*endform\s*%}/g, '</form>');
  const fixture = {...context, shop: {vendors: ['Lavishta']}, localization: {available_languages: []}};
  const dom = new JSDOM(await liquid.parseAndRender(source, fixture), {runScripts: 'outside-only'});
  t.after(() => dom.window.close());
  const {window} = dom;
  const dialog = window.document.querySelector('#lv-menu-dialog');
  dialog.showModal = () => { dialog.open = true; };
  window.lockScroll = () => {};
  window.unlockScroll = () => {};
  const dialogHelper = (await read('assets/lavishta-dialog.js')).replace(/^import .*;$/gm, '').replace(/export function /g, 'function ');
  window.eval(dialogHelper);
  window.matchMedia = () => ({matches: true});
  const script = (await read('assets/lavishta-side-menu.js')).replace(/^import .*;$/gm, '').replace('export class', 'class');
  const menu = window.eval(script + '\nnew SideMenu(document.querySelector("dialog"))');
  assert.equal(dialog.querySelector('#lv-sm-shop'), null);
  assert.ok(dialog.querySelector('template[data-lv-sm-panels]').content.querySelector('#lv-sm-shop'));
  menu.open(null);
  const shop = dialog.querySelector('#lv-sm-shop');
  assert.ok(shop.hidden);
  assert.ok(menu.panels.includes(shop));
  assert.equal(dialog.querySelector('[data-lv-sm-brand-search]'), null);
  assert.ok(dialog.querySelector('[data-lv-sm-vendor-template]'));
  assert.equal(menu.show('lv-sm-shop', 'none'), true);
  assert.equal(shop.hidden, false);
  dialog.open = false;
  menu.open(null);
  assert.equal(dialog.querySelector('#lv-sm-shop'), shop);
  assert.ok(shop.hidden);
  assert.equal(dialog.querySelector('template[data-lv-sm-panels]'), null);
});

test('home drawer keeps every server-rendered destination while deferring artwork and brand filters', async t => {
  const source = clean(await read('snippets/lv-side-menu.liquid')).replace(/{%\s*form\b[^%]*%}/g, '<form>').replace(/{%\s*endform\s*%}/g, '</form>');
  const fixture = {...context, request: {...context.request, page_type: 'index'}, routes: {...context.routes, search_url: '/search'}, shop: {vendors: ['Lavishta']}, localization: {available_languages: []}};
  const eager = new JSDOM(await liquid.parseAndRender(source, {...fixture, request: {...fixture.request, design_mode: true}}));
  const live = new JSDOM(await liquid.parseAndRender(source, fixture), {runScripts: 'outside-only'});
  t.after(() => { eager.window.close(); live.window.close(); });

  const {window} = live;
  const {document} = window;
  const links = root => Array.from(root.querySelectorAll('dialog a[href]'), a => a.getAttribute('href'));
  assert.deepEqual(links(document), links(eager.window.document));
  const dialog = document.querySelector('#lv-menu-dialog');
  assert.ok(eager.window.document.querySelectorAll('dialog *').length - dialog.querySelectorAll('*').length >= 25);
  const brandTrigger = dialog.querySelector('[data-lv-sm-push="lv-sm-brands"]');
  assert.equal(brandTrigger.querySelector('svg'), null);
  assert.ok(brandTrigger.querySelector('template[data-lv-sm-decoration]'));
  assert.equal(dialog.querySelector('[data-lv-sm-brand-search]'), null);

  const trigger = document.createElement('button');
  trigger.dataset.lvDialog = dialog.id;
  document.body.prepend(trigger);
  dialog.showModal = () => { dialog.open = true; };
  dialog.close = () => { dialog.open = false; };
  window.lockScroll = () => {};
  window.unlockScroll = () => {};
  window.matchMedia = () => ({matches: true});
  window.brandMatches = brandMatches;
  window.eval((await read('assets/lavishta-dialog.js')).replace(/^import .*;$/gm, '').replace(/export function /g, 'function '));
  window.eval((await read('assets/lavishta-side-menu.js')).replace(/^import .*;$/gm, '').replace('export class', 'class'));

  trigger.focus();
  trigger.click();
  assert.equal(dialog.open, true);
  assert.equal(document.activeElement, dialog.querySelector('[data-lv-sm-close]'));
  assert.ok(brandTrigger.querySelector('svg'));
  brandTrigger.click();
  const brands = dialog.querySelector('#lv-sm-brands');
  const input = brands.querySelector('[data-lv-sm-brand-search]');
  const vendor = brands.querySelector('[data-lv-sm-brand]');
  assert.equal(document.activeElement, brands.querySelector('h2'));
  assert.equal(vendor.dataset.lvSmBrand, 'Lavishta');
  input.value = 'missing brand';
  input.dispatchEvent(new window.Event('input', {bubbles: true}));
  assert.ok(vendor.hidden);

  document.activeElement.dispatchEvent(new window.KeyboardEvent('keydown', {key: 'Escape', bubbles: true}));
  assert.equal(document.activeElement, brandTrigger);
  dialog.querySelector('[data-lv-sm-close]').click();
  assert.equal(document.activeElement, trigger);
  trigger.click();
  assert.equal(input.value, '');
  assert.equal(vendor.hidden, false);
});
