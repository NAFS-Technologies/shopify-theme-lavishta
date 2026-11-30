import test from 'node:test';
import assert from 'node:assert/strict';
import { normalizeFacetText, facetMatches, buildDiscoveryURL, isFinderFilter } from '../assets/lavishta-experience-model.js';

test('facet search ignores case, extra whitespace and accents without changing native values', () => {
  assert.equal(normalizeFacetText('  CÉRAve  '), 'cerave');
  assert.equal(facetMatches('La Roche-Posay', 'roche la'), true);
  assert.equal(facetMatches('SKIN1004', 'skin 1004'), true);
  assert.equal(facetMatches('Niacinamide', 'retinol'), false);
  assert.equal(facetMatches('50 ml', ''), true);
});
test('discovery URL preserves actual native filter values and locale path', () => {
  const target = buildDiscoveryURL('/bn/collections/skincare?page=3&filter.p.vendor=Old&sort_by=best-selling', [
    ['filter.p.m.lavishta.concerns', 'Dark Spots'], ['filter.v.price.lte', '1500'],
    ['filter.p.m.lavishta.skin_types', ''], ['redirect','https://other.test']
  ], 'https://shop.test');
  const result = new URL(target, 'https://shop.test');
  assert.equal(result.pathname, '/bn/collections/skincare');
  assert.equal(result.searchParams.get('filter.p.m.lavishta.concerns'), 'Dark Spots');
  assert.equal(result.searchParams.get('filter.v.price.lte'), '1500');
  assert.equal(result.searchParams.get('sort_by'), 'best-selling');
  assert.equal(result.searchParams.has('page'), false);
  assert.equal(result.searchParams.has('filter.p.vendor'), false);
  assert.equal(result.searchParams.has('redirect'), false);
});
test('discovery URL rejects destinations outside the store and collection pages', () => {
  assert.throws(() => buildDiscoveryURL('https://other.test/collections/a', [], 'https://shop.test'));
  assert.throws(() => buildDiscoveryURL('/cart', [], 'https://shop.test'));
});

test('shade finder uses only real shade option names and optional vendor',()=>{
 assert.equal(isFinderFilter('filter.v.option.Color','shade'),true);
 assert.equal(isFinderFilter('filter.v.option.size','shade'),false);
 assert.equal(isFinderFilter('filter.p.vendor','shade',false),false);
 assert.equal(isFinderFilter('filter.p.m.lavishta.concerns','beauty'),true);
 assert.equal(isFinderFilter('filter.p.vendor','budget'),false);
});
