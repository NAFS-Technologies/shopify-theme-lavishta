import test from 'node:test';
import assert from 'node:assert/strict';
import { brandMatches, edgeGesture, nextTab } from '../assets/lavishta-side-menu-model.js';

test('brand filtering combines case-insensitive query, accent normalization and A–Z', () => {
  assert.equal(brandMatches('Été Beauty', 'ete', 'E'), true);
  assert.equal(brandMatches('COSRX', 'cos', 'A'), false);
  assert.equal(brandMatches('3CE', '3', '#'), true);
  assert.equal(brandMatches('বিউটি', '', '#'), true);
  assert.equal(brandMatches('COSRX', '', 'all'), true);
});
test('edge swipes distinguish dismissal, nested back and vertical scrolling', () => {
  const start = { x: 5, y: 100, time: 0 };
  assert.equal(edgeGesture(start, { x: 85, y: 102, time: 200 }, 390, true), 'back');
  assert.equal(edgeGesture(start, { x: 85, y: 102, time: 200 }, 390, false), null);
  assert.equal(edgeGesture(start, { x: 85, y: 190, time: 200 }, 390, true), null);
  assert.equal(edgeGesture({ x: 385, y: 100, time: 0 }, { x: 290, y: 102, time: 200 }, 390, false), 'close');
  assert.equal(edgeGesture({ x: 385, y: 100, time: 0 }, { x: 290, y: 102, time: 900 }, 390, false), null);
  assert.equal(edgeGesture({ x: 385, y: 100, time: 0 }, { x: 290, y: 102, time: 200 }, 390, true, true), 'back');
});
test('tab focus wraps and supports Home, End and RTL', () => {
  assert.equal(nextTab(2, 3, 'ArrowRight'), 0);
  assert.equal(nextTab(0, 3, 'ArrowLeft'), 2);
  assert.equal(nextTab(0, 3, 'ArrowRight', true), 2);
  assert.equal(nextTab(1, 3, 'Home'), 0);
  assert.equal(nextTab(1, 3, 'End'), 2);
});
