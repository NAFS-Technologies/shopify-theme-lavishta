import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {parse} from 'jsonc-parser';
const read=p=>readFile(new URL('../'+p,import.meta.url),'utf8');
const json=async p=>parse(await read(p));
test('retail homepage places browsing and products first and preserves configured sections',async()=>{
 const t=await json('templates/index.json');
 assert.deepEqual(t.order.filter(id=>!t.sections[id].disabled).slice(0,6),['hero','categories','lv_offers_rail','lv_v6_edits','discover','brands']);
 assert.equal(t.sections.lv_v2_bestsellers.settings.collection,'all');
 assert.ok(t.sections.lv_video_edit.blocks);
 assert.equal(t.sections.lv_video_edit.disabled,true);
});
test('each catalog template uses an authoritative collection heading before native results',async()=>{
 for(const file of ['collection','collection.brand','collection.ingredient']){
   const t=await json('templates/'+file+'.json');
   assert.deepEqual(t.order.slice(0,2),['lv_catalog_heading','main']);
   assert.equal(t.sections.lv_catalog_heading.type,'lv-catalog-heading');
   assert.equal(t.sections.main.type,'main-collection');
   assert.ok(t.sections.main.blocks.filters);
 }
});
test('retail markup preserves native forms, accessible drawer controls and real product URLs',async()=>{
 const card=await read('snippets/lv-product-card.liquid');
 assert.match(card,/lv-retail-card-action/);
 assert.match(card,/{% form 'product', product/);
 assert.match(card,/chosen_variant\.quantity_rule\.min/);
 assert.match(card,/data-lv-quick-view/);
 const shell=await read('snippets/lv-side-menu.liquid');
 assert.ok(shell.includes('lv-page-nav-grid')); assert.ok(shell.indexOf('lv-sm-shortcuts')<shell.indexOf('lv-page-nav-grid'));
 assert.match(shell,/aria-labelledby="lv-menu-title"/);
 const layout=await read('layout/theme.liquid');
 assert.match(layout,/lavishta-retail\.css/);
 assert.match(layout,/content_for_layout/);
 assert.match(layout,/render 'cart-drawer'/);
 const preview=await read('scripts/render-preview.mjs');
 assert.match(preview,/lavishta-retail\.css/);
});

test('V6 retail components use live Shopify media and preserve native navigation',async()=>{
 const hero=await read('sections/lv-hero.liquid');
 assert.match(hero,/lv-v6-campaign-grid--split/);
 assert.match(hero,/side_collection.products/);
 assert.match(hero,/image_url/);
 assert.match(hero,/data-lv-hero-slide/);
 const card=await read('snippets/lv-product-card.liquid');
 assert.match(card,/lv-v6-price-row/);
 assert.match(card,/name: 'plus'/);
 assert.match(card,/aria-label=/);
 const native=await read('snippets/product-card.liquid');
 assert.match(native,/render 'quick-add'/);
 const config=await json('config/settings_data.json');
 assert.equal(config.current.lv_mobile_navigation,false);
 assert.equal(config.current.lv_section_motion,true);
 const css=await read('assets/lavishta-retail.css');
 for(const selector of ['lv-v6-campaign-grid','lv-retail-native-card','lv-pdp-title','lv-retail-cart','lv-retail-footer','lv-retail-ingredient','lv-v6-mobile-search'])assert.ok(css.includes(selector));
});
test('rail progress is bounded, direction-independent and safe without overflow',async()=>{
 const {railProgress}=await import('../assets/lavishta-retail.js');
 assert.equal(railProgress(0,100,100),0);
 assert.equal(railProgress(100,300,100),.5);
 assert.equal(railProgress(-100,300,100),.5);
 assert.equal(railProgress(300,300,100),1);
});
