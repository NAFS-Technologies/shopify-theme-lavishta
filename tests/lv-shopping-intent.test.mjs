import test from 'node:test';
import assert from 'node:assert/strict';
import {shoppingQuery, shoppingURL} from '../assets/lv-search-intent.js';

test('Bangla, common spacing, budget ceilings and shade codes', () => {
  for (const term of ['সানস্ক্রিন','সানস্ক্রীন','সান স্ক্রিন','sun screen']) {
    assert.equal(shoppingQuery(term).q, 'sunscreen');
  }
  for (const term of ['লিপস্টিক ৫০০ টাকার নিচে', 'lipstick under 500', 'under ৳500 lipstick']) {
    assert.deepEqual(shoppingQuery(term), {q:'lipstick', maximum:'499.99'});
  }
  assert.deepEqual(shoppingQuery('lipstick up to Tk 1,000'), {q:'lipstick',maximum:'1000'});
  assert.deepEqual(shoppingQuery('সিরাম ৮০০ টাকার মধ্যে'), {q:'serum',maximum:'800'});
  for(const term of ['COSRX 96','SPF 50','under eye cream','MAC 502','under 500','title:"sun screen"']) {
    assert.equal(shoppingURL('https://example.com/search', term),undefined);
  }
  const url = shoppingURL('https://example.com/bn/search?type=product&sort_by=price-ascending&page=2','lipstick under 500');
  assert.equal(url.pathname, '/bn/search');
  assert.equal(url.searchParams.get('filter.v.price.lte'),'499.99');
  assert.equal(url.searchParams.get('sort_by'),'price-ascending');
  assert.equal(url.searchParams.has('page'),false);
});
