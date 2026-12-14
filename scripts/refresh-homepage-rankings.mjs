import { pathToFileURL } from 'node:url';
import { setTimeout as delay } from 'node:timers/promises';

const SHOP = '3gu0ew-f9.myshopify.com';
const API_VERSION = '2026-10';
const TIME_ZONE = 'Asia/Dhaka';
const PUBLICATION_ID = 'gid://shopify/Publication/240105947309';
const RANK_LIMIT = 48;
const REPORT_LIMIT = 1000;
const COLLECTIONS = {
  bestSellers: 'gid://shopify/Collection/498399051949',
  trending: 'gid://shopify/Collection/498399084717',
  sellingFast: 'gid://shopify/Collection/498399019181',
};

const storeDate = new Intl.DateTimeFormat('en-CA', {
  timeZone: TIME_ZONE,
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
});

export function dateWindows(now) {
  const parts = Object.fromEntries(storeDate.formatToParts(now).map(({type, value}) => [type, value]));
  const day = (offset) => new Date(Date.UTC(+parts.year, +parts.month - 1, +parts.day + offset))
    .toISOString().slice(0, 10);
  return {
    best: [day(-30), day(-1)],
    recent: [day(-7), day(-1)],
    baseline: [day(-35), day(-8)],
  };
}

function reportDay(date, offset) {
  return new Date(Date.parse(date + 'T00:00:00Z') + offset * 86_400_000).toISOString().slice(0, 10);
}

function chunks(values, size) {
  const batches = [];
  for (let start = 0; start < values.length; start += size) {
    batches.push(values.slice(start, start + size));
  }
  return batches;
}

function productId(id) {
  return `gid://shopify/Product/${id}`;
}

function byId(a, b) {
  // Shopify IDs can exceed Number.MAX_SAFE_INTEGER.
  return a.id.length - b.id.length || a.id.localeCompare(b.id);
}

function stockFor(product) {
  if (!product || product.status !== 'ACTIVE' || product.isGiftCard || !product.publishedOnPublication) return null;
  const variants = product.variants;
  if (!variants.some(({ availableForSale }) => availableForSale)) return null;
  if (!variants.every(({ inventoryPolicy, inventoryItem }) => inventoryPolicy === 'DENY' && inventoryItem.tracked)) {
    return { units: null };
  }
  return { units: variants.reduce((total, { sellableOnlineQuantity }) => total + Math.max(0, sellableOnlineQuantity), 0) };
}

function departmentFor(product) {
  const taxonomy = product.category?.id?.split('/').at(-1) ?? '';
  const inCategory = (id) => taxonomy === id || taxonomy.startsWith(id + '-');
  if (inCategory('hb-3-10-12')) return 'tools';
  if (inCategory('hb-3-2-8')) return 'fragrance';
  if (inCategory('hb-3-2-6')) return 'makeup';
  if (inCategory('hb-3-2-9')) return 'skincare';
  if (inCategory('hb-3-10')) return 'hair_body';

  const type = product.productType ?? '';
  if (/beauty tools?|makeup (brush|sponge)|hair dryers?|straighteners?/i.test(type)) return 'tools';
  if (/perfume|fragrance|body mist|cologne/i.test(type)) return 'fragrance';
  if (/makeup|lipstick|lip gloss|lip liner|foundation|concealer|mascara|blush|eye ?liner/i.test(type)) return 'makeup';
  if (/hair|shampoo|conditioner|body wash|body lotion/i.test(type)) return 'hair_body';
  if (/skin ?care|serum|sunscreen|cleanser|moisturi[sz]er|toner/i.test(type)) return 'skincare';
  return 'other';
}

function rankedIds(list, products) {
  const departments = new Map();
  for (const { id } of list) {
    const department = departmentFor(products.get(id));
    if (!departments.has(department)) departments.set(department, []);
    departments.get(department).push(productId(id));
  }
  const result = [];
  for (let position = 0; result.length < Math.min(RANK_LIMIT, list.length); position++) {
    for (const group of departments.values()) {
      if (position < group.length) result.push(group[position]);
    }
  }
  return result.slice(0, RANK_LIMIT);
}

export function rankProducts(best, recent, baseline, products, { fortnight, fortnightBaseline, selloutDays = 5, inventory } = {}) {
  const stock = new Map([...products].map(([id, product]) => [id, stockFor(product)]));
  const bestSellers = best.filter(({ id, units, orders }) => stock.get(id) && units > 0 && orders >= 1)
    .sort((a, b) => b.units - a.units || b.orders - a.orders || byId(a, b));

  const trends = new Map();
  const weeklySales = new Map(recent.map((sale) => [sale.id, sale]));
  function addTrends(sales, reference, weeks) {
    for (const sale of sales) {
      if (!stock.get(sale.id) || sale.units < 7 || sale.orders < 4) continue;
      if (weeks === 2) {
        const lastWeek = weeklySales.get(sale.id);
        if (!lastWeek || lastWeek.orders < 1 || lastWeek.units < 2 || sale.units - lastWeek.units < 2) continue;
      }
      const weeklyUnits = sale.units / weeks;
      const lift = (weeklyUnits + 4) / (Math.max(0, reference.get(sale.id) ?? 0) / 4 + 4);
      const score = Math.log(lift) * Math.sqrt(weeklyUnits);
      if (lift >= 1.5 && score > (trends.get(sale.id)?.score ?? 0)) {
        trends.set(sale.id, { ...sale, weeklyUnits, score });
      }
    }
  }
  addTrends(recent, baseline, 1);
  if (fortnight) addTrends(fortnight, fortnightBaseline, 2);
  const trending = [...trends.values()].sort((a, b) => b.score - a.score || b.weeklyUnits - a.weeklyUnits || byId(a, b));

  const sellingFast = recent.filter(({ id, units, orders }) => stock.get(id)?.units != null && units >= 3 && orders >= 3)
    .map((sale) => {
      const onHand = inventory ? inventory.get(sale.id) : stock.get(sale.id).units;
      return { ...sale, onHand, days: 7 * onHand / sale.units };
    })
    .filter(({ onHand, days }) => onHand >= 1 && onHand <= 5 && days <= selloutDays)
    .sort((a, b) => a.days - b.days || b.units - a.units || byId(a, b));

  return {
    bestSellers: rankedIds(bestSellers, products),
    trending: rankedIds(trending, products),
    sellingFast: rankedIds(sellingFast, products),
  };
}

const SALES_REPORT = `query RankingSales($query: String!) {
  shopifyqlQuery(query: $query) {
    parseErrors parseWarnings
    tableData { columns { name } rows }
  }
}`;

function reportInteger(value) {
  const number = Number(value);
  if (!/^-?\d+$/.test(String(value)) || !Number.isSafeInteger(number)) {
    throw new Error('Shopify Analytics returned an invalid integer.');
  }
  return number;
}

async function readSales(admin, [since, until], ids) {
  const sales = [];
  const requested = ids && new Set(ids);
  let lastId;
  while (true) {
    const products = ids ? `product_id IN (${ids.join(',')})`
      : lastId ? `product_id > ${lastId}` : 'product_id IS NOT NULL';
    const query = `FROM sales SHOW net_items_sold, orders WHERE is_canceled_order = false AND ${products} GROUP BY product_id SINCE ${since} UNTIL ${until} ORDER BY product_id ASC LIMIT ${REPORT_LIMIT}`;
    const { shopifyqlQuery: report } = await admin(SALES_REPORT, { query });
    if (!report || report.parseErrors.length || report.parseWarnings.length) {
      throw new Error('Shopify Analytics did not produce a verified report.');
    }
    const { columns, rows } = report.tableData ?? {};
    if (!Array.isArray(columns) || !Array.isArray(rows) || rows.length > REPORT_LIMIT) {
      throw new Error('Shopify Analytics returned an incomplete report.');
    }
    // Shopify gives an empty column list for a valid report with no matches.
    const names = columns.map(({ name }) => name);
    if (rows.length && !['product_id', 'net_items_sold', 'orders'].every((name) => names.includes(name))) {
      throw new Error('Shopify Analytics returned incomplete report columns.');
    }
    for (const row of rows) {
      const id = String(row.product_id);
      if (!/^[1-9]\d*$/.test(id) || (lastId && BigInt(id) <= BigInt(lastId)) || (requested && !requested.has(id))) {
        throw new Error('Shopify Analytics returned duplicate, unordered or unexpected product rows.');
      }
      const orders = reportInteger(row.orders);
      if (orders < 0) throw new Error('Shopify Analytics returned a negative order count.');
      sales.push({ id, units: reportInteger(row.net_items_sold), orders });
      lastId = id;
    }
    if (rows.length < REPORT_LIMIT) return sales;
    if (ids) throw new Error('Shopify Analytics truncated a targeted report.');
    // Continue from the last verified product ID. A full page alone is not
    // sufficient proof that the report is complete.
  }
}

const VARIANT_FIELDS = `
  nodes { availableForSale inventoryPolicy sellableOnlineQuantity inventoryItem { tracked } }
  pageInfo { hasNextPage endCursor }
`;
const PRODUCTS_QUERY = `query RankingProducts($ids: [ID!]!, $publication: ID!) {
  nodes(ids: $ids) {
    ... on Product {
      id status isGiftCard productType category { id }
      publishedOnPublication(publicationId: $publication)
      variants(first: 10) { ${VARIANT_FIELDS} }
    }
  }
}`;
const MORE_VARIANTS = `query RankingVariants($id: ID!, $after: String!) {
  product(id: $id) { variants(first: 50, after: $after) { ${VARIANT_FIELDS} } }
}`;

async function allVariants(admin, product) {
  const variants = [];
  const cursors = new Set();
  let page = product.variants;
  while (true) {
    if (!page || !Array.isArray(page.nodes) || typeof page.pageInfo?.hasNextPage !== 'boolean') {
      throw new Error('Shopify did not return a complete variants connection.');
    }
    for (const variant of page.nodes) {
      if (!Number.isSafeInteger(variant?.sellableOnlineQuantity) ||
          typeof variant.inventoryItem?.tracked !== 'boolean' ||
          typeof variant.availableForSale !== 'boolean' ||
          !['DENY', 'CONTINUE'].includes(variant.inventoryPolicy)) {
        throw new Error('Shopify did not return verified online inventory.');
      }
      variants.push(variant);
    }
    if (!page.pageInfo.hasNextPage) return variants;
    const after = page.pageInfo.endCursor;
    if (!after || cursors.has(after)) throw new Error('Shopify did not advance the variants cursor.');
    cursors.add(after);
    const result = await admin(MORE_VARIANTS, { id: product.id, after });
    page = result.product?.variants;
  }
}

async function readProducts(admin, ids) {
  const products = new Map();
  for (const batch of chunks(ids, 15)) {
    const { nodes } = await admin(PRODUCTS_QUERY, { ids: batch.map(productId), publication: PUBLICATION_ID });
    if (!Array.isArray(nodes) || nodes.length !== batch.length) {
      throw new Error('Shopify did not report every requested product.');
    }
    for (const [index, product] of nodes.entries()) {
      // Reports can reference deleted products, which Shopify returns as null.
      if (product === null) continue;
      const id = batch[index];
      if (product.id !== productId(id) || typeof product.status !== 'string' ||
          typeof product.isGiftCard !== 'boolean' || typeof product.publishedOnPublication !== 'boolean') {
        throw new Error('Shopify returned unverified product details.');
      }
      if (product.status !== 'ACTIVE' || product.isGiftCard || !product.publishedOnPublication) continue;
      products.set(id, { ...product, variants: await allVariants(admin, product) });
    }
  }
  return products;
}

const COLLECTION_QUERY = `query RankedCollection($id: ID!, $publication: ID!) {
  collection(id: $id) {
    id handle sortOrder publishedOnPublication(publicationId: $publication)
    sources {
      ... on CollectionConditionsSource {
        id title
        inclusion {
          conditions { __typename }
          selections(first: 50) {
            nodes { product { id } }
            pageInfo { hasNextPage }
          }
        }
      }
    }
    products(first: 50) { nodes { id } pageInfo { hasNextPage } }
  }
}`;

function sameOrder(left, right) {
  return left.length === right.length && left.every((id, index) => id === right[index]);
}

function sameMembers(left, right) {
  return sameOrder([...left].sort(), [...right].sort());
}

async function readCollection(admin, id) {
  const { collection } = await admin(COLLECTION_QUERY, { id, publication: PUBLICATION_ID });
  const handle = collection?.handle ?? id;
  const source = collection?.sources?.[0];
  const inclusion = source?.inclusion;
  if (collection?.id !== id || !collection.handle || collection.sortOrder !== 'MANUAL' ||
      !collection.publishedOnPublication || collection.sources?.length !== 1 ||
      !source?.id || source.title !== 'Ranked products' || inclusion?.conditions?.length !== 0 ||
      inclusion?.selections?.pageInfo?.hasNextPage !== false || collection.products?.pageInfo?.hasNextPage !== false) {
    throw new Error(`${handle} is not a verified published, manually ranked collection with a dedicated source.`);
  }
  const members = inclusion.selections.nodes.map(({ product }) => product?.id);
  const order = collection.products.nodes.map(({ id }) => id);
  if (members.some((id) => !id) || new Set(members).size !== members.length || !sameMembers(members, order)) {
    throw new Error(`${handle} does not match its dedicated collection source.`);
  }
  return { id, handle, sourceId: source.id, members, order };
}

export function changesFor(current, desired) {
  const currentIds = new Set(current.members);
  const desiredIds = new Set(desired);
  return {
    selectionsToAdd: desired.filter((id) => !currentIds.has(id)).map((id) => ({ productId: id })),
    selectionsToRemove: current.members.filter((id) => !desiredIds.has(id)).map((id) => ({ productId: id })),
  };
}

export function reorderMoves(current, desired) {
  if (!sameMembers(current, desired)) throw new Error('Cannot reorder collections with different memberships.');
  const working = [...current];
  const moves = [];
  for (const [index, id] of desired.entries()) {
    if (working[index] === id) continue;
    working.splice(working.indexOf(id), 1);
    working.splice(index, 0, id);
    moves.push({ id, newPosition: String(index) });
  }
  return moves;
}

const UPDATE_COLLECTION = `mutation UpdateRankingMembers($collection: CollectionUpdateInput!) {
  collectionUpdate(collection: $collection) { job { id done } userErrors { field } }
}`;
const REORDER_COLLECTION = `mutation UpdateRankingOrder($id: ID!, $moves: [MoveInput!]!) {
  collectionReorderProducts(id: $id, moves: $moves) { job { id done } userErrors { field } }
}`;
const JOB_STATUS = `query RankingJob($id: ID!) { job(id: $id) { id done } }`;

class UncertainShopifyWrite extends Error {}

async function finishJob(admin, result, handle, wait) {
  if (!result || result.userErrors.length) throw new Error(`Shopify rejected the change to ${handle}.`);
  if (!result.job) return;
  const { id } = result.job;
  if (!id) throw new Error(`Shopify returned an invalid job for ${handle}.`);
  let { done } = result.job;
  for (let attempt = 0; !done && attempt < 24; attempt += 1) {
    await wait(2500);
    const { job } = await admin(JOB_STATUS, { id });
    done = job?.done === true && job.id === id;
  }
  if (!done) throw new UncertainShopifyWrite(`Shopify did not confirm its job for ${handle}.`);
}

async function verifiedChange(admin, handle, before, write, verify, wait) {
  let uncertain;
  try {
    await finishJob(admin, await write(), handle, wait);
  } catch (error) {
    if (!(error instanceof UncertainShopifyWrite)) throw error;
    uncertain = error;
  }

  // A lost response may still have committed the write. Observe the store
  // instead of sending the mutation again from the old snapshot.
  for (let attempt = 0; attempt < 5; attempt += 1) {
    if (attempt) await wait(2500);
    const observed = await readCollection(admin, before.id);
    if (observed.id !== before.id || observed.sourceId !== before.sourceId) {
      throw new Error(`${handle} changed its collection or source during the update.`);
    }
    if (verify(observed)) return observed;
  }
  throw uncertain ?? new Error(`Shopify could not verify the update to ${handle}.`);
}

async function applyCollection(admin, handle, preflight, desired, wait) {
  let current = await readCollection(admin, preflight.id);
  if (current.id !== preflight.id || current.sourceId !== preflight.sourceId ||
      !sameOrder(current.order, preflight.order)) {
    throw new Error(`${handle} changed during preflight. Re-run against its current state.`);
  }

  const inclusion = changesFor(current, desired);
  if (inclusion.selectionsToAdd.length || inclusion.selectionsToRemove.length) {
    const collection = { id: current.id, sourcesToUpdate: [{ condition: { id: current.sourceId, inclusion } }] };
    current = await verifiedChange(admin, handle, current, async () => {
      const { collectionUpdate } = await admin(UPDATE_COLLECTION, { collection }, { write: true });
      return collectionUpdate;
    }, (observed) => sameMembers(observed.members, desired), wait);
  }

  const moves = reorderMoves(current.order, desired);
  if (!moves.length) return;
  await verifiedChange(admin, handle, current, async () => {
    const { collectionReorderProducts } = await admin(REORDER_COLLECTION, { id: current.id, moves }, { write: true });
    return collectionReorderProducts;
  }, (observed) => sameOrder(observed.order, desired), wait);
}

const indexUnits = (sales) => new Map(sales.map(({ id, units }) => [id, units]));

async function historicalStock(admin, day, ids) {
  const result = new Map();
  for (const batch of chunks(ids, 50)) {
    const query = `FROM inventory SHOW ending_inventory_units WHERE inventory_is_tracked = true AND product_id IN (${batch.join(',')}) GROUP BY product_id SINCE ${day} UNTIL ${day} LIMIT 1000`;
    const { shopifyqlQuery: report } = await admin(SALES_REPORT, { query });
    if (report?.parseErrors?.length || report?.parseWarnings?.length || !Array.isArray(report?.tableData?.rows)) {
      throw new Error('Historical ending inventory report unavailable.');
    }
    for (const row of report.tableData.rows) {
      const id = String(row.product_id);
      if (!batch.includes(id) || result.has(id)) throw new Error('Historical inventory returned unexpected products.');
      if (row.ending_inventory_units != null) result.set(id, reportInteger(row.ending_inventory_units));
    }
  }
  return result;
}

async function backtestRankings(admin, current, log) {
  const snapshots = [];
  for (const offset of [0, -7, -14, -21, -29]) {
    const date = reportDay(current, offset);
    const sales = (start, end) => readSales(admin, [reportDay(date, start), reportDay(date, end)]);
    const [recent, baseline, fortnight, fortnightBaseline, followup] = await Promise.all([
      sales(-6, 0), sales(-34, -7), sales(-13, 0), sales(-41, -14), offset ? sales(1, 7) : [],
    ]);
    snapshots.push({ date, recent, baseline: indexUnits(baseline), fortnight, fortnightBaseline: indexUnits(fortnightBaseline), followup: indexUnits(followup) });
  }
  const ids = [...new Set(snapshots.flatMap(({ recent, fortnight }) => [
    ...recent.filter(({ units, orders }) => units >= 3 && orders >= 3),
    ...fortnight.filter(({ units, orders }) => units >= 7 && orders >= 4),
  ].map(({ id }) => id)))];
  const products = await readProducts(admin, ids);
  const categoryCounts = (picks) => {
    const totals = {};
    for (const gid of picks) {
      const department = departmentFor(products.get(gid.split('/').at(-1)));
      totals[department] = (totals[department] ?? 0) + 1;
    }
    return totals;
  };
  for (const snapshot of snapshots) {
    const { date, recent, baseline, fortnight, fortnightBaseline, followup } = snapshot;
    const asOfToday = date === current;
    let inventory;
    if (!asOfToday) {
      const stockIds = recent.filter(({ id, units, orders }) => products.has(id) && units >= 3 && orders >= 3).map(({ id }) => id);
      try {
        inventory = await historicalStock(admin, date, stockIds);
      } catch (error) {
        log(`Backtest ${date}: ${error.message}`);
      }
    }
    const original = rankProducts([], recent, baseline, products, { inventory });
    const proposed = rankProducts([], recent, baseline, products, { fortnight, fortnightBaseline, selloutDays: 7, inventory });
    for (const key of ['trending', 'sellingFast']) {
      if (key === 'sellingFast' && !asOfToday && !inventory?.size) continue;
      const added = proposed[key].filter((id) => !original[key].includes(id));
      const validated = asOfToday ? null : added.filter((gid) => {
        const id = gid.split('/').at(-1);
        const minimum = key === 'sellingFast' ? inventory.get(id) : 2;
        return (followup.get(id) ?? 0) >= minimum;
      }).length;
      log(`Backtest ${JSON.stringify({ date, key, before: original[key].length, after: proposed[key].length,
        previousDepartments: categoryCounts(original[key]), departments: categoryCounts(proposed[key]),
        added: categoryCounts(added), followupDemandConfirmed: validated,
        stock: asOfToday ? 'live online inventory' : 'historical on-hand snapshot', inventoryProducts: inventory?.size })}`);
    }
  }
}

export async function refreshHomepageRankings(admin, { apply = false, backtest = false, now = new Date(), wait = delay, log = console.log } = {}) {
  const identity = await admin(`query RankingStore($publication: ID!) {
    shop { myshopifyDomain ianaTimezone }
    publication(id: $publication) { channels(first: 10) { nodes { handle } } }
  }`, { publication: PUBLICATION_ID });
  if (identity.shop?.myshopifyDomain !== SHOP || identity.shop.ianaTimezone !== TIME_ZONE ||
      !identity.publication?.channels?.nodes?.some(({ handle }) => handle === 'online_store')) {
    throw new Error('Shopify did not verify the Lavishta store and Online Store publication.');
  }

  const windows = dateWindows(now);
  if (backtest) return backtestRankings(admin, windows.recent[1], log);
  const cutoff = windows.recent[1];
  const [best, recent, fortnight] = await Promise.all([
    readSales(admin, windows.best),
    readSales(admin, windows.recent),
    readSales(admin, [reportDay(cutoff, -13), cutoff]),
  ]);
  const candidateIds = [...new Set([
    ...best.filter(({ units, orders }) => units > 0 && orders >= 1).map(({ id }) => id),
    ...recent.filter(({ units, orders }) => units >= 3 && orders >= 3).map(({ id }) => id),
    ...fortnight.filter(({ units, orders }) => units >= 7 && orders >= 4).map(({ id }) => id),
  ])];
  const products = await readProducts(admin, candidateIds);
  async function trendBaseline(sales, dates) {
    const baseline = new Map();
    const ids = sales.filter(({ id, units, orders }) => products.has(id) && units >= 7 && orders >= 4)
      .map(({ id }) => id);
    for (const batch of chunks(ids, 50)) {
      for (const { id, units } of await readSales(admin, dates, batch)) baseline.set(id, units);
    }
    return baseline;
  }
  const [baseline, fortnightBaseline] = await Promise.all([
    trendBaseline(recent, windows.baseline),
    trendBaseline(fortnight, [reportDay(cutoff, -41), reportDay(cutoff, -14)]),
  ]);
  const ranked = rankProducts(best, recent, baseline, products, { fortnight, fortnightBaseline, selloutDays: 7 });

  // Verify all target collections before making the first write.
  const plans = [];
  for (const [key, id] of Object.entries(COLLECTIONS)) {
    const current = await readCollection(admin, id);
    const { handle } = current;
    const desired = ranked[key];
    const hold = desired.length === 0 && key !== 'sellingFast';
    const changed = !hold && !sameOrder(current.order, desired);
    plans.push({ handle, current, desired, hold, changed });
  }

  for (const { handle, current, desired, hold, changed } of plans) {
    if (hold) {
      log(`${handle}: no qualifying products, kept the existing ranking.`);
      continue;
    }
    if (apply && changed) await applyCollection(admin, handle, current, desired, wait);
    const status = changed ? (apply ? 'updated and verified' : 'would update') : 'already current';
    log(`${handle}: ${desired.length} qualifying picks, ${status}.`);
  }
  return plans.map(({ handle, desired, hold, changed }) => ({ handle, count: desired.length, hold, changed }));
}

async function createShopifyClient({ fetch, clientId, clientSecret, wait }) {
  if (!clientId || !clientSecret) {
    throw new Error('Configure SHOPIFY_RANKINGS_CLIENT_ID and SHOPIFY_RANKINGS_CLIENT_SECRET.');
  }
  const authorization = await fetch(`https://${SHOP}/admin/oauth/access_token`, {
    method: 'POST',
    redirect: 'error',
    headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      grant_type: 'client_credentials', client_id: clientId, client_secret: clientSecret,
    }),
    signal: AbortSignal.timeout(30000),
  });
  if (!authorization.ok) {
    throw new Error(`Shopify app authentication failed (HTTP ${authorization.status}).`);
  }
  const { access_token: token } = await authorization.json().catch(() => ({}));
  if (typeof token !== 'string' || token.length === 0) throw new Error('Shopify did not issue an app access token.');

  return async (query, variables, { write = false } = {}) => {
    let code = 'request failed';
    let ambiguous = false;
    for (let attempt = 0; attempt < (write ? 1 : 3); attempt += 1) {
      if (attempt) await wait(attempt * 3000);
      let response;
      try {
        response = await fetch(`https://${SHOP}/admin/api/${API_VERSION}/graphql.json`, {
          method: 'POST',
          redirect: 'error',
          headers: { 'content-type': 'application/json', 'X-Shopify-Access-Token': token },
          body: JSON.stringify({ query, variables }),
          signal: AbortSignal.timeout(30000),
        });
      } catch {
        ambiguous = true;
        continue;
      }
      if (!response.ok) {
        code = `HTTP ${response.status}`;
        ambiguous = response.status >= 500;
        if (response.status === 429 || ambiguous) continue;
        break;
      }
      if (response.headers.get('x-shopify-api-version') !== API_VERSION) {
        throw new Error('Shopify returned a different Admin API version.');
      }
      const result = await response.json().catch(() => null);
      if (result?.errors?.length) {
        if (result.errors.every(({ extensions }) => extensions?.code === 'THROTTLED')) {
          code = 'throttled';
          continue;
        }
        code = result.errors.some(({ extensions }) => extensions?.code === 'ACCESS_DENIED')
          ? 'access denied' : 'GraphQL rejected the operation';
        break;
      }
      if (result?.data) return result.data;
      code = 'empty response';
      ambiguous = true;
    }
    const operation = query.match(/^\w+ (\w+)/)?.[1] ?? 'request';
    const Failure = write && ambiguous ? UncertainShopifyWrite : Error;
    throw new Failure(`Shopify ${operation}: ${code}.`);
  };
}

async function main(args) {
  if (args.length > 1 || (args.length === 1 && !['--apply', '--backtest'].includes(args[0]))) {
    throw new Error('Usage: node scripts/refresh-homepage-rankings.mjs [--apply|--backtest]');
  }
  const admin = await createShopifyClient({
    fetch: globalThis.fetch,
    clientId: process.env.SHOPIFY_RANKINGS_CLIENT_ID,
    clientSecret: process.env.SHOPIFY_RANKINGS_CLIENT_SECRET,
    wait: delay,
  });
  await refreshHomepageRankings(admin, { apply: args[0] === '--apply', backtest: args[0] === '--backtest' });
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  main(process.argv.slice(2)).catch((error) => {
    console.error(error.message);
    process.exitCode = 1;
  });
}
