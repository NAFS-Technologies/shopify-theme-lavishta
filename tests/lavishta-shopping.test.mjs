import test from 'node:test';
import assert from 'node:assert/strict';
import {catalogURLKey,catalogReturn,canRestoreAnchor,undoLine,sameMediaOrder,pointFromCenter} from '../assets/lavishta-shopping-model.js';
import {readFile} from 'node:fs/promises';
const url='https://lavishta.test/bn/collections/all?filter.p.vendor=QA&sort_by=price-ascending&page=2';
test('catalog return uses clicked card page, not last prefetched page, preserving filters and locale',()=>{
  const result=catalogReturn(url,'1234',4,-20);
  assert.equal(new URL(result.url).searchParams.get('page'),'4');
  assert.equal(new URL(result.url).searchParams.get('sort_by'),'price-ascending');
  assert.equal(new URL(result.url).pathname,'/bn/collections/all');
  assert.equal(result.anchor.offset,-20);
  assert.equal(canRestoreAnchor(result.anchor,url),true);
  assert.equal(canRestoreAnchor(result.anchor,url.replace('vendor=QA','vendor=Other')),false);
  assert.equal(new URL(catalogReturn(url,'1234',1,0).url).searchParams.has('page'),false);
  assert.equal(catalogReturn(url,'bad',2,0),null);
});
test('catalog key is stable across pagination and query order',()=>{
  assert.equal(catalogURLKey(url),catalogURLKey('https://lavishta.test/bn/collections/all?sort_by=price-ascending&page=6&filter.p.vendor=QA'));
});
test('undo eligibility is fail closed for nested, missing or malformed line information',()=>{
  const row={dataset:{lvUndoVariant:'1234',lvUndoQuantity:'2'}};
  assert.deepEqual(undoLine(row),{id:'1234',quantity:2});
  assert.equal(undoLine(row,true),null);
  assert.equal(undoLine({dataset:{lvUndoVariant:'1234',lvUndoQuantity:'0'}}),null);
  assert.equal(undoLine({dataset:{lvUndoVariant:'1234',lvUndoQuantity:'1.5'}}),null);
  assert.equal(undoLine(null),null);
});
test('unchanged gallery media remains in place and changed order is distinct',()=>{
  assert.equal(sameMediaOrder(['1','2'],['1','2']),true);
  assert.equal(sameMediaOrder(['1','2'],['2','1']),false);
  assert.equal(sameMediaOrder([],[]),false);
  assert.deepEqual(pointFromCenter(110,210,{left:10,top:60,width:200,height:300}),{x:0,y:0});
});
test('native commerce integration retains real Shopify eligibility and confirmed mutation contract',async()=>{
  const read=p=>readFile(new URL('../'+p,import.meta.url),'utf8');
  const [cart,liquid,variants,form,zoom,layout]=await Promise.all(['assets/component-cart-items.js','snippets/cart-products.liquid','assets/variant-picker.js','assets/product-form.js','assets/zoom-dialog.js','layout/theme.liquid'].map(read));
  assert.match(cart,/await this\.updateQuantity\(\{line,quantity:0,action:'clear'\}\)/);
  assert.match(cart,/result\.items\.some/);
  assert.match(liquid,/item\.properties == blank and item\.selling_plan_allocation == blank and item\.item_components\.size == 0 and item\.parent_relationship\.parent == blank and item\.product\.gift_card\? != true/);
  assert.match(liquid,/item\.properties == blank and item\.selling_plan_allocation == blank .+item\.product\.variants\.size > 1/);
  assert.match(cart,/original\.quantity !== quantity/);
  assert.match(cart,/String\(item\.variant_id\) === variant/);
  assert.match(variants,/controller !== this\.#abortController/);
  assert.match(variants,/lvVariantRetry/);
  assert.match(form,/this\.refs\.variantId\.value = ''/);
  assert.match(zoom,/this\.#highResImagesPending/);
  assert.match(layout,/request\.page_type == 'collection' or request\.page_type == 'search'/);
});
