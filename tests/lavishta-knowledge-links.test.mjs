import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { Liquid } from 'liquidjs';
import { JSDOM } from 'jsdom';

const clean = (s) => s.replace(/{%-?\s*doc\s*-?%}[\s\S]*?{%-?\s*enddoc\s*-?%}/g, '');
const fs = new Liquid().options.fs;
const root = new URL('../snippets/', import.meta.url);
const liquid = new Liquid({ root: fileURLToPath(root), extname: '.liquid', jsTruthy: false, fs: {...fs, async readFile(path) { return clean(await fs.readFile(path)); }} });
const template = clean(await readFile(new URL('lv-product-knowledge-links.liquid', root), 'utf8'));
const articles = {
 'beauty-journal/how-to-choose-a-skincare-routine': {url:'/blogs/beauty-journal/routine', title:'Routine guide'},
 'beauty-journal/choosing-sunscreen-spf-format-size': {url:'/blogs/beauty-journal/sunscreen', title:'Sunscreen guide'},
 'beauty-journal/makeup-shade-finish-coverage-guide': {url:'/blogs/beauty-journal/makeup', title:'Makeup guide'},
};
const collections = {
 'niacinamide-skincare':{url:'/collections/niacinamide-skincare', title:'Niacinamide skincare', all_products_count:3},
 'centella-skincare':{url:'/collections/centella-skincare', title:'Centella skincare', all_products_count:5},
 'ceramide-skincare':{url:'/collections/ceramide-skincare', title:'Ceramide skincare', all_products_count:0},
};
const field = (value) => ({value});
const render = async (type, facts = {}, override = {}) => new JSDOM(await liquid.parseAndRender(template, {product:{type, metafields:{lavishta:facts}}, articles, collections, blogs:{'beauty-journal':{url:'/blogs/beauty-journal'}}, request:{locale:{iso_code:'en'}}, ...override})).window.document;

test('uses the sunscreen guide when an SPF rating is recorded', async () => {
 const doc = await render('Sunscreen', {spf:field('SPF 50')});
 assert.equal(doc.querySelector('nav a').getAttribute('href'), '/blogs/beauty-journal/sunscreen');
});
test('links only relevant, populated ingredient collections, deduplicated and capped', async () => {
 const doc = await render('Face Serum',{key_ingredients:field(['Ceramides','Centella','Cica','Niacinamide','Retinol'])});
 assert.deepEqual([...doc.querySelectorAll('nav a')].map(a=>a.getAttribute('href')), ['/blogs/beauty-journal/routine','/collections/centella-skincare','/collections/niacinamide-skincare']);
});
test('avoids empty links or navigation when no resource exists', async () => {
 const doc = await render('Unknown', {}, {articles:{}, collections:{}, blogs:{}});
 assert.equal(doc.querySelector('nav'), null);
});

const meta = await readFile(new URL('meta-tags.liquid', root), 'utf8');
const metaLogic = meta.match(/{%- liquid[\s\S]*?%}/)[0] + '{{ seo_description | escape }}';
test('journal pages have a concise description and articles use their published excerpt', async () => {
 const blog = {handle:'beauty-journal'};
 const index = await liquid.parseAndRender(metaLogic, {request:{page_type:'blog'},blog});
 assert.match(index,/Lavishta Beauty Journal/);
 const article = await liquid.parseAndRender(metaLogic,{request:{page_type:'article'},blog,article:{excerpt:'<p>Compare sizes and product formats.</p>'},page_description:'Long generated body excerpt'});
 assert.equal(article.trim(),'Compare sizes and product formats.');
});

test('brand directory prefers published brand collections and retains vendor fallback', async () => {
 const source = await readFile(new URL('../sections/lv-brand-directory.liquid', root), 'utf8');
 assert.match(source,/assign brand_collection_handle = brand \| handleize \| prepend: 'brand-'/);
 assert.match(source,/assign brand_url = brand \| url_for_vendor/);
 assert.match(source,/if brand_collection.url != blank and brand_collection.all_products_count > 0\s+assign brand_url = brand_collection.url/);
});
