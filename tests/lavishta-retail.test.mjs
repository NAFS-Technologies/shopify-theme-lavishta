import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {parse} from 'jsonc-parser';
const read=p=>readFile(new URL('../'+p,import.meta.url),'utf8');
const json=async p=>parse(await read(p));
test('retail homepage places browsing and products first and preserves configured sections',async()=>{
 const t=await json('templates/index.json');
 assert.deepEqual(t.order.filter(id=>!t.sections[id].disabled).slice(0,6),['hero','categories','lv_v2_bestsellers','lv_v2_new','brands','lv_v2_store']);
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
 assert.ok(shell.indexOf('class="lv-sm-shortcuts"')<shell.indexOf('class="lv-sm-list"'));
 assert.match(shell,/aria-labelledby="lv-menu-title"/);
 const layout=await read('layout/theme.liquid');
 assert.match(layout,/lavishta-retail\.css/);
 assert.match(layout,/content_for_layout/);
 assert.match(layout,/render 'cart-drawer'/);
 const preview=await read('scripts/render-preview.mjs');
 assert.match(preview,/lavishta-retail\.css/);
});
