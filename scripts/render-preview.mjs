/**
 * LOCAL VISUAL QA ONLY. This is deliberately not a Shopify storefront emulator.
 * Outputs are ignored under preview/. No fixture data enters theme directories.
 * Actual Lavishta and native Liquid sections are rendered where practical;
 * Shopify drops, forms, images, font service, and commerce endpoints are adapted.
 * The main PDP media/purchase area is a labelled visual shell. Use a connected
 * Shopify development theme to verify real product, cart, and checkout behavior.
 */
import fs from 'node:fs/promises';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { Liquid, Tag, Hash } from 'liquidjs';
import { parse } from 'jsonc-parser';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const output = path.join(root, 'preview');
const liquidRoot = path.join(output, 'liquid');
await fs.mkdir(liquidRoot, { recursive: true });
await fs.mkdir(path.join(output, 'fixtures'), { recursive: true });
const escape = (value = '') => String(value ?? '').replace(/[&<>"']/g, (char) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[char]));
const json = async (name) => {
  const text = await fs.readFile(path.join(root, name), 'utf8');
  return parse(text);
};
const schemas = new Map();
const stylesheetParts = [];
for (const dir of ['snippets', 'sections', 'blocks']) {
  await fs.mkdir(path.join(liquidRoot, dir), { recursive: true });
  for (const name of await fs.readdir(path.join(root, dir))) {
    if (!name.endsWith('.liquid')) continue;
    let text = await fs.readFile(path.join(root, dir, name), 'utf8');
    const schema = text.match(/{%-?\s*schema\s*-?%}([\s\S]*?){%-?\s*endschema\s*-?%}/);
    if (schema) schemas.set(`${dir}/${name}`, JSON.parse(schema[1]));
    text = text.replace(/{%-?\s*(doc|schema|javascript)\s*-?%}[\s\S]*?{%-?\s*end\1\s*-?%}/g, '');
    text = text.replace(/{%-?\s*stylesheet\s*-?%}([\s\S]*?){%-?\s*endstylesheet\s*-?%}/g, (_, css) => {
      stylesheetParts.push(`/* ${dir}/${name} */\n${css}`);
      return '';
    });
    text = text.replace(/{%-?\s*style\s*-?%}/g, '<style>').replace(/{%-?\s*endstyle\s*-?%}/g, '</style>');
    // Shopify's inline comment syntax is not part of LiquidJS.
    text = text.replace(/{%-?\s*#[\s\S]*?-?%}/g, '');
    await fs.writeFile(path.join(liquidRoot, dir, name), text);
  }
}

// Keep the historical aggregate payload in the benchmark only.
await fs.copyFile(path.join(root,'tests/fixtures/lv-product-fragment.liquid'), path.join(liquidRoot,'sections/lv-product-fragment.liquid'));
const engine = new Liquid({
  root: ['snippets', 'sections', 'blocks'].map((dir) => path.join(liquidRoot, dir)),
  extname: '.liquid', strictFilters: false, strictVariables: false,
  ownPropertyOnly: true, jsTruthy: false,
});
const keywords = (args) => Object.fromEntries(args.filter((item) => Array.isArray(item) && item.length === 2));
const locale = await json('locales/en.default.json');
engine.registerFilter('t', (key, ...args) => {
  const value = String(key).split('.').reduce((current, part) => current?.[part], locale);
  const options = keywords(args);
  let text = typeof value === 'string' ? value : (value?.other ?? String(key).split('.').at(-1).replaceAll('_', ' '));
  for (const [name, replacement] of Object.entries(options)) text = text.replaceAll(`{{ ${name} }}`, String(replacement));
  return text;
});
engine.registerFilter('handleize', value => String(value ?? '').trim().toLowerCase().replace(/['’]/g,'').replace(/[^\p{L}\p{N}]+/gu,'-').replace(/^-|-$/g,''));
engine.registerFilter('asset_url', (name) => `/assets/${name}`);
engine.registerFilter('asset_img_url', (name) => `/assets/${name}`);
engine.registerFilter('image_url', (image) => typeof image === 'string' ? image : image?.src ?? '');
engine.registerFilter('image_tag', (url, ...args) => {
  const options = keywords(args);
  delete options.widths;
  // Shopify image_tag supplies the media alt when not overridden; fixture assets have explicit labels.
  if (!Object.hasOwn(options,'alt')) options.alt = 'QA fixture image';
  return `<img src="${escape(url)}" width="640" height="640" ${Object.entries(options).map(([key, value]) => `${key}="${escape(value)}"`).join(' ')}>`;
});
engine.registerFilter('inline_asset_content', (name) => {
  if (!/^[a-z0-9_-]+\.svg$/i.test(name)) return '';
  try { return readFileSync(path.join(root, 'assets', name), 'utf8'); } catch { return ''; }
});
engine.registerFilter('money', (value) => `৳${(Number(value || 0) / 100).toLocaleString('en-US', { maximumFractionDigits: 2 })}`);
engine.registerFilter('money_without_trailing_zeros', (value) => `৳${(Number(value || 0) / 100).toLocaleString('en-US', { maximumFractionDigits: 2 })}`);
engine.registerFilter('money_with_currency', (value) => `৳${(Number(value || 0) / 100).toLocaleString('en-US')} BDT`);
engine.registerFilter('url_for_vendor', (value) => `/collections/vendors?q=${encodeURIComponent(value)}`);
engine.registerFilter('link_to_vendor', (value) => `<a href="/collections/vendors?q=${encodeURIComponent(value)}">${escape(value)}</a>`);
engine.registerFilter('metafield_tag', (value) => value?.value ?? '');
engine.registerFilter('metafield_text', (value) => value?.value ?? '');
engine.registerFilter('placeholder_svg_tag', (_, className = '') => `<svg class="${escape(className)}" viewBox="0 0 640 640" role="img" aria-label="QA image placeholder"><rect width="640" height="640" fill="#f7f2f4"/><rect x="235" y="150" width="170" height="350" rx="16" fill="#ead5df"/><rect x="265" y="100" width="110" height="65" rx="8" fill="#392d35"/><text x="320" y="350" text-anchor="middle" font-size="30" fill="#54404c">QA fixture</text></svg>`);
engine.registerFilter('stylesheet_tag', (url) => `<link rel="stylesheet" href="${escape(url)}">`);
engine.registerFilter('preload_tag', (url, ...args) => `<link rel="preload" href="${escape(url)}" as="${escape(keywords(args).as)}">`);
engine.registerFilter('font_modify', (font, property, value) => ({ ...font, [property]: value === 'bold' ? 700 : value }));
engine.registerFilter('font_face', () => '');
engine.registerFilter('font_url', () => '');
engine.registerFilter('color_brightness', () => 255);
engine.registerFilter('color_contrast', () => 10);
engine.registerFilter('payment_type_svg_tag', () => '');
engine.registerFilter('default_errors', () => 'QA form error');
engine.registerFilter('json', (value) => JSON.stringify(value));
engine.registerFilter('link_to_tag', (label) => `<a href="/preview/blog.html?tag=${encodeURIComponent(label)}">${escape(label)}</a>`);
engine.registerFilter('time_tag', (date) => date ? `<time datetime="${escape(date)}">${escape(date)}</time>` : '');
engine.registerFilter('shopify_asset_url', () => '/preview/fixtures/product-0.svg');

class PaginateTag extends Tag {
  constructor(token, remaining, liquid, parser) {
    super(token, remaining, liquid);
    this.templates = [];
    while (remaining.length) {
      const next = remaining.shift();
      if (next.name === 'endpaginate') return;
      this.templates.push(parser.parseToken(next, remaining));
    }
    throw new Error('Unclosed paginate tag');
  }
  *render(context) {
    // Layout fixtures fit on one page. Shopify owns pagination in production.
    context.push({ paginate: { current_page: 1, pages: 1 } });
    const body = yield this.liquid.renderer.renderTemplates(this.templates, context);
    context.pop();
    return body;
  }
}
engine.registerTag('paginate', PaginateTag);

class FormTag extends Tag {
  constructor(token, remaining, liquid, parser) {
    super(token, remaining, liquid);
    this.templates = [];
    this.formType = token.args.match(/^['"]([^'"]+)['"]/)?.[1] || 'product';
    const start = token.args.search(/,\s*[\w-]+\s*:/);
    this.hash = new Hash(start < 0 ? '' : token.args.slice(start + 1));
    while (remaining.length) {
      const next = remaining.shift();
      if (next.name === 'endform') return;
      this.templates.push(parser.parseToken(next, remaining));
    }
    throw new Error('Unclosed form tag');
  }
  *render(context) {
    const attributes = yield this.hash.render(context);
    const state = this.formType === 'contact' ? context.getSync(['qaContactForm']) : null;
    context.push({ form: { id: attributes.id, errors: null, email: '', 'posted_successfully?': false, ...state } });
    const body = yield this.liquid.renderer.renderTemplates(this.templates, context);
    context.pop();
    const action = this.formType === 'product' ? '/cart/add' : '/qa-form-not-connected';
    return `<form method="post" action="${action}" data-qa-form="true" ${Object.entries(attributes).map(([key, value]) => `${key}="${escape(value)}"`).join(' ')}>${body}</form>`;
  }
}
engine.registerTag('form', FormTag);
class ContentForTag extends Tag {
  constructor(token, remaining, liquid) {
    super(token, remaining, liquid);
    this.hash = new Hash(token.args.replace(/^['"][^'"]+['"]\s*,?/, ''));
  }
  *render(context) {
    const { id, type, ...args } = yield this.hash.render(context);
    const section = context.getSync(['section']);
    if (!context.getSync(['qaNativeBlocks'])) {
      if (!type) return '';
      const block = section?.blocks?.find?.((item) => item.id === id) ?? { id, settings: {} };
      return yield this.liquid.renderFile(type, { ...context.getAll(), ...args, block });
    }
    const parent = context.getSync(['qaParentBlock']) ?? section;
    if (!type) {
      let markup = '';
      for (const block of parent?.blocks ?? []) {
        if (block.static || block.disabled) continue;
        markup += yield this.liquid.renderFile(
          path.join(liquidRoot, 'blocks', block.type), { ...context.getAll(), block, qaParentBlock: block },
          { globals: { ...context.globals, block } },
        );
      }
      return markup;
    }
    const block = parent?.blocks?.find?.((item) => item.id === id)
      ?? { id, settings: schemaDefaults(schemas.get(`blocks/${type}.liquid`)) };
    const current = { ...context.getAll(), ...args, block, qaParentBlock: block };
    for (const key of ['product', 'collection', 'article']) {
      if (!Object.hasOwn(args, 'closest.' + key)) continue;
      current.closest = { ...current.closest, [key]: args['closest.' + key] };
    }
    return yield this.liquid.renderFile(path.join(liquidRoot, 'blocks', type), current, { globals: { ...context.globals, block } });
  }
}
engine.registerTag('content_for', ContentForTag);
engine.registerTag('render_block', { render: () => '' });

const schemaDefaults = (schema) => Object.fromEntries((schema?.settings ?? []).filter((entry) => 'id' in entry && 'default' in entry).map((entry) => [entry.id, entry.default]));
const globalSchemas = await json('config/settings_schema.json');
const settings = Object.assign({}, ...globalSchemas.map(schemaDefaults), (await json('config/settings_data.json')).current);
for (const key of ['type_body_font', 'type_subheading_font', 'type_heading_font', 'type_accent_font']) settings[key] = { family: 'Arial', fallback_families: 'sans-serif', style: 'normal', weight: key === 'type_body_font' ? 400 : 600 };
settings.lv_menu = { links: [] };
settings.lv_promo_enabled = false;
settings.lv_campaign_shortcut = false;
settings.lv_menu_feature_image = null;
settings.lv_search_shortcuts = {links:[]};
settings.lv_rewards_url = settings.lv_account_reorder_url = settings.lv_account_wishlist_url = null;
settings.lv_quick_view = settings.lv_wishlist = settings.lv_compare = settings.lv_recently_viewed = true;
settings.lv_footer_collapse = settings.lv_rail_navigation = true;
settings.lv_brands_page = { url: '/preview/brands.html' };
settings.lv_store_page = { url: '/preview/store.html' };
settings.logo = null;

const products = [];
const fixtureTypes = ['Daily Cleanser', 'Hydration Serum', 'Everyday Moisturizer', 'Tinted Lip Colour', 'Gentle Toner', 'Face Mist', 'Night Cream', 'Body Lotion'];
for (let index = 0; index < fixtureTypes.length; index += 1) {
  const colour = ['#e4b6c7', '#c6d6bd', '#d5bce1', '#d6899f', '#e6d3b9', '#b9d4dd', '#d0c5e5', '#c8d4bf'][index];
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 640 640"><rect width="640" height="640" fill="#fcfafb"/><ellipse cx="320" cy="530" rx="130" ry="15" fill="#e7e0e4"/><rect x="225" y="170" width="190" height="345" rx="20" fill="${colour}"/><rect x="250" y="105" width="140" height="85" rx="8" fill="#393136"/><rect x="240" y="270" width="160" height="155" rx="2" fill="#ffffffdd"/><text x="320" y="310" font-family="Arial,sans-serif" font-size="22" text-anchor="middle" fill="#443540">QA SAMPLE</text><text x="320" y="349" font-family="Arial,sans-serif" font-size="16" text-anchor="middle" fill="#443540">${fixtureTypes[index]}</text><text x="320" y="388" font-family="Arial,sans-serif" font-size="14" text-anchor="middle" fill="#443540">VISUAL TEST ONLY</text></svg>`;
  await fs.writeFile(path.join(output, 'fixtures', `product-${index}.svg`), svg);
  const image = { src: `/preview/fixtures/product-${index}.svg`, alt: `QA sample ${fixtureTypes[index]} — visual test only`, width: 640, height: 640, aspect_ratio: 1 };
  const price = (index + 8) * 15000;
  const compareAtPrice = index === 1 || index === fixtureTypes.length - 1 ? price + 30000 : null;
  const variant = { id: 900100 + index, title: 'Default Title', available: index !== 6, price, compare_at_price: compareAtPrice, url: '/preview/product-fixture.html?variant=' + (900100 + index), quantity_rule: { min: 1, increment: 1 } };
  products.push({ id: 9000 + index, handle: `qa-beauty-${index}`, title: `QA ${fixtureTypes[index]}`, vendor: ['QA Atelier', 'QA Botanics', 'QA Colour'][index % 3], url: '/preview/product-fixture.html', price, price_min: price, price_varies: false, compare_at_price_varies:false, variants_count:1, selling_plan_groups:[], 'gift_card?':false, options:['Title'], type:'QA beauty', compare_at_price: compareAtPrice, available: variant.available, has_only_default_variant: true, requires_selling_plan: false, featured_image: image, images: [image], variants: [variant], selected_or_first_available_variant: variant, description: '<p>This is a clearly labelled test product for checking the Lavishta layout. It is not a live catalog item.</p>', metafields: { lavishta: { skin_types: { value: ['QA combination'] }, concerns: { value: ['QA dryness'] }, key_ingredients: { value: ['QA ingredient A', 'QA ingredient B'] }, volume: { value: '50 ml — QA' }, texture: { value: 'QA lightweight cream' }, benefits: { value: ['Fixture content for visual testing only.'] }, how_to_use: { value: '<p>QA instructions: no actual usage advice.</p>' }, ingredients: { value: 'QA ingredient list. Not a product formulation.' } } } });
}
// Multi-variant fixture for the mobile option sheet.
products[1].has_only_default_variant=false;
products[1].variants_count=2;
products[1].options=['Size'];
products[1].variants[0].title='50 ml';
products[1].variants.push({...products[1].variants[0],id:901101,title:'100 ml',price:products[1].price+10000,compare_at_price:null});
products[1].price_varies=true;
products[1].compare_at_price_varies=true;
products[0].metafields.lavishta.related_products = { value: products.slice(1, 4) };
const collections = { all: { id: 1, title: 'QA beauty collection', url: '/preview/index.html', products, products_count: products.length } };
collections['k-beauty'] = { ...collections.all, handle: 'k-beauty', title: 'K-Beauty', url: '/collections/k-beauty' };
const campaignArt = { sunscreen: products[2].featured_image, 'gift-picks': products[3].featured_image };
for (const handle of [
  'acne-prone-skincare', 'dark-spot-skincare', 'dry-skin-skincare', 'sensitive-skin-skincare',
  'oil-control-skincare', 'skin-barrier-skincare', 'dull-skin-skincare', 'pigmentation-skincare',
  'niacinamide-skincare', 'centella-skincare', 'ceramide-skincare', 'hyaluronic-acid-skincare',
  'vitamin-c-skincare', 'retinol-skincare', 'foundation', 'concealer', 'blush', ...Object.keys(campaignArt),
]) {
  collections[handle] = {
    ...(campaignArt[handle] ? collections.all : {}),
    handle,
    url: '/collections/' + handle,
    metafields: { custom: { lavishta_collection_artwork: { value: { image: { value: campaignArt[handle] ?? products[0].featured_image } } } } },
  };
}
settings.lv_sale_collection = collections.all;
settings.lv_cart_upsell_collection = collections.all;
settings.lv_offers_page = {url:'/preview/offers.html'};
const routes = { root_url: '/preview/', collections_url: '/collections', all_products_collection_url: '/preview/index.html', search_url: '/search', account_url: '/account', cart_url: '/cart', cart_add_url: '/cart/add', product_recommendations_url: '/recommendations/products' };
const shop = { name: 'Lavishta', vendors: ['QA Atelier', 'QA Botanics', 'QA Colour', 'Éclat QA', '3CE QA', 'QA Skincare', 'QA Haircare', 'QA Fragrance'], customer_accounts_enabled: false, enabled_payment_types: [], policies: [] };
const cart = { item_count: 0, total_price: 0, items_subtotal_price: 0, items: [], currency: { iso_code: 'BDT' }, 'empty?': true };
const base = { settings, collections, routes, shop, cart, request: { page_type: 'index', design_mode: false, visual_preview_mode: false, locale: { iso_code: 'en', direction: 'ltr' } }, localization: { country: { iso_code: 'BD', currency: { iso_code: 'BDT' } }, language: { iso_code: 'en' }, available_countries: [], available_languages: [] }, template: { name: 'index' }, page: {}, product: null, closest: {} };

// Shopify global drops remain accessible inside isolated Liquid render snippets.
// Set them per fixture so an empty catalog never inherits populated fixture data.
function renderFixture(name, context) {
  engine.options.globals = {settings:context.settings, shop:context.shop, routes:context.routes, collections:context.collections, images:context.images, request:context.request, localization:context.localization, cart:context.cart, template:context.template, product:context.product, page:context.page, search:context.search, pages:context.pages ?? {'lavishta-rewards':{url:'/pages/lavishta-rewards'},campaigns:{url:'/preview/lookbook.html'}, 'skin-concerns':{handle:'skin-concerns',url:'/preview/skin-concerns.html'}}, section:context.section, blogs:context.blogs, blog:context.blog, article:context.article};
  return engine.renderFile(name,context);
}

function normalizeResources(definitions, input, context) {
  const values = {...input};
  const catalog = context.collections.all.products;
  for (const def of definitions || []) {
    if (!def.id || !values[def.id]) continue;
    const value = values[def.id];
    switch (def.type) {
      case 'collection': values[def.id]=context.collections[value] ?? context.collections.all; break;
      case 'collection_list': if (context.qaNativeBlocks) values[def.id]=catalogCollections; break;
      case 'product': values[def.id]=value === 'lavishta-gift-card' ? { handle: value, price_min: 50000, 'gift_card?': true } : context.fixtureProducts ? context.fixtureProducts[value] ?? null : catalog[0] || null; break;
      case 'product_list': values[def.id]=context.fixtureProducts
        ? value.map(handle => context.fixtureProducts[handle]).filter(Boolean)
        : catalog.slice(0,Math.min(Array.isArray(value)?value.length:1,3)); break;
      case 'image_picker': values[def.id]=value?.src ? value : catalog[0]?.featured_image || null; break;
      case 'link_list': values[def.id]={links:[]}; break;
      case 'page': values[def.id]=context.pages?.[value] ?? {title:'QA page',url:'/preview/index.html'}; break;
      case 'url': values[def.id]=context.fixtureLinks?.[value] ?? (context.fixtureLinks && /^https:\/\//.test(value) ? value : '/preview/index.html'); break;
      case 'blog': values[def.id]=null; break;
      case 'video': values[def.id]=null; break;
    }
  }
  return values;
}
async function normalizeSection(id, data, context = base) {
  const schema = schemas.get(`sections/${data.type}.liquid`) ?? {};
  const section = { ...data, id, settings: normalizeResources(schema.settings,{ ...schemaDefaults(schema), ...data.settings },context) };
  async function normalizeBlocks(parent, parentSchema) {
    const blocks = [];
    for (const [bid, item] of Object.entries(parent.blocks ?? {})) {
      const blockSchema = schemas.get(`blocks/${item.type}.liquid`) ?? parentSchema?.blocks?.find((entry) => entry.type === item.type);
      const blockSettings = normalizeResources(blockSchema?.settings,{ ...schemaDefaults(blockSchema), ...item.settings },context);
      const block = { ...item, id: bid, settings: blockSettings, shopify_attributes: `data-qa-block="${escape(bid)}"` };
      if (context.qaNativeBlocks) {
        if (typeof blockSettings.text === 'string' && blockSettings.text.includes('{{')) {
          blockSettings.text = await engine.parseAndRender(blockSettings.text, context);
        }
        block.blocks = await normalizeBlocks(item, blockSchema);
      }
      blocks.push(block);
    }
    if (parent.block_order) blocks.sort((a, b) => parent.block_order.indexOf(a.id) - parent.block_order.indexOf(b.id));
    return blocks;
  }
  section.blocks = await normalizeBlocks(data, schema);
  if (data.type === 'lv-lookbook') {
    section.blocks.forEach((block,index) => {
      block.settings.featured_product = products[3 + index % 5];
    });
  }
  return section;
}

async function renderSection(id, data, context) {
  const section = await normalizeSection(id, data, context);
  const html = await renderFixture(data.type, { ...context, section });
  return `<section class="shopify-section ${escape(schemas.get(`sections/${data.type}.liquid`)?.class ?? '')}" id="shopify-section-${escape(id)}">${html}</section>`;
}
async function renderTemplate(name, context, nativeSections = []) {
  const template = await json(name);
  let html = '';
  for (const id of template.order) {
    const section = template.sections[id];
    if (!section?.disabled && (section?.type.startsWith('lv-') || nativeSections.includes(section?.type))) {
      html += await renderSection(id, section, context);
    }
  }
  return html;
}

const headerGroup = await json('sections/header-group.json');
const footerGroup = await json('sections/footer-group.json');
async function makeHeader(context) {
  let html='';
  for (const id of headerGroup.order) {
    const data=headerGroup.sections[id];
    if (!data || data.disabled) continue;
    if (data.type==='header') {
      const section=await normalizeSection(id,data,context);
      html+=`<div class="shopify-section header-section">${await renderFixture('header',{...context,section})}</div>`;
    } else if (data.type.startsWith('lv-')) html+=await renderSection(id,data,context);
  }
  return `<div id="header-group">${html}</div>`;
}
async function makeFooter(context) {
  let html = '';
  for (const id of footerGroup.order) if (!footerGroup.sections[id]?.disabled) html += await renderSection(id, footerGroup.sections[id], context);
  return `<footer>${html}</footer>`;
}
const variables = await renderFixture('theme-styles-variables', base);
await fs.writeFile(path.join(output, 'native-styles.css'), stylesheetParts.join('\n'));
await fs.writeFile(path.join(output, 'utilities-stub.js'), `// QA adapter only: native Shopify utilities need a connected theme runtime.\nexport function lockScroll(){document.documentElement.style.overflow='hidden'}\nexport function unlockScroll(){document.documentElement.style.overflow=''}\nexport function requestIdleCallback(callback){return window.setTimeout(callback,0)}\nexport function prefersReducedMotion(){return matchMedia('(prefers-reduced-motion: reduce)').matches}\nexport function oncePerEditorSession(element,key,callback){callback()}\n`);

const qaCSS = `<style>
  :root{--color-background:#fff;--color-background-rgb:255 255 255;--color-foreground:#201b1e;--color-foreground-rgb:32 27 30;--color-border:#e9e3e6;--font-body--family:Arial,sans-serif;--font-heading--family:Arial,sans-serif;--font-paragraph--family:Arial,sans-serif;--font-paragraph--size:16px;--font-paragraph--line-height:1.6;--font-paragraph--weight:400;--page-margin:40px;--page-width:1320px;--gap-xl:24px;--gap-md:16px;--header-height:140px;--color-primary-button-background:#d90063;--color-primary-button-text:#fff}
  body{font-family:Arial,sans-serif;font-size:16px;margin:0}.qa-banner{background:#241d22;color:#fff;padding:9px 16px;font:12px/1.5 Arial,sans-serif;text-align:center}.qa-banner a{color:#fff;text-decoration:underline;margin-left:12px}.qa-product-shell{display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1fr);gap:40px;padding-block:40px}.qa-product-shell>*{min-width:0;max-width:100%}.qa-product-shell>img{width:100%;height:520px;object-fit:contain;background:#fcfafb}.qa-product-shell h1{font-size:32px;line-height:1.25}.qa-product-price{font-size:24px}.qa-product-actions{margin-block:24px}.qa-product-shell .lv-button{width:100%}.qa-note{font-size:13px;color:#686068}.qa-cart{min-height:50vh;padding-block:60px}.qa-cart h1{font-size:40px}header-component{display:block}.qa-banner+ .page-wrapper{height:auto}
  @media(max-width:749px){:root{--page-margin:16px}.qa-product-shell{grid-template-columns:minmax(0,1fr);gap:20px;padding-block:24px}.qa-product-shell>img{height:340px}.qa-product-shell h1{font-size:26px}.qa-banner{font-size:11px}}
  body:has(#header-component[transparent]){--header-group-height:0px}
</style>`;

async function savePage(filename, body, context, label) {
  const template = [context.template.name, context.template.suffix].filter(Boolean).join('.');
  let html = `${await makeHeader(context)}<main id="MainContent" class="content-for-layout" tabindex="-1" data-template="${template}">${body}</main>${await makeFooter(context)}`;
  // Keep actual Liquid markup and CSS, but do not execute native Shopify runtime
  // modules against synthetic drops. Lavishta modules below remain unmodified.
  html = html.replace(/<script[\s\S]*?<\/script>/g, '');
  let shell = await renderFixture('lv-scroll-top', context) + await renderFixture('lv-navigation-shell', context) + await renderFixture('lv-commerce-shell', context);
  if (filename === 'mobile-bar.html') {
    shell += '<div id="chat-drawer"><shopify-chat mode="standalone"></shopify-chat></div><div id="casa-widget"></div>';
    shell += await renderFixture('lv-rewards-widget', context);
  }
  const imports = {
    '@shopify/events': '/preview/standard-events-stub.js',
    '@theme/utilities': '/preview/utilities-stub.js',
    '@theme/scroll-container': '/assets/scroll-container.js',
  };
  if (context.template.name === 'product' && html.includes('<lv-ingredient-carousel>')) {
    shell += '<script type="module" src="/assets/lavishta-ingredient-carousel.js"></script>';
  }
  if (html.includes('<lv-catalog-carousel')) shell += '<script type="module" src="/assets/lavishta-catalog-carousel.js"></script>';
  if (html.includes('<lv-more-less')) shell += '<script type="module" src="/assets/lv-more-less.js"></script>';
  if (context.nativeComparison) {
    imports['@theme/component'] = '/assets/component.js';
    shell += '<script type="module" src="/assets/comparison-slider.js"></script>';
  }
  if (context.nativeSearch) {
    for (const name of ['component', 'dialog', 'morph', 'recently-viewed-products', 'scroll-container', 'section-renderer', 'utilities']) {
      imports['@theme/' + name] = '/assets/' + name + '.js';
    }
    shell += '<script>window.Theme={routes:{search_url:"/search",predictive_search_url:"/search/suggest"}}</script>';
    shell += await renderFixture('search-modal', context);
  }
  if (context.nativeHeader) {
    shell += '<script type="module" src="/assets/header.js"></script>';
    shell += '<style>@media (min-width: 990px) { .qa-banner + .page-wrapper { height: calc(100dvh - 36px); } }</style>';
  }
  if (context.nativeFacets) {
    for (const name of ['component', 'focus', 'morph', 'section-renderer', 'utilities', 'money-formatting', 'paginated-list', 'paginated-list-aspect-ratio']) {
      imports['@theme/' + name] = '/assets/' + name + '.js';
    }
    for (const name of ['theme-drawer', 'accordion-custom', 'results-list', 'facets']) {
      shell += `<script type="module" src="/assets/${name}.js"></script>`;
    }
    if (context.request.page_type === 'search') {
      shell += '<script type="module" src="/assets/lv-search-refinements.js"></script>';
    }
  }
  if (html.includes('<lv-campaign-pagination')) shell += '<script type="module" src="/assets/lv-campaign-pagination.js"></script>';
  const baseStyles = await renderFixture('stylesheets', context);
  const styles = (await renderFixture('lv-shared-styles', context))
    + (await renderFixture('lv-route-styles', context))
    + (await renderFixture('lv-route-styles', {...context, after_header: true}));
  const document = `<!doctype html><html lang="en"><head><script>document.documentElement.classList.add('lv-js')</script><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover"><title>Lavishta QA — ${escape(label)}</title>${baseStyles}${variables}<link rel="stylesheet" href="/preview/native-styles.css">${styles}${qaCSS}<script type="importmap">${JSON.stringify({imports})}</script></head><body class="lv-theme lv-retail lv-v6 lv-purevea${context.settings.lv_mobile_navigation ? ' lv-has-mobile-bar' : ''} page-width-normal" data-lv-page="${context.template.name}" data-lv-rail-navigation="true" data-lv-motion="${context.motionEnabled?'true':'false'}" data-lv-spacing="balanced"><div class="qa-banner">LOCAL QA FIXTURE · ${escape(label)} · sample products and prices, no live checkout<a href="/preview/index.html">Home</a><a href="/preview/empty.html">Empty</a><a href="/preview/product-fixture.html">Product</a><a href="/preview/brands.html">Brands</a></div><div class="page-wrapper">${html}</div>${shell}${['lavishta.js','lavishta-home.js','lavishta-commerce.js','lavishta-beauty.js','lavishta-refinement.js','lavishta-desktop-scroll.js',...(html.includes('data-lv-deadline')?['lv-campaign-countdown.js']:[]),'lavishta-experience.js',...(html.includes('<lv-facet-search')?['lv-facet-search.js']:[]),...(html.includes('<lv-scheduled-promotions')||html.includes('<lv-campaign-shortcut')?['lavishta-campaign-promotions.js']:[]),...(html.includes('<lv-routine-flow')||html.includes('<lv-discovery-finder')?['lavishta-discovery.js']:[]),'lavishta-premium.js','lavishta-retail.js','lavishta-rail-cloud.js','lavishta-pages.js','lavishta-support.js','lavishta-side-menu.js','lavishta-mobile.js','lavishta-catalog-return.js'].map((name) => `<script type="module" src="/assets/${name}"></script>`).join('')}<script>window.Shopify={routes:{root:'/'},designMode:false};document.querySelector('#header-component')?.setAttribute('data-menu-style',matchMedia('(pointer:coarse)').matches?'drawer':'menu');document.addEventListener('submit',e=>{if(e.target.matches('[data-qa-form]')){e.preventDefault();alert('Local QA fixture: no order or subscription was submitted.')}});</script></body></html>`;
  await fs.writeFile(path.join(output, filename), document);
}

const homeContext = { ...base, fixtureLinks: { 'shopify://products/lavishta-gift-card': '/preview/product-fixture.html', '/collections/all': '/preview/collection.html', 'shopify://pages/ingredients': '/preview/ingredients.html', 'shopify://collections/k-beauty': collections['k-beauty'].url } };
await savePage('index.html', await renderTemplate('templates/index.json', homeContext), homeContext, 'V6 retail catalog layout');
await savePage('index-motion.html', await renderTemplate('templates/index.json', homeContext), {...homeContext,motionEnabled:true}, 'Motion-enabled local performance fixture');
// Exercise the optional tabbed shelves, hero and mobile bar separately from the published homepage.
const barContext={
  ...base, settings:{...settings,lv_mobile_navigation:true}, shop:{...shop,customer_accounts_enabled:true},
  routes:{...routes,account_addresses_url:'/account/addresses'},
  pages:{'lavishta-rewards':{url:'/pages/lavishta-rewards'},contact:{url:'/pages/contact'}},
};
await savePage('mobile-bar.html',await renderTemplate('templates/index.json',barContext),barContext,'Optional bottom navigation');
const homeTemplate=await json('templates/index.json');
const tabsData=structuredClone(homeTemplate.sections.discover);
tabsData.settings.stacked_shelves=false;
tabsData.settings.visible_tabs=3;
await savePage('tabs-regression.html',await renderSection('qa-tabs',tabsData,base),base,'Optional multi-tab regression fixture');
const carouselData=structuredClone(homeTemplate.sections.hero);
carouselData.settings.visible_slides=carouselData.block_order.length;
await savePage('carousel.html', await renderSection('qa-carousel',carouselData,base),base,'Optional multi-slide campaign fixture');
const emptyCollection={...collections.all,products:[],products_count:0};
const empty = { ...base, settings:{...settings,lv_sale_collection:emptyCollection,lv_cart_upsell_collection:emptyCollection}, collections:{all:emptyCollection}, shop:{...shop,vendors:[]} };
await savePage('empty.html', await renderTemplate('templates/index.json', empty), empty, 'Empty catalog');
const fixtureValue = (value) => ({ value });
const fixtureImages = products.slice(0, 5).map((item) => item.featured_image);
const fixtureProduct = {
  ...products[0],
  media: [{ id: 1 }],
  images: fixtureImages,
  metafields: {
    lavishta: {
      ...products[0].metafields.lavishta,
      benefits: fixtureValue(['QA editorial benefit one', 'QA editorial benefit two', 'QA editorial benefit three', 'QA editorial benefit four']),
      ingredient_profiles: fixtureValue(fixtureImages.map((image, index) => ({
        title: fixtureValue('QA ingredient profile ' + (index + 1)),
        image: fixtureValue(image),
        description: fixtureValue('Sample image and caption for layout testing only.'),
      }))),
      consumer_study: fixtureValue({
        title: fixtureValue('QA sample study results'),
        source: fixtureValue('Local visual test source'),
        methodology: fixtureValue('Invented only for fixture layout testing. No product statements are represented.'),
        results: fixtureValue([82, 64, 91, 76].map((percent, index) => ({
          percent: fixtureValue(percent),
          statement: fixtureValue('Placeholder study result ' + (index + 1)),
        }))),
      }),
      flash_sale_label: fixtureValue('QA sample offer countdown'),
      flash_sale_ends_at: fixtureValue(new Date(Date.now() + 86_400_000).toISOString()),
    },
  },
};
const productContext = { ...base, product: fixtureProduct, closest: { product: fixtureProduct }, template: { name: 'product' }, request: { ...base.request, page_type: 'product' } };
const summary = await renderFixture('lv-beauty-summary', { ...productContext, block: { id: 'qa-beauty-facts', settings: { show_skin_types: false, show_concerns: false, show_ingredients: false, show_saved_actions: true, show_format: false } } });
// Render the actual native product-information layout, with clearly labelled
// local media and purchase controls rather than a live Shopify variant/cart session.
const qaGallery = `<div class="qa-pdp-gallery"><img src="${products[0].featured_image.src}" alt="QA fixture product" style="display:block;width:100%;max-height:520px;object-fit:contain"></div>`;
const countdown = await renderFixture('lv-pdp-sale-countdown', { ...productContext, block: { id: 'qa-countdown', settings: {} } });
const qaDetails = `<div class="product-details"><div class="group-block" style="width:100%;min-width:0"><p class="qa-product-price">৳1,200 <small>QA price</small></p>${countdown}<div class="qa-product-actions"><button class="lv-button" type="button" disabled>QA add to bag</button></div>${summary}<p class="qa-note">Local visual fixture. Native purchase and media controls require a connected Shopify theme.</p></div></div>`;
const productTemplate = await json('templates/product.json');
const pdpSectionSettings = productTemplate.sections.main.settings;
const productShell=await engine.parseAndRender("{% render 'product-information-content', product: product, section_id: 'qa-pdp', settings: pdpSectionSettings, media_gallery: qaGallery, product_details: qaDetails, additional_blocks: '', full_product_page: true, pdp_pilot: true %}",{...productContext,pdpSectionSettings,qaGallery,qaDetails});
const productBody = productShell + await renderSection('beauty-details', { type: 'lv-beauty-details', settings: { split_description: true } }, productContext) + await renderSection('beauty-bundle', { type: 'lv-bundle', settings: {} }, productContext);
let pdpEditorial = '';
for (const id of ['lv_product_information_tabs', 'lv_product_highlights', 'lv_product_ingredient_carousel', 'lv_product_study_results']) {
  const section = productTemplate.sections[id];
  // Keep the fixture on its sample metafields instead of mapping a live product override to the QA product.
  pdpEditorial += await renderSection(id, { ...section, settings: { ...section.settings, product: null } }, productContext);
}
const stickySource = (await fs.readFile(path.join(root,'sections/product-information.liquid'),'utf8'))
  .match(/<sticky-add-to-cart[\s\S]*?<\/sticky-add-to-cart>/)[0];
const stickyFixture = await engine.parseAndRender(stickySource,{...productContext,current_variant:fixtureProduct.selected_or_first_available_variant,initial_quantity:1});
await savePage('product-fixture.html', productBody + pdpEditorial + stickyFixture, productContext, 'Product details and curated set');
const legacyProductBody=productShell + await renderSection('beauty-details-legacy', { type: 'lv-beauty-details', settings: { split_description: false, show_product_information: true } }, productContext);
await savePage('product-details-legacy.html', legacyProductBody, productContext, 'Optional original detail jump links');
const compareImagesData = {
  type: 'lv-compare-explore',
  settings: { heading: 'Compare two photographs', description: '<p>Drag the control to compare the sample images.</p>' },
  blocks: { comparison: { type: 'comparison-slider', settings: { before_image: products[0].featured_image, after_image: products[1].featured_image } } },
  block_order: ['comparison'],
};
await savePage('comparison-photos.html', await renderSection('qa-compare-photos', compareImagesData, productContext),
  { ...productContext, nativeComparison: true }, 'Before-and-after photo controls');
await fs.mkdir(path.join(output,'fixtures'),{recursive:true});
for (const id of ['lv-tab-card-fragment','lv-tab-available-fragment','lv-tab-editorial-fragment']) {
  await fs.writeFile(path.join(output,'fixtures',id+'.html'),await renderFixture(id,{...base,collection:collections.all,section:{id}}));
}
// Static, clearly labelled QA versions of the actual fragment section allow
// wishlist/comparison layouts to exercise their unmodified frontend fetch path.
// This does not emulate Shopify's Section Rendering service or cart endpoints.
for (const product of products) {
  const destination = path.join(output, 'products', product.handle);
  await fs.mkdir(destination, { recursive: true });
  for (const id of ['lv-product-fragment','lv-product-card-fragment','lv-product-compare-fragment','lv-product-quick-fragment']) {
    const html = await renderFixture(id, { ...productContext, product, closest: { product }, section: { id } });
    await fs.writeFile(path.join(destination, id === 'lv-product-fragment' ? 'index.html' : id + '.html'), html);
  }
}
const shippingPolicy = { title: 'QA Shipping Policy', url: '/preview/policy.html' };
const refundPolicy = { title: 'QA Refund Policy', url: '/preview/refund-policy.html' };
const privacyPolicy = { title: 'QA Privacy Policy', url: '/preview/privacy-policy.html' };
const supportContext = {
  shop: { ...shop, shipping_policy: shippingPolicy, refund_policy: refundPolicy, privacy_policy: privacyPolicy, policies: [shippingPolicy, refundPolicy, privacyPolicy] },
  pages: {
    contact: { title: 'Contact', url: '/preview/contact.html' },
    faq: { title: 'Help & FAQs', url: '/preview/faq.html' },
    store: settings.lv_store_page,
    campaigns: { url: '/preview/lookbook.html' },
  },
  fixtureLinks: {
    '/pages/contact': '/preview/contact.html',
    'shopify://pages/ingredients': '/preview/ingredients.html',
  },
};
const ingredientPages = {
  ingredients: { title: 'Ingredients', url: '/preview/ingredients.html' },
  'ingredient-niacinamide': {
    title: 'Niacinamide', url: '/preview/ingredient-detail.html',
    content: '<h2>QA ingredient guide</h2><p>Merchant-authored content appears here.</p>',
    metafields: { lavishta: { ingredient_collection: { value: collections.all } } },
  },
};
const campaignEditTitles = {
  'winter-skincare-edit': 'Winter Skincare Edit',
  'daily-spf-edit': 'The Daily SPF Edit',
  'blush-edit': 'The Blush Edit',
  'beauty-gift-sets': 'Beauty Gift Sets',
};
const campaignPages = {
  campaigns: { title: 'Campaigns', url: '/preview/campaign.html' },
  lookbook: { title: 'Lookbook', url: '/preview/lookbook.html' },
};
for (const [handle, title] of Object.entries(campaignEditTitles)) {
  campaignPages[handle] = { title, url: `/preview/${handle}.html` };
}
for (const name of ['brands', 'store', 'faq', 'ingredients', 'skin-concerns', 'about','beauty-finder','beauty-sets','budget','campaign','compare','gifts','ingredient-detail','lookbook','minis','rankings','routine','shade-finder','wishlist','contact','account-hub',...Object.keys(campaignEditTitles)]) {
  const supportPage = ['about', 'contact', 'faq', 'store'].includes(name);
  const templateName = `templates/page.${name}.json`;
  let fixtureProducts;
  if (name === 'campaign' || name in campaignEditTitles) {
    const { sections } = await json(templateName);
    const blocks = Object.values(name === 'campaign' ? sections.campaigns.blocks : sections.edit.blocks);
    const handles = blocks
      .filter(block => block.type === 'chapter' || block.type === 'edit')
      .flatMap(({ settings }) => [settings.featured_product, ...settings.products])
      .filter(Boolean);
    fixtureProducts = Object.fromEntries(handles.map((handle, index) => [
      handle, { ...products[index % products.length], handle },
    ]));
  }
  const page = name === 'ingredient-detail' ? ingredientPages['ingredient-niacinamide'] : {
    title: { contact: 'Contact', campaign: 'Campaigns', ...campaignEditTitles }[name] ?? name, url: `/preview/${name}.html`,
    content: name === 'about' ? '<h2>QA merchant story</h2><p>Additional content from the merchant page.</p>' : '',
  };
  const context = {
    ...base, ...(supportPage ? supportContext : {}), template: { name: 'page', suffix: name },
    ...(name === 'brands' ? {
      shop: { ...shop, vendors: [...shop.vendors, ...Object.values((await json(templateName)).sections.main.blocks).map(block => block.settings.brand)] },
    } : {}),
    fixtureProducts,
    ...(['ingredients', 'ingredient-detail'].includes(name) ? { pages: ingredientPages } : {}),
    ...(name === 'campaign' || name in campaignEditTitles ? {
      pages: campaignPages,
      fixtureLinks: {
        'shopify://collections/sunscreen': '/collections/sunscreen',
        'shopify://collections/blush': '/collections/blush',
        'shopify://collections/gift-picks': '/collections/gift-picks',
      },
    } : {}),
    request: { ...base.request, page_type: 'page', path: page.url }, page,
  };
  await savePage(`${name}.html`, await renderTemplate(templateName, context), context, `${name} page`);
  if (name === 'contact') {
    const qaContactForm = { errors: ['email'], name: 'QA visitor', body: 'Preserve this message after an error.' };
    const errorContext = { ...context, qaContactForm };
    await savePage('contact-error.html', await renderTemplate('templates/page.contact.json', errorContext), errorContext, 'Native contact form validation fixture');
  }
}

const catalogCollections = products.map((product, index) => ({
  ...collections.all, id: index + 2, handle: `qa-category-${index}`, title: product.title,
  url: '/preview/collection.html', image: product.featured_image,
}));
const articleFixture = products.map((product, index) => ({
  id: index + 1, title: `QA Journal Post ${index + 1}`, image: product.featured_image, url: '/preview/article.html',
  tags: ['QA topic'], author: 'QA author', published_at: '2026-01-06', excerpt: '<p>QA journal excerpt.</p>',
  content: `<p>QA editorial fixture for scrolling through an article.</p><img src="${product.featured_image.src}" alt="" width="640" height="640" loading="lazy"><p>End of QA editorial fixture.</p>`,
}));
const blogFixture = { title: 'QA Journal', url: '/preview/blog.html', articles: articleFixture, all_tags: ['QA topic'] };
const nativeContext = (name, extra = {}) => ({
  ...base, qaNativeBlocks: true, template: { name }, request: { ...base.request, page_type: name }, ...extra,
});
const standardPage = {
  title: 'QA Standard Page',
  content: '<p>QA page content and service information.</p><h2>More information</h2><p>Sample content for the standard page template.</p>'
    + `<p><a href="/preview/policy.html">https://lavishta.example/policies/${'long-merchant-document-reference'.replaceAll('-', '').repeat(4)}</a></p>`,
};
const directoryContext = nativeContext('list-collections', {
  collections: Object.assign([...catalogCollections], collections, {
    skincare: { ...catalogCollections[0], products: products.slice(0, 6), url: '/collections/skincare' },
    makeup: { ...catalogCollections[1], products: products.slice(2, 8), url: '/collections/makeup' },
    'bath-body': { ...catalogCollections[2], products: products.slice(4, 10), url: '/collections/bath-body' },
  }),
  fixtureLinks: {
    'shopify://collections/skincare': '/collections/skincare',
    'shopify://collections/makeup': '/collections/makeup',
    'shopify://collections/bath-body': '/collections/bath-body',
  },
});
const nativePages = [
  ['page', 'page', nativeContext('page', { ...supportContext, page: standardPage, closest: { page: standardPage } }), ['main-page']],
  ['404', '404', nativeContext('404'), ['main-404']],
  ['blog', 'blog', nativeContext('blog', { blog: blogFixture, closest: { blog: blogFixture } }), ['main-blog']],
  ...['article', 'article.split'].map((name) => [
    name.replace('.', '-'), name, nativeContext('article', {
      template: { name: 'article', suffix: name.split('.')[1] },
      article: articleFixture[0], blog: blogFixture, closest: { article: articleFixture[0] },
    }), ['main-blog-post'],
  ]),
  ['list-collections', 'list-collections', directoryContext, ['main-collection-list']],
];
for (const [filename, name, context, sectionTypes] of nativePages) {
  await savePage(filename + '.html', await renderTemplate(`templates/${name}.json`, context, sectionTypes), context, `${filename} fixture`);
}
const directoryTemplate = await json('templates/list-collections.json');
const directorySectionId = directoryTemplate.order[0];
const directorySection = directoryTemplate.sections[directorySectionId];
directorySection.settings.show_category_rail = true;
await savePage('list-collections-carousel.html', await renderSection(directorySectionId, directorySection, directoryContext), directoryContext, 'Optional collection directory carousel fixture');
for (const policy of supportContext.shop.policies) {
  const context = nativeContext('policy', {
    ...supportContext, request: { ...base.request, page_type: 'policy', path: policy.url },
  });
  // The hosted policy route supplies this wrapper as Shopify content_for_layout.
  const body = `<div class="shopify-policy__container">
    <div class="shopify-policy__title"><h1>${escape(policy.title)}</h1></div>
    <div class="shopify-policy__body"><div class="rte">
      <p>QA policy content for verifying the storefront's long-form layout.</p>
      <h2 id="policy-support">More information</h2>
      <p><a href="/preview/contact.html">https://lavishta.example/pages/${'longmerchantdocumentreference'.repeat(4)}</a></p>
      <ul><li>QA example list item</li><li>QA example second item</li></ul>
    </div></div>
  </div>`;
  await savePage(path.basename(policy.url), body, context, policy.title);
}

const passwordContext = nativeContext('password', { shop: { ...shop, password_message: '<p>QA password page content.</p>' } });
const passwordMain = await renderTemplate('templates/password.json', passwordContext, ['password']);
const passwordFooter = await renderSection('password-footer', { type: 'password-footer', settings: {} }, passwordContext);
const passwordLayout = (await fs.readFile(path.join(root, 'layout/password.liquid'), 'utf8'))
  .replace("{% section 'password-footer' %}", '{{ qa_password_footer }}');
const giftCardLayout = (await fs.readFile(path.join(root, 'templates/gift_card.liquid'), 'utf8'))
  .replace('{% layout none %}', '')
  .replace(/{%-?\s*#[\s\S]*?-?%}/g, '');
const utilityMarkup = async (layout, context) => {
  await renderFixture('theme-styles-variables', context);
  const html = await engine.parseAndRender(layout, context);
  const styled = html.replace('</head>', '<link rel="stylesheet" href="/preview/native-styles.css"></head>');
  if (context.template.name === 'gift_card') return styled;
  return styled
    .replace('<head>', '<head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">')
    .replace(/<script[\s\S]*?<\/script>/g, '');
};
await fs.writeFile(path.join(output, 'password.html'), await utilityMarkup(passwordLayout, {
  ...passwordContext, content_for_layout: passwordMain, qa_password_footer: passwordFooter,
}));
await fs.writeFile(path.join(output, 'gift-card.html'), await utilityMarkup(giftCardLayout, nativeContext('gift_card', {
  gift_card: { balance: 200000, code: 'QA-FIXTURE-0000', qr_identifier: 'QA-FIXTURE-0000', enabled: true },
  shop: { ...shop, url: '/preview/index.html' },
})));
const history = await renderFixture('lv-search-history',base);
const fixtureComparison = '<lv-saved-products data-mode="compare"><p data-lv-list-status role="status"></p><div data-lv-list-content class="lv-comparison-scroll"></div><div data-lv-list-empty hidden>No selected products</div></lv-saved-products>';
await savePage('interactions.html','<section class="lv-container lv-section"><h1>QA search and comparison</h1><form action="/search" data-qa-history><label for="qa-search">Search fixture</label><input id="qa-search" name="q" type="search">'+history+'<button type="submit">Search</button></form>'+fixtureComparison+'</section>',base,'Search history and comparison fixture');
const markdownFixture = (product) => {
  const compareAtPrice = product.price + 30000;
  const variant = { ...product.variants[0], compare_at_price: compareAtPrice };
  return { ...product, compare_at_price: compareAtPrice, variants: [variant], selected_or_first_available_variant: variant };
};
const extraOfferFixtures = Array.from({ length: 10 }, (_, index) => {
  const baseProduct = products[2 + index % 4];
  const variant = { ...baseProduct.variants[0], id: 910000 + index };
  return markdownFixture({
    ...baseProduct, id: 910000 + index, handle: `qa-extra-offer-${index + 1}`,
    variants: [variant], selected_or_first_available_variant: variant,
  });
});
const saleCollection = {
  ...collections.all, url: '/collections/current-offers', image: products[7].featured_image,
  products: [
    ...products.map((product, index) => [2, 3, 6].includes(index) ? markdownFixture(product) : product),
    ...extraOfferFixtures,
  ],
};
const offersContext = {
  ...base, settings: { ...settings, lv_sale_collection: saleCollection },
  template: { name: 'page', suffix: 'offers' }, request: { ...base.request, page_type: 'page' },
  page: { title: 'Offers', content: '' },
};
await savePage('offers.html', await renderTemplate('templates/page.offers.json', offersContext), offersContext, 'Offers fixture');
const offersEmptyContext = {
  ...offersContext, settings: { ...offersContext.settings, lv_sale_collection: { ...saleCollection, products: [...products.slice(0, 6), saleCollection.products[6]] } },
};
await savePage('offers-empty.html', await renderTemplate('templates/page.offers.json', offersEmptyContext), offersEmptyContext, 'No qualifying offers fixture');
const bagContext={...base,template:{name:'cart'},request:{...base.request,page_type:'cart'},cart:{...cart,item_count:2,total_price:255000,items_subtotal_price:255000,'empty?':false}};
const bagItems=products.slice(0,2).map((product,index)=>`<article class="qa-bag-line" style="display:grid;grid-template-columns:80px minmax(0,1fr);gap:12px;padding:16px 0;border-bottom:1px solid #e5e7eb"><img src="${product.featured_image.src}" alt="" width="80" height="80" style="width:100%;object-fit:contain;background:#f6f6f6"><div><strong>${escape(product.title)}</strong><p>QA variant · ৳${index?1350:1200}</p><label>Quantity <input type="number" min="1" value="1" style="width:65px" aria-label="Quantity for ${escape(product.title)}"></label></div></article>`).join('');
const bagSummary='<div class="cart-summary"><div class="cart-summary__inner"><div class="cart-totals"><p>QA subtotal <strong>৳2,550</strong></p><p>Shipping calculated at checkout.</p></div><button class="lv-button cart__checkout-button" disabled type="button">QA checkout</button></div></div>';
const bagBody=await renderFixture('lv-cart-page-layout',{...bagContext,title:'<div class="cart-title"><h1>Your bag (2)</h1></div>',items:bagItems,summary:bagSummary,extra:'',cart_is_empty:false});
await savePage('cart.html','<div class="lv-container lv-page-bag-section">'+bagBody+'</div>',bagContext,'Populated bag layout fixture');
const emptyBag=await renderFixture('lv-cart-page-layout',{...bagContext,title:'<div class="cart-title"><h1>Your bag is empty</h1></div>',items:'<a class="lv-button" href="/preview/index.html">Continue shopping</a>',summary:'',extra:'',cart_is_empty:true});
await savePage('cart-empty.html','<div class="lv-container lv-page-bag-section">'+emptyBag+'</div>',{...bagContext,cart},'Empty bag layout fixture');
await fs.writeFile(path.join(output, 'README.txt'), `LOCAL VISUAL QA ONLY\n\nServe the repository root and open /preview/index.html.\nActual Liquid: new Lavishta sections/snippets, native header, footer, beauty details, curated set.\nAdapted: LiquidJS Shopify filters/forms/drops, local QA product SVGs, font service, scroll utilities.\nStatic fixture fragments support visual inspection of wishlist and comparison fetch/render behavior.\nVisual shell only: native main PDP media and purchase controls.\nSearch overlay uses native theme code and stubbed Shopify section responses. No Shopify accounts, app drawers, cart mutations, checkout, payments, or Admin are emulated.\nAll output is ignored by git and excluded from theme packaging.\n`);
console.log(`Rendered local QA pages to ${output}. Serve the repository root; start at /preview/index.html.`);

// Catalog history harness: real browser navigation, synthetic listing cards, no live Shopify.
const routineFixture = await renderSection('qa-routine', { type: 'lv-routine', settings: { heading: 'QA guided routine' }, blocks: { step1: { type:'step', settings: { heading:'Cleanse', products: [products[0].handle] } }, step2: { type:'step', settings: { heading:'Hydrate', products: [products[1].handle] } } }, block_order:['step1','step2'] }, base);
await savePage('routine-flow.html', routineFixture, base, 'Guided routine fixture');
await savePage('catalog-return.html','<section class="lv-container lv-section"><h1>QA catalog history</h1><results-list><div style="height:650px"></div><div data-product-id="9001" data-page="4" style="min-height:180px"><a class="lv-button" href="/products/qa-history-product">Open QA product</a></div><div style="height:900px"></div></results-list></section>',{...base,template:{name:'collection'}},'Catalog history fixture');

/* Visual fixtures for native routes: real Liquid collection heading and product
   card snippets, but no simulated Shopify filter service, forms, or checkout. */
const filters=[{type:'list',param_name:'filter.p.product_type',label:'Product type',values:[{label:'Cleansers',count:3,active:true,url_to_remove:'/preview/collection.html'},{label:'Serums',count:2,active:false,url_to_add:'/preview/collection.html?filter.p.product_type=Serums'},{label:'Moisturisers',count:1,active:false,url_to_add:'/preview/collection.html?filter.p.product_type=Moisturisers'}]}];
const collectionFixture={...base,collection:{...collections.all,handle:'all',image:products[0].featured_image,description:'<p>QA collection details.</p>',filters},template:{name:'collection'},request:{...base.request,page_type:'collection'}};
const catalogCards=await Promise.all(products.map((product,index)=>renderFixture('lv-product-card',{...collectionFixture,product,index,section:{id:'qa-catalog'}})));
const shortcuts=await renderFixture('lv-catalog-shortcuts',{...collectionFixture,results:collectionFixture.collection});
const catalogGrid='<div class="lv-container lv-section"><div class="lv-v6-catalog-tools"><span>QA Filter / Sort</span><span>'+products.length+' sample products</span></div><div class="lv-v6-catalog-preview-grid">'+catalogCards.join('')+'</div></div>';
for(const name of ['collection','collection-brand','collection-ingredient','collection-editorial']){
  const suffix = name.split('-')[1] || '';
  const ctx = {...collectionFixture,template:{name:'collection',suffix}};
  const categoryTiles = products.slice(0, 6).map(({ id, title, url, featured_image }) => ({
    id, title, url, image: featured_image, featured_image, all_products_count: 1,
  }));
  const heading = suffix === 'editorial'
    ? Object.values((await json('templates/collection.editorial.json')).sections).find((section) => section.type === 'lv-catalog-heading')
    : { type: 'lv-catalog-heading', settings: suffix ? {} : { browse_collections: categoryTiles } };
  await savePage(name+'.html',await renderSection('qa-catalog-heading',heading,ctx)+(suffix ? shortcuts : '')+catalogGrid,ctx,'Collection visual fixture');
}
const searchCtx={...base,template:{name:'search'},request:{...base.request,page_type:'search'},search:{performed:true,terms:'lip colour',types:['product'],results:products,results_count:products.length}};
const searchTemplate=await json('templates/search.json');
const searchHeading=await renderSection('qa-search-heading', searchTemplate.sections.search, searchCtx);
await savePage('search.html',searchHeading+catalogGrid,searchCtx,'Search visual fixture');
const longSearchCtx = {
  ...searchCtx,
  search: { ...searchCtx.search, terms: 'Niacinamide 10 TXA 4 Serum for Brightening and Dark Spots' },
};
const longSearchHeading = await renderSection('qa-search-heading', searchTemplate.sections.search, longSearchCtx);
await savePage('search-long-query.html', longSearchHeading + catalogGrid, longSearchCtx, 'Long search query fixture');

const facetParam = 'filter.p.product_type';
const facetValues = ['Cleansers', 'Serums', 'Moisturisers'];
const facetPaths = ['/preview/collection-facets.html', '/preview/search-facets.html'];
for (const [index, pathname] of facetPaths.entries()) {
  const isSearch = index === 1;
  const fixture = isSearch ? searchCtx : collectionFixture;
  const baseURL = new URL(pathname, 'https://fixture.invalid');
  if (isSearch) baseURL.searchParams.set('q', 'lip colour');
  const localHref = (url) => url.pathname + url.search;
  const routeTemplate = await json(isSearch ? 'templates/search.json' : 'templates/collection.json');
  const data = Object.values(routeTemplate.sections).find((section) => ['main-collection', 'search-results'].includes(section.type));
  const sectionId = 'qa-facet-results';
  const section = await normalizeSection(sectionId, data, fixture);
  const block = section.blocks.find((item) => item.type === 'filters');
  const resultClass = isSearch ? 'lv-page-search-results' : 'lv-page-catalog-results--collection';
  function hrefFor(selected) {
    const url = new URL(baseURL);
    for (const value of selected) url.searchParams.append(facetParam, value);
    return localHref(url);
  }
  for (let mask = 0; mask < 1 << facetValues.length; mask += 1) {
    const selected = facetValues.filter((_, bit) => mask & 1 << bit);
    const shown = selected.length ? products.filter((_, i) => selected.includes(facetValues[i % 3])) : products;
    const values = facetValues.map((value, bit) => ({
      label: value, value, param_name: facetParam, active: selected.includes(value),
      count: products.filter((_, i) => i % 3 === bit).length,
      url_to_add: hrefFor([...selected, value]),
      url_to_remove: hrefFor(selected.filter((label) => label !== value)),
    }));
    const results = {
      ...(!isSearch ? fixture.collection : fixture.search),
      url: pathname, handle: 'qa-facets', products: shown, products_count: shown.length, results: shown, results_count: shown.length,
      filters: [{ type: 'list', param_name: facetParam, label: 'Product type', values, active_values: values.filter((value) => value.active), url_to_remove: hrefFor([]) }],
      sort_by: 'best-selling', default_sort_by: 'best-selling', sort_options: [{ name: 'Best selling', value: 'best-selling' }],
    };
    const context = {
      ...fixture, nativeFacets: true, nativeHeader: true, routes: { ...fixture.routes, search_url: pathname, predictive_search_url: '/preview/related-searches' },
      request: { ...fixture.request, path: pathname }, [isSearch ? 'search' : 'collection']: results,
      section, block, results, results_size: shown.length,
    };
    const tools = await renderFixture('filters', context);
    const children = shown.map((product) => `<li id="${sectionId}-${product.id}" class="product-grid__item" data-page="1" data-product-id="${product.id}" ref="cards[]">${catalogCards[products.indexOf(product)]}</li>`).join('');
    const grid = await renderFixture('product-grid', {
      ...context, children, products: shown, paginate: { current_page: 1, pages: 1 }, enable_infinite_scroll: false,
    });
    const markup = `<section id="shopify-section-${sectionId}" class="shopify-section"><results-list class="section product-grid-container" section-id="${sectionId}" infinite-scroll="false"><div class="collection-wrapper lv-page-catalog-results ${resultClass} grid gap-style">${tools}${grid}</div></results-list></section>`;
    await fs.writeFile(path.join(output, 'fixtures', path.basename(pathname, '.html') + '-' + mask + '.html'), markup);
    if (!mask) {
      const heading = isSearch
        ? await renderSection('qa-search-heading', searchTemplate.sections.search, context)
        : await renderSection('qa-catalog-heading', { type: 'lv-catalog-heading', settings: {} }, context);
      await savePage(path.basename(pathname), heading + markup, context, 'Native facet controls with local results fixtures');
    }
  }
}

const searchOverlayContext = {
  ...searchCtx, nativeSearch: true,
  settings: {
    ...settings,
    empty_state_collection: { ...collections.all, title: 'QA featured products' },
    lv_search_shortcuts: { links: [{ title: 'Shop skincare', url: '/preview/collection.html' }] },
  },
};
await fs.writeFile(path.join(output, 'standard-events-stub.js'), `// Shopify event adapter for local browser QA only.
export const StandardEvents = {searchUpdate:'shopify:search:update', collectionUpdate:'shopify:collection:update'};
class UpdateEvent extends CustomEvent {
  static createPromise() { return Promise.withResolvers(); }
  static parseProductFilters() { return []; }
  static getSortKey() { return 'best-selling'; }
}
export class SearchUpdateEvent extends UpdateEvent {
  constructor(detail) { super(StandardEvents.searchUpdate, { detail, bubbles: true }); }
}
export class CollectionUpdateEvent extends UpdateEvent {
  constructor(detail) { super(StandardEvents.collectionUpdate, { detail, bubbles: true }); }
}
export class CartLinesUpdateEvent extends UpdateEvent {
  static createCartFromAjaxResponse(cart) { return { totalQuantity: cart.item_count }; }
  constructor({ action, context, lines, promise, detail }) {
    super('shopify:cart:lines-update', { detail, bubbles: true });
    Object.assign(this, { action, context, lines, promise });
  }
}
export class CartErrorEvent extends CustomEvent {
  constructor({ error, code, detail }) {
    super('shopify:cart:error', { detail, bubbles: true });
    Object.assign(this, { error, code });
  }
}
`);
const searchMatches = {
  performed: true, terms: 'serum',
  resources: {
    products: [products[1], products[2]],
    queries: [{ text: 'Hydration serum', styled_text: '<strong>Hydration</strong> serum', url: '/search?q=hydration+serum' }],
    collections: [{ title: 'QA beauty collection', url: '/preview/collection.html' }],
    pages: [], articles: [],
  },
};
await fs.writeFile(path.join(output, 'fixtures', 'search-matches.html'), await renderFixture('predictive-search', {
  ...searchOverlayContext, predictive_search: searchMatches,
}));
await fs.writeFile(path.join(output, 'fixtures', 'search-empty.html'), await renderFixture('predictive-search', {
  ...searchOverlayContext,
  predictive_search: { performed: true, terms: 'unknown', resources: { products: [], queries: [], collections: [], pages: [], articles: [] } },
}));
await fs.writeFile(path.join(output, 'fixtures', 'search-recent.html'), await renderFixture('predictive-search', {
  ...searchOverlayContext,
  search: { performed: true, terms: 'id:9001', results: [products[1]] },
}));
await savePage('search-overlay.html', '<section class="lv-container lv-section"><h1>Search preview</h1><button type="button" class="lv-button" data-lv-search>Open fixture search</button></section>', searchOverlayContext, 'Predictive search fixture');
const navigationMenu = {
  links: [
    ['skincare', 'Skincare', ['Cleansers', 'Toners', 'Serums', 'Moisturisers', 'Sun care', 'Eye care']],
    ['makeup', 'Makeup', ['Lips', 'Face', 'Eyes', 'Makeup sets']],
    ['hair-and-body', 'Hair & Body', ['Haircare', 'Body care']],
    ['fragrance', 'Fragrance', []],
    ['new-arrivals', 'New Arrivals', []],
    ['beauty-tools', 'Beauty Tools', ['Makeup Brushes', 'Sponges']],
  ].map(([handle, title, children], index) => ({
    title, type: 'collection_link', url: '/preview/collection.html?department=' + handle,
    object: {
      handle,
      image: handle === 'skincare' ? {src:'/assets/lv-category-skincare-editorial.webp'} : undefined,
      products: handle === 'new-arrivals' ? [{ ...products[0], title: 'Gift card', 'gift_card?': true }, products[index], products[5]] : [products[index], products[5]],
      all_products_count: products.length,
    },
    links: children.map((child) => ({ title: child, type: 'http_link', url: '/preview/collection.html?category=' + encodeURIComponent(child), links: [] })),
  })).concat([
    {title:'Under ৳1,500',type:'collection_link',url:'/collections/under-1500',links:[],object:{handle:'under-1500'}},
    {title:'Gift Sets',type:'collection_link',url:'/collections/gift-picks',links:[],object:{handle:'gift-picks'}},
    {title:'Build Your Routine',type:'page_link',url:'/pages/routine',links:[]},
    {title:'Build Your Beauty Set',type:'page_link',url:'/pages/beauty-sets',links:[]},
  ]),
};
navigationMenu.links[0].links.push({ title: 'Cleansing Oils', url: '/search?type=product&q=title%3A%22cleansing+oil%22', links: [] });
navigationMenu.links[1].links.push({ title: 'Find Your Shade', type: 'page_link', url: '/pages/shade-finder', links: [] });
navigationMenu.links.push({ title: 'Beauty Journal', type: 'blog_link', url: '/blogs/beauty-journal', links: [] });
navigationMenu.links.find(link => link.object?.handle === 'beauty-tools').links.push({
  title: 'Brush Sets', url: '/search?type=product&q=title%3A%22brush+set%22', links: [],
});
const navigationContext = {
  ...searchOverlayContext,
  nativeHeader: true,
  collections: {
    ...searchOverlayContext.collections,
    'best-sellers': { handle: 'best-sellers', url: '/collections/best-sellers' },
    'haircare': {
      handle: 'haircare', title: 'Hair Care', url: '/collections/haircare', image: { src: '/assets/lv-category-hair-editorial.webp' },
    },
    'body-mist-accessories': {
      handle: 'body-mist-accessories', title: 'Body Mists', url: '/collections/body-mist-accessories', image: { src: '/assets/lv-category-fragrance-editorial.webp' },
    },
    'niacinamide-skincare': { ...searchOverlayContext.collections['niacinamide-skincare'], title: 'Niacinamide Skincare' },
    'sunscreen': { ...searchOverlayContext.collections.sunscreen, title: 'Sunscreen' },
    'blush': { ...searchOverlayContext.collections.blush, title: 'Blush' },
    'dry-skin-skincare': { ...searchOverlayContext.collections['dry-skin-skincare'], title: 'Dry Skin Skincare' },
  },
  images: {
    'lavishta-collection-art-cerave-v1.webp': products[1].featured_image,
    '71wm9sSGeLL._SL1500.jpg': products[0].featured_image,
    'Bombshell-Eau-de-Parfum-100ml50ml.jpg': products[2].featured_image,
  },
  pages: {
    ...searchOverlayContext.pages,
    campaigns: { url: '/pages/campaigns', handle: 'campaigns' },
    ingredients: { url: '/pages/ingredients' },
    'skin-concerns': { handle: 'skin-concerns', url: '/preview/skin-concerns.html' },
    'winter-skincare-edit': { handle: 'winter-skincare-edit', title: 'Winter Skincare Edit', url: '/pages/winter-skincare-edit' },
    'daily-spf-edit': { handle: 'daily-spf-edit', title: 'The Daily SPF Edit', url: '/pages/daily-spf-edit' },
    'blush-edit': { handle: 'blush-edit', title: 'The Blush Edit', url: '/pages/blush-edit' },
    'shade-finder': { handle: 'shade-finder', title: 'Find Your Shade', url: '/pages/shade-finder' },
  },
  blogs: { 'beauty-journal': { url: '/blogs/beauty-journal', handle: 'beauty-journal' } },
  shop: { ...searchOverlayContext.shop, vendors: [...searchOverlayContext.shop.vendors, 'Purito', 'Numbuzin', 'Round Lab', 'Mac', 'Cerave'] },
  template: { name: 'index' },
  request: { ...searchOverlayContext.request, page_type: 'index' },
  settings: {
    ...searchOverlayContext.settings, lv_department_menu: navigationMenu, lv_drawer_menu: navigationMenu,
    lv_drawer_shortcuts: { links: [{ title: 'Digital Gift Card', url: '/products/lavishta-gift-card', links: [] }] },
  },
};
await savePage('navigation.html', await renderTemplate('templates/index.json', navigationContext), navigationContext, 'Navigation preview');
for (const filtered of [false, true]) {
  const context = {
    ...searchOverlayContext, qaNativeBlocks: true,
    search: {
      performed: true, terms: 'lip & cheek', results: [], results_count: 0, types: ['product'],
      sort_by: 'price-ascending',
      filters: filtered ? [{ type: 'list', active_values: [{ label: 'Serums', value: 'Serums' }] }] : [],
    },
  };
  const name = filtered ? 'search-filtered-empty' : 'search-no-matches';
  const markup = await renderTemplate('templates/search.json', context, ['search-header', 'search-results']);
  await savePage(name + '.html', markup, context, 'Search recovery fixture');
}
