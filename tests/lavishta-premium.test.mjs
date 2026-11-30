import test from 'node:test';
import assert from 'node:assert/strict';
import { compactHeaderState, recentSearches, hasComparisonDifference, selectedSubtotal } from '../assets/lavishta-premium-model.js';
test('compact header uses movement hysteresis and restores at the top',()=>{
  let state=compactHeaderState(null,0);
  state=compactHeaderState(state,200);assert.equal(state.direction,'down');
  state=compactHeaderState(state,195);assert.equal(state.direction,'down');
  state=compactHeaderState(state,180);assert.equal(state.direction,'up');
  state=compactHeaderState(state,2);assert.equal(state.direction,'none');
});
test('search history is bounded, deduplicated and robust to corrupted storage',()=>{
  assert.deepEqual(recentSearches('bad',' cleanser '),['cleanser']);
  assert.deepEqual(recentSearches(['serum','Toner','cream'],' SERUM '),['SERUM','Toner','cream']);
  assert.deepEqual(recentSearches(['one','two','three'],'four',2),['four','one']);
  assert.deepEqual(recentSearches([], 'x'.repeat(121)),[]);
});
test('comparison only hides actually equal rows',()=>{
  assert.equal(hasComparisonDifference(['COSRX',' cosrx ']),false);
  assert.equal(hasComparisonDifference(['50 ml','100 ml']),true);
  assert.equal(hasComparisonDifference(['Not specified','Dry']),true);
  assert.equal(hasComparisonDifference(['Same']),true);
});
test('selected subtotal uses integer minor units and rejects incomplete prices',()=>{
  assert.equal(selectedSubtotal([{price:1000,quantity:2},{price:2500,quantity:1}]),4500);
  assert.equal(selectedSubtotal([{price:0,quantity:1}]),0);
  assert.equal(selectedSubtotal([{price:'',quantity:1}]),null);
  assert.equal(selectedSubtotal([{price:1000,quantity:1.5}]),null);
});
