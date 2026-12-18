import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {basename} from 'node:path';
import {fileURLToPath} from 'node:url';
import {parse} from 'jsonc-parser';
import {Liquid} from 'liquidjs';
const read=p=>readFile(new URL('../'+p,import.meta.url),'utf8');
const json=async p=>parse(await read(p));
test('retail homepage places campaigns and catalog discovery ahead of optional sections',async()=>{
 const t=await json('templates/index.json');
 const active=t.order.filter(id=>!t.sections[id].disabled);
 for(const id of ['lv_campaign_gallery','lv_offers_rail','categories','discover','brands'])assert.ok(active.includes(id));
 assert.equal(active[0],'lv_campaign_gallery');
 assert.ok(active.indexOf('categories') < active.indexOf('discover'));
 assert.ok(active.indexOf('discover') < active.indexOf('brands'));
 const gallery=t.sections.lv_campaign_gallery;
 assert.equal(gallery.type,'lv-home-campaign-gallery');
 const [hero,...campaigns]=gallery.block_order;
 assert.equal(gallery.blocks[hero].type,'brand_hero');
 assert.equal(gallery.blocks[hero].settings.link,'/collections/all');
 assert.equal(gallery.blocks[hero].settings.alt,'“Is it original?” Always.');
 assert.ok(gallery.blocks[hero].settings.cta.trim());
 const message=await read('assets/lv-authenticity-message.svg');
 assert.deepEqual([...message.matchAll(/aria-label="([^"]+)"/g)].map(match=>match[1]),['“Is it original?”','Always.']);
 assert.doesNotMatch(message,/mark-|200\+/);
 assert.deepEqual(campaigns,['gift_card','kbeauty','makeup','offers','sets']);
 const gift=gallery.blocks.gift_card.settings;
 assert.equal(gift.heading,'Her wishlist. Your treat.');
 assert.equal(gift.lead,'lavishta-gift-card');
 assert.equal(gift.link,'shopify://products/'+gift.lead);
 assert.equal(gift.cta,'Shop gift cards');
 const section=await read('sections/lv-home-campaign-gallery.liquid');
 const schema=JSON.parse(section.split('{% schema %}')[1].split('{% endschema %}')[0]);
 assert.ok(schema.max_blocks>=gallery.block_order.length);
 assert.ok(campaigns.every(id=>gallery.blocks[id].settings.lead && gallery.blocks[id].settings.link));
 assert.ok(t.sections.lv_social_photos.block_order.length>0);
 const { lv_reviews_spotlight: reviews, lv_trusted_customers: stories, lv_press_quotes: press } = t.sections;
 assert.ok(reviews.block_order.every(id=>reviews.blocks[id].settings.product));
 assert.deepEqual(stories.block_order.map(id=>stories.blocks[id].settings.story_key),['experience_zone','beauty_finds']);
 assert.ok(press.block_order.every(id=>press.blocks[id].settings.source && press.blocks[id].settings.product));
 const shelf=t.sections.discover;
 assert.equal(shelf.settings.stacked_shelves,true);
 assert.deepEqual(shelf.block_order.slice(0,3),['best_sellers','trending_now','selling_fast']);
 assert.ok(active.indexOf('brands') < active.indexOf('lv_new_arrivals'));
 const arrivals=t.sections.lv_new_arrivals;
 assert.equal(arrivals.settings.stacked_shelves,true);
 assert.equal(shelf.settings.product_limit,8);
 assert.equal(arrivals.settings.product_limit,8);
 assert.equal(shelf.blocks.best_sellers.settings.collection,'best-sellers');
 assert.equal(shelf.blocks.selling_fast.settings.low_stock_only,true);
 assert.equal(arrivals.blocks.new_arrivals.settings.collection,'new-arrivals');
 assert.ok(t.order.length <= 25, 'Homepage must fit the Shopify template section limit');
 const reels=t.sections.lv_video_edit;
 const reelBlock=reels.blocks[reels.block_order[0]];
 assert.equal(reels.type,'lv-vizup-reels');
 assert.equal(reelBlock.settings.heading,'Watch & Buy');
 assert.equal(reelBlock.settings.playlist_handle,'lavishta-watch-buy');
 assert.equal(reelBlock.settings.watch_buy,true);
 assert.equal(t.sections.lv_brand_reels.settings.heading,'From Lavishta');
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
test('compact homepage shelves promote distinct categories and keep available products first', async () => {
 const sources = {
   'lv-pdp-category.liquid': await read('snippets/lv-pdp-category.liquid'),
   'lv-product-card.liquid': '<a href="{{ product.url }}">{{ product.title }}</a>',
 };
 const fs = new Liquid().options.fs;
 const engine = new Liquid({
   root: fileURLToPath(new URL('../snippets/', import.meta.url)),
   extname: '.liquid',
   fs: {
     ...fs,
     exists: async name => Object.hasOwn(sources, basename(name)),
     readFile: async name => sources[basename(name)].replace(/{%-? doc -?%}[\s\S]*?{%-? enddoc -?%}/g, ''),
   },
 });
 engine.registerFilter('t', key => key);
 const products = [
   ['cleanser', 'Cleanser', true],
   ['toner', 'Toner', true],
   ['serum', 'Face Serum', true],
   ['sold-out', 'Beauty Tool', false],
   ['lipstick', 'Lipstick', true],
   ['shampoo', 'Shampoo', true],
   ['perfume', 'Perfume', true],
 ].map(([title, type, available], id) => ({ id: id + 1, title, type, available, url: '/products/' + title }));
 const source = (await read('snippets/lv-home-collection-shelves.liquid'))
   .replace(/{%-? doc -?%}[\s\S]*?{%-? enddoc -?%}/g, '');
 const render = async (product_limit, handle = 'home', collections = {}) => {
   const html = await engine.parseAndRender(source, {
     collection_blocks: [{ id: 'collection', settings: { collection: { handle, products } } }],
     collections,
     section_id: 'home',
     shelf_settings: { available_first: true, product_limit },
   });
   return [...html.matchAll(/href="\/products\/([^"]+)"/g)].map(match => match[1]);
 };
 assert.deepEqual(await render(4), ['cleanser', 'lipstick', 'shampoo', 'perfume']);
 assert.deepEqual(await render(8), ['cleanser', 'lipstick', 'shampoo', 'perfume', 'toner', 'serum', 'sold-out']);
 assert.deepEqual(await render(8, 'best-sellers', {
   'trending-now': { products: [products[0], products[4]] },
 }), ['toner', 'shampoo', 'perfume', 'serum', 'sold-out']);
});
function withLinkedArtwork(collection, image) {
 return {...collection,metafields:{custom:{
  lavishta_collection_artwork:{value:{image:{value:image}}},
 }}};
}
test('collection shortcuts prefer linked Metaobject artwork then preserve existing fallbacks',async()=>{
 const engine=new Liquid();
 engine.registerFilter('image_url',image=>image);
 engine.registerFilter('image_tag',src=>'<img src="'+src+'" alt="">');
 engine.registerTag('render',{render:()=>'<span class="curated-packshot"></span>'});
 const source=(await read('snippets/lv-collection-shortcut.liquid')).replace(/{% doc %}[\s\S]*?{% enddoc %}/,'');
 const category={title:'Cleansers',url:'/collections/cleansers',image:'/assigned.webp',products:[{featured_image:'/product.webp'}]};
 const linked=await engine.parseAndRender(source,{
  category:withLinkedArtwork(category,'/metaobject.webp'),image:'/override.webp',packshot:'cleansers',
 });
 assert.match(linked,/src="\/metaobject.webp"/);
 assert.match(linked,/lv-collection-overview__art--assigned/);
 assert.doesNotMatch(linked,/override.webp|assigned.webp|curated-packshot|product.webp/);
 const assigned=await engine.parseAndRender(source,{category,packshot:'cleansers'});
 assert.match(assigned,/src="\/assigned.webp"/);
 assert.match(assigned,/lv-collection-overview__art--assigned/);
 assert.doesNotMatch(assigned,/curated-packshot|product.webp/);
 const override=await engine.parseAndRender(source,{category,image:'/override.webp',packshot:'cleansers'});
 assert.match(override,/src="\/override.webp"/);
 assert.doesNotMatch(override,/assigned.webp|curated-packshot/);
 const missing=await engine.parseAndRender(source,{category:{...category,image:undefined}});
 assert.doesNotMatch(missing,/<img|product.webp/);
 const fallback=await engine.parseAndRender(source,{category:{...category,image:undefined},packshot:'cleansers'});
 assert.match(fallback,/curated-packshot/);
});
test('selling fast checks total tracked stock and ignores products that can oversell',async()=>{
 const engine=new Liquid();
 const source=(await read('snippets/lv-verified-low-stock-count.liquid')).replace(/{% doc %}[\s\S]*?{% enddoc %}/,'');
 const variant=(inventory_quantity,settings={})=>({inventory_quantity,inventory_management:'shopify',inventory_policy:'deny',available:inventory_quantity>0,...settings});
 const product=(variants,settings={})=>({available:true,variants,variants_count:variants.length,...settings});
 const products=[
  product([variant(2),variant(3),variant(0)]),
  product([variant(2),variant(4)]),
  product([variant(3,{inventory_policy:'continue'})]),
  product([variant(3,{inventory_management:null})]),
  product([variant(0)]),
  product([variant(3)],{variants_count:51}),
  product([variant(1)],{available:false}),
 ];
 const count=await engine.parseAndRender(source,{collection:{products}});
 assert.equal(count.trim(),'1');
});
test('collection headers show assigned artwork and honor the editorial opt-out',async()=>{
 const engine=new Liquid();
 engine.registerFilter('image_url',image=>image);
 engine.registerFilter('image_tag',(src,...options)=>'<img src="'+src+'" '+JSON.stringify(options)+'>');
 engine.registerTag('render',{render:()=>''});
 const source=(await read('snippets/lv-collection-overview.liquid'))
  .replace(/{% doc %}[\s\S]*?{% enddoc %}/,'').split('{% style %}')[0];
 const context={collection:{title:'Makeup',handle:'makeup',image:'/collection-cover.webp'},section:{settings:{}},template:{suffix:''}};
 const linked=await engine.parseAndRender(source,{...context,collection:withLinkedArtwork(context.collection,'/metaobject-cover.webp')});
 assert.match(linked,/src="\/metaobject-cover.webp"/);
 assert.doesNotMatch(linked,/src="\/collection-cover.webp"/);
 const standard=await engine.parseAndRender(source,context);
 assert.match(standard,/src="\/collection-cover.webp"/);
 assert.match(standard,/lv-collection-overview__cover/);
 const editorial=await engine.parseAndRender(source,{...context,collection:withLinkedArtwork(context.collection,'/metaobject-cover.webp'),section:{settings:{layout:'image_cards',show_collection_image:false}}});
 assert.doesNotMatch(editorial,/<img/);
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
 const locale=await json('locales/en.default.json');
 engine.registerFilter('t',key=>key.split('.').reduce((obj,part)=>obj?.[part],locale) ?? key);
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
 assert.match(card,/render 'lv-card-purchase'/);
 const purchase=await read('snippets/lv-card-purchase.liquid');
 assert.match(purchase,/{% form 'product', product/);
 assert.match(purchase,/variant\.quantity_rule\.min/);
 assert.match(purchase,/data-lv-quick-view/);
 const shell=await read('snippets/lv-side-menu.liquid');
 assert.match(shell,/id="lv-sm-home"/);
 assert.match(shell,/render 'lv-side-menu-row', title: more_label, panel: 'lv-sm-shop'/);
 assert.match(await read('snippets/lv-side-menu-row.liquid'),/data-lv-sm-push="{{ panel \| escape }}"/);
 assert.match(shell,/id="lv-sm-collections"/);
 assert.match(shell,/aria-labelledby="lv-menu-title"/);
 const layout=await read('layout/theme.liquid');
 assert.match(layout,/lv-shared-styles/);
 assert.match(layout,/content_for_layout/);
 assert.match(layout,/render 'cart-drawer'/);
 const preview=await read('scripts/render-preview.mjs');
 assert.match(preview,/renderFixture\('lv-shared-styles'/);
 assert.match(preview,/renderFixture\('lv-route-styles'/);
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
 assert.match(card,/name: 'eye'/);
 assert.match(card,/aria-label=/);
 const native=await read('snippets/product-card.liquid');
 assert.match(native,/render 'lv-card-purchase'/);
 const purchase=await read('snippets/lv-card-purchase.liquid');
 assert.match(purchase,/icon-add-to-cart\.svg/);
 assert.match(purchase,/render 'quick-add'/);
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
