const textInput = 'input:is(:not([type]),[type=text],[type=search],[type=email],[type=tel],[type=number],[type=password],[type=url]),textarea,[contenteditable=true]';

export function cartCountFromUpdate(update) {
  const count = update?.cart?.totalQuantity ?? update?.detail?.itemCount;
  return Number.isSafeInteger(count) && count >= 0 ? count : null;
}

export function initMobileExperience(doc = document, win = window) {
  const media = win.matchMedia('(max-width: 749px)');
  const count = doc.querySelector('.lv-mobile-bar [data-lv-cart-count]');
  const cartLink = count?.closest('a');
  let revision = 0;
  let pending = null;
  function renderCartCount(value) {
    if (!count || !cartLink || !Number.isSafeInteger(value) || value < 0) return;
    const quantity = String(value);
    const badge = value > 99 ? '99+' : quantity;
    if (count.dataset.lvCartCount !== quantity) count.dataset.lvCartCount = quantity;
    if (count.textContent !== badge) count.textContent = badge;
    if (count.hidden !== (value === 0)) count.hidden = value === 0;
    const label = cartLink.dataset.lvCartLabel;
    if (label) {
      const accessibleLabel = value ? label + ' (' + value + ')' : label;
      if (cartLink.getAttribute('aria-label') !== accessibleLabel) cartLink.setAttribute('aria-label', accessibleLabel);
    }
  }
  if (count) {
    renderCartCount(Number(count.dataset.lvCartCount));
    doc.addEventListener('shopify:cart:lines-update', (event) => {
      if (!event.promise) return;
      const ticket = ++revision;
      pending?.abort();
      event.promise.then((update) => {
        if (ticket !== revision) return;
        const value = cartCountFromUpdate(update);
        if (value !== null) renderCartCount(value);
      }).catch(() => { if (ticket === revision) reconcile(); });
    });
    // History restoration can revive stale Liquid counts.
    async function reconcile() {
      if (!media.matches || !cartLink) return;
      pending?.abort();
      const controller = new win.AbortController();
      pending = controller;
      const ticket = ++revision;
      try {
        const url = new URL(cartLink.href, win.location.href);
        if (url.origin !== win.location.origin) return;
        url.pathname = url.pathname.replace(/\/$/, '') + '.js';
        url.search = '';
        const response = await win.fetch(url.href, { credentials: 'same-origin', cache: 'no-store', signal: controller.signal });
        if (!response.ok) return;
        const cart = await response.json();
        if (ticket === revision && !controller.signal.aborted) renderCartCount(cart.item_count);
      } catch { /* keep the last confirmed count */ }
      finally { if (pending === controller) pending = null; }
    }
    win.addEventListener('pageshow', event => { if (event.persisted) reconcile(); });
    if (win.performance?.getEntriesByType?.('navigation')?.[0]?.type === 'back_forward') reconcile();
  }

  const view = win.visualViewport;
  if (!view) return;
  let queued = false, resize = true, gap = 0;
  function setDimension(key, value) {
    const { style } = doc.body;
    if (style.getPropertyValue(key) !== value) style.setProperty(key, value);
  }
  function sample() {
    queued = false;
    const { body } = doc;
    if (resize) {
      resize = false;
      const height = view.scale === 1 ? view.height : 0;
      gap = height ? win.innerHeight - height : 0;
      setDimension('--lv-visible-height', gap > 1 ? height + 'px' : '');
    }
    setDimension('--lv-visible-top', gap > 1 ? view.offsetTop + 'px' : '');
    body.toggleAttribute('data-lv-keyboard-open', !!(media.matches && gap > 120 && doc.activeElement?.matches(textInput)));
  }
  function queue(event) {
    if (event.type === 'resize' || event.type === 'change') resize = true;
    if (queued || (event.type === 'scroll' && gap <= 1)) return;
    queued = true;
    win.requestAnimationFrame(sample);
  }
  view.addEventListener('resize', queue);
  view.addEventListener('scroll', queue, { passive: true });
  doc.addEventListener('focusin', queue);
  doc.addEventListener('focusout', queue);
  win.addEventListener('resize', queue);
  media.addEventListener?.('change', queue);
  // The panels use 100dvh until the keyboard or viewport actually changes.
  // Cover autofocus and restored inputs that predate these listeners.
  if (doc.activeElement?.matches(textInput)) queue({ type: 'focusin' });
}

if (typeof document !== 'undefined') initMobileExperience();
