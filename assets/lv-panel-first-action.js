(() => {
  const openers = new Map([
    ['#filters-drawer/open', ['theme-drawer']],
    ['#cart-drawer/toggle', ['theme-drawer']],
    ['#search-modal/showDialog', ['dialog-component']],
  ]);
  let pending;

  function clearPending() {
    pending?.removeAttribute('aria-busy');
    pending = undefined;
  }

  // Keep the first click if a shopper reaches an opener before its module loads.
  document.addEventListener('click', (event) => {
    const trigger = event.target.closest?.('button[aria-haspopup="dialog"], [data-lv-zoom-opener]');
    if (pending !== trigger) clearPending();

    const action = trigger?.getAttribute('on:click');
    let componentNames = openers.get(action);
    if (action && trigger.hasAttribute('data-lv-zoom-opener')) {
      componentNames = action.startsWith('/zoom/') ? ['media-gallery', 'zoom-dialog'] : ['zoom-dialog'];
    }
    const missing = componentNames?.filter((name) => !customElements.get(name));
    if (!missing?.length || pending === trigger) return;

    pending = trigger;
    trigger.setAttribute('aria-busy', 'true');
    Promise.all(missing.map((name) => customElements.whenDefined(name))).then(() => {
      if (pending !== trigger) return;
      clearPending();
      if (!trigger.isConnected || !trigger.getClientRects().length) return;
      trigger.focus({ preventScroll: true });
      trigger.click();
    });
  }, { capture: true });

  document.addEventListener('keydown', (event) => {
    if (event.key === 'Escape' || event.key === 'Tab') clearPending();
  }, { capture: true });
})();
