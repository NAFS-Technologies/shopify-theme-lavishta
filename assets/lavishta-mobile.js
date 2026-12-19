/** Mobile-only enhancements of the existing Liquid navigation and native Shopify cart.
 * No replacement navigation tree, cart API mutations, or third-party dependencies.
 */
const textInput = 'input:not([type]),input[type="text"],input[type="search"],input[type="email"],input[type="tel"],input[type="number"],input[type="password"],input[type="url"],textarea,[contenteditable="true"]';

export function cartCountFromUpdate(update) {
  const count = update?.cart?.totalQuantity ?? update?.detail?.itemCount;
  return Number.isSafeInteger(count) && count >= 0 ? count : null;
}

export function initMobileExperience(doc = document, win = window) {
  const media = win.matchMedia('(max-width: 749px)');
  const bar = doc.querySelector('.lv-mobile-bar');
  const count = bar?.querySelector('[data-lv-cart-count]');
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
    const initial = Number(count.dataset.lvCartCount);
    if (Number.isSafeInteger(initial)) renderCartCount(initial);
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
    // Native back/forward cache can restore stale Liquid markup. Reconcile only
    // on history restoration, never poll or duplicate the normal cart mutation.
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

  // Keyboard state is scoped to text entry and the actual visual viewport, not
  // all viewport resizes (browser address bars and device rotation also resize).
  const viewport = win.visualViewport;
  let visibleHeight = '';
  let visibleTop = '';
  const updateKeyboard = () => {
    const viewportHeight = viewport?.scale === 1 ? viewport.height : null;
    const viewportGap = viewportHeight === null ? 0 : win.innerHeight - viewportHeight;
    const editing = media.matches && viewportGap > 120 && doc.activeElement?.matches(textInput);
    const height = viewportGap > 1 ? viewportHeight + 'px' : '';
    const top = viewportGap > 1 ? viewport.offsetTop + 'px' : '';

    doc.body.toggleAttribute('data-lv-keyboard-open', Boolean(editing));
    if (height !== visibleHeight) {
      visibleHeight = height;
      doc.body.style.setProperty('--lv-visible-height', height);
    }
    if (top !== visibleTop) {
      visibleTop = top;
      doc.body.style.setProperty('--lv-visible-top', top);
    }
  };
  viewport?.addEventListener('resize', updateKeyboard, { passive: true });
  viewport?.addEventListener('scroll', updateKeyboard, { passive: true });
  doc.addEventListener('focusin', updateKeyboard);
  doc.addEventListener('focusout', () => win.requestAnimationFrame(updateKeyboard));
  win.addEventListener('resize', updateKeyboard, { passive: true });
  media.addEventListener?.('change', updateKeyboard);
  // The CSS viewport defaults cover the initial paint. Sample after that
  // frame so the module does not synchronously lay out the whole document.
  if (viewport) win.requestAnimationFrame(() => win.setTimeout(updateKeyboard, 0));
}

if (typeof document !== 'undefined') initMobileExperience();
