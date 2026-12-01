import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { createFragmentCache } from '../assets/lavishta-fragment-cache.js';
import { frameTask } from '../assets/lavishta-frame.js';
import { commonStyles, commonBundle, buildCommonStyles, compactCss } from '../scripts/build-style-bundle.mjs';

test('common CSS is reproducible, retains every source in order, and is loaded once', async () => {
  const assets = new URL('../assets/', import.meta.url);
  const sources = new Map(await Promise.all(commonStyles.map(async name => [name, await readFile(new URL(name, assets), 'utf8')])));
  const bundle = await readFile(new URL(commonBundle, assets), 'utf8');
  assert.equal(bundle, buildCommonStyles(name => sources.get(name)));
  assert.ok(Buffer.byteLength(bundle) < [...sources.values()].reduce((sum, source) => sum + Buffer.byteLength(source), 0));
  const layout = await readFile(new URL('../layout/theme.liquid', import.meta.url), 'utf8');
  assert.equal(layout.split(commonBundle).length, 2);
  for (const name of commonStyles) assert.ok(!layout.includes("'" + name + "'"), name);
  assert.equal(compactCss('.x  { content: "a   b"; }'), '.x { content: "a   b"; }');
});
test('fragment cache shares inflight work and retains the request for remaining readers', async () => {
  const cache = createFragmentCache();
  let resolve, requestSignal, calls = 0;
  const load = signal => { calls++; requestSignal = signal; return new Promise(done => { resolve = done; }); };
  const first = new AbortController(), second = new AbortController();
  const a = cache.read('serum', load, { signal: first.signal });
  const b = cache.read('serum', load, { signal: second.signal });
  assert.equal(calls, 1);
  first.abort();
  await assert.rejects(a, { name: 'AbortError' });
  assert.equal(requestSignal.aborted, false);
  resolve('fragment');
  assert.equal(await b, 'fragment');
  assert.equal(await cache.read('serum', load), 'fragment');
  assert.equal(calls, 1);
});
test('last reader cancels the network and a late response cannot populate the cache', async () => {
  const cache = createFragmentCache();
  let signal, resolve;
  const controller = new AbortController();
  const reading = cache.read('serum', s => { signal = s; return new Promise(done => { resolve = done; }); }, { signal: controller.signal });
  controller.abort();
  await assert.rejects(reading, { name: 'AbortError' });
  assert.equal(signal.aborted, true);
  resolve('stale');
  await new Promise(done => setImmediate(done));
  assert.equal(cache.peek('serum'), undefined);
  assert.equal(await cache.read('serum', async () => 'fresh'), 'fresh');
});
test('fragment cache expires aliases, bounds its entries and bypasses saved-list data for purchase', async () => {
  let clock = 0, calls = 0;
  const cache = createFragmentCache({ ttlMs: 100, maxEntries: 3, now: () => clock, aliases: value => [value.handle] });
  const load = async () => ({ handle: 'canonical', version: ++calls });
  await cache.read('old', load);
  assert.equal(cache.peek('canonical').version, 1);
  clock = 50;
  assert.equal((await cache.read('old', load)).version, 1);
  clock = 101;
  assert.equal(cache.peek('canonical'), undefined);
  assert.equal((await cache.read('old', load)).version, 2);
  assert.equal((await cache.read('old', load, { fresh: true })).version, 3);
  assert.equal(cache.peek('canonical'), undefined);
  for (const handle of ['a','b','c','d']) await cache.read(handle, async () => ({handle}));
  assert.equal(cache.peek('a'), undefined);
  assert.equal(cache.peek('d').handle, 'd');
});
test('frame task runs once for a burst of events and cancels pending work', () => {
  let callback, calls = 0, requested = 0, cancelled = 0;
  const task = frameTask(() => calls++, { request: fn => { callback = fn; return ++requested; }, cancel: () => cancelled++ });
  task(); task(); task();
  assert.equal(requested, 1);
  callback();
  assert.equal(calls, 1);
  task(); task.cancel();
  assert.equal(cancelled, 1);
  task(); callback();
  assert.equal(calls, 2);
});

test('campaign scheduling wakes only at valid eligibility boundaries', async () => {
  const { nextCampaignDelay } = await import('../assets/lavishta-refinement-model.js');
  const now = Date.parse('2026-12-01T12:00:00Z');
  assert.equal(nextCampaignDelay([{start:'',end:''}], now), null);
  assert.equal(nextCampaignDelay([{start:'invalid',end:'2026-12-01T12:01:00Z'}],now),null);
  assert.equal(nextCampaignDelay([{start:'2026-12-01T12:01:00Z',end:'2026-12-01T12:02:00Z'}],now),60000);
  assert.equal(nextCampaignDelay([{start:'',end:'2026-12-01T12:00:00Z'}],now),null);
  assert.equal(nextCampaignDelay([{start:'2030-01-01T00:00:00Z'}],now),2147483647);
});

test('inactive tab panels and the fullscreen product viewer are inert until activated', async () => {
  const [tabs, collections, home, gallery, viewer] = await Promise.all([
    'sections/lv-product-tabs.liquid','sections/lv-home-collection-tabs.liquid','assets/lavishta-home.js','snippets/product-media-gallery-content.liquid','assets/zoom-dialog.js'
  ].map(name => readFile(new URL('../'+name,import.meta.url),'utf8')));
  for (const source of [tabs,collections]) {
    assert.match(source,/template data-lv-tab-template/);
    assert.match(source,/data-lv-tab-fallback/);
  }
  assert.match(home,/deferred\.replaceWith\(deferred\.content\)/);
  assert.match(gallery,/template data-lv-viewer-template/);
  assert.match(viewer,/#ensureViewer\(\)/);
});
