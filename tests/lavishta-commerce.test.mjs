import test from 'node:test';
import assert from 'node:assert/strict';
import { createSavedLists, parseHandles, prepareCartLines, validHandle, STORAGE_PREFIX } from '../assets/lavishta-commerce-model.js';

function memoryStorage() {
  const values = new Map();
  return { getItem: (key) => values.get(key) ?? null, setItem: (key, value) => values.set(key, value) };
}

test('saved lists reject corrupt storage, duplicates and path traversal', () => {
  assert.deepEqual(parseHandles('{bad json'), []);
  assert.deepEqual(parseHandles('{"wishlist":["serum"]}'), []);
  assert.deepEqual(parseHandles(['serum', 'serum', '../../admin', 'cleanser?x=1', 12, 'toner']), ['serum', 'toner']);
  assert.equal(validHandle('ময়েশ্চারাইজার'), true);
  assert.equal(validHandle('/products/serum'), false);
});

test('compare cap is enforced without evicting earlier selections', () => {
  const lists = createSavedLists(memoryStorage());
  for (const handle of ['a', 'b', 'c', 'd']) assert.equal(lists.toggle('compare', handle).added, true);
  assert.equal(lists.toggle('compare', 'e').reason, 'limit');
  assert.deepEqual(lists.read('compare'), ['d', 'c', 'b', 'a']);
  assert.equal(lists.toggle('compare', 'b').added, false);
  assert.equal(lists.toggle('compare', 'e').added, true);
});

test('wishlist persists across instances and observes external tab changes', () => {
  const storage = memoryStorage();
  const first = createSavedLists(storage);
  const second = createSavedLists(storage);
  first.toggle('wishlist', 'cleanser');
  assert.deepEqual(second.read('wishlist'), ['cleanser']);
  storage.setItem(STORAGE_PREFIX + 'wishlist', JSON.stringify(['serum']));
  assert.deepEqual(first.read('wishlist'), ['serum']);
});

test('storage denial keeps a working in-memory wishlist', () => {
  const lists = createSavedLists({ getItem() { throw new Error('blocked'); }, setItem() { throw new Error('blocked'); } });
  assert.equal(lists.toggle('wishlist', 'serum').added, true);
  assert.deepEqual(lists.read('wishlist'), ['serum']);
  assert.equal(lists.persistent, false);
  assert.equal(lists.toggle('wishlist', 'serum').added, false);
});

test('write failures preserve the current selection for the visit', () => {
  const lists = createSavedLists({ getItem: () => '["cleanser"]', setItem() { throw new Error('quota'); } });
  lists.toggle('wishlist', 'serum');
  assert.deepEqual(lists.read('wishlist'), ['serum', 'cleanser']);
  assert.equal(lists.persistent, false);
});

test('recent products are deduplicated, reordered and bounded', () => {
  const lists = createSavedLists(memoryStorage());
  for (let index = 0; index < 20; index++) lists.record(`product-${index}`);
  assert.equal(lists.read('recent').length, 12);
  lists.record('product-12');
  assert.equal(lists.read('recent')[0], 'product-12');
  assert.equal(lists.read('recent').filter((item) => item === 'product-12').length, 1);
});

test('multi-add combines duplicate variants before checking quantity rules', () => {
  assert.deepEqual(prepareCartLines([{ id: '42', quantity: 1 }, { id: '42', quantity: 2 }]), [{ id: '42', quantity: 3 }]);
  assert.throws(() => prepareCartLines([{ id: '42', quantity: 2, max: 4 }, { id: '42', quantity: 2, max: 4 }], [{ variant_id: 42, quantity: 1 }]), /up to 4/);
});

test('cart validation respects minimum, increment, maximum and existing quantities', () => {
  assert.throws(() => prepareCartLines([{ id: '42', quantity: 1, min: 3 }]), /at least 3/);
  assert.throws(() => prepareCartLines([{ id: '42', quantity: 1, increment: 2 }]), /multiples of 2/);
  assert.deepEqual(prepareCartLines([{ id: '42', quantity: 2, increment: 2, max: 6 }], [{ variant_id: 42, quantity: 4 }]), [{ id: '42', quantity: 2 }]);
  assert.throws(() => prepareCartLines([{ id: '42', quantity: 3, max: 6 }], [{ variant_id: 42, quantity: 4 }]), /up to 6/);
  assert.throws(() => prepareCartLines([{ id: '42', quantity: 1, available: false }]), /sold out/);
  assert.throws(() => prepareCartLines([]), /Select at least one/);
  assert.throws(() => prepareCartLines([{ id: 'bad', quantity: 1 }]), /valid quantity/);
  assert.throws(() => prepareCartLines([{ id: '42', quantity: 1.5 }]), /valid quantity/);
});
