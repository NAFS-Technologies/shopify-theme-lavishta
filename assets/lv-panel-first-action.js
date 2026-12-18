(() => {
  const openers = new Map([
    ['#filters-drawer/open', ['theme-drawer']],
    ['#cart-drawer/toggle', ['theme-drawer']],
    ['#search-modal/showDialog', ['dialog-component']],
  ]);
  let pending;
  let ready = document.readyState === 'complete';
  document.addEventListener('DOMContentLoaded', () => { ready = true; }, { once: true });

  function clearPending() {
    pending?.removeAttribute('aria-busy');
    pending = undefined;
  }

  // Keep the first click if a shopper reaches an opener before its module loads.
  document.addEventListener('click', (event) => {
    const trigger = event.target.closest?.('button[aria-haspopup="dialog"], [data-lv-zoom-opener]');
    if (pending !== trigger) clearPending();

    // These header buttons use delegated handlers registered by deferred modules.
    if (!ready && trigger?.matches('#header-component :is([data-lv-dialog="lv-menu-dialog"], [data-lv-open])')) {
      event.preventDefault();
      event.stopImmediatePropagation();
      if (pending !== trigger) {
        pending = trigger;
        trigger.setAttribute('aria-busy', 'true');
        document.addEventListener('DOMContentLoaded', () => replay(trigger), { once: true });
      }
      return;
    }

    const action = trigger?.getAttribute('on:click');
    let componentNames = openers.get(action);
    if (action && trigger.hasAttribute('data-lv-zoom-opener')) {
      componentNames = action.startsWith('/zoom/') ? ['media-gallery', 'zoom-dialog'] : ['zoom-dialog'];
    }
    const missing = componentNames?.filter((name) => !customElements.get(name));
    if (!missing?.length || pending === trigger) return;

    pending = trigger;
    trigger.setAttribute('aria-busy', 'true');
    Promise.all(missing.map((name) => customElements.whenDefined(name))).then(() => replay(trigger));
  }, { capture: true });

  function replay(trigger) {
    if (pending !== trigger) return;
    clearPending();
    if (!trigger.isConnected || !trigger.getClientRects().length) return;
    trigger.focus({ preventScroll: true });
    trigger.click();
  }

  document.addEventListener('keydown', (event) => {
    if (event.key === 'Escape' || event.key === 'Tab') clearPending();
  }, { capture: true });
})();
