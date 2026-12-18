import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {parse} from 'jsonc-parser';
import {openDisclosure} from '../assets/lavishta-pages.js';
const read=p=>readFile(new URL('../'+p,import.meta.url),'utf8');
test('dedicated page layout remains attached to Shopify native components',async()=>{
 const [pdp,cart,bag,collection,search,contact,layout]=await Promise.all(['snippets/product-information-content.liquid','sections/main-cart.liquid','snippets/lv-cart-page-layout.liquid','sections/main-collection.liquid','sections/search-results.liquid','sections/lv-contact.liquid','layout/theme.liquid'].map(read));
 assert.match(pdp,/lv-page-pdp-grid/);assert.match(pdp,/<product-component/);assert.match(pdp,/\{\{ product_details \}\}/);
 assert.match(cart,/render 'cart-items-component'/);assert.match(cart,/render 'lv-cart-page-layout'.*cart_is_empty: cart.empty\?/);
 for(const id of ['cart-page-items','cart-page-title','cart-page-summary']) assert.equal(cart.split(`id: '${id}'`).length,2,id);
 assert.match(await read('assets/component-cart-items.js'),/morphSection\(this.sectionId, sectionHTML/);
 assert.match(bag,/cart-page__summary/);assert.match(bag,/unless cart_is_empty/);
 assert.match(collection,/render 'lv-catalog-shortcuts'/);assert.match(collection,/content_for 'block'/);
 assert.match(search,/<results-list/);
 assert.match(search,/content_for 'block', type: 'filters', id: 'filters', results: search/);
 assert.match(search,/render 'product-grid'/);
 assert.match(contact,/{% form 'contact'/);assert.match(contact,/contact\[email\]/);
 assert.match(layout,/lv-shared-styles/);assert.match(layout,/lavishta-pages\.js/);
});
test('page templates preserve configured sections and mobile catalog controls',async()=>{
 const contact=parse(await read('templates/page.contact.json'));
 assert.equal(contact.sections[contact.order[0]].type,'lv-contact');
 const hub=parse(await read('templates/page.account-hub.json'));
 assert.equal(hub.sections[hub.order[0]].type,'lv-account-hub');
 for(const name of ['collection','collection.brand','collection.ingredient','search']){
  const t=parse(await read('templates/'+name+'.json'));assert.equal(t.sections.main.settings.full_width_on_mobile,false);
  assert.ok(t.sections.main.blocks.filters);
 }
});
test('disclosure jump opens and focuses only the requested native detail',()=>{
 let focus=0,scroll=0;
 const details={tagName:'DETAILS',open:false,querySelector:()=>({focus:()=>focus++}),scrollIntoView:()=>scroll++};
 const root={getElementById:id=>id==='details'?details:null};
 assert.equal(openDisclosure({getAttribute:()=> '#details'},root),true);assert.equal(details.open,true);assert.equal(focus,1);assert.equal(scroll,1);
 assert.equal(openDisclosure({getAttribute:()=> '/products/example'},root),false);
 assert.equal(openDisclosure({getAttribute:()=> '#missing'},root),false);
});
