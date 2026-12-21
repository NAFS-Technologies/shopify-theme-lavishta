import { Component } from '@theme/component';
import { onAnimationEnd, prefersReducedMotion } from '@theme/utilities';
import { StandardEvents, CartLinesUpdateEvent } from '@shopify/events';

/**
 * A custom element that displays a cart icon.
 *
 * @typedef {object} Refs
 * @property {HTMLElement} cartBubble - The cart bubble element.
 * @property {HTMLElement} cartBubbleText - The cart bubble text element.
 * @property {HTMLElement} cartBubbleCount - The cart bubble count element.
 * @property {HTMLElement | undefined} cartBubbleAccessibleCount - The full count for assistive technology.
 *
 * @extends {Component<Refs>}
 */
class CartIcon extends Component {
  requiredRefs = ['cartBubble', 'cartBubbleText', 'cartBubbleCount'];

  /** @type {AbortController | null} */
  #historyCartController = null;

  /** @type {number} */
  #cartRenderRevision = 0;

  /** @type {number} */
  get currentCartCount() {
    const { cartBubbleCount } = this.refs;
    return parseInt(cartBubbleCount.dataset.cartCount ?? cartBubbleCount.textContent ?? '0', 10);
  }

  set currentCartCount(value) {
    const { cartBubble, cartBubbleCount, cartBubbleAccessibleCount } = this.refs;
    cartBubbleCount.dataset.cartCount = String(value);
    cartBubbleCount.textContent = value < 100 ? String(value) : '';
    cartBubble.toggleAttribute('data-maintain-ratio', value < 100);
    if (cartBubbleAccessibleCount) {
      cartBubbleAccessibleCount.textContent = `${cartBubbleAccessibleCount.dataset.countLabel}: ${value}`;
    }
  }

  connectedCallback() {
    super.connectedCallback();

    document.addEventListener(StandardEvents.cartLinesUpdate, this.onCartUpdate);
    document.addEventListener('reeltap:cart-updated', this.#onReelTapCartUpdate);
    window.addEventListener('pageshow', this.onPageShow);
    this.ensureCartBubbleIsCorrect();

    // A full history reload can emit pageshow before this module upgrades the element.
    if (CartIcon.#getNavigationType() === 'back_forward') {
      this.#reconcileHistoryCart();
    }
  }

  disconnectedCallback() {
    super.disconnectedCallback();

    document.removeEventListener(StandardEvents.cartLinesUpdate, this.onCartUpdate);
    document.removeEventListener('reeltap:cart-updated', this.#onReelTapCartUpdate);
    window.removeEventListener('pageshow', this.onPageShow);
    this.#historyCartController?.abort();
    this.#historyCartController = null;
  }

  /**
   * Handles the page show event when the page is restored from cache.
   * @param {PageTransitionEvent} event - The page show event.
   */
  onPageShow = async (event) => {
    if (!event.persisted) return;

    await this.#reconcileHistoryCart();
  };

  /**
   * Handles the cart update event.
   * @param {CartLinesUpdateEvent} event - The cart update event.
   */
  onCartUpdate = (event) => {
    event.promise
      ?.then(({ cart, detail }) => {
        let itemCount = cart?.totalQuantity ?? (detail?.didError ? undefined : detail?.itemCount);
        // A confirmed add can still have a failed follow-up cart read.
        if (itemCount == null && !detail?.didError && detail?.sections) {
          for (const html of Object.values(detail.sections)) {
            if (typeof html !== 'string' || !html.includes('cartItemCount')) continue;
            const template = document.createElement('template');
            template.innerHTML = html;
            const text = template.content.querySelector('[ref="cartItemCount"]')?.textContent?.trim();
            if (text && /^\d+$/.test(text)) {
              itemCount = Number(text);
              break;
            }
          }
        }
        this.#applyCartCount(itemCount, event.action === 'add' && !detail?.didError && !detail?.cartFeedbackShown);
      })
      .catch((error) => {
        if (error?.name !== 'AbortError') console.warn('[cart-icon] Event promise rejected:', error);
      });
  };

  /** @param {Event} event */
  #onReelTapCartUpdate = (event) => {
    if (event instanceof CustomEvent) this.#applyCartCount(event.detail?.cart?.item_count, false);
  };

  /** @param {number | undefined} itemCount @param {boolean} animate */
  #applyCartCount(itemCount, animate) {
    if (!this.isConnected || itemCount === undefined || !Number.isInteger(itemCount) || itemCount < 0) return;

    this.#cartRenderRevision += 1;
    this.#historyCartController?.abort();
    this.renderCartBubble(itemCount, animate);
  }

  /**
   * Renders the cart bubble.
   * @param {number} itemCount - The absolute number of items in the cart.
   * @param {boolean} [animate=true] - Whether to animate the bubble.
   */
  renderCartBubble = async (itemCount, animate = true) => {
    const previousCount = this.currentCartCount;
    const hideEmpty = itemCount === 0 && !this.hasAttribute('data-show-empty-count');
    this.refs.cartBubbleCount.classList.toggle('hidden', hideEmpty);
    this.refs.cartBubble.classList.toggle('visually-hidden', hideEmpty);
    this.refs.cartBubble.classList.remove('cart-bubble--animating');

    this.currentCartCount = itemCount;

    this.classList.toggle('header-actions__cart-icon--has-cart', itemCount > 0);

    sessionStorage.setItem(
      'cart-count',
      JSON.stringify({
        value: String(this.currentCartCount),
        timestamp: Date.now(),
      })
    );

    if (!animate || itemCount <= previousCount || this.dataset.addToCartAnimation !== 'true' || prefersReducedMotion()) return;

    const revision = this.#cartRenderRevision;
    await new Promise((resolve) => requestAnimationFrame(resolve));
    if (!this.isConnected || revision !== this.#cartRenderRevision || prefersReducedMotion()) return;

    this.refs.cartBubble.classList.add('cart-bubble--animating');
    await onAnimationEnd(this.refs.cartBubbleText);

    if (this.isConnected && revision === this.#cartRenderRevision) {
      this.refs.cartBubble.classList.remove('cart-bubble--animating');
    }
  };

  /**
   * Checks if the cart count is correct.
   */
  ensureCartBubbleIsCorrect = () => {
    // Ensure refs are available
    if (!this.refs.cartBubbleCount) return;

    const sessionStorageCount = sessionStorage.getItem('cart-count');

    // If no session storage data, nothing to check
    if (sessionStorageCount === null) return;

    const visibleCount = String(this.currentCartCount);

    try {
      const { value, timestamp } = JSON.parse(sessionStorageCount);

      // Check if the stored count matches what's visible
      if (value === visibleCount) return;

      // Only update if timestamp is recent (within 10 seconds)
      if (Date.now() - timestamp < 10000) {
        const count = parseInt(value, 10);

        if (count >= 0) {
          this.renderCartBubble(count, false);
        }
      }
    } catch (_) {
      // no-op
    }
  };

  /**
   * Reconciles history-restored markup with the authoritative cart response.
   */
  #reconcileHistoryCart = async () => {
    this.#historyCartController?.abort();
    const controller = new AbortController();
    const cartRenderRevision = this.#cartRenderRevision;
    this.#historyCartController = controller;

    try {
      const response = await fetch(`${Theme.routes.cart_url}.json`, {
        headers: { Accept: 'application/json' },
        credentials: 'same-origin',
        cache: 'no-store',
        signal: controller.signal,
      });
      if (controller.signal.aborted || this.#historyCartController !== controller) return;
      if (!response.ok) throw new Error(`Cart request failed with status ${response.status}`);

      const cart = await response.json();
      if (controller.signal.aborted || this.#historyCartController !== controller) return;

      const itemCount = cart?.item_count;
      if (!Number.isInteger(itemCount) || itemCount < 0) throw new Error('Cart response has an invalid item count');
      if (this.#cartRenderRevision !== cartRenderRevision) return;

      await this.renderCartBubble(itemCount, false);
    } catch (error) {
      if (error?.name !== 'AbortError') console.warn('[cart-icon] History reconciliation failed:', error);
    } finally {
      if (this.#historyCartController === controller) this.#historyCartController = null;
    }
  };

  /**
   * Narrows a performance entry before reading its navigation type.
   * @param {PerformanceEntry | undefined} entry
   * @returns {entry is PerformanceNavigationTiming}
   */
  static #isNavigationTiming(entry) {
    return entry?.entryType === 'navigation';
  }

  /**
   * Returns the current document's navigation type.
   */
  static #getNavigationType() {
    const navigationEntry = globalThis.performance?.getEntriesByType?.('navigation')[0];
    return CartIcon.#isNavigationTiming(navigationEntry) ? navigationEntry.type : undefined;
  }
}

if (!customElements.get('cart-icon')) {
  customElements.define('cart-icon', CartIcon);
}
