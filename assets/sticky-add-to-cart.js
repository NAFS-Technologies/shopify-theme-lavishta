import { Component } from '@theme/component';
import { ThemeEvents, QuantitySelectorUpdateEvent } from '@theme/events';
import { morph } from '@theme/morph';
import { ProductFormComponent } from '@theme/product-form';
import { getScrollEventTarget } from '@theme/scroll-container';
import { StandardEvents, ProductSelectEvent } from '@shopify/events';

/**
 * @typedef {Object} ProductVariant
 * @property {string|number} [id] - Variant ID
 * @property {string} [title] - Variant title
 * @property {string} [name] - Variant name
 * @property {boolean} [available] - Whether variant is available
 * @property {Object} [featured_media] - Featured media object
 * @property {Object} [featured_media.preview_image] - Preview image data
 * @property {string} [featured_media.preview_image.src] - Image source URL
 * @property {string} [featured_media.alt] - Alt text for the image
 */

/**
 * @typedef {Object} StickyAddToCartRefs
 * @property {HTMLElement} stickyBar - The floating bar container
 * @property {HTMLButtonElement} addToCartButton - Sticky bar's button
 * @property {HTMLElement} quantityDisplay - Quantity display container
 * @property {HTMLElement} quantityNumber - Quantity number element
 * @property {HTMLElement | undefined} cartError - Visible error message for the sticky purchase action
 * @property {HTMLImageElement | undefined} productImage - Product image element
 */

/**
 * A custom element that manages a sticky add-to-cart bar.
 * On phones the bar takes over after the shopper scrolls past the purchase button.
 *
 * @extends {Component<StickyAddToCartRefs>}
 */
class StickyAddToCartComponent extends Component {
  requiredRefs = ['stickyBar', 'addToCartButton', 'quantityDisplay', 'quantityNumber'];

  /** @type {IntersectionObserver | null} */
  #buyButtonsIntersectionObserver = null;

  /** @type {IntersectionObserver | null} */
  #mainBottomObserver = null;

  /** @type {ResizeObserver | null} */
  #barResizeObserver = null;

  #barHeight = 0;
  #purchaseButtonOutsideViewport = false;
  #scrollFrame = 0;
  #mobile = window.matchMedia('(max-width: 749px)');
  #variantPending = false;
  #addPending = false;
  #variantRevision = 0;

  /** @type {AbortController} */
  #abortController = new AbortController();

  /** @type {HTMLButtonElement | null} */
  #targetAddToCartButton = null;

  /** @type {number} */
  #currentQuantity = 1;

  /** @type {HTMLElement | null} */
  #footer = null;
  #footerInViewport = false;
  #footerVisible = false;

  connectedCallback() {
    super.connectedCallback();

    this.#abortController = new AbortController();
    // A moved section may reconnect with a previously visible purchase bar.
    if (this.refs.stickyBar.dataset.stuck === 'true') this.#updateBarVisibility();
    this.#setupIntersectionObserver();
    this.#barResizeObserver = new ResizeObserver(([entry]) => {
      const height = entry?.borderBoxSize?.[0]?.blockSize ?? entry?.target.getBoundingClientRect().height;
      if (!height) return;
      this.#barHeight = height;
      if (this.refs.stickyBar.dataset.stuck === 'true') this.#publishBarHeight();
    });
    this.#barResizeObserver.observe(this.refs.stickyBar, { box: 'border-box' });

    const { signal } = this.#abortController;
    const target = this.closest('.shopify-section');
    target?.addEventListener(StandardEvents.productSelect, this.#handleProductSelect, { signal });

    document.addEventListener(ThemeEvents.quantitySelectorUpdate, this.#handleQuantityUpdate, { signal });
    document.addEventListener('scroll', this.#handleScroll, { capture: true, passive: true, signal });
    this.#mobile.addEventListener('change', () => this.#updateBarVisibility(), { signal });
    window.addEventListener('resize', this.#schedulePurchasePosition, { passive: true, signal });
    window.visualViewport?.addEventListener('resize', this.#schedulePurchasePosition, { passive: true, signal });

    this.#getInitialQuantity();

    // IntersectionObserver callbacks gate visibility on #isChatActive(), but
    // if the shopper scrolls before the Inbox bundle has upgraded
    // <shopify-chat>, the bar shows and nothing re-runs that check. Hide it
    // once the element is defined so the bar doesn't overlap the chat UI.
    customElements.whenDefined('shopify-chat').then(() => {
      if (signal.aborted) return;
      this.#updateBarVisibility();
    });
  }

  disconnectedCallback() {
    super.disconnectedCallback();
    this.#buyButtonsIntersectionObserver?.disconnect();
    this.#mainBottomObserver?.disconnect();
    this.#barResizeObserver?.disconnect();
    document.body?.removeAttribute('data-lv-sticky-purchase');
    document.documentElement.style.removeProperty('--lv-sticky-purchase-height');
    this.#abortController.abort();
    this.#variantRevision++;
    this.#variantPending = false;
    this.#addPending = false;
    cancelAnimationFrame(this.#scrollFrame);
    this.#scrollFrame = 0;
    this.#targetAddToCartButton = null;
    this.#barHeight = 0;
    this.#purchaseButtonOutsideViewport = false;
    this.#footerInViewport = false;
    this.#footerVisible = false;
  }

  /**
   * Sets up visibility observers for the primary purchase button and footer.
   */
  #setupIntersectionObserver() {
    this.#buyButtonsIntersectionObserver = new IntersectionObserver((entries) => {
      const entry = entries[entries.length - 1];
      if (entry?.target === this.#targetAddToCartButton) this.#checkPurchasePosition(entry.boundingClientRect);
    });
    this.#observePurchaseButton();

    this.#footer = document.querySelector('footer') ?? document.querySelector('[class*="footer-group"]');
    if (!this.#footer) return;
    this.#mainBottomObserver = new IntersectionObserver(
      (entries) => {
        const [entry] = entries;
        if (!entry) return;
        const inViewport = entry.isIntersecting || entry.boundingClientRect.bottom <= 0;
        if (inViewport === this.#footerInViewport) return;
        this.#footerInViewport = inViewport;
        if (this.#purchaseButtonOutsideViewport) this.#schedulePurchasePosition();
      },
      { rootMargin: '0px 0px 32px 0px' }
    );
    this.#mainBottomObserver.observe(this.#footer);
  }

  #observePurchaseButton() {
    const button = this.#getProductForm()?.querySelector('[ref="addToCartButton"]');
    const nextButton = button instanceof HTMLButtonElement ? button : null;
    if (nextButton === this.#targetAddToCartButton) {
      // A variant can change the layout around the same button without a new intersection.
      if (nextButton) this.#schedulePurchasePosition();
      return;
    }

    this.#buyButtonsIntersectionObserver?.disconnect();
    this.#targetAddToCartButton = nextButton;
    if (nextButton) this.#buyButtonsIntersectionObserver?.observe(nextButton);
    else this.#checkPurchasePosition();
  }

  #schedulePurchasePosition = () => {
    if (this.#scrollFrame || this.dataset.variantAvailable !== 'true') return;
    this.#scrollFrame = requestAnimationFrame(() => {
      this.#scrollFrame = 0;
      this.#checkPurchasePosition();
    });
  };

  /** @param {Event} event */
  #handleScroll = (event) => {
    if (event.target === getScrollEventTarget()) this.#schedulePurchasePosition();
  };

  /** @param {DOMRectReadOnly} [observedRect] */
  #checkPurchasePosition(observedRect) {
    if (this.dataset.variantAvailable !== 'true') return;
    const button = this.#targetAddToCartButton;
    const rect = button?.isConnected ? observedRect ?? button.getBoundingClientRect() : null;
    let outside = false;
    let footerVisible = false;
    if (rect?.height) {
      const visualViewport = window.visualViewport;
      const top = visualViewport?.offsetTop ?? 0;
      const bottom = top + (visualViewport?.height ?? window.innerHeight);
      const header = document.querySelector('#header-component[data-sticky-state="active"]');
      const headerBottom = Math.max(top, header?.getBoundingClientRect().bottom ?? top);
      const mobile = this.#mobile.matches;
      const showBeforePurchase = !mobile && !this.hasAttribute('data-after-primary-button');
      outside = rect.bottom <= headerBottom || (showBeforePurchase && rect.top >= bottom);
      if (outside) {
        // On short mobile pages the footer can enter while the product controls are still visible.
        footerVisible = mobile && this.#footer
          ? this.#footer.getBoundingClientRect().top <= Math.max(headerBottom, top + (bottom - top) / 3)
          : this.#footerInViewport;
      }
    }
    if (this.#purchaseButtonOutsideViewport === outside && this.#footerVisible === footerVisible) return;
    this.#purchaseButtonOutsideViewport = outside;
    this.#footerVisible = footerVisible;
    this.#updateBarVisibility();
  }

  // Return to the full name or the actual product form, never a second picker.
  showProduct() {
    const title = document.querySelector('main .lv-pdp-title, main h1');
    if (!title) return;
    title.setAttribute('tabindex', '-1');
    title.focus({ preventScroll: true });
    title.scrollIntoView({ block: 'center' });
  }

  showOptions() {
    const picker = document.querySelector(`main variant-picker[data-product-id="${this.dataset.productId}"]`);
    if (!picker) return this.showProduct();
    const controls = picker.querySelectorAll('[data-lv-picker-toggle], select, input:checked');
    const control = Array.from(controls).find(el => el.matches('[data-lv-picker-toggle]') && el.getClientRects().length)
      || Array.from(controls).find(el => el.getClientRects().length);
    picker.scrollIntoView({ block: 'center', behavior: 'instant' });
    if (!(control instanceof HTMLElement)) return;
    control.focus({ preventScroll: true });
    if (control.matches('[data-lv-picker-toggle][aria-expanded="false"]')) control.click();
  }

  // Public action handlers
  /**
   * Handles the add to cart button click in the sticky bar
   */
  handleAddToCartClick = async () => {
    const submitter = this.#targetAddToCartButton;
    const productForm = submitter?.closest('product-form-component');
    if (!(productForm instanceof ProductFormComponent) || !submitter || submitter.disabled) return;
    if (this.refs.stickyBar.inert || this.#variantPending || this.#addPending) return;

    const { signal } = this.#abortController;
    this.#setCartError('');
    let update;
    let errorMessage = '';

    /** @param {import('@shopify/events').CartLinesUpdateEvent} event */
    const trackAdd = (event) => {
      if (event.target === productForm && event.action === 'add') update = event.promise;
    };
    /** @param {import('@shopify/events').CartErrorEvent} event */
    const trackError = (event) => {
      if (event.target === productForm) errorMessage = event.detail?.description || event.error;
    };
    productForm.addEventListener(StandardEvents.cartLinesUpdate, trackAdd, { signal });
    productForm.addEventListener(StandardEvents.cartError, trackError, { signal });

    try {
      productForm.submitFromSticky(submitter, this.refs.addToCartButton, this.refs.productImage ?? null);
      if (!update) {
        const error = productForm.refs.addToCartTextError;
        if (error && !error.classList.contains('hidden')) this.#setCartError(error.textContent?.trim() ?? '');
        return;
      }

      this.#addPending = true;
      this.#updateButtonText();
      const { detail } = await update;
      if (detail?.didError && !signal.aborted) this.#setCartError(errorMessage || this.dataset.cartErrorMessage);
    } catch {
      if (!signal.aborted) this.#setCartError(errorMessage || this.dataset.cartErrorMessage);
    } finally {
      productForm.removeEventListener(StandardEvents.cartLinesUpdate, trackAdd);
      productForm.removeEventListener(StandardEvents.cartError, trackError);
      if (!signal.aborted) {
        this.#addPending = false;
        this.#updateButtonText();
      }
    }
  };

  /** @param {string} [message] */
  #setCartError(message = '') {
    if (this.refs.cartError) this.refs.cartError.textContent = message;
  }

  /**
   * Handles product select events (variant selected and updated)
   * @param {ProductSelectEvent} event - The product select event
   */
  #handleProductSelect = (event) => {
    if (!(event.target instanceof Element) || event.target.closest('product-card, dialog')) return;

    const revision = ++this.#variantRevision;
    this.#variantPending = true;
    this.#setCartError('');
    this.#updateButtonText();
    // The option value ID is not a Shopify variant ID. Await server confirmation.

    // Wait for the promise to resolve with variant update data
    event.promise
      .then(({ detail }) => {
        if (revision !== this.#variantRevision || !this.isConnected || !detail?.html) return;

        const { html, productId, resource: variant } = detail;

        if (productId && productId !== this.dataset.productId) return;

        // Get the new sticky add to cart HTML from the server response
        const newStickyAddToCart = /** @type {HTMLElement | null} */ (html.querySelector('sticky-add-to-cart'));
        if (!newStickyAddToCart) return;

        const newStickyBar = newStickyAddToCart.querySelector('[ref="stickyBar"]');
        if (!newStickyBar) return;

        const variantAvailable = newStickyAddToCart.dataset.variantAvailable;

        // Morph the entire sticky bar content
        morph(this.refs.stickyBar, newStickyBar, { childrenOnly: true });
        this.updatedCallback();

        this.dataset.variantAvailable = variantAvailable;

        // Update the dataset attributes with new variant info
        if (variant && variant.id) {
          this.dataset.currentVariantId = variant.id;
        }

        // Re-cache the target add to cart button after morphing
        this.#observePurchaseButton();
        this.#updateBarVisibility();

        if (variant == null) {
          this.#handleVariantUnavailable();
        }
      })
      .catch((error) => {
        if (revision === this.#variantRevision && error?.name !== 'AbortError') {
          this.dataset.variantAvailable = 'false';
          this.dataset.currentVariantId = '';
          this.#updateBarVisibility();
        }
      })
      .finally(() => {
        if (revision !== this.#variantRevision || !this.isConnected) return;
        this.#variantPending = false;
        const quantityInput = this.#targetAddToCartButton?.form?.elements.namedItem('quantity');
        if (quantityInput instanceof HTMLInputElement) {
          this.#currentQuantity = Number(quantityInput.value) || Number(quantityInput.min) || 1;
        }
        this.#updateButtonText();
      });
  };

  /**
   * Updates the variant title based on selected options when the variant is unavailable
   */
  #handleVariantUnavailable = () => {
    this.dataset.currentVariantId = '';
    const variantTitleElement = this.querySelector('.sticky-add-to-cart__variant');
    const productId = this.dataset.productId;
    const variantPicker = document.querySelector(`variant-picker[data-product-id="${productId}"]`);
    if (!variantTitleElement || !variantPicker) return;

    const selectedOptions = Array.from(variantPicker.querySelectorAll('input:checked'))
      .map((option) => /** @type {HTMLInputElement} */ (option).value)
      .filter((value) => value !== '')
      .join(' / ');
    if (!selectedOptions) return;
    variantTitleElement.textContent = selectedOptions;
  };

  /**
   * Handles quantity selector update events
   * @param {QuantitySelectorUpdateEvent} event - The quantity update event
   */
  #handleQuantityUpdate = (event) => {
    if (event.detail.cartLine || !(event.target instanceof Element) ||
        event.target.closest('product-form-component') !== this.#getProductForm()) return;

    this.#currentQuantity = event.detail.quantity;
    this.#updateButtonText();
  };

  #updateBarVisibility() {
    const { stickyBar } = this.refs;
    const available = this.dataset.variantAvailable === 'true';
    if (!available) this.#purchaseButtonOutsideViewport = false;
    const visible = available && this.#purchaseButtonOutsideViewport && !this.#footerVisible && !this.#isChatActive();
    if (visible) this.#publishBarHeight();
    const stuck = String(visible);
    if (stickyBar.dataset.stuck !== stuck) stickyBar.dataset.stuck = stuck;
    // The product page owns a single sticky purchase bar. Avoid a full-document
    // descendant lookup for every scroll-padding or floating control update.
    if (document.body.hasAttribute('data-lv-sticky-purchase') !== visible) {
      document.body.toggleAttribute('data-lv-sticky-purchase', visible);
    }
    if (stickyBar.inert !== !visible) stickyBar.inert = !visible;
  }

  #publishBarHeight() {
    if (!this.#barHeight) return;
    const size = `${this.#barHeight}px`;
    const style = document.documentElement.style;
    if (style.getPropertyValue('--lv-sticky-purchase-height') !== size) {
      style.setProperty('--lv-sticky-purchase-height', size);
    }
  }

  // Helper methods
  /**
   * Checks whether the Shopify Chat is active on the page.
   * When active, the sticky bar must stay hidden to avoid overlapping the chat UI.
   *
   * <shopify-chat> is rendered unconditionally by chat-drawer.liquid, but
   * the "Ask anything" button only paints once the Inbox app has installed
   * and upgraded the element. Gate on the registration of the custom element
   * (the same signal chat-drawer.liquid uses via customElements.whenDefined)
   * so the inert placeholder on shops without Inbox doesn't suppress the
   * sticky bar.
   *
   * @returns {boolean}
   */
  #isChatActive() {
    // On mobile the navigation replaces the launcher. CSS covers an open chat.
    if (this.#mobile.matches && document.body.classList.contains('lv-has-mobile-bar')) return false;
    if (!customElements.get('shopify-chat')) return false;
    return Boolean(document.querySelector('shopify-chat'));
  }

  /**
   * Gets the product form element
   * @returns {HTMLElement | null}
   */
  #getProductForm() {
    const productId = this.dataset.productId;
    if (!productId) return null;

    const sectionElement = this.closest('.shopify-section');
    if (!sectionElement) return null;

    const sectionId = sectionElement.id.replace('shopify-section-', '');
    return document.querySelector(
      `#shopify-section-${sectionId} product-form-component[data-product-id="${productId}"]`
    );
  }

  /**
   * Gets the initial quantity from the data attribute
   */
  #getInitialQuantity() {
    this.#currentQuantity = parseInt(this.dataset.initialQuantity || '1') || 1;
    this.#updateButtonText();
  }

  /**
   * Updates the button text to include quantity
   */
  #updateButtonText() {
    const { addToCartButton, quantityDisplay, quantityNumber } = this.refs;

    const available = !addToCartButton.disabled;
    const pending = this.#variantPending || this.#addPending;
    if (pending) {
      addToCartButton.setAttribute('aria-busy', 'true');
      addToCartButton.setAttribute('aria-disabled', 'true');
    } else {
      addToCartButton.removeAttribute('aria-busy');
      addToCartButton.removeAttribute('aria-disabled');
    }

    // Update the quantity number
    const quantity = this.#currentQuantity.toString();
    if (quantityNumber.textContent !== quantity) quantityNumber.textContent = quantity;

    // Show/hide the quantity display based on availability and quantity
    const display = available && this.#currentQuantity > 1 ? 'inline' : 'none';
    if (quantityDisplay.style.display !== display) quantityDisplay.style.display = display;
  }
}

if (!customElements.get('sticky-add-to-cart')) {
  customElements.define('sticky-add-to-cart', StickyAddToCartComponent);
}
