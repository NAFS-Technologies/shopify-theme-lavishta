import assert from 'node:assert/strict';
import test from 'node:test';
import { findLegacyVariant } from '../assets/lavishta-legacy-variants.js';

const benefitLipTint = '15524542742701';
const beautyOfJoseonSunscreen = '15524608114861';

function lookup(product, query) {
  return findLegacyVariant(product, new URLSearchParams(query));
}

test('restores verified color and size selectors for the matching product', () => {
  assert.equal(lookup(benefitLipTint, 'attribute_pa_color=cha-cha-tint&utm_source=meta'), '68587257462957');
  assert.equal(lookup(benefitLipTint, 'attribute_pa_color=gogo-tint'), '68587257495725');
  assert.equal(lookup(beautyOfJoseonSunscreen, 'fbclid=example&attribute_pa_size=50ml'), '68587392073901');
});

test('leaves explicit Shopify variant choices intact', () => {
  assert.equal(lookup(benefitLipTint, 'attribute_pa_color=cha-cha-tint&variant=68587257495725'), null);
});

test('leaves unknown, incomplete, and ambiguous Woo selectors intact', () => {
  assert.equal(lookup(beautyOfJoseonSunscreen, 'attribute_pa_color=cha-cha-tint'), null);
  for (const query of [
    'utm_source=meta',
    'attribute_pa_color=',
    'attribute_pa_color=__proto__',
    'attribute_pa_color=unknown',
    'attribute_pa_color=cha-cha-tint&attribute_pa_color=gogo-tint',
    'attribute_pa_color=cha-cha-tint&attribute_pa_size=50ml',
  ]) {
    assert.equal(lookup(benefitLipTint, query), null);
  }
});
