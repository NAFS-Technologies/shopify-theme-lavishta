import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { JSDOM } from 'jsdom';
import { parse } from 'jsonc-parser';
import { Liquid } from 'liquidjs';
import { initRewards } from '../assets/lavishta-rewards.js';

const snippet = readFileSync(new URL('../snippets/lv-rewards-member.liquid', import.meta.url), 'utf8');
const translations = parse(
  readFileSync(new URL('../locales/en.default.json', import.meta.url), 'utf8'),
);
const liquid = new Liquid();
liquid.registerFilter('t', (key, ...args) => {
  const values = Object.fromEntries(args);
  return key.split('.').reduce((node, segment) => node[segment], translations)
    .replace(/{{\s*(\w+)\s*}}/g, (_, name) => values[name]);
});

const referral = 'https://rewards.example.test/referral';
const offer = { id: 42, title: 'Tk50 off coupon', type: 'static', redeemType: 'amount-discount', pointsCost: 1500 };
const code = { name: offer.title, code: 'FIXTURE-CODE', rewardType: offer.redeemType, usageStatus: 'unused' };
const member = {
  customerData: { customer_id: 123 },
  customer_points: 2000,
  referralStatus: true,
  referralLink: referral,
  redeemProgram: [offer],
  rewardsFullfilment: [],
  redeemConflictWayIds: [],
};

async function render(t, onRequest) {
  const html = await liquid.parseAndRender(snippet, {
    account_url: '/account',
    routes: { root_url: '/' },
    request: { locale: { iso_code: 'en' } },
    customer: { id: 123 },
    localization: { country: { iso_code: 'BD', currency: { iso_code: 'BDT' } } },
  });
  const dom = new JSDOM(html, { url: 'https://lavishta.example.test/pages/lavishta-rewards' });
  const previousWindow = Object.getOwnPropertyDescriptor(globalThis, 'window');
  Object.defineProperty(globalThis, 'window', { configurable: true, value: dom.window });
  t.after(() => {
    dom.window.close();
    if (previousWindow) Object.defineProperty(globalThis, 'window', previousWindow);
    else delete globalThis.window;
  });
  const root = dom.window.document.querySelector('[data-rewards-member]');
  const dialog = root.querySelector('dialog');
  dialog.showModal = () => { dialog.open = true; };
  dialog.close = (result) => {
    dialog.open = false;
    dialog.returnValue = result;
    dialog.dispatchEvent(new dom.window.Event('close'));
  };
  const request = t.mock.fn(async (url, request) => {
    const data = JSON.parse(request.body);
    assert.equal(data.customerId, '123');
    assert.equal(request.credentials, 'same-origin');
    const result = onRequest(url, data);
    return { ok: true, json: async () => result };
  });
  await initRewards(root, request);
  return { root, request };
}

async function close(dialog, result) {
  const closed = new Promise((resolve) => dialog.addEventListener('close', resolve, { once: true }));
  dialog.close(result);
  await closed;
  await new Promise(setImmediate);
}

async function confirm(root) {
  const dialog = root.querySelector('dialog');
  root.querySelector('[data-offers] button').click();
  assert.equal(dialog.open, true);
  assert.match(root.querySelector('[data-confirm-cost]').textContent, /1,500 points/);
  await close(dialog, 'redeem');
}

test('shows live member data and issues one coupon after confirmation', async (t) => {
  let issued = false;
  let redemptions = 0;
  const { root, request } = await render(t, (url, data) => {
    if (url === '/apps/casa-loyalty/landing') {
      return issued ? { ...member, customer_points: 500, rewardsFullfilment: [code], redeemConflictWayIds: [42] } : member;
    }
    assert.equal(url, '/apps/casa-loyalty/redeem-reward');
    assert.equal(data.isLandingPage, true);
    assert.equal(data.rewardId, 42);
    assert.equal(data.redeemType, 'amount-discount');
    redemptions++;
    issued = true;
    return { code: { code: 'FIXTURE-CODE' }, customer: { loyaltyPoints: 500 } };
  });

  assert.equal(root.querySelector('[data-balance]').textContent, '2,000');
  assert.equal(root.querySelector('[data-referral] input').value, referral);
  const share = root.querySelector('[data-referral-share]');
  assert.equal(share.hidden, false);
  const shareUrl = new URL(share.href);
  assert.equal(shareUrl.origin, 'https://wa.me');
  assert.equal(shareUrl.searchParams.get('text'), referral);
  root.querySelector('[data-offers] button').click();
  await close(root.querySelector('dialog'), 'cancel');
  assert.equal(request.mock.callCount(), 1);
  await confirm(root);
  assert.equal(redemptions, 1);
  assert.equal(root.querySelector('[data-balance]').textContent, '500');
  assert.equal(root.querySelector('[data-codes] input').value, 'FIXTURE-CODE');
  assert.equal(root.querySelector('[data-offers] button').disabled, true);
  root.querySelector('[data-codes] button').click();
  await new Promise(setImmediate);
  assert.equal(root.ownerDocument.activeElement.value, 'FIXTURE-CODE');
});

test('reconciles an ambiguous redemption without submitting it again', async (t) => {
  let redemptions = 0;
  const { root } = await render(t, (url) => {
    if (url.endsWith('/landing')) {
      return redemptions ? { ...member, customer_points: 500, rewardsFullfilment: [code] } : member;
    }
    redemptions++;
    throw new Error('Response disconnected after debit');
  });

  await confirm(root);
  assert.equal(redemptions, 1);
  assert.equal(root.querySelector('[data-codes] input').value, 'FIXTURE-CODE');
  assert.equal(root.querySelector('[data-offers] button').disabled, true);
  assert.match(root.querySelector('[data-reward-status]').textContent, /couldn’t confirm/);
});

test('rechecks the points cost before issuing a coupon', async (t) => {
  let reads = 0;
  const { root } = await render(t, (url) => {
    assert.equal(url, '/apps/casa-loyalty/landing');
    return ++reads === 1 ? member : { ...member, redeemProgram: [{ ...offer, pointsCost: 1800 }] };
  });
  await confirm(root);
  assert.equal(reads, 2);
  assert.match(root.querySelector('[data-reward-status]').textContent, /reward has changed/);
  assert.match(root.querySelector('[data-offer-cost]').textContent, /1,800 points/);
});

test('keeps rewards disabled below the points threshold', async (t) => {
  const { root, request } = await render(t, () => ({ ...member, customer_points: 100 }));
  const button = root.querySelector('[data-offers] button');
  assert.equal(button.disabled, true);
  assert.match(root.querySelector('[data-offer-cost]').textContent, /1,400 more to redeem/);
  button.click();
  assert.equal(request.mock.callCount(), 1);
});
