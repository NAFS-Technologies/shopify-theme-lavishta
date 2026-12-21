import { undoLine } from './lavishta-shopping-model.js';
import { Component } from '@theme/component';
import {
  fetchConfig,
  debounce,
  onAnimationEnd,
  prefersReducedMotion,
  resetShimmer,
  startViewTransition,
} from '@theme/utilities';
import { morphSection, sectionRenderer } from '@theme/section-renderer';
import { ThemeEvents, QuantitySelectorUpdateEvent, CartSectionRestoredEvent } from '@theme/events';
import { cartPerformance } from '@theme/performance';
import {
  createViewEventElement,
  CartErrorEvent,
  CartDiscountUpdateEvent,
  CartLinesUpdateEvent,
  CartNoteUpdateEvent,
  StandardEvents,
} from '@shopify/events';

let pendingCartMutation = Promise.resolve();

/** Serializes merchandise and gift-wrap mutations, including across tabs where supported. */
export function withCartMutationLock(mutate) {
  if (navigator.locks) return navigator.locks.request('lv-cart-mutation', mutate);
  const operation = pendingCartMutation.then(mutate);
  pendingCartMutation = operation.then(() => {}, () => {});
  return operation;
}

/** @typedef {import('./utilities').TextComponent} TextComponent */

function cartUpdateErrorMessage() {
  return document.documentElement.lang.toLowerCase().split('-')[0] === 'bn'
    ? 'ব্যাগ আপডেট করা যায়নি।'
    : 'Could not update your bag.';
}

/**
 * A custom element that displays a cart items component.
 *
 * @typedef {object} Refs
 * @property {HTMLTableRowElement[]} cartItemRows - The cart item rows.
 * @property {TextComponent} cartTotal - The cart total.
 *
 * @extends {Component<Refs>}
 */
export class CartItemsComponent extends createViewEventElement(Component) {
  /** @type {Set<Promise<boolean>>} */
  static #pendingQuantityUpdates = new Set();

  #quantityMutations = 0;

  /** The number of Check out submits that wait for quantity saves, across all cart instances. */
  static #checkoutHolds = 0;

  /**
   * Includes quantity mutations, their section renders, and control cleanup across all cart instances.
   * Each promise resolves to true when the store rejected the quantity and the line shows the error.
   * @returns {ReadonlyArray<Promise<boolean>>} A snapshot that cannot modify the shared pending set.
   */
  static get pendingQuantityUpdates() {
    return Array.from(CartItemsComponent.#pendingQuantityUpdates);
  }

  /** @type {Map<EventTarget, QuantitySelectorUpdateEvent>} */
  #queuedQuantityChanges = new Map();

  #saveQuantityChanges = debounce(() => {
    const changes = [...this.#queuedQuantityChanges.values()];
    this.#queuedQuantityChanges.clear();
    for (const change of changes) this.#onQuantityChange(change);
  }, 300);

  /** @param {Event} event */
  #queueQuantityChange = (event) => {
    if (!(event instanceof QuantitySelectorUpdateEvent) || !(event.target instanceof Node) || !this.contains(event.target)) return;
    this.#queuedQuantityChanges.set(event.target, event);
    this.#saveQuantityChanges();
  };
  /** @type {Promise<any> | null} */
  #pendingCartFetch = null;

  /**
   * True when the event was dispatched from outside this cart-items-component (e.g.
   * `Shopify.actions.updateCart(...)` from an external app, or the SFAPI default
   * handler). Internal dispatchers (cart-discount-component, cart-note) live inside
   * `this` and either morph the section themselves or don't need a refresh — running
   * a fallback render in that case double-renders and can clobber form state.
   * @param {Event} event
   */
  #isExternalCartUpdate(event) {
    return !(event.target instanceof Node) || !this.contains(event.target);
  }

  /**
   * Refreshes this section when a cart AJAX response cannot include rendered section HTML.
   * @param {Object} [options] - Additional section morph options.
   * @param {boolean} [options.injectStylesheet]
   */
  async #refreshCartSection(options = {}) {
    try {
      await sectionRenderer.renderSection(this.sectionId, {
        cache: false,
        mode: this.isDrawer ? 'hydration' : 'full',
        ...options,
      });
      this.#updateCartQuantitySelectorButtonStates();
    } catch (error) {
      if (error?.name === 'AbortError') return;

      this.dispatchEvent(
        new CartErrorEvent({
          error: error?.message || 'Failed to refresh cart',
          code: 'SERVICE_UNAVAILABLE',
        })
      );
    }
  }

  /** @param {CartDiscountUpdateEvent} event */
  #handleDiscountUpdate = (event) => {
    const isExternalCartUpdate = this.#isExternalCartUpdate(event);

    event.promise
      ?.then(({ detail }) => {
        if (!isExternalCartUpdate) return;

        const sectionsHtml = detail?.sections?.[this.sectionId];
        if (sectionsHtml) {
          sectionRenderer.abortRender(this.sectionId);
          morphSection(this.sectionId, sectionsHtml, { mode: this.isDrawer ? 'hydration' : 'full' });
          this.#updateCartQuantitySelectorButtonStates();
        } else {
          // External caller (Shopify.actions.updateCart or SFAPI default handler) didn't
          // attach sections; refetch so the discount UI reflects the post-mutation cart.
          this.#refreshCartSection();
        }
      })
      .catch((error) => {
        if (error?.name !== 'AbortError') console.warn('[cart-items] Event promise rejected:', error);
      });
  };

  /** @param {CartNoteUpdateEvent} event */
  #handleNoteUpdate = (event) => {
    // Internal cart-note dispatches don't need a section refresh — the user typed the
    // value and the textarea retains it. Only external callers need the UI synced.
    if (!this.#isExternalCartUpdate(event)) return;
    event.promise
      ?.then(({ detail }) => {
        const sections = /** @type {Record<string, string> | undefined} */ (detail?.sections);
        const sectionsHtml = sections?.[this.sectionId];
        if (sectionsHtml) {
          sectionRenderer.abortRender(this.sectionId);
          morphSection(this.sectionId, sectionsHtml, { mode: this.isDrawer ? 'hydration' : 'full' });
          this.#updateCartQuantitySelectorButtonStates();
        } else {
          this.#refreshCartSection();
        }
      })
      .catch((error) => {
        if (error?.name !== 'AbortError') console.warn('[cart-items] Event promise rejected:', error);
      });
  };

  connectedCallback() {
    super.connectedCallback();

    this.addEventListener('click', this.#changeOption);
    document.addEventListener(StandardEvents.cartLinesUpdate, this.#handleCartUpdate);
    document.addEventListener('reeltap:cart-updated', this.#handleReelTapCartUpdate);
    document.addEventListener(ThemeEvents.quantitySelectorUpdate, this.#queueQuantityChange);
    document.addEventListener(StandardEvents.cartDiscountUpdate, this.#handleDiscountUpdate);
    document.addEventListener(StandardEvents.cartNoteUpdate, this.#handleNoteUpdate);
    window.addEventListener('pageshow', this.#handlePageShow);
  }

  disconnectedCallback() {
    super.disconnectedCallback();

    this.removeEventListener('click', this.#changeOption);
    document.removeEventListener(StandardEvents.cartLinesUpdate, this.#handleCartUpdate);
    document.removeEventListener('reeltap:cart-updated', this.#handleReelTapCartUpdate);
    document.removeEventListener(ThemeEvents.quantitySelectorUpdate, this.#queueQuantityChange);
    document.removeEventListener(StandardEvents.cartDiscountUpdate, this.#handleDiscountUpdate);
    document.removeEventListener(StandardEvents.cartNoteUpdate, this.#handleNoteUpdate);
    window.removeEventListener('pageshow', this.#handlePageShow);
  }

  /**
   * Re-renders the cart section when the page is restored from the back/forward cache.
   *
   * A restored page replays a frozen DOM, so the line items still show whatever the cart
   * held before the shopper navigated away. `cart-icon.js` self-corrects its count bubble
   * on this same event, which is why the bubble and the cart body disagree until a reload.
   *
   * `persisted` alone does not cover Chrome. Chrome refuses the bfcache for any document holding
   * the Sign in with Shop iframe, `/services/login_with_shop/authorize` inside the shadow root of
   * `shopify-account > shop-login`, and every product page carries one. A shopper's Back there
   * rebuilds the document from the HTTP disk cache instead: `persisted` is false and the frozen
   * cart markup renders anyway. Only the navigation entry separates that from an ordinary page
   * view, so it is the second channel. Safari and Firefox do restore the same page and arrive
   * through `persisted`. Measured on os3 across all three browsers, 2026-09-03.
   *
   * Both channels are still needed. A restored document keeps its ORIGINAL navigation entry in
   * Chrome and Safari, reporting `navigate`, so `back_forward` alone would miss every real
   * restore. And `pageshow` fires after `load` on every ordinary navigation, so dropping both
   * guards would put a section fetch on every page view.
   *
   * @param {PageTransitionEvent} event
   */
  #handlePageShow = (event) => {
    const navigationEntry = globalThis.performance?.getEntriesByType?.('navigation')[0];
    const navigationType = CartItemsComponent.#isNavigationTiming(navigationEntry) ? navigationEntry.type : undefined;
    if (!event.persisted && navigationType !== 'back_forward') return;
    // `section_id` is optional in `snippets/cart-items-component.liquid` and the `sectionId`
    // getter throws without it. Every other caller reads it inside a promise chain that
    // already has a catch; this one runs straight off a window listener, so it would escape.
    if (!this.dataset.sectionId) return;

    // `cache: false` on both paths. A bfcache restore never fires `load`, so the renderer's cache
    // still holds the pre-navigation copy. A disk-cache Back does fire `load` and seeds the cache
    // from the stale document it just rebuilt. Either way the cached copy is the same stale HTML
    // the DOM already shows.
    sectionRenderer
      .renderSection(this.sectionId, {
        cache: false,
        mode: this.isDrawer ? 'hydration' : 'full',
        // Empty → non-empty adds the cart summary markup, which carries its own stylesheet.
        injectStylesheet: this.isDrawer && this.querySelector('[data-cart-drawer-empty]') !== null,
      })
      .then(() => {
        // Morph swaps the quantity selectors in place, so they never reconnect and their
        // min/max button states stay bound to the pre-restore quantities. A line restored to its
        // minimum would otherwise keep minus enabled: a wrong affordance and a wasted cart mutation.
        this.#updateCartQuantitySelectorButtonStates();
        // No drawer-open event fires on a restore, so the sticky summary measurement has to
        // be driven from here. `cart-drawer-component` listens for this.
        this.dispatchEvent(new CartSectionRestoredEvent());
      })
      .catch((error) => {
        if (error?.name !== 'AbortError') console.warn('[cart-items] bfcache restore render failed:', error);
      });
  };

  /**
   * Handles QuantitySelectorUpdateEvent change event.
   * @param {QuantitySelectorUpdateEvent} event - The event.
   */
  #onQuantityChange(event) {
    if (!(event.target instanceof Node) || !this.contains(event.target)) return;

    const { quantity, cartLine: line } = event.detail;

    // Cart items require a line number
    if (!line) return;

    if (quantity === 0) {
      return this.onLineItemRemove(line);
    }

    this.updateQuantity({
      line,
      quantity,
      action: 'change',
    });
    const lineItemRow = this.refs.cartItemRows[line - 1];

    if (!lineItemRow) return;

    const textComponent = /** @type {TextComponent | undefined} */ (lineItemRow.querySelector('text-component'));
    textComponent?.shimmer();
  }

  /**
   * Handles the line item removal.
   * @param {number} line - The line item index.
   */
  async onLineItemRemove(line) {
    const row = this.refs.cartItemRows?.[line - 1];
    if (!row || row.hasAttribute('aria-busy')) return;
    const key = row.dataset.key;
    const sectionId = this.sectionId;
    const hasChildren = this.refs.cartItemRows.some(item=>item.dataset.parentKey===key);
    const undo = undoLine(row,hasChildren);
    const restoreFocus = row.contains(document.activeElement);
    row.setAttribute('aria-busy','true');
    const result = await this.updateQuantity({line,quantity:0,action:'clear'});
    row.removeAttribute('aria-busy');
    if (!result || !Array.isArray(result.items) || result.items.some(item=>item.key===key)) return;
    if (restoreFocus && (document.activeElement===document.body || !document.activeElement?.isConnected)) {
      const replacement = [...document.querySelectorAll('cart-items-component')].find(node=>node.dataset.sectionId===sectionId);
      (replacement?.querySelector('.cart-items__remove:not([disabled]), .cart-items__empty-button') || replacement?.querySelector('button, a'))?.focus({preventScroll:true});
    }
    if (undo) document.dispatchEvent(new CustomEvent('lv:cart-removed',{detail:{...undo,sectionId}}));
  }

  #changeOption = async event => {
    const button = event.target.closest?.('[data-lv-change-option]');
    if (!button || button.disabled) return;
    const row = button.closest('[data-key]');
    const variant = row.querySelector('.lv-cart-choice select').value;
    if (variant === row.dataset.lvUndoVariant) {
      button.closest('details').open = false;
      return;
    }
    button.disabled = true;
    try {
      const result = await this.updateQuantity({
        line: this.refs.cartItemRows.indexOf(row) + 1,
        quantity: Number(row.dataset.lvUndoQuantity),
        action: 'change', variant,
      });
      if (!result) return;
      const updated = this.refs.cartItemRows.find(item => item.dataset.lvUndoVariant === variant);
      updated?.querySelector('.lv-cart-choice summary')?.focus();
      const item = result.items.find(line => String(line.variant_id) === variant);
      if (item) document.dispatchEvent(new CustomEvent('lv:cart-notice', { detail: { message: item.title } }));
    } finally {
      button.disabled = false;
    }
  };

  /**
   * Updates the quantity.
   * @param {Object} config - The config.
   * @param {number} config.line - The line.
   * @param {number} config.quantity - The quantity.
   * @param {string} config.action - The action.
   * @param {string} [config.variant] - A replacement for a plain cart line.
   */
  async updateQuantity(config) {
    const { line } = config;
    const row = this.refs.cartItemRows[line - 1];
    const restoreQuantity = config.quantity > 0 && row?.contains?.(document.activeElement);
    const lineId = row?.dataset.key ?? '';
    const performanceMarker = cartPerformance.createStartingMarker(`${config.action}:user-action`);
    let complete = () => {};
    const pending = new Promise((resolve) => { complete = resolve; });
    CartItemsComponent.#pendingQuantityUpdates.add(pending);
    let result;

    try {
      this.#quantityMutations++;
      this.#disableCartItems();
      result = await withCartMutationLock(() => this.#updateQuantity(config, lineId));
      return result;
    } finally {
      this.#quantityMutations--;
      if (this.#quantityMutations === 0) this.#enableCartItems();
      CartItemsComponent.#pendingQuantityUpdates.delete(pending);
      if (restoreQuantity && document.activeElement === document.body) {
        const updated = this.refs.cartItemRows?.find(item => item.dataset.key === lineId);
        updated?.querySelector('input[name="updates[]"], input[type="number"]')?.focus({ preventScroll: true });
      }
      complete(!result);
      cartPerformance.measureFromMarker(performanceMarker);
    }
  }

  /**
   * @param {{ line: number, quantity: number, action: string, variant?: string }} config
   * @param {string} lineId
   */
  async #updateQuantity(config, lineId) {
    const { line, quantity } = config;
    const deferredUpdatePromise = CartLinesUpdateEvent.createPromise();

    try {
      const { cartTotal } = this.refs;

      const cartItemsComponents = document.querySelectorAll('cart-items-component');
      const sectionsToUpdate = new Set([this.sectionId]);
      for (const item of cartItemsComponents) {
        if (item instanceof HTMLElement && item.dataset.sectionId) {
          sectionsToUpdate.add(item.dataset.sectionId);
        }
      }

      for (const sectionId of sectionsToUpdate) {
        sectionRenderer.abortRender(sectionId);
      }

      // A single update replaces an ordinary line. Never overwrite a second
      // line or change a quantity that was edited in another tab.
      const variant = config.variant;
      if (variant) {
        const current = await this.fetchCartData();
        const original = current.items.find(item => item.key === lineId);
        if (!original || original.quantity !== quantity || current.items.some(item =>
          String(item.variant_id) === variant || item.parent_relationship?.parent?.key === lineId
        )) throw new Error(cartUpdateErrorMessage());
      }
      const wrappingKeys = this.#wrappingKeysToClear(lineId, quantity);
      const body = JSON.stringify({
        ...(variant ? { updates: { [lineId]: 0, [variant]: quantity } } : wrappingKeys.length
          ? { updates: Object.fromEntries([lineId, ...wrappingKeys].map((key) => [key, 0])), attributes: { 'Gift message': '' } }
          : { ...(lineId ? { id: lineId } : { line }), quantity }),
        sections: Array.from(sectionsToUpdate).join(','),
        sections_url: window.location.pathname,
      });

      cartTotal?.shimmer();

      this.dispatchEvent(
        new CartLinesUpdateEvent({
          action: config.action === 'change' && quantity > 0 ? 'update' : 'remove',
          context: 'cart',
          lines: variant ? [{ id: lineId, quantity: 0 }, { merchandiseId: variant, quantity }] : [{ id: lineId, quantity }, ...wrappingKeys.map((id) => ({ id, quantity: 0 }))],
          promise: deferredUpdatePromise.promise,
        })
      );

      const url = variant || wrappingKeys.length ? Theme.routes.cart_update_url : Theme.routes.cart_change_url;
      const response = await fetch(url, fetchConfig('json', { body }));
      const responseText = await response.text();
      let updatedCart = JSON.parse(responseText);

      resetShimmer(this);

      if (updatedCart.errors || !response.ok) {
        const message = [updatedCart.errors, updatedCart.description, updatedCart.message].find(
          (text) => typeof text === 'string' && text.trim()
        ) || cartUpdateErrorMessage();
        this.#handleCartError(line, message);
        deferredUpdatePromise.reject(new Error(message));
        return;
      }

      if (quantity === 0 && updatedCart.items?.length && updatedCart.items.every((item) => item.properties?._lv_gift_wrap === '1')) {
        // A queued refresh or another tab can leave the local row list behind the actual cart.
        const cleanup = await fetch(Theme.routes.cart_update_url, fetchConfig('json', {
          body: JSON.stringify({
            updates: Object.fromEntries(updatedCart.items.map(({ key }) => [key, 0])),
            attributes: { 'Gift message': '' },
            sections: Array.from(sectionsToUpdate).join(','),
            sections_url: window.location.pathname,
          }),
        }));
        const cleanCart = await cleanup.json();
        if (!cleanup.ok || cleanCart.errors) throw new Error('Unable to remove gift wrapping');
        updatedCart = cleanCart;
      }

      const sections = /** @type {Record<string, string> | null | undefined} */ (updatedCart.sections);
      const sectionHTML = sections?.[this.sectionId];
      const parsedItemCount = Number(updatedCart.item_count);
      let newCartItemCount = Number.isFinite(parsedItemCount) ? parsedItemCount : 0;

      // Update data-cart-quantity for all matching variants
      this.#updateQuantitySelectors(updatedCart);

      if (!sectionHTML) {
        deferredUpdatePromise.resolve({
          cart: CartLinesUpdateEvent.createCartFromAjaxResponse(updatedCart),
          detail: {
            sections: sections ?? undefined,
            items: updatedCart.items,
            itemCount: newCartItemCount,
            source: 'cart-items-component',
            didError: false,
          },
        });

        await this.#refreshCartSection();
        return updatedCart;
      }

      const newSectionHTML = new DOMParser().parseFromString(sectionHTML, 'text/html');

      // Grab the new cart item count from a hidden element
      const newCartHiddenItemCount = newSectionHTML.querySelector('[ref="cartItemCount"]')?.textContent;
      newCartItemCount = newCartHiddenItemCount ? parseInt(newCartHiddenItemCount, 10) : newCartItemCount;

      deferredUpdatePromise.resolve({
        cart: CartLinesUpdateEvent.createCartFromAjaxResponse(updatedCart),
        detail: {
          sections: sections ?? undefined,
          items: updatedCart.items,
          itemCount: newCartItemCount,
          source: 'cart-items-component',
          didError: false,
        },
      });

      sectionRenderer.abortRender(this.sectionId);
      await morphSection(this.sectionId, sectionHTML, {
        mode: this.isDrawer ? 'hydration' : 'full',
      });

      this.#updateCartQuantitySelectorButtonStates();
      return updatedCart;
    } catch (error) {
      console.error(error);
      deferredUpdatePromise.reject(error);
      resetShimmer(this);
      await this.#refreshCartSection();
      // Render the error after refresh, which replaces the live error markup.
      const refreshedLine = lineId
        ? (this.refs.cartItemRows?.findIndex((row) => row.dataset.key === lineId) ?? -1) + 1
        : line;
      this.#handleCartError(refreshedLine, cartUpdateErrorMessage(), 'SERVICE_UNAVAILABLE');
    }
  }

  /**
   * Check out waits for a pending quantity save. A quantity edit saves through Ajax after a short wait. A form post
   * at the same time makes iOS Safari cancel the save, and the store answers the post with no page and no message.
   * This flushes the wait, cancels the post, and awaits the save. A rejected quantity shows its error on the line
   * (updateQuantity), and the buyer stays on the cart. A successful save resumes the post.
   * The wait saves only the latest edit. With unsaved edits on two or more lines, the post goes at once, as before,
   * so that it carries every typed quantity.
   * While Check out waits, this cancels a new submit, so the wait resumes the post once. After a rejection, a keyboard
   * submit gets the focus back in its field.
   * @param {SubmitEvent} event - The submit event on the cart form.
   */
  holdCheckoutForQuantitySave = async (event) => {
    const { submitter } = event;
    if (!(event.target instanceof HTMLFormElement) || !(submitter instanceof HTMLElement)) return;
    if (event.defaultPrevented) return;
    // The wait in progress resumes the post. Cancel this submit, so that only one post goes out.
    if (CartItemsComponent.#checkoutHolds) {
      event.preventDefault();
      return;
    }

    const giftSave = this.querySelector('lv-cart-gift-wrap')?.prepareCheckout?.();
    let edited = 0;
    for (const input of event.target.querySelectorAll('input[name="updates[]"]')) {
      if (input instanceof HTMLInputElement && input.value !== input.defaultValue) edited++;
    }
    if (edited > 1 && !giftSave) return;

    // A keyboard submit leaves focus in the quantity field. Blur queues any
    // genuine change, including a return to the value before a pending save.
    const active = document.activeElement;
    const blurred =
      edited <= 1 && active instanceof HTMLInputElement && active.name === 'updates[]' && event.target.contains(active)
        ? active
        : null;
    blurred?.blur();
    if (edited <= 1) this.flushQuantityChanges();

    let pending = CartItemsComponent.pendingQuantityUpdates;
    if (!pending.length && !giftSave) return;
    event.preventDefault();

    let rejected = false;
    CartItemsComponent.#checkoutHolds++;
    try {
      if (giftSave) rejected = await giftSave;
      while (pending.length) {
        rejected = (await Promise.all(pending)).some(Boolean) || rejected;
        if (edited <= 1) this.flushQuantityChanges();
        pending = CartItemsComponent.pendingQuantityUpdates;
      }
    } finally {
      CartItemsComponent.#checkoutHolds--;
    }
    if (rejected) {
      // The blur moved the focus to the page. Put it back in the field, unless the buyer moved it during the wait.
      if (document.activeElement === document.body) blurred?.focus();
      return;
    }

    // The save re-rendered the section, so the submitter can be a detached element.
    const button = submitter.isConnected ? submitter : document.getElementById(submitter.id);
    button?.click();
  };

  /**
   * Handles the cart error.
   * @param {number} line - The line.
   * @param {string} message - The message shown to the shopper.
   * @param {'INVALID' | 'SERVICE_UNAVAILABLE'} [code] - The error event code.
   */
  #handleCartError = (line, message, code = 'INVALID') => {
    const row = this.refs.cartItemRows?.[line - 1];
    const quantityInput = row?.querySelector('cart-quantity-selector-component input');
    if (quantityInput instanceof HTMLInputElement) quantityInput.value = quantityInput.defaultValue;

    const cartItemError = this.refs[`cartItemError-${line}`];
    const cartItemErrorContainer = this.refs[`cartItemErrorContainer-${line}`];

    if (cartItemError instanceof HTMLElement && cartItemErrorContainer instanceof HTMLElement) {
      cartItemError.textContent = message;
      cartItemErrorContainer.classList.remove('hidden');
    } else {
      let alert = this.querySelector('[data-lv-cart-save-error]');
      if (!alert) {
        alert = document.createElement('p');
        alert.className = 'cart-item__error';
        alert.setAttribute('data-lv-cart-save-error', '');
        alert.setAttribute('role', 'alert');
        this.prepend(alert);
      }
      alert.textContent = message;
    }

    this.dispatchEvent(
      new CartErrorEvent({
        error: message,
        code,
      })
    );
  };

  #handleReelTapCartUpdate = () => {
    if (!this.dataset.sectionId) return;

    // ReelTap sends Dawn section handles; fetch the actual Lavishta section.
    this.#refreshCartSection({
      injectStylesheet: this.isDrawer && this.querySelector('[data-cart-drawer-empty]') !== null,
    });
  };

  /**
   * Handles the cart update.
   *
   * @param {CartLinesUpdateEvent} event
   */
  #handleCartUpdate = (event) => {
    if (event.target === this) return;

    event.promise
      ?.then(async ({ detail }) => {
        const sections = detail?.sections;
        const cartItemsHtml = sections?.[this.sectionId];
        // Animate empty → non-empty in the drawer (possible in squeeze mode
        // where the page is interactive alongside the open drawer). This also
        // needs the response stylesheet because it adds the cart summary markup.
        const wasEmptyCartDrawer = this.isDrawer && this.querySelector('[data-cart-drawer-empty]') !== null;
        /** @type {'hydration' | 'full'} */
        const mode = this.isDrawer ? 'hydration' : 'full';
        const morphOptions = {
          mode,
          injectStylesheet: wasEmptyCartDrawer,
        };

        if (cartItemsHtml) {
          sectionRenderer.abortRender(this.sectionId);
          const existingKeys = new Set(this.refs.cartItemRows?.map((row) => row.dataset.key) ?? []);

          if (wasEmptyCartDrawer) {
            startViewTransition(() => {
              morphSection(this.sectionId, cartItemsHtml, morphOptions);
            }, ['fill-cart-drawer']);
          } else {
            await morphSection(this.sectionId, cartItemsHtml, morphOptions);
          }

          // Animate newly added rows (reverse of the remove animation).
          if (!wasEmptyCartDrawer && !prefersReducedMotion()) {
            for (const row of this.refs.cartItemRows ?? []) {
              if (!existingKeys.has(row.dataset.key)) {
                row.classList.add('adding');
                onAnimationEnd(row, () => row.classList.remove('adding'));
              }
            }
          }

          // Update button states for all cart quantity selectors after morph
          this.#updateCartQuantitySelectorButtonStates();
        } else {
          this.#refreshCartSection(morphOptions);
        }
      })
      .catch((error) => {
        if (error?.name !== 'AbortError') console.warn('[cart-items] Event promise rejected:', error);
      });
  };

  /**
   * Clears gift wrapping with the final merchandise line in one cart update.
   * @param {string} lineId
   * @param {number} quantity
   */
  #wrappingKeysToClear(lineId, quantity) {
    if (quantity !== 0 || !lineId) return [];
    const rows = this.refs.cartItemRows;
    if (rows.some((row) => row.dataset.key !== lineId && row.dataset.parentKey !== lineId && !row.hasAttribute('data-lv-gift-wrap-line'))) return [];
    return rows.filter((row) => row.dataset.key !== lineId && row.hasAttribute('data-lv-gift-wrap-line')).map((row) => row.dataset.key).filter(Boolean);
  }

  /** Releases a queued quantity edit before a dependent cart change. */
  flushQuantityChanges() {
    this.#saveQuantityChanges.flush();
  }

  /**
   * Disables the cart items.
   */
  #disableCartItems() {
    this.classList.add('cart-items-disabled');
  }

  /**
   * Enables the cart items.
   */
  #enableCartItems() {
    this.classList.remove('cart-items-disabled');
  }

  /**
   * Updates quantity selectors for all matching variants in the cart.
   * @param {Object} updatedCart - The updated cart object.
   * @param {Array<{variant_id: number, quantity: number}>} [updatedCart.items] - The cart items.
   */
  #updateQuantitySelectors(updatedCart) {
    if (!updatedCart.items) return;

    // Discounts such as Buy X Get Y can split one variant across several cart lines.
    /** @type {Map<string, number>} */
    const quantitiesByVariant = new Map();
    for (const item of updatedCart.items) {
      const variantId = item.variant_id.toString();
      quantitiesByVariant.set(variantId, (quantitiesByVariant.get(variantId) ?? 0) + item.quantity);
    }

    for (const [variantId, quantity] of quantitiesByVariant) {
      const selectors = document.querySelectorAll(`quantity-selector-component[data-variant-id="${variantId}"]`);

      for (const selector of selectors) {
        const input = selector.querySelector('input[data-cart-quantity]');
        if (!input) continue;

        input.setAttribute('data-cart-quantity', quantity.toString());

        // Update the quantity selector's internal state
        if ('updateCartQuantity' in selector && typeof selector.updateCartQuantity === 'function') {
          selector.updateCartQuantity();
        }
      }
    }
  }

  /**
   * Updates button states for all cart quantity selector components.
   */
  #updateCartQuantitySelectorButtonStates() {
    for (const selector of document.querySelectorAll('cart-quantity-selector-component')) {
      /** @type {any} */ (selector).updateButtonStates?.();
    }
  }

  async fetchCartData() {
    if (this.#pendingCartFetch) return this.#pendingCartFetch;

    this.#pendingCartFetch = (async () => {
      const response = await fetch(`${Theme.routes.cart_url}.json`, {
        headers: { Accept: 'application/json' },
        credentials: 'same-origin',
      });
      if (!response.ok) throw new Error(`Failed to fetch cart: ${response.status} ${response.statusText}`);
      const data = await response.json();
      return data;
    })().finally(() => {
      this.#pendingCartFetch = null;
    });

    return this.#pendingCartFetch;
  }

  /**
   * Gets the section id.
   * @returns {string} The section id.
   */
  get sectionId() {
    const { sectionId } = this.dataset;

    if (!sectionId) throw new Error('Section id missing');

    return sectionId;
  }

  /**
   * @returns {boolean} Whether the component is a drawer.
   */
  get isDrawer() {
    return this.dataset.drawer !== undefined;
  }

  /**
   * `getEntriesByType` is typed as the `PerformanceEntry` base, which has no `type`, and the DOM
   * lib has no per-string overload for `'navigation'`. `entryType` is the spec's discriminant and
   * lives on the base, so this narrows at runtime instead of asserting the way a cast would.
   *
   * @param {PerformanceEntry | undefined} entry
   * @returns {entry is PerformanceNavigationTiming}
   */
  static #isNavigationTiming(entry) {
    return entry?.entryType === 'navigation';
  }
}

if (!customElements.get('cart-items-component')) {
  customElements.define('cart-items-component', CartItemsComponent);
}

// Ask Shopify for the current basket only when a shopper requests a quote.
const quotes = new WeakMap();
const quoteObservers = new WeakMap();
document.addEventListener('toggle', ({ target }) => {
  if (!target.matches?.('details.lv-delivery')) return;
  quoteObservers.get(target)?.disconnect();
  if (target.open) {
    // Shopify morphs open details in place when cart lines change.
    const observer = new MutationObserver(() => {
      if (target.open && target.isConnected && target.querySelector('[data-lv-quote-pending]')) updateQuote(target);
    });
    observer.observe(target, { childList: true, subtree: true, attributes: true, attributeFilter: ['data-lv-quote-pending'] });
    quoteObservers.set(target, observer);
  }
  updateQuote(target);
}, true);

async function updateQuote(target) {
  quotes.get(target)?.abort();
  if (!target.open) return;
  const controller = new AbortController();
  quotes.set(target, controller);
  const { signal } = controller;
  const subtotal = Number(target.dataset.cartTotal);
  const output = target.querySelector('[role=status]');
  output.removeAttribute('data-lv-quote-pending');
  const bn = document.documentElement.lang === 'bn';
  const fallback = bn ? 'চেকআউটে খরচ ও সময় নিশ্চিত করুন।' : 'Confirm rates and timing at checkout.';
  output.textContent = bn ? 'হিসাব করা হচ্ছে…' : 'Calculating delivery…';
  const quote = async (action, method) => {
    const route = (window.Shopify?.routes?.root || '/') + 'cart/' + action + '_shipping_rates.json';
    const response = await fetch(route + '?shipping_address[country]=Bangladesh', { method, signal, cache: 'no-store' });
    if (!response.ok) throw new Error();
    return response;
  };
  const timer = setTimeout(() => controller.abort(), 10000);
  try {
    await quote('prepare', 'POST');
    for (const delay of [550, 900, 1600, 2400]) {
      await new Promise(resolve => setTimeout(resolve, delay));
      if (!target.isConnected || !target.open || subtotal !== Number(target.dataset.cartTotal)) return;
      const data = await (await quote('async', 'GET')).json();
      if (!data) continue;
      const rates = data.shipping_rates.filter(rate => rate.currency === 'BDT' && Number.isFinite(Number(rate.price)));
      if (!rates.length) break;
      const lines = rates.map(rate => {
        const price = Math.round(Number(rate.price) * 100);
        // Shopify's Bangladesh quotes can omit checkout's transit windows.
        const typical = { 'Inside Dhaka City': '1–2', 'Outside Dhaka City': '3–5' }[rate.name];
        const days = rate.delivery_days?.length ? rate.delivery_days.join('–') + (bn ? ' দিন' : ' days') :
          rate.description || (typical && (bn ? 'সাধারণত ' + typical + ' কর্মদিবস' : 'typically ' + typical + ' business days'));
        return rate.name + ' · ৳' + price / 100 + (days ? ' · ' + days : '') + (bn ? ' → মোট ৳' : ' → total ৳') + (subtotal + price) / 100;
      });
      if (target.open && subtotal === Number(target.dataset.cartTotal) && quotes.get(target) === controller) {
        output.textContent = [...lines, fallback].join('\n');
      }
      return;
    }
  } catch {
    // No automatic retry on failed requests or rate limits.
  } finally {
    clearTimeout(timer);
  }
  if (quotes.get(target) === controller) output.textContent = fallback;
}
