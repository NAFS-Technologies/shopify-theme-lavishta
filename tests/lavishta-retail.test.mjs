import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {parse} from 'jsonc-parser';
import {Liquid} from 'liquidjs';
const read=p=>readFile(new URL('../'+p,import.meta.url),'utf8');
const json=async p=>parse(await read(p));
test('retail homepage places browsing and products first and preserves configured sections',async()=>{
 const t=await json('templates/index.json');
 assert.deepEqual(t.order.filter(id=>!t.sections[id].disabled),[
   'hero','discover','lv_inline_heading','lv_home_story_stack','categories','lv_offers_rail',
   'lv_reviews_spotlight','lv_pinned_edit','lv_press_quotes','brands','lv_ingredient_links',
   'lv_video_edit','lv_trusted_customers','lv_brand_reels','lv_shoppable_edit','lv_home_collection_tabs',
   'lv_home_faq','lv_social_photos','lv_home_destinations'
 ]);
 assert.equal(t.sections.lv_pinned_edit.settings.collection,'lavishta-skincare');
 assert.equal(t.sections.lv_social_photos.block_order.length,4);
 const { lv_reviews_spotlight: reviews, lv_trusted_customers: stories, lv_press_quotes: press } = t.sections;
 assert.ok(reviews.block_order.every(id=>reviews.blocks[id].settings.product));
 assert.deepEqual(stories.block_order.map(id=>stories.blocks[id].settings.story_key),['experience_zone','beauty_finds']);
 assert.ok(press.block_order.every(id=>press.blocks[id].settings.source && press.blocks[id].settings.product));
 const firstTab=t.sections.discover.blocks[t.sections.discover.block_order[0]];
 assert.equal(firstTab.settings.collection,'lavishta-new-arrivals');
 assert.ok(t.order.length < 25, 'Shopify editor must have room to add a homepage section');
 const videoSection=t.sections.lv_video_edit;
 const videoBlock=videoSection.blocks[videoSection.block_order[0]];
 assert.equal(videoSection.type,'lv-vizup-reels');
 assert.match(videoBlock.type,/^shopify:\/\/apps\/vizup-videos\/blocks\/videos-block\//);
 assert.equal(videoBlock.settings.videoc_widget_id,'Lavishta makeup reels');
 const brandReels=t.sections.lv_brand_reels;
 const brandBlock=brandReels.blocks[brandReels.block_order[0]];
 assert.equal(brandReels.type,'lv-vizup-reels');
 assert.equal(brandReels.settings.heading,'From Lavishta');
 assert.match(brandBlock.type,/^shopify:\/\/apps\/vizup-videos\/blocks\/grid-block\//);
 assert.equal(brandBlock.settings.sg_grid_id,'Lavishta behind the scenes');
 const edit=t.sections.lv_shoppable_edit;
 assert.equal(edit.type,'lv-shoppable-image');
 assert.ok(edit.settings.image);
 assert.ok(edit.block_order.every(id=>edit.blocks[id].settings.product));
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
test('search breadcrumbs escape the translated summary once',async()=>{
 const engine=new Liquid();
 engine.registerFilter('t',key=>key);
 const source=(await read('snippets/lv-breadcrumbs.liquid')).replace(/{% doc %}[\s\S]*?{% enddoc %}/,'');
 const html=await engine.parseAndRender(source,{
  request:{page_type:'search',locale:{iso_code:'en'}},
  routes:{root_url:'/'},
  search_summary:'6 results for &#34;lip &amp; gloss&#34; <img src=x>'
 });
 assert.match(html,/data-lv-search-summary-text role="status">6 results for &#34;lip &amp; gloss&#34; &lt;img src=x&gt;<\/span>/);
 assert.doesNotMatch(html,/<img/);
});
test('account navigation hides aliases of the account link and keeps real reorder destinations',async()=>{
 const engine=new Liquid();
 engine.registerFilter('t',key=>key);
 const source=(await read('snippets/lv-account-discovery.liquid')).replace(/{% doc %}[\s\S]*?{% enddoc %}/,'');
 const origin='https://example.test';
 const context={
  shop:{customer_accounts_enabled:true},
  routes:{account_url:'/bn/account'},
  request:{origin,locale:{iso_code:'en'}},
  pages:{'account-hub':{url:'/pages/account-hub'}},
  links_only:true
 };
 for(const url of ['/account','/bn/account',origin+'/bn/account']){
  const result=await engine.parseAndRender(source,{...context,settings:{lv_account_reorder_url:url}});
  assert.match(result,/href="\/pages\/account-hub"/);
  assert.doesNotMatch(result,/Reorder previous purchases|<ul/);
 }
 const result=await engine.parseAndRender(source,{...context,settings:{lv_account_reorder_url:'/bn/account/orders'}});
 assert.match(result,/href="\/bn\/account\/orders">Reorder previous purchases/);
});
test('footer falls back to published help pages and keeps Instagram reachable without valid gallery images',async()=>{
 const engine = new Liquid();
 engine.registerFilter('t',key=>key);
 engine.registerTag('render',{render:()=>''});
 const source = (await read('sections/lv-footer.liquid')).split('{% stylesheet %}')[0].replace(/{% form 'customer'[\s\S]*?{% endform %}/,'');
 const published_at = '2026-01-01';
 const context = {
  pages: {
   contact: {title:'Draft contact',url:'/pages/draft'},
   'contact-us': {title:'Contact & support',url:'/bn/pages/contact-us',published_at},
   faq: {title:'FAQ',url:'/bn/pages/faq',published_at},
  },
  request:{origin:'https://example.test'},
  routes:{account_url:'/bn/account',search_url:'/bn/search',all_products_collection_url:'/bn/collections/all'},
  section:{blocks:[{settings:{}}],settings:{instagram:'https://www.instagram.com/lavishta.bd/'}},
 };
 const fallback = await engine.parseAndRender(source,context);
 assert.match(fallback,/href="\/bn\/pages\/contact-us">Contact &amp; support/);
 assert.match(fallback,/href="\/bn\/pages\/faq">FAQ/);
 assert.doesNotMatch(fallback,/\/pages\/draft|lv-purevea-footer__gallery/);
 assert.match(fallback,/class="lv-social-links">\s*<a href="https:\/\/www\.instagram\.com\/lavishta\.bd\/"/);
 const configured = await engine.parseAndRender(source,{
  ...context,
  section:{...context.section,settings:{help_menu:{links:[{title:'Order help',url:'/bn/pages/order-help'}]}}},
 });
 assert.match(configured,/href="\/bn\/pages\/order-help">Order help/);
 assert.doesNotMatch(configured,/\/pages\/(contact-us|faq)/);
});
test('retail markup preserves native forms, accessible drawer controls and real product URLs',async()=>{
 const card=await read('snippets/lv-product-card.liquid');
 assert.match(card,/lv-retail-card-action/);
 assert.match(card,/{% form 'product', product/);
 assert.match(card,/chosen_variant\.quantity_rule\.min/);
 assert.match(card,/data-lv-quick-view/);
 const shell=await read('snippets/lv-side-menu.liquid');
 assert.match(shell,/id="lv-sm-home"/);
 assert.match(shell,/render 'lv-side-menu-row', title: shop_label, panel: 'lv-sm-shop'/);
 assert.match(await read('snippets/lv-side-menu-row.liquid'),/data-lv-sm-push="{{ panel \| escape }}"/);
 assert.match(shell,/id="lv-sm-collections"/);
 assert.match(shell,/aria-labelledby="lv-menu-title"/);
 const layout=await read('layout/theme.liquid');
 assert.match(layout,/lv-shared-styles/);
 assert.match(layout,/content_for_layout/);
 assert.match(layout,/render 'cart-drawer'/);
 const preview=await read('scripts/render-preview.mjs');
 assert.match(preview,/style-manifest\.json/);
});

test('V6 retail components use live Shopify media and preserve native navigation',async()=>{
 const hero=await read('sections/lv-hero.liquid');
 assert.match(hero,/lv-v6-campaign-grid--split/);
 assert.match(hero,/side_collection.products/);
 assert.match(hero,/image_url/);
 assert.match(hero,/data-lv-hero-slide/);
 assert.match(hero,/<source media="\(max-width: {% if immersive_layout %}767{% else %}749{% endif %}px\)"/);
 const card=await read('snippets/lv-product-card.liquid');
 assert.match(card,/lv-v6-price-row/);
 assert.match(card,/icon-add-to-cart\.svg/);
 assert.match(card,/name: 'search'/);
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
