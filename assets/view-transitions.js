(function () {
  // In-app WebViews (Android Facebook, Instagram, TikTok, etc.) ship a Chromium
  // WebView build that fails to paint during cross-document (MPA) View
  // Transitions and can freeze or white-screen the storefront on navigation.
  // June 2026 testing. Remove check if ever resolved.
  if (shouldDisableCrossDocumentViewTransitions()) {
    disableCrossDocumentViewTransitions();
  }

  const idleCallback = typeof requestIdleCallback === 'function' ? requestIdleCallback : setTimeout;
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
    const link = event.target.closest('.lv-card__image-link, .lv-card__title a');
    if (!(link instanceof HTMLAnchorElement) || link.hasAttribute('download') || (link.target && link.target !== '_self')) return;
    if (link.origin !== location.origin || !link.closest('main[data-product-transition="true"]')) return;
    if (!/\/products\/[^/]+\/?$/.test(link.pathname) || link.pathname === location.pathname) return;

    const image = link.closest('.lv-retail-card')?.querySelector('.lv-card__image:not(.lv-card__image--hover)');
    if (!(image instanceof HTMLImageElement) || !image.complete || !image.naturalWidth) return;
    image.dataset.viewTransitionType = 'product-image-transition';
    image.dataset.viewTransitionTriggered = '';
  });

  window.addEventListener('pageswap', async (event) => {
    const { viewTransition } = /** @type {PageSwapEvent} */ (event);

    if (shouldSkipViewTransition(viewTransition)) {
      /** @type {ViewTransition | null} */ (viewTransition)?.skipTransition();
      return;
    }

    cancelOnInput(viewTransition);

    // Clean in case you landed on the pdp first. We want to remove the default transition type on the PDP media gallery so there is no duplicate transition name
    document
      .querySelectorAll('[data-view-transition-type]:not([data-view-transition-triggered])')
      .forEach((element) => {
        element.removeAttribute('data-view-transition-type');
      });

    const transitionTriggered = document.querySelector('[data-view-transition-triggered]');
    const transitionType = transitionTriggered?.getAttribute('data-view-transition-type');

    if (transitionType) {
      viewTransition.types.clear();
      viewTransition.types.add(transitionType);
      sessionStorage.setItem('custom-transition-type', transitionType);
    } else {
      viewTransition.types.clear();
      viewTransition.types.add('page-navigation');
      sessionStorage.removeItem('custom-transition-type');
    }
  });

  window.addEventListener('pagereveal', async (event) => {
    const { viewTransition } = /** @type {PageRevealEvent} */ (event);

    if (shouldSkipViewTransition(viewTransition)) {
      /** @type {ViewTransition | null} */ (viewTransition)?.skipTransition();
      return;
    }

    cancelOnInput(viewTransition, true);

    const customTransitionType = sessionStorage.getItem('custom-transition-type');

    if (customTransitionType) {
      viewTransition.types.clear();
      viewTransition.types.add(customTransitionType);

      await viewTransition.finished.catch(() => {});

      viewTransition.types.clear();
      viewTransition.types.add('page-navigation');

      idleCallback(() => {
        sessionStorage.removeItem('custom-transition-type');
        document.querySelectorAll('[data-view-transition-type]').forEach((element) => {
          element.removeAttribute('data-view-transition-type');
        });
      });
    } else {
      viewTransition.types.clear();
      viewTransition.types.add('page-navigation');
    }
  });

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
