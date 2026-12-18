const couponTypes = new Set(['amount-discount', 'percentage-off', 'order-discount', 'free-shipping']);

function wholePoints(value) {
  if (typeof value !== 'number' && (typeof value !== 'string' || !/^\d+$/.test(value))) return null;
  const points = Number(value);
  return Number.isSafeInteger(points) && points >= 0 ? points : null;
}

function getReferralLink(data) {
  if (!data.referralStatus || typeof data.referralLink !== 'string') return '';
  try {
    const link = new URL(data.referralLink);
    return link.protocol === 'https:' && !link.username && !link.password ? link.href : '';
  } catch {
    return '';
  }
}

function readMember(data, customer) {
  const balance = wholePoints(data?.customer_points);
  if (data?.customerExcluded || data?.customer_not_found || String(data?.customerData?.customer_id) !== customer || balance === null) {
    throw new Error('Rewards membership is unavailable');
  }

  const fulfillment = Array.isArray(data.rewardsFullfilment) ? data.rewardsFullfilment : null;
  const active = fulfillment?.filter(({ usageStatus, fulfillmentState, isExpired }) =>
    (usageStatus === 'unused' || usageStatus === 'applied') && fulfillmentState !== 'complete' && !isExpired) ?? [];
  const codes = active.filter(({ code, rewardType }) => typeof code === 'string' && code && couponTypes.has(rewardType));
  const conflicts = Array.isArray(data.redeemConflictWayIds) ? data.redeemConflictWayIds.map(String) : null;
  const programs = Array.isArray(data.redeemProgram) ? data.redeemProgram : [];
  const offers = programs.flatMap((offer) => {
    const points = wholePoints(offer.pointsCost);
    if (offer.type !== 'static' || !couponTypes.has(offer.redeemType) || !offer.id || !offer.title || !points) return [];

    return [{
      id: offer.id,
      name: offer.title,
      type: offer.redeemType,
      points,
      pointsRange: (wholePoints(offer.points_min) || wholePoints(offer.points_step)) ?? null,
      available: fulfillment !== null && (offer.redeemType !== 'amount-discount' || data.rewardRedeemable !== false) &&
        offer.can_redeem !== false &&
        !offer.redemptionLimitReached && !offer.currentlyRedeemed &&
        (!active.length || (conflicts !== null && !conflicts.includes(String(offer.id)))),
    }];
  });

  return { balance, codes, offers, hasOtherRewards: active.length > codes.length || programs.length > offers.length };
}

export function initRewards(root, request = fetch) {
  if (root.hasAttribute('data-rewards-ready')) return;
  root.setAttribute('data-rewards-ready', '');

  const el = (selector) => root.querySelector(selector);
  const { customer, proxy, locale, country, currency } = root.dataset;
  const messages = JSON.parse(el('[data-rewards-messages]').textContent);
  const number = new Intl.NumberFormat(locale);
  const balance = el('[data-balance]');
  const offers = el('[data-offers]');
  const codes = el('[data-codes]');
  const status = el('[data-reward-status]');
  const panelLink = el('[data-panel-link]');
  const dialog = el('dialog');
  let pending = null;
  let redeeming = false;
  let needsReview = false;

  async function post(path, data) {
    const response = await request(proxy + path, {
      method: 'POST',
      credentials: 'same-origin',
      cache: 'no-store',
      redirect: 'error',
      headers: { 'Content-Type': 'application/json' },
      signal: AbortSignal.timeout(12000),
      body: JSON.stringify({ customerId: customer, shopLocale: locale, locale, countryCode: country, currencyCode: currency, ...data }),
    });
    if (!response.ok) throw new Error('Rewards request failed');
    const result = await response.json();
    if (!result || typeof result !== 'object' || Object.hasOwn(result, 'error')) throw new Error('Rewards response was unsuccessful');
    return result;
  }

  async function loadMember() {
    // Use the installed program's storefront proxy. Shopify signs the customer session.
    const data = await post('landing', { type: 'get_landing_data', pagePath: window.location.pathname });
    return { ...readMember(data, customer), referral: getReferralLink(data) };
  }

  function appendCopy(container, title, value, buttonText) {
    const row = el('[data-copy-template]').content.cloneNode(true);
    const input = row.querySelector('input');
    const button = row.querySelector('button');
    const feedback = row.querySelector('[role="status"]');
    row.querySelector('strong').textContent = title;
    input.value = value;
    button.textContent = buttonText;
    button.addEventListener('click', async () => {
      try {
        await navigator.clipboard.writeText(value);
        feedback.textContent = messages.copied;
      } catch {
        input.focus();
        input.select();
        feedback.textContent = messages.copy_selected;
      }
    });
    container.append(row);
  }

  function render(member, message = '') {
    balance.textContent = number.format(member.balance);
    status.textContent = message || (!member.offers.length && !member.codes.length ? messages.unavailable : '');
    panelLink.hidden = !member.hasOtherRewards && !needsReview && member.offers.every((offer) => offer.available);
    offers.replaceChildren();
    codes.replaceChildren();
    for (const reward of member.codes) {
      appendCopy(codes, reward.name || messages.earned_codes, reward.code, messages.copy_code);
    }
    for (const offer of member.offers) {
      const row = el('[data-offer-template]').content.cloneNode(true);
      row.querySelector('strong').textContent = offer.name;
      const detail = row.querySelector('[data-offer-cost]');
      const cost = messages.points_cost.replace('[points]', number.format(offer.points));
      detail.textContent = cost;
      const button = row.querySelector('button');
      button.setAttribute('aria-label', `${button.textContent.trim()} — ${offer.name}`);
      button.disabled = redeeming || needsReview || !offer.available || member.balance < offer.points;
      if (member.balance < offer.points) {
        detail.textContent = `${cost} · ${messages.more_points.replace('[points]', number.format(offer.points - member.balance))}`;
      }
      button.addEventListener('click', () => {
        if (redeeming || needsReview || dialog.open) return;
        pending = offer;
        dialog.returnValue = '';
        el('[data-confirm-cost]').textContent = messages.confirm_cost
          .replace('[points]', number.format(offer.points))
          .replace('[reward]', () => offer.name);
        dialog.showModal();
      });
      offers.append(row);
    }
  }

  async function redeem(offer) {
    let latest;
    try {
      latest = await loadMember();
      const current = latest.offers.find(({ id }) => String(id) === String(offer.id));
      if (!current?.available || current.points !== offer.points || current.type !== offer.type ||
          current.name !== offer.name || latest.balance < current.points) {
        return { member: latest, message: messages.offer_changed };
      }

      // Submit once per confirmation. A failed response can still follow a successful debit.
      const result = await post('redeem-reward', {
        rewardId: current.id,
        redeemType: current.type,
        pointsRange: current.pointsRange,
        isLandingPage: true,
      });
      const code = result.code?.code;
      if (typeof code !== 'string' || !code) throw new Error('Reward code was not returned');
      const updatedBalance = wholePoints(result.customer?.loyaltyPoints);
      if (updatedBalance !== null) latest.balance = updatedBalance;
      latest = await loadMember().catch(() => latest);
      if (!latest.codes.some((reward) => reward.code === code)) {
        latest.codes.unshift({ name: current.name, code });
        if (updatedBalance !== null) latest.balance = updatedBalance;
      }
      // Block a repeat against stale data while the new coupon propagates.
      latest.offers = latest.offers.map((item) => String(item.id) === String(current.id) ? { ...item, available: false } : item);
      return { member: latest, message: messages.redeemed };
    } catch {
      needsReview = true;
      const refreshed = await loadMember().catch(() => null);
      return { member: refreshed || latest, message: messages.redeem_error };
    }
  }

  dialog.addEventListener('close', async () => {
    const offer = pending;
    pending = null;
    if (dialog.returnValue !== 'redeem' || !offer || redeeming || needsReview) return;
    redeeming = true;
    for (const button of offers.querySelectorAll('button')) button.disabled = true;
    status.textContent = messages.loading;
    try {
      const result = navigator.locks
        ? await navigator.locks.request(`lv-rewards-${customer}`, () => redeem(offer))
        : await redeem(offer);
      redeeming = false;
      if (result.member) render(result.member, result.message);
      else {
        status.textContent = result.message;
        panelLink.hidden = false;
      }
    } catch {
      needsReview = true;
      status.textContent = messages.redeem_error;
      panelLink.hidden = false;
    } finally {
      redeeming = false;
    }
  });

  root.hidden = false;
  return loadMember().then((member) => {
    render(member);
    const referralStatus = el('[data-referral-status]');
    if (member.referral) {
      referralStatus.textContent = '';
      appendCopy(el('[data-referral]'), referralStatus.dataset.label, member.referral, messages.copy_link);
      const share = el('[data-referral-share]');
      if (share) {
        const url = new URL('https://wa.me/');
        url.searchParams.set('text', member.referral);
        share.href = url.href;
        share.hidden = false;
      }
    } else {
      referralStatus.textContent = messages.referral_unavailable;
    }
  }).catch(() => {
    status.textContent = messages.load_error;
    el('[data-referral-status]').textContent = messages.referral_unavailable;
    panelLink.hidden = false;
  });
}

if (typeof document !== 'undefined') {
  const start = (scope) => scope.querySelectorAll('[data-rewards-member]').forEach((root) => initRewards(root));
  start(document);
  document.addEventListener('shopify:section:load', ({ target }) => start(target));
}
