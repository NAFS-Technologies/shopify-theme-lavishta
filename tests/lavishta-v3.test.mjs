import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {parse} from 'jsonc-parser';
const read=p=>readFile(new URL('../'+p,import.meta.url),'utf8');
const json=async p=>parse(await read(p));
test('home retains optional features around the editorial campaign',async()=>{
 const t=await json('templates/index.json');
 const hero=t.sections.hero;
 assert.equal(hero.type,'lv-hero');
 assert.equal(hero.settings.show_side_campaign,false);
 assert.ok(hero.settings.visible_slides>=1 && hero.settings.visible_slides<=hero.block_order.length);
 assert.ok(hero.block_order.every(id=>hero.blocks[id].settings.heading));
 assert.equal(t.sections.lv_home_story_stack.type,'lv-home-editorial-stack');
 for(const id of ['routine','lv_timed_campaign','lv_v2_store'])assert.equal(t.sections[id].disabled,true);
 assert.ok(Object.keys(t.sections).length<=25);
 assert.ok(t.sections.categories.blocks);assert.equal(t.sections.categories.settings.image_style,'photos');
});
test('PDP prioritizes purchase and retains merchant metadata, reviews and native checkout',async()=>{
 const t=await json('templates/product.json'),p=t.sections.main.blocks['product-details'];
 assert.ok(p.block_order.indexOf('buy_buttons_eYQEYi')<p.block_order.indexOf('lv_beauty_facts'));
 assert.equal(p.blocks.lv_beauty_facts.settings.show_ingredients,false);
 assert.ok(p.blocks.buy_buttons_eYQEYi.blocks['add-to-cart']);assert.ok(p.blocks.buy_buttons_eYQEYi.blocks['accelerated-checkout']);
 assert.ok(t.sections.lv_product_apps);assert.notEqual(t.sections.lv_complementary.disabled,true);
 const reels=t.sections.lv_product_reels;
 assert.ok(t.order.indexOf('beauty_details') < t.order.indexOf('lv_product_reels'));
 const reelBlock=reels.blocks[reels.block_order[0]];
 assert.match(reelBlock.type,/^shopify:\/\/apps\/reeltap-for-lavishta\/blocks\/watch-shop\//);
 assert.equal(reelBlock.settings.watch_buy,true);
 assert.equal(reelBlock.settings.current_product_only,true);
 const [details, facts, categoryDetails]=await Promise.all(['sections/lv-beauty-details.liquid','snippets/lv-pdp-decision-specs.liquid','snippets/lv-pdp-category-details.liquid'].map(read));
 assert.match(details,/render 'lv-pdp-category-details'/);
 assert.match(facts,/assign fact = beauty\[key\]/);
 const fields=facts.match(/assign fields = '([^']+)'/)[1].split(',');
 for(const locale of ['en.default','bn']){
   const {lavishta:{specs}}=await json('locales/'+locale+'.json');
   assert.ok(fields.includes('skin_types')&&fields.includes('concerns'));
   for(const field of fields)assert.equal(typeof specs[field.replace('-','_')],'string',field);
 }
 for(const key of ['key_ingredients','ingredients','how_to_use'])assert.ok(categoryDetails.includes('beauty.'+key+'.value'));
});
test('native catalog remains authoritative and compact BDT formatting is currency-scoped',async()=>{
 const [card,price,money,listing,search,purchase]=await Promise.all(['snippets/lv-product-card.liquid','snippets/price.liquid','snippets/lv-money.liquid','templates/collection.json','templates/search.json','snippets/lv-card-purchase.liquid'].map(read));
 assert.match(card,/chosen_variant.available and product.variants_count == 1/);assert.match(card,/product.gift_card\? == false/);assert.match(purchase,/variant\.quantity_rule\.min/);
 assert.match(money,/currency == 'BDT'/);assert.match(money,/money_without_trailing_zeros/);assert.match(money,/amount \| money -/);assert.match(price,/with_currency: use_currency/);assert.match(money,/amount \| money_with_currency/);
 for(const raw of [listing,search]){const t=parse(raw);assert.equal(t.sections.main.blocks.filters.settings.filter_style,'horizontal');assert.equal(t.sections.main.settings.mobile_product_card_size,'small');}
});
