/** Mobile-only enhancements of the existing Liquid navigation and native Shopify cart.
 * No replacement navigation tree, cart API mutations, or third-party dependencies.
 */
const textInput = 'input:not([type]),input[type="text"],input[type="search"],input[type="email"],input[type="tel"],input[type="number"],input[type="password"],input[type="url"],textarea,[contenteditable="true"]';

export function cartCountFromUpdate(update) {
  const count = update?.cart?.totalQuantity ?? update?.detail?.itemCount;
  return Number.isSafeInteger(count) && count >= 0 ? count : null;
}

export function enhanceMobileMenu(dialog, media) {
  const list = dialog.querySelector('.lv-nav-list--mobile');
  const back = dialog.querySelector('[data-lv-menu-back]');
  const title = dialog.querySelector('[data-lv-menu-panel-title]');
  const wordmark = dialog.querySelector('#lv-menu-title');
  if (!list || !back || !title || !wordmark) return;
  const doc = dialog.ownerDocument;
  const groups = [...list.querySelectorAll(':scope > li > details.lv-nav-disclosure')];
  const children = [];
  let current = null;
  let child = null;
  let rootScroll = 0;
  let groupScroll = 0;
  const name = (element) => element?.textContent.trim() || '';
  const scrollTop = (position) => { dialog.scrollTop = position; };
  const focus = (element) => element?.focus({ preventScroll: true });

  // A child with a real landing page gets a separate disclosure button. Its original
  // link is never repurposed, and all links remain accessible without JavaScript.
  for (const group of groups) {
    for (const column of group.querySelectorAll('.lv-mega-column')) {
      const anchor = column.querySelector(':scope > a.lv-mega-title');
      const sublist = column.querySelector(':scope > ul');
      if (!anchor || !sublist) continue;
      const row = doc.createElement('div');
      row.className = 'lv-menu-child-row';
      anchor.before(row);
      row.append(anchor);
      const trigger = doc.createElement('button');
      trigger.type = 'button';
      trigger.className = 'lv-icon-button lv-menu-child-trigger';
      trigger.setAttribute('aria-label', (dialog.dataset.lvMenuExplore || 'Explore') + ' ' + name(anchor));
      trigger.setAttribute('aria-expanded', 'false');
      trigger.hidden = true;
      const chevron = group.querySelector(':scope > summary svg')?.cloneNode(true);
      if (chevron) trigger.append(chevron);
      else trigger.textContent = '›';
      row.append(trigger);
      children.push({ column, group, trigger, anchor });
      trigger.addEventListener('click', () => {
        if (!media.matches || current !== group) return;
        groupScroll = dialog.scrollTop;
        child = { column, trigger, anchor };
        render();
        scrollTop(0);
        focus(back);
      });
    }
  }

  function render() {
    const enabled = media.matches;
    const level = enabled && current ? (child ? '2' : '1') : '0';
    dialog.dataset.lvMenuEnhanced = String(enabled);
    dialog.dataset.lvMenuLevel = level;
    back.hidden = level === '0';
    title.hidden = level === '0';
    wordmark.hidden = level !== '0';
    dialog.setAttribute('aria-labelledby', level === '0' ? wordmark.id : title.id);
    title.textContent = child ? name(child.anchor) : name(current?.querySelector(':scope > summary'));
    for (const group of groups) {
      if (enabled) group.open = group === current;
      group.parentElement.toggleAttribute('data-lv-menu-selected', enabled && group === current);
    }
    for (const item of children) {
      item.trigger.hidden = !enabled || item.group !== current || Boolean(child);
      item.trigger.setAttribute('aria-expanded', String(child?.column === item.column));
      item.column.toggleAttribute('data-lv-menu-child-selected', child?.column === item.column);
    }
  }
  function reset() {
    current = null;
    child = null;
    render();
  }
  function goBack() {
    if (child) {
      const trigger = child.trigger;
      child = null;
      render();
      scrollTop(groupScroll);
      focus(trigger);
    } else if (current) {
      const summary = current.querySelector(':scope > summary');
      reset();
      scrollTop(rootScroll);
      focus(summary);
    }
  }
  for (const group of groups) {
    group.querySelector(':scope > summary')?.addEventListener('click', (event) => {
      if (!media.matches) return;
      event.preventDefault();
      rootScroll = dialog.scrollTop;
      current = group;
      child = null;
      render();
      scrollTop(0);
      focus(back);
    });
  }
  back.addEventListener('click', goBack);
  dialog.addEventListener('cancel', (event) => {
    if (media.matches && current) { event.preventDefault(); goBack(); }
  });
  dialog.addEventListener('close', () => { reset(); scrollTop(0); });
  media.addEventListener?.('change', () => {
    if (!media.matches && current) focus(dialog.querySelector('[data-lv-dialog-close]'));
    reset();
  });
  reset();
}

export function initMobileExperience(doc = document, win = window) {
  const media = win.matchMedia('(max-width: 749px)');
  const menu = doc.getElementById('lv-menu-dialog');
  if (menu) enhanceMobileMenu(menu, media);
  const bar = doc.querySelector('.lv-mobile-bar');
  const count = bar?.querySelector('[data-lv-cart-count]');
  const cartLink = count?.closest('a');
  let revision = 0;
  let pending = null;
  function renderCartCount(value) {
    if (!count || !cartLink || !Number.isSafeInteger(value) || value < 0) return;
    count.textContent = value > 99 ? '99+' : String(value);
    count.hidden = value === 0;
    const label = cartLink.dataset.lvCartLabel || '';
    if (label) cartLink.setAttribute('aria-label', value ? label + ' (' + value + ')' : label);
  }
  if (count) {
    doc.addEventListener('shopify:cart:lines-update', (event) => {
      if (!event.promise) return;
      const ticket = ++revision;
      pending?.abort();
      event.promise.then((update) => {
        if (ticket === revision) renderCartCount(cartCountFromUpdate(update));
      }).catch(() => {});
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
  const updateKeyboard = () => {
    const editing = doc.activeElement?.matches(textInput);
    const obscured = viewport && win.innerHeight - viewport.height > 120;
    doc.body.toggleAttribute('data-lv-keyboard-open', Boolean(media.matches && editing && obscured));
  };
  viewport?.addEventListener('resize', updateKeyboard, { passive: true });
  doc.addEventListener('focusin', updateKeyboard);
  doc.addEventListener('focusout', () => win.requestAnimationFrame(updateKeyboard));
  media.addEventListener?.('change', updateKeyboard);
  updateKeyboard();
}

if (typeof document !== 'undefined') initMobileExperience();
