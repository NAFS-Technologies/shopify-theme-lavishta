import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {parse} from 'jsonc-parser';
const read=p=>readFile(new URL('../'+p,import.meta.url),'utf8');
const json=async p=>parse(await read(p));
test('home keeps the full section library but only enables the deliberate V3 retail composition',async()=>{
 const t=await json('templates/index.json');
 assert.equal(t.sections.hero.settings.layout,'banner');assert.equal(t.sections.hero.settings.visible_slides,1);assert.ok(t.sections.hero.block_order.length>=4);
 const enabled=t.order.filter(id=>!t.sections[id].disabled);assert.ok(enabled.length<=8);
 for(const id of ['discover','routine','concerns','recent','lv_v2_discovery','lv_ingredient_links','lv_offers_rail'])assert.equal(t.sections[id].disabled,true);
 assert.ok(t.sections.categories.blocks);assert.equal(t.sections.categories.settings.image_style,'icons');
});
test('PDP prioritizes purchase and retains merchant metadata, reviews and native checkout',async()=>{
 const t=await json('templates/product.json'),p=t.sections.main.blocks['product-details'];
 assert.ok(p.block_order.indexOf('buy_buttons_eYQEYi')<p.block_order.indexOf('lv_beauty_facts'));
 assert.equal(p.blocks.lv_beauty_facts.settings.show_ingredients,false);
 assert.ok(p.blocks.buy_buttons_eYQEYi.blocks['add-to-cart']);assert.ok(p.blocks.buy_buttons_eYQEYi.blocks['accelerated-checkout']);
 assert.ok(t.sections.lv_product_apps);assert.equal(t.sections.lv_complementary.disabled,false);
 const details=await read('sections/lv-beauty-details.liquid');for(const key of ['skin_types','concerns','key_ingredients','ingredients','how_to_use'])assert.ok(details.includes('beauty.'+key+'.value'));
});
test('native catalog remains authoritative and compact BDT formatting is currency-scoped',async()=>{
 const [card,price,money,listing,search]=await Promise.all(['snippets/lv-product-card.liquid','snippets/price.liquid','snippets/lv-money.liquid','templates/collection.json','templates/search.json'].map(read));
 assert.match(card,/chosen_variant.available and product.variants_count == 1/);assert.match(card,/product.gift_card\? == false/);assert.match(card,/chosen_variant.quantity_rule.min/);
 assert.match(money,/currency == 'BDT'/);assert.match(money,/money_without_trailing_zeros/);assert.match(money,/amount \| money -/);assert.match(price,/money_with_currency/);
 for(const raw of [listing,search]){const t=parse(raw);assert.equal(t.sections.main.blocks.filters.settings.filter_style,'vertical');assert.equal(t.sections.main.settings.mobile_product_card_size,'small');}
});
