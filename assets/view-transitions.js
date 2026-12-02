(function () {
  // In-app WebViews (Android Facebook, Instagram, TikTok, etc.) ship a Chromium
  // WebView build that fails to paint during cross-document (MPA) View
  // Transitions and can freeze or white-screen the storefront on navigation.
  // June 2026 testing. Remove check if ever resolved.
  if (shouldDisableCrossDocumentViewTransitions()) {
    disableCrossDocumentViewTransitions();
  }

  const productDestinationKey = 'lv-product-transition-destination';
  const pageTransitionsEnabled = () => document.documentElement.dataset.pageTransitionEnabled === 'true';
  let productClick;

  const savedScroll = history.state?.scrollTop;
  if (window.navigation?.activation?.navigationType === 'traverse' && Number.isFinite(savedScroll) && savedScroll > 0) {
    // Shopify can stream the header before the results. Wait until the saved offset is reachable.
    const target = new URL(location.href);
    target.hash = 'lv-scroll-content-ready';
    const content = document.createElement('link');
    content.rel = 'expect';
    content.href = target.href;
    content.setAttribute('blocking', 'render');
    document.head.appendChild(content);
  }

  const transitionControls = [
    '[data-lv-zoom-opener]',
    'button[on\\:click="#filters-drawer/open"]',
    'button[on\\:click="#cart-drawer/toggle"]',
    'button[on\\:click="#search-modal/showDialog"]',
    'header-component button[data-lv-dialog="lv-menu-dialog"]',
    'header-component [data-search-inline] input#lv-header-search[type="search"]:not([readonly])',
  ].join(', ');

  document.addEventListener('click', (event) => {
    if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    if (!(event.target instanceof Element) || prefersReducedMotion()) return;
    const card = event.target.closest('product-card, product-card-link, .lv-retail-card');
    if (!card || card.hasAttribute('data-no-navigation') ||
        event.target.closest('button, input, label, select, [tabindex="1"], [data-lv-quick-view]')) return;
    const link = event.target.closest('a[href]') ?? card.querySelector('a[ref="productCardLink"]');
    if (!(link instanceof HTMLAnchorElement) || !link.hasAttribute('href') || link.hasAttribute('download') ||
        (link.target && link.target !== '_self')) return;
    if (link.origin !== location.origin ||
        !(card.dataset.productTransition === 'true' || card.closest('main[data-product-transition="true"]'))) return;
    if (!/\/products\/[^/]+\/?$/.test(link.pathname) || link.pathname === location.pathname) return;

    productClick = { card, destination: link.href };
    if (!link.matches('.lv-card__image-link, .lv-card__title a')) return;
    const image = link.closest('.lv-retail-card')?.querySelector('.lv-card__image:not(.lv-card__image--hover)');
    if (!(image instanceof HTMLImageElement) || !image.complete || !image.naturalWidth) return;
    image.dataset.viewTransitionType = 'product-image-transition';
    image.dataset.viewTransitionTriggered = '';
  });

  window.addEventListener('pageswap', (event) => {
    const { viewTransition, activation } = /** @type {PageSwapEvent} */ (event);
    const click = productClick;
    productClick = undefined;

    if (shouldSkipViewTransition(viewTransition)) {
      /** @type {ViewTransition | null} */ (viewTransition)?.skipTransition();
      return;
    }

    const destination = activation?.entry?.url ?? click?.destination;
    const image = click?.card.querySelector('[data-view-transition-triggered][data-view-transition-type="product-image-transition"]');
    let productTransition = false;
    try {
      sessionStorage.removeItem(productDestinationKey);
      if (image && destination === click?.destination && activation?.navigationType !== 'traverse') {
        sessionStorage.setItem(productDestinationKey, destination);
        productTransition = true;
      }
    } catch {
      // Storage can be disabled. Ordinary page transitions still work.
    }

    if (productTransition) {
      // A recommendation on a PDP must be the only outgoing named product image.
      document.querySelectorAll('[data-view-transition-type="product-image-transition"]').forEach((element) => {
        if (element !== image) element.removeAttribute('data-view-transition-type');
      });
    }
    selectTransition(viewTransition, productTransition);
  });

  window.addEventListener('pagereveal', (event) => {
    const { viewTransition } = /** @type {PageRevealEvent} */ (event);
    let destination;
    try {
      destination = sessionStorage.getItem(productDestinationKey);
      if (destination) sessionStorage.removeItem(productDestinationKey);
    } catch {
      // Storage can be disabled. Ordinary page transitions still work.
    }

    // Restore history before the incoming snapshot, including Back after a viewport resize.
    const { scrollTop, lvScrollOnWrapper } = history.state ?? {};
    const desktop = window.matchMedia('(min-width: 990px)').matches;
    const traversing = window.navigation?.activation?.navigationType === 'traverse';
    if (Number.isFinite(scrollTop) && (desktop || lvScrollOnWrapper || traversing)) {
      const scroller = pageScroller(desktop);
      if (traversing && scrollTop > 0 && document.readyState === 'loading' &&
          (!scroller || scroller.scrollHeight - scroller.clientHeight < scrollTop)) {
        // Some browsers paint before honoring the expectation. Never fade to a partial scroll position.
        viewTransition?.skipTransition();
        document.addEventListener('DOMContentLoaded', () => restoreScroll(pageScroller(desktop), scrollTop), { once: true });
        return;
      }
      restoreScroll(scroller, scrollTop);
    }

    if (shouldSkipViewTransition(viewTransition)) {
      /** @type {ViewTransition | null} */ (viewTransition)?.skipTransition();
      return;
    }

    const productTransition = destination === location.href && window.navigation?.activation?.navigationType !== 'traverse' &&
      Boolean(document.querySelector('main[data-template^="product"] [data-view-transition-type="product-image-transition"]'));
    selectTransition(viewTransition, productTransition, true);
  });

  function pageScroller(desktop) {
    return (desktop && document.querySelector('.page-wrapper')) || document.scrollingElement;
  }

  function restoreScroll(scroller, top) {
    if (scroller && scroller.scrollTop !== top) scroller.scrollTo({ top, behavior: 'instant' });
  }

  /**
   * @param {ViewTransition} transition
   * @param {boolean} productTransition
   * @param {boolean} incoming
   */
  function selectTransition(transition, productTransition, incoming = false) {
    if (!productTransition && !pageTransitionsEnabled()) {
      transition.skipTransition();
      return;
    }

    transition.types.clear();
    transition.types.add(productTransition ? 'product-image-transition' : 'page-navigation');
    cancelOnInput(transition, incoming);
  }

  window.addEventListener('pageshow', (event) => {
    if (!event.persisted) return;
    document.querySelectorAll('[data-view-transition-triggered]').forEach((element) => {
      element.removeAttribute('data-view-transition-triggered');
      element.removeAttribute('data-view-transition-type');
    });
  });

  /**
   * @param {ViewTransition} transition
   * @param {boolean} recoverControl
   */
  function cancelOnInput(transition, recoverControl = false) {
    const controller = new AbortController();
    const options = { capture: true, signal: controller.signal };
    const release = () => controller.abort();
    const skip = () => {
      release();
      transition.skipTransition();
    };

    document.addEventListener('pointerdown', (event) => {
      if (recoverControl && event.isTrusted && event.isPrimary && event.button === 0 &&
          !event.altKey && !event.ctrlKey && !event.metaKey && !event.shiftKey &&
          event.target === document.documentElement) {
        recoverControlTap(event);
      }
      skip();
    }, options);
    document.addEventListener('keydown', skip, options);
    document.addEventListener('wheel', skip, { ...options, passive: true });
    document.addEventListener('touchmove', skip, { ...options, passive: true });
    transition.finished.then(release, release);
  }

  /** @param {PointerEvent} start */
  function recoverControlTap(start) {
    const controller = new AbortController();
    const options = { capture: true, signal: controller.signal };
    const release = () => {
      clearTimeout(timeout);
      clearTimeout(zoomFallback);
      controller.abort();
    };
    const timeout = setTimeout(release, 600);
    let zoomFallback;
    /** @type {HTMLElement | undefined} */
    let control;

    /** @param {PointerEvent} event */
    const samePointer = (event) => event.isTrusted &&
      event.pointerId === start.pointerId && event.pointerType === start.pointerType;
    /** @param {MouseEvent} event */
    const stayedInPlace = (event) => Math.hypot(event.clientX - start.clientX, event.clientY - start.clientY) <= 8;
    /** @param {MouseEvent} event */
    const controlAt = (event) => {
      const hit = document.elementFromPoint(event.clientX, event.clientY);
      const shade = hit?.closest('main[data-template^="product"] variant-picker label.variant-option__button-label');
      if (shade instanceof HTMLLabelElement &&
          shade.control?.matches('input[type="radio"]:enabled:not([aria-disabled="true"])')) {
        return shade;
      }
      return hit?.closest(`:is(${transitionControls}):is(:enabled, [data-lv-zoom-opener]:not(:disabled)):not([aria-disabled="true"])`);
    };
    const activate = () => {
      release();
      if (!control?.isConnected || control !== controlAt(start)) return;
      if (control instanceof HTMLLabelElement) {
        control.control?.focus({ preventScroll: true });
        control.click();
      } else {
        control.focus({ preventScroll: true });
        if (control instanceof HTMLButtonElement || control.hasAttribute('data-lv-zoom-opener')) control.click();
      }
    };

    // Hit testing returns to the page after the transition skips, but the browser
    // can still send the click to <html> because that element received pointerdown.
    document.addEventListener('pointermove', (event) => {
      if (samePointer(event) && !stayedInPlace(event)) release();
    }, options);
    document.addEventListener('pointerup', (event) => {
      if (!samePointer(event)) return;
      const hit = controlAt(event);
      if (!stayedInPlace(event) || !(hit instanceof HTMLElement) || hit !== controlAt(start)) {
        release();
        return;
      }
      control = hit;
      // A touch that began on the snapshot can end without a native click.
      if (start.pointerType === 'touch' && control.hasAttribute('data-lv-zoom-opener')) {
        zoomFallback = setTimeout(activate, 0);
      }
    }, options);
    document.addEventListener('click', (event) => {
      if (!event.isTrusted || !stayedInPlace(event)) return;
      release();
      if (!event.defaultPrevented && (event.target === document.documentElement || event.target === document.body) &&
          control === controlAt(event)) {
        activate();
      }
    }, options);
    for (const name of ['pointerdown', 'pointercancel', 'keydown', 'contextmenu']) {
      document.addEventListener(name, release, options);
    }
  }

  /**
   * @param {ViewTransition | null} viewTransition
   * @returns {boolean}
   */
  function shouldSkipViewTransition(viewTransition) {
    return (
      !viewTransition?.types ||
      isLowPowerDevice() ||
      prefersReducedMotion() ||
      shouldDisableCrossDocumentViewTransitions()
    );
  }

  /**
   * Detect in-app WebViews known to mishandle cross-document view transitions.
   *
   * Reports of in-app browsers WebViews failing to paint during cross-document (MPA) View
   * Transitions that can freeze or white-screen the storefront on navigation.
   * June 2026 testing.  The common factor is the Android System WebView (Chromium WebView),
   * whose UA carries the `; wv)` token inside the platform parenthetical.
   * Remove check if ever resolved.
   *
   * We can't import this from utilities.js here (this file runs before modules),
   * so the equivalent detector in utilities.js must be kept in sync.
   * @param {string} [userAgent=navigator.userAgent] - User-agent string to test.
   * @returns {boolean} True if running inside an unsupported in-app WebView.
   */
  function shouldDisableCrossDocumentViewTransitions(userAgent = navigator.userAgent) {
    const ua = userAgent || '';
    const androidWebView = /\bAndroid\b/i.test(ua) && /;\s?wv\)/i.test(ua);
    const knownInAppBrowser =
      /\b(FBAN|FBAV|FB_IAB|FBIOS|Instagram|musical_ly|Bytedance|BytedanceWebview|trill|TikTok)(?:\b|_)/i.test(ua);
    return androidWebView || knownInAppBrowser;
  }

  /**
   * Disable cross-document (MPA) View Transitions for the current document.
   *
   * A later `@view-transition` rule wins the cascade.
   */
  function disableCrossDocumentViewTransitions() {
    const style = document.createElement('style');
    style.textContent = '@view-transition { navigation: none; }';
    (document.head || document.documentElement).appendChild(style);
  }

  /*
   * We can't import this logic from utilities.js here, but we should keep them in sync.
   */
  function prefersReducedMotion() {
    return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  }

  /*
   * We can't import this logic from utilities.js here, but we should keep them in sync.
   */
  function isLowPowerDevice() {
    /* Skip ESLint compatibility check. Number(undefined) <= 2 is always false anyway. */
    /* eslint-disable-next-line compat/compat */
    return Number(navigator.hardwareConcurrency) <= 2 || Number(navigator.deviceMemory) <= 2;
  }
})();
