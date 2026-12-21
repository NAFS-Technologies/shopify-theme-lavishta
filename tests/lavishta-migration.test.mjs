import { runInNewContext } from 'node:vm';
import test from 'node:test';
import assert from 'node:assert/strict';
import { Liquid } from 'liquidjs';
import { readFile } from 'node:fs/promises';
const liquid = new Liquid({jsTruthy:false});
liquid.registerFilter('structured_data', item => JSON.stringify(item.graph).replaceAll('/', '\\/'));
liquid.registerFilter('url_for_vendor', s => '/collections/vendors?q=' + encodeURIComponent(s));
liquid.registerFilter('handleize', s => s.toLowerCase().replace(/'/g,'').replace(/[^a-z0-9]+/g,'-'));
liquid.registerFilter('t', key => key);
async function render(name, ctx) {
  const source = await readFile(new URL('../snippets/lv-'+name+'.liquid',import.meta.url),'utf8');
  return (await liquid.parseAndRender(source.replace(/{% doc %}[\s\S]*?{% enddoc %}/g,''),ctx)).trim();
}
test('brand links resolve to published collections and otherwise use native vendor pages',async()=>{
  for (const [brand,key] of [['CeraVe','cerave'],['Mac','mac'],['Makeup Revolution','revolution'],['KSecret','ksecret-seoul'],["I'm From",'im-from']]) {
    const url='/collections/brand-'+key;
    assert.equal(await render('brand-destination',{brand,collections:{['brand-'+key]:{url}}}),url);
  }
  assert.equal(await render('brand-destination',{brand:'New Brand',collections:{}}),'/collections/vendors?q=New%20Brand');
});
test('brand links support renamed collections and retain prefixed handles for category collisions', async () => {
  const collections = {
    '3w-clinic': { title: '3W CLINIC at Lavishta', url: '/collections/3w-clinic' },
    'ksecret-seoul': { title: 'KSecret at Lavishta', url: '/collections/ksecret-seoul' },
    'brand-essence': { title: 'Essence at Lavishta', url: '/collections/brand-essence' },
    essence: { title: 'Essences', url: '/collections/essence' },
    skincare: { title: 'Skincare', url: '/collections/skincare' },
  };
  const cases = [
    ['3W CLINIC', '/collections/3w-clinic'],
    ['KSecret', '/collections/ksecret-seoul'],
    ['Essence', '/collections/brand-essence'],
    ['Skincare', '/collections/vendors?q=Skincare'],
  ];
  for (const [brand, url] of cases) {
    assert.equal(await render('brand-destination', { brand, collections }), url);
  }
});
test('recover only verified browser paths even when Shopify request.path is nil',async()=>{
  const src=(await render('legacy-shop',{})).match(/<script>([\s\S]*?)<\/script>/)[1];
  for(const pathname of ['/shop/face/blush/','/shop/makeup/face/blush','/shop/face/blush/page/3/','/shop/missing','/shop/https://example.com','/other']){
    const link={},notice={hidden:true,querySelector:()=>link};
    let target;
    const location={pathname,search:'?ref=woo',hash:'#shade',replace:value=>{target=value}};
    runInNewContext(src,{window:{location},document:{querySelector:()=>notice,addEventListener(){}}});
    assert.equal(target,pathname.includes('/blush')?'/collections/blush?ref=woo#shade':undefined);
    assert.equal(link.href,target);
    assert.equal(notice.hidden,!target);
  }
});
test('preserve native IDs, prices, SKU, stock and existing variant descriptions',async()=>{
  const offers={'@type':'Offer',price:'650.00',priceCurrency:'BDT',availability:'OutOfStock'};
  const variant={'@id':'/products/sample?variant=1#variant','@type':'Product',name:'Neutral',offers,sku:'A-001'};
  const graph={'@type':'ProductGroup',description:'Group',hasVariant:[variant,{...variant,name:'Deep'}]};
  const item={graph,variants:graph.hasVariant,description:'<p>Shade "A" &amp; B</p>'};
  const result=JSON.parse(await render('product-schema',{item}));
  assert.deepEqual(result.hasVariant.map(({description,...v})=>v),graph.hasVariant);
  assert.ok(result.hasVariant.every(v=>v.description.includes('Shade "A"')));
  for(const original of [variant,{...graph,hasVariant:[{...variant,description:'Native'}]}]){
    assert.deepEqual(JSON.parse(await render('product-schema',{item:{...item,graph:original}})),original);
  }
});
test('Bangladesh shipping has one maximum, a distinct free threshold and a policy URL',async()=>{
  const shop={domain:'lavishta.com',name:'Lavishta',refund_policy:{url:'/policies/refund-policy'}};
  const settings={lv_free_shipping_enabled:true,lv_free_shipping_threshold:3000,lv_free_shipping_currency:'BDT'};
  const renderOrg=async()=>JSON.parse((await render('business-structured-data',{shop,settings})).match(/<script[^>]*>([\s\S]*?)<\/script>/)[1])['@graph'][1];
  const org=await renderOrg();
  const [paid,free]=org.hasShippingService.shippingConditions;
  assert.equal(paid.shippingRate.maxValue,120);
  assert.equal(paid.orderValue.maxValue,2999.99);
  assert.equal(free.orderValue.minValue,3000);
  assert.equal(free.shippingRate.value,0);
  assert.equal(org.hasMerchantReturnPolicy.merchantReturnLink,'https://lavishta.com/policies/refund-policy');
  settings.lv_free_shipping_enabled=false;
  assert.equal((await renderOrg()).hasShippingService,undefined);
});

test('omit only exact whitespace SKU fields, preserving offer identity and valid SKUs',async()=>{
  const variants=['A 001','A-001','A 001/2','A "B"'].map((sku,i)=>({'@type':'Product',sku,offers:{url:'?variant='+i}}));
  for(const graph of [variants[0],{'@type':'ProductGroup',hasVariant:variants}]){
    const item={graph,variants,description:''};
    const result=JSON.parse(await render('product-schema',{item}));
    assert.deepEqual(result,JSON.parse(JSON.stringify(graph,(k,v)=>k==='sku'&&v.includes(' ')?undefined:v)));
  }
});
