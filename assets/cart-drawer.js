import { Component } from '@theme/component';
import { StandardEvents } from '@shopify/events';
import { DrawerOpenEvent } from '@theme/theme-drawer';

/**
 * A custom element that manages cart drawer behavior within a `<theme-drawer>`.
 *
 * Dialog lifecycle (open/close, squeeze, animations) is owned by `<theme-drawer>`.
 * The `cart:view` event is auto-dispatched by `CartItemsComponent` via the
 * `view-event-trigger="dialog"` attribute (see `snippets/cart-items-component.liquid`).
 * Cart count announcements are owned by `<header-actions>`.
 * This component handles the remaining cart-specific concerns: auto-open on add-to-cart,
 * sticky summary layout, and the installments CTA close-on-click.
 *
 * @extends {Component}
 */
class CartDrawerComponent extends Component {
  /** @type {HTMLElement | null} */
  #summary = null;
  #resizeFrame = 0;
  #resizeObserver = new ResizeObserver(() => {
    if (this.#resizeFrame) return;
    this.#resizeFrame = requestAnimationFrame(() => {
      this.#resizeFrame = 0;
      this.#updateStickyState();
    });
  });
  #contentObserver = new MutationObserver(() => this.#updateSummary());

  /** @type {import('@theme/theme-drawer').ThemeDrawer | null} */
  get #themeDrawer() {
    return /** @type {import('@theme/theme-drawer').ThemeDrawer | null} */ (this.closest('theme-drawer'));
  }

  /** @type {HTMLDialogElement | null} */
  get #dialog() {
    return this.closest('dialog');
  }

  connectedCallback() {
    super.connectedCallback();
    document.addEventListener(StandardEvents.cartLinesUpdate, this.#handleCartLinesUpdate);
    this.#themeDrawer?.addEventListener(DrawerOpenEvent.eventName, this.#updateStickyState);
    this.addEventListener('click', this.#handleInstallmentsClick, true);

    const dialog = this.#dialog;
    if (dialog) {
      this.#resizeObserver.observe(dialog);
      this.#contentObserver.observe(this, { childList: true, subtree: true });
      this.#updateSummary();
    }
  }

  disconnectedCallback() {
    super.disconnectedCallback();
    document.removeEventListener(StandardEvents.cartLinesUpdate, this.#handleCartLinesUpdate);
    this.#themeDrawer?.removeEventListener(DrawerOpenEvent.eventName, this.#updateStickyState);
    this.removeEventListener('click', this.#handleInstallmentsClick, true);
    this.#contentObserver.disconnect();
    this.#resizeObserver.disconnect();
    cancelAnimationFrame(this.#resizeFrame);
    this.#resizeFrame = 0;
    this.#summary = null;
  }

  #updateSummary() {
    const mount = this.querySelector('[data-lv-cart-drawer-rewards]');
    const redemption = this.querySelector(
      '.cart-drawer__footer > [data-casa-in-cart-redemption], .cart__ctas > [data-casa-in-cart-redemption]'
    );
    // Move the app's live element so its existing controls and listeners stay attached.
    if (mount && redemption) mount.replaceChildren(redemption);
    if (mount instanceof HTMLElement) this.#compactRewardsCopy(mount);
    this.#observeSummary();
  }

  /** @param {HTMLElement} mount */
  #compactRewardsCopy(mount) {
    const head = mount.querySelector('.casa-in-cart-redemption__head');
    const primary = head?.querySelector('.casa-in-cart-redemption__text')?.textContent.trim() ?? '';
    const secondary = head?.querySelector('.casa-in-cart-redemption__subtext')?.textContent.trim() ?? '';
    const action = head?.querySelector('[data-casa-open-redeem-popup], a.casa-in-cart-redemption__link');
    const label = action?.textContent.trim() ?? '';
    let shortLabel = label;
    if (label === 'Rewards') shortLabel = mount.dataset.usePointsLabel ?? label;
    if (label === 'Login') shortLabel = mount.dataset.signInLabel ?? label;

    // Keep Casa's DOM intact. It can rebuild the widget when its own text is edited.
    this.#setRewardsCopy(mount, 'primary', primary, primary
      .replace(/^You have (.+ points?)$/, '$1')
      .replace(/^This order earns (.+ points?)$/, 'Earn $1'));
    this.#setRewardsCopy(mount, 'secondary', secondary, secondary.replace(/^This order earns (.+ points?)$/, 'Earn $1'));
    this.#setRewardsCopy(mount, 'action', label, shortLabel);
    mount.toggleAttribute('data-lv-hide-rewards-hint', secondary === 'Have rewards?');
  }

  /**
   * @param {HTMLElement} mount
   * @param {string} part
   * @param {string} original
   * @param {string} compact
   */
  #setRewardsCopy(mount, part, original, compact) {
    const property = `--lv-rewards-${part}`;
    const value = compact === original ? '' : JSON.stringify(compact);
    if (mount.style.getPropertyValue(property) === value) return;
    mount.style.setProperty(property, value);
    mount.toggleAttribute(`data-lv-compact-${part}`, Boolean(value));
  }

  #observeSummary() {
    const summary = this.querySelector('.cart-drawer__summary');
    if (summary === this.#summary) return;
    if (this.#summary) this.#resizeObserver.unobserve(this.#summary);
    this.#summary = summary instanceof HTMLElement ? summary : null;
    if (this.#summary) this.#resizeObserver.observe(this.#summary);
    this.#updateStickyState();
  }

  /**
   * Closes the cart drawer before the installments dialog opens.
   *
   * The payment-terms element replaces its shadow content when cart totals change,
   * so listen on this stable ancestor instead of binding to a particular CTA instance.
   *
   * @param {MouseEvent} event
   */
  #handleInstallmentsClick = (event) => {
    const path = event.composedPath();
    const ctaIndex = path.findIndex(
      (element) => element instanceof Element && element.id === 'shopify-installments-cta'
    );
    if (ctaIndex === -1) return;

    const ctaRoot = path.slice(ctaIndex + 1).find((element) => element instanceof ShadowRoot);
    if (!ctaRoot?.host.matches('shopify-payment-terms')) return;

    this.#themeDrawer?.close();
  };

  /**
   * @param {import('@shopify/events').CartLinesUpdateEvent} event
   */
  #handleCartLinesUpdate = (event) => {
    const shouldAutoOpen = this.hasAttribute('auto-open') && event.action === 'add' && !this.#themeDrawer?.isOpen;
    if (!shouldAutoOpen) return;

    // When the event originates inside an open MODAL <dialog> (e.g. quick-add),
    // defer the auto-open until that dialog's native `close` fires so its focus
    // restoration runs first — otherwise we'd capture the wrong
    // `#previouslyFocused`. Non-modal dialogs (e.g. the hotspot preview) don't
    // close on add and don't move focus, so `:modal` excludes them.
    const sourceModal = /** @type {HTMLDialogElement | null} */ (
      event.target instanceof Element ? event.target.closest('dialog:modal') : null
    );

    event.promise
      ?.then(({ cart, detail }) => {
        if (!cart || detail?.didError) return;

        const open = () => {
          if (!this.#themeDrawer?.isOpen) this.#themeDrawer?.open();
        };

        if (sourceModal?.open) {
          sourceModal.addEventListener('close', open, { once: true });
        } else {
          open();
        }
      })
      .catch((error) => {
        if (error?.name !== 'AbortError') console.warn('[cart-drawer] Event promise rejected:', error);
      });
  };

  #updateStickyState = () => {
    const dialog = this.#dialog;
    if (!dialog?.open) return;

    // Reserve room for the items when pinning Checkout. Short viewports and
    // expanded cart notes use one shared scroll area below the drawer header.
    const summary = this.#summary;
    const content = summary?.parentElement;
    const items = content?.querySelector('.cart-drawer__items');
    const pinned = Boolean(summary && content && content.clientHeight - summary.offsetHeight >= 144);
    const wasPinned = dialog.getAttribute('cart-summary-sticky') === 'true';
    if (pinned === wasPinned) return;

    const scrollTop = (wasPinned ? items : content)?.scrollTop ?? 0;
    dialog.setAttribute('cart-summary-sticky', String(pinned));
    const scrollport = pinned ? items : content;
    if (scrollport) scrollport.scrollTop = scrollTop;

    const focused = document.activeElement;
    if (!pinned && focused && summary?.contains(focused)) {
      focused.scrollIntoView({ block: 'nearest', behavior: 'instant' });
    }
  };
}

if (!customElements.get('cart-drawer-component')) {
  customElements.define('cart-drawer-component', CartDrawerComponent);
}
