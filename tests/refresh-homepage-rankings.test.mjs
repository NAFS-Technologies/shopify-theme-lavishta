import assert from 'node:assert/strict';
import test from 'node:test';
import {
  changesFor, dateWindows, rankProducts, refreshHomepageRankings, reorderMoves,
} from '../scripts/refresh-homepage-rankings.mjs';

const now = new Date('2026-12-10T18:05:00Z');
const gid = (id) => `gid://shopify/Product/${id}`;
const variant = (units, { tracked = true, inventoryPolicy = 'DENY', availableForSale = true } = {}) => ({
  inventoryItem: { tracked }, inventoryPolicy, sellableOnlineQuantity: units, availableForSale,
});
const product = (variants, custom = {}) => ({
  status: 'ACTIVE', isGiftCard: false, publishedOnPublication: true, variants, ...custom,
});
const sale = (id, units, orders) => ({ id: String(id), units, orders });

test('rankings use completed Dhaka days across a UTC date boundary', () => {
  assert.deepEqual(dateWindows(now), {
    best: ['2026-11-11', '2026-12-10'],
    recent: ['2026-12-04', '2026-12-10'],
    baseline: ['2026-11-06', '2026-12-03'],
  });
});

test('rankings keep the sales thresholds, tie breaks, eligibility and complete online scarcity rules', () => {
  const products = new Map([
    ['2', product([variant(2), variant(-2)])],
    ['10', product([variant(1)])],
    ['11', product([variant(2), variant(0, { tracked: false, availableForSale: false })])],
    ['12', product([variant(3, { inventoryPolicy: 'CONTINUE' })])],
    ['13', product([variant(1)], { isGiftCard: true })],
    ['14', product([variant(1)], { status: 'DRAFT' })],
    ['15', product([variant(1)], { publishedOnPublication: false })],
    ['16', product([variant(6)])],
    ['17', product([variant(3)])],
    ['18', product([variant(2, { availableForSale: false })])],
    ['19', product([variant(0)])],
    ['20', product([variant(5)])],
    ['21', product([variant(1)])],
  ]);
  const best = [
    sale(2, 12, 6), sale(10, 12, 6), sale(11, 12, 7), sale(12, 11, 5),
    sale(13, 99, 15), sale(14, 99, 15), sale(15, 99, 15), sale(18, 99, 15),
    sale(19, 0, 4), sale(20, 4, 0),
  ];
  const recent = [
    sale(2, 7, 4), sale(10, 7, 4), sale(11, 8, 4), sale(12, 9, 4), sale(13, 99, 20),
    sale(14, 99, 20), sale(16, 7, 4), sale(17, 3, 3), sale(18, 25, 10), sale(19, 9, 3),
    sale(20, 7, 4), sale(21, 7, 2),
  ];
  const baseline = new Map([['2', -4], ['11', 16], ['12', 50], ['16', 14]]);
  const result = rankProducts(best, recent, baseline, products);
  assert.deepEqual(result.bestSellers, [11, 2, 10, 12].map(gid));
  assert.deepEqual(result.trending, [2, 10, 20, 11].map(gid));
  assert.deepEqual(result.sellingFast, [10, 2, 20].map(gid));
});

test('ranking lists cap at 48 and reorder sends only necessary moves with exact positions', () => {
  const sample = Array.from({ length: 55 }, (_, index) => sale(index + 1, 100 - index, 4));
  const products = new Map(sample.map(({ id }) => [id, product([variant(1)])]));
  const ranked = rankProducts(sample, sample, new Map(), products);
  assert.equal(ranked.bestSellers.length, 48);
  assert.equal(ranked.trending.length, 48);
  assert.equal(ranked.sellingFast.length, 48);
  assert.deepEqual(changesFor({ members: ['a', 'b'] }, ['b', 'c']), {
    selectionsToAdd: [{ productId: 'c' }],
    selectionsToRemove: [{ productId: 'a' }],
  });
  assert.deepEqual(reorderMoves(['c', 'b', 'a'], ['a', 'b', 'c']), [
    { id: 'a', newPosition: '0' }, { id: 'b', newPosition: '1' },
  ]);
  assert.deepEqual(reorderMoves(['a', 'b'], ['a', 'b']), []);
  assert.throws(() => reorderMoves(['a', 'x'], ['a', 'b']), /different memberships/);
});

test('each ranking includes each eligible department before repeating one', () => {
  const sample = [sale(1, 15, 6), sale(2, 14, 6), sale(3, 13, 6), sale(4, 12, 6)];
  const products = new Map([
    ['1', product([variant(1)], { category: { id: 'gid://shopify/TaxonomyCategory/hb-3-2-9-1' } })],
    ['2', product([variant(1)], { productType: 'Cleansers' })],
    ['3', product([variant(1)], { category: { id: 'gid://shopify/TaxonomyCategory/hb-3-2-6-1' } })],
    ['4', product([variant(1)], { productType: 'Shampoo' })],
  ]);
  const ranked = rankProducts(sample, sample, new Map(), products);
  for (const picks of Object.values(ranked)) assert.deepEqual(picks, [1, 3, 4, 2].map(gid));
});

test('proposed rules retain weekly signals and require sustained demand and verified stock', () => {
  const recent = [sale(1, 8, 5), sale(2, 3, 2), sale(3, 1, 1), sale(4, 4, 3), sale(5, 4, 3), sale(6, 4, 3)];
  const products = new Map([
    ['1', product([variant(8)])],
    ['2', product([variant(8)])],
    ['3', product([variant(8)])],
    ['4', product([variant(4)])],
    ['5', product([variant(4, { tracked: false })])],
    ['6', product([variant(6)])],
  ]);
  const fortnight = [sale(2, 10, 6), sale(3, 10, 6), sale(4, 5, 4)];
  const ranked = rankProducts([], recent, new Map(), products, {
    fortnight, fortnightBaseline: new Map(), selloutDays: 7,
  });
  assert.deepEqual(ranked.trending, [1, 2].map(gid));
  assert.deepEqual(ranked.sellingFast, [4].map(gid));
  const historical = rankProducts([], recent, new Map(), products, {
    inventory: new Map([['6', 4]]), selloutDays: 7,
  });
  assert.deepEqual(historical.sellingFast, [6].map(gid));
});

const handles = ['best-sellers', 'trending-now', 'selling-fast'];
const handlesById = new Map([
  ['gid://shopify/Collection/498399051949', handles[0]],
  ['gid://shopify/Collection/498399084717', handles[1]],
  ['gid://shopify/Collection/498399019181', handles[2]],
]);

function fixture({ invalidCollection, truncated, paginated, secondVariant } = {}) {
  const current = new Map([
    [handles[0], [gid(2), gid(9)]],
    [handles[1], [gid(1), gid(2)]],
    [handles[2], [gid(2)]],
  ]);
  const calls = [];
  const windowReports = new Map([
    ['2026-11-11', [sale(1, 11, 4), sale(2, 10, 4)]],
    ['2026-12-04', [sale(1, 8, 4), sale(2, 7, 4)]],
    ['2026-11-06', []],
    ['2026-11-27', [sale(1, 8, 4), sale(2, 7, 4)]],
    ['2026-10-30', []],
  ]);
  const job = { id: 'gid://shopify/Job/test', done: false };

  async function admin(query, variables, options = {}) {
    const name = query.match(/^(?:query|mutation) (\w+)/)[1];
    calls.push({ name, variables, options });
    switch (name) {
      case 'RankingStore':
        return {
          shop: { myshopifyDomain: '3gu0ew-f9.myshopify.com', ianaTimezone: 'Asia/Dhaka' },
          publication: { channels: { nodes: [{ handle: 'online_store' }] } },
        };
      case 'RankingSales': {
        const date = variables.query.match(/SINCE (\d{4}-\d{2}-\d{2})/)[1];
        let sales = windowReports.get(date);
        if (truncated) sales = Array.from({ length: 1000 }, (_, i) => sale(i + 1, 1, 1));
        if (paginated && date === '2026-11-11') {
          sales = variables.query.includes('product_id > 1000')
            ? [sale(1001, 50, 4)]
            : [...sales, ...Array.from({ length: 998 }, (_, i) => sale(i + 3, 0, 0))];
        }
        const rows = sales.map(({ id, units, orders }) => ({
          product_id: id, net_items_sold: String(units), orders: String(orders),
        }));
        return {
          shopifyqlQuery: {
            parseErrors: [], parseWarnings: [], tableData: {
              columns: rows.length ? ['product_id', 'net_items_sold', 'orders'].map((name) => ({ name })) : [], rows,
            },
          },
        };
      }
      case 'RankingProducts':
        return {
          nodes: variables.ids.map((id) => ({
            id, ...product({
              nodes: [variant(id === gid(1) ? 1 : 6)],
              pageInfo: { hasNextPage: !!secondVariant && id === gid(1), endCursor: 'first' },
            }),
          })),
        };
      case 'RankingVariants':
        assert.deepEqual(variables, { id: gid(1), after: 'first' });
        return { product: { variants: { nodes: [secondVariant], pageInfo: { hasNextPage: false } } } };
      case 'RankedCollection': {
        const { id } = variables;
        const handle = handlesById.get(id);
        const rows = current.get(handle);
        return {
          collection: {
            id, handle, sortOrder: 'MANUAL', publishedOnPublication: true,
            sources: [{ id: handle + '-source', title: 'Ranked products', inclusion: {
              conditions: handle === invalidCollection ? [{ __typename: 'Other condition' }] : [],
              selections: { nodes: rows.map((id) => ({ product: { id } })), pageInfo: { hasNextPage: false } },
            } }],
            products: { nodes: rows.map((id) => ({ id })), pageInfo: { hasNextPage: false } },
          },
        };
      }
      case 'UpdateRankingMembers': {
        assert.equal(options.write, true);
        const handle = handlesById.get(variables.collection.id);
        const { selectionsToAdd, selectionsToRemove } = variables.collection.sourcesToUpdate[0].condition.inclusion;
        const removed = new Set(selectionsToRemove.map(({ productId }) => productId));
        current.set(handle, [...current.get(handle).filter((id) => !removed.has(id)),
          ...selectionsToAdd.map(({ productId }) => productId)]);
        return { collectionUpdate: { job, userErrors: [] } };
      }
      case 'UpdateRankingOrder': {
        assert.equal(options.write, true);
        const { id, moves } = variables;
        const list = current.get(handlesById.get(id));
        for (const { id, newPosition } of moves) {
          list.splice(list.indexOf(id), 1);
          list.splice(Number(newPosition), 0, id);
        }
        return { collectionReorderProducts: { job, userErrors: [] } };
      }
      case 'RankingJob':
        return { job: { ...job, done: true } };
      default:
        throw new Error(`Unexpected Shopify operation: ${name}`);
    }
  }
  return { admin, current, calls };
}

const options = { now, wait: async () => {}, log: () => {} };

test('dry run verifies collections and the complete variant connection without writes', async () => {
  const { admin, calls } = fixture({ secondVariant: variant(3, { tracked: false }) });
  const result = await refreshHomepageRankings(admin, options);
  assert.deepEqual(result.map(({ count, changed }) => [count, changed]), [[2, true], [2, false], [0, true]]);
  assert.ok(calls.some(({ name }) => name === 'RankingVariants'));
  assert.ok(!calls.some(({ options }) => options.write));
});

test('apply updates memberships and verified manual order, and a rerun skips writes', async () => {
  const { admin, current, calls } = fixture();
  const result = await refreshHomepageRankings(admin, { ...options, apply: true });
  assert.deepEqual(result.map(({ changed }) => changed), [true, false, true]);
  assert.deepEqual([...current.values()], [[gid(1), gid(2)], [gid(1), gid(2)], [gid(1)]]);
  assert.equal(calls.filter(({ name }) => name === 'RankingJob').length, 3);
  calls.length = 0;
  await refreshHomepageRankings(admin, { ...options, apply: true });
  assert.ok(!calls.some(({ options }) => options.write));
});

test('an incomplete report or mismatched dedicated source prevents all writes', async () => {
  for (const extra of [{ truncated: true }, { invalidCollection: handles[2] }]) {
    const { admin, calls } = fixture(extra);
    await assert.rejects(refreshHomepageRankings(admin, { ...options, apply: true }), /duplicate|dedicated source/);
    assert.ok(!calls.some(({ options }) => options.write));
  }
});

test('a full sales page continues by product ID before the ranking is calculated', async () => {
  const { admin, calls, current } = fixture({ paginated: true });
  await refreshHomepageRankings(admin, { ...options, apply: true });
  assert.ok(calls.some(({ variables }) => variables.query?.includes('product_id > 1000')));
  assert.deepEqual(current.get(handles[0]), [1001, 1, 2].map(gid));
});
