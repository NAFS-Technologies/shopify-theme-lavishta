import { Component } from '@theme/component';
import { createPreviewCache } from './lavishta-fragment-cache.js';
import { morph } from '@theme/morph';
import { DialogComponent, DialogCloseEvent } from '@theme/dialog';
import { mediaQueryLarge, getIOSVersion } from '@theme/utilities';
import VariantPicker from '@theme/variant-picker';
import { StandardEvents, ProductSelectEvent, CartLinesUpdateEvent } from '@shopify/events';

/** The section that quick add renders when the product page cannot fill the modal. */
const QUICK_ADD_SECTION_ID = 'section-rendering-quick-add';
const quickShopCache = createPreviewCache({ttlMs:15_000,maxEntries:24});
if (typeof document !== 'undefined') document.addEventListener(StandardEvents.cartLinesUpdate,()=>quickShopCache.clear());
if (typeof window !== 'undefined') window.addEventListener('pageshow',event=>{if(event.persisted)quickShopCache.clear()});

/** @type {Promise<unknown> | undefined} */
let giftRecipientModule;
let giftRecipientRetries = 0;

/** @param {string | undefined} assetUrl */
function loadGiftRecipientModule(assetUrl) {
  if (customElements.get('gift-card-recipient-form')) return Promise.resolve();
  if (!assetUrl) return Promise.reject(new Error('Gift recipient module URL is missing'));

  if (!giftRecipientModule) {
    const url = new URL(assetUrl, window.location.href);
    // Browsers remember failed module fetches. Keep the asset version on retries.
    if (giftRecipientRetries) url.searchParams.set('retry', String(giftRecipientRetries));
    giftRecipientModule = import(url.href).catch((error) => {
      giftRecipientModule = undefined;
      giftRecipientRetries++;
      throw error;
    });
  }
  return giftRecipientModule;
}

export class QuickAddComponent extends Component {
  /** @type {{ url: string, controller: AbortController, result: Promise<Document | null> } | null} */
  #pendingPage = null;
  #cachedContent = quickShopCache;
  /** @type {AbortController} */
  #cartUpdateAbortController = new AbortController();

  get productPageUrl() {
    const productCard = /** @type {import('./product-card').ProductCard | null} */ (this.closest('product-card'));
    if (productCard) return productCard.productPageUrl;

    const hotspotProduct = /** @type {import('./product-hotspot').ProductHotspotComponent | null} */ (
      this.closest('product-hotspot-component')
    );
    const productLink = hotspotProduct?.getHotspotProductLink();

    return productLink?.href || '';
  }

  /**
   * Gets the currently selected variant ID from the product card
   * @returns {string | null} The variant ID or null
   */
  #getSelectedVariantId() {
    const productCard = /** @type {import('./product-card').ProductCard | null} */ (this.closest('product-card'));
    return productCard?.getSelectedVariantId() ?? null;
  }

  connectedCallback() {
    super.connectedCallback();
    if(this.#cartUpdateAbortController.signal.aborted)this.#cartUpdateAbortController=new AbortController();

    mediaQueryLarge.addEventListener('change', this.#closeQuickAddModal);
    document.addEventListener(StandardEvents.cartLinesUpdate, this.#handleCartUpdate, {
      signal: this.#cartUpdateAbortController.signal,
    });
    document.addEventListener(StandardEvents.productSelect, this.#handleProductSelectUpdate);
  }

  disconnectedCallback() {
    super.disconnectedCallback();

    mediaQueryLarge.removeEventListener('change', this.#closeQuickAddModal);
    this.#pendingPage?.controller.abort();
    this.#cartUpdateAbortController.abort();
    document.removeEventListener(StandardEvents.productSelect, this.#handleProductSelectUpdate);
  }

  /**
   * Updates quick-add button state when product variant is selected
   * @param {ProductSelectEvent} event - The product select event
   */
  #handleProductSelectUpdate = (event) => {
    if (!(event.target instanceof HTMLElement)) return;
    if (event.target.closest('product-card') !== this.closest('product-card')) return;
    if (this.dataset.usesSellingPlans === 'true') return;

    // Only flip choose <-> add when both buttons were rendered.
    // Otherwise the flip would hide the sole rendered button and reveal nothing.
    if (this.dataset.rendersBothButtons !== 'true') return;

    const productOptionsCount = this.dataset.productOptionsCount;
    let quickAddButton = productOptionsCount === '1' ? 'add' : 'choose';

    // A single-option card can resolve to an unavailable variant (e.g. re-selecting a
    // sold-out swatch). Keep "Choose" so shoppers reach the picker, not a dead-end disabled "Add".
    if (quickAddButton === 'add' && this.#isSelectedVariantUnavailable()) {
      quickAddButton = 'choose';
    }

    this.setAttribute('data-quick-add-button', quickAddButton);
  };

  /**
   * Whether the card's currently selected swatch maps to an unavailable variant.
   * Reads `data-option-available` off the variant picker's selected option - the same
   * signal the product card uses. Only reports true on an explicit `false`, so an
   * unknown/absent signal leaves the caller's default ("add") untouched.
   * @returns {boolean}
   */
  #isSelectedVariantUnavailable() {
    const productCard = /** @type {import('./product-card').ProductCard | null} */ (this.closest('product-card'));
    return productCard?.variantPicker?.selectedOption?.dataset.optionAvailable === 'false';
  }

  /**
   * Clears the cached content when cart is updated
   */
  #handleCartUpdate = () => {
    this.#pendingPage?.controller.abort();
    this.#cachedContent.clear();
  };

  /**
   * Re-renders the variant picker in the quick-add modal.
   * @param {Element} newHtml - The element to re-render.
   */
  #updateVariantPicker(newHtml) {
    const modalContent = document.getElementById('quick-add-modal-content');
    if (!modalContent) return;
    const variantPicker = /** @type {VariantPicker | null} */ (modalContent.querySelector('variant-picker'));
    if (!variantPicker) return;
    variantPicker.updateVariantPicker(newHtml);
  }

  /**
   * Handles quick add button click
   * @param {Event} event - The click event
   */
  handleClick = async (event) => {
    event.preventDefault();

    const currentUrl = this.productPageUrl;
    if (!currentUrl) return;

    if (this.dataset.usesSellingPlans === 'true') {
      window.location.href = currentUrl;
      return;
    }

    const dialogComponent = document.getElementById('quick-add-dialog');
    if (!(dialogComponent instanceof QuickAddDialog)) {
      window.location.href = currentUrl;
      return;
    }

    this.#stayVisibleUntilDialogCloses(dialogComponent);
    this.#syncHeaderState(dialogComponent);
    const request = dialogComponent.startProduct(currentUrl);

    try {
      let productGrid = this.#cachedContent.get(currentUrl);
      if (!productGrid) {
        productGrid = (await this.#fetchProductGrid(currentUrl)) ?? undefined;
        if (productGrid) this.#cachedContent.set(currentUrl, productGrid);
      }
      if (!dialogComponent.isCurrent(request)) return;
      if (!productGrid) {
        dialogComponent.finishProduct(request, false);
        return;
      }
      if (productGrid.querySelector('gift-card-recipient-form')) {
        await loadGiftRecipientModule(dialogComponent.dataset.giftRecipientModule);
        if (!dialogComponent.isCurrent(request)) return;
      }
      // Optional inventory, SKU, media and volume modules may be absent from
      // the current route. Upgrade them before exposing the first purchase tap.
      const { prepareOptionalComponents } = await import('./lavishta-component-loader.js');
      await prepareOptionalComponents(productGrid);
      const quickOptions = productGrid.querySelector('lv-quick-options');
      if (quickOptions instanceof HTMLElement) {
        await import(quickOptions.dataset.module || './lavishta-quick-options.js').then(module => module.prepareQuickOptions(quickOptions.dataset.stylesheet)).catch(() => {});
      }
      if (!dialogComponent.isCurrent(request)) return;
      const freshContent = /** @type {Element} */ (productGrid.cloneNode(true));
      this.updateQuickAddModal(freshContent);
      this.#updateVariantPicker(productGrid);
      this.#resetScroll();
      dialogComponent.finishProduct(request, true);
    } catch {
      dialogComponent.finishProduct(request, false);
    }
  };

  /**
   * Fetches the product grid that fills the quick add modal.
   * The dedicated Quick Shop section includes controls that fit the dialog on desktop and mobile.
   * If it is unavailable, use compatible product-page markup.
   * @param {string} productPageUrl - The URL of the product page
   * @returns {Promise<Element | null>} A copy of the product grid, or null when a newer request aborted this one
   */
  async #fetchProductGrid(productPageUrl) {
    const grid = await this.prefetchQuickShop(productPageUrl);
    if (grid) return grid;

    const html = await this.fetchProductPage(productPageUrl);
    const pageGrid = html?.querySelector('[data-product-grid-content]');
    return pageGrid && this.#canFillModal(pageGrid) ? /** @type {Element} */ (pageGrid.cloneNode(true)) : null;
  }

  /**
   * Loads the same small section that the button will open.
   * @param {string} productPageUrl
   */
  async prefetchQuickShop(productPageUrl) {
    if (!productPageUrl || this.dataset.usesSellingPlans === 'true') return null;
    const cached = this.#cachedContent.get(productPageUrl);
    if (cached) return cached;

    const sectionUrl = new URL(productPageUrl, window.location.href);
    sectionUrl.searchParams.set('section_id', QUICK_ADD_SECTION_ID);
    const sectionHtml = await this.fetchProductPage(sectionUrl.toString());
    const grid = sectionHtml?.querySelector('[data-product-grid-content]');
    if (!grid || !this.#canFillModal(grid)) return null;
    const content = /** @type {Element} */ (grid.cloneNode(true));
    this.#cachedContent.set(productPageUrl, content);
    return content;
  }

  /**
   * Whether a product grid has the price, the buy buttons, and the variant picker that the product needs.
   * Product cards inside the grid, such as product recommendations, do not count.
   * @param {Element} productGrid - The product grid element
   * @returns {boolean}
   */
  #canFillModal(productGrid) {
    /** @param {string} selector */
    const hasPart = (selector) =>
      Array.from(productGrid.querySelectorAll(selector)).some((element) => !element.closest('product-card'));

    if (!hasPart('product-price') || !hasPart('product-form-component')) return false;

    return Number(this.dataset.productVariantsCount) <= 1 || hasPart('variant-picker');
  }

  #resetScroll() {
    const dialogComponent = document.getElementById('quick-add-dialog');
    if (!(dialogComponent instanceof QuickAddDialog)) return;

    const productDetails = dialogComponent.querySelector('.product-details');
    const productMedia = dialogComponent.querySelector('.product-information__media');
    dialogComponent.querySelector('.lv-quick-shop__panel')?.scrollTo({ top: 0, behavior: 'instant' });
    dialogComponent.querySelector('#quick-add-modal-content')?.scrollTo({ top: 0, behavior: 'instant' });
    productDetails?.scrollTo({ top: 0, behavior: 'instant' });
    productMedia?.scrollTo({ top: 0, behavior: 'instant' });
  }

  /** @param {QuickAddDialog} dialogComponent */
  #stayVisibleUntilDialogCloses(dialogComponent) {
    this.toggleAttribute('stay-visible', true);

    dialogComponent.addEventListener(DialogCloseEvent.eventName, () => this.toggleAttribute('stay-visible', false), {
      once: true,
    });
  }

  /**
   * Mirrors the header states that product media and details styles depend on. Those rules reach page
   * content from `#header-group` with a sibling combinator, which can't reach this body-level dialog.
   * Scroll is locked while the dialog is open, so the header can't change state until it closes.
   *
   * @param {QuickAddDialog} dialogComponent
   */
  #syncHeaderState(dialogComponent) {
    dialogComponent.toggleAttribute(
      'header-transparent',
      document.querySelector('header-component[transparent]') !== null
    );
    dialogComponent.toggleAttribute(
      'header-sticky-active',
      document.querySelector("#header-group #header-component[data-sticky-state='active']") !== null
    );
  }

  #closeQuickAddModal = () => {
    const dialogComponent = document.getElementById('quick-add-dialog');
    if (!(dialogComponent instanceof QuickAddDialog)) return;

    dialogComponent.closeDialog();
  };

  /**
   * Fetches the product page content
   * @param {string} productPageUrl - The URL of the product page to fetch
   * @returns {Promise<Document | null>}
   */
  fetchProductPage(productPageUrl) {
    if (!productPageUrl) return Promise.resolve(null);
    if (this.#pendingPage?.url === productPageUrl) return this.#pendingPage.result;
    this.#pendingPage?.controller.abort();
    const controller = new AbortController();
    const result = this.#requestProductPage(productPageUrl, controller);
    this.#pendingPage = { url: productPageUrl, controller, result };
    return result;
  }

  /** @param {string} url @param {AbortController} controller */
  async #requestProductPage(url, controller) {
    try {
      const response = await fetch(url, { signal: controller.signal, credentials:'same-origin', cache:'no-store' });
      if (!response.ok) return null;
      return new DOMParser().parseFromString(await response.text(), 'text/html');
    } catch {
      return null;
    } finally {
      if (this.#pendingPage?.controller === controller) this.#pendingPage = null;
    }
  }

  /**
   * Re-renders the variant picker.
   * @param {Element} productGrid - The product grid element
   */
  updateQuickAddModal(productGrid) {
    const modalContent = document.getElementById('quick-add-modal-content');

    if (!productGrid || !modalContent) return;

    // Sync the view-event-payload attribute and morph children into the modal's product-component
    const payload = productGrid.getAttribute('view-event-payload') || '';
    modalContent.setAttribute('view-event-payload', payload);

    // Variant changes in the modal render the same section that filled it
    const quickAddSectionId = productGrid.getAttribute('data-quick-add-section-id');
    if (quickAddSectionId) {
      modalContent.setAttribute('data-quick-add-section-id', quickAddSectionId);
    } else {
      modalContent.removeAttribute('data-quick-add-section-id');
    }

    morph(modalContent, productGrid);

    this.#syncVariantSelection(modalContent);
  }

  /**
   * Syncs the variant selection from the product card to the modal
   * @param {Element} modalContent - The modal content element
   */
  #syncVariantSelection(modalContent) {
    const selectedVariantId = this.#getSelectedVariantId();
    if (!selectedVariantId) return;

    // Find and check the corresponding input in the modal
    const modalInputs = modalContent.querySelectorAll('input[type="radio"][data-variant-id]');
    for (const input of modalInputs) {
      if (input instanceof HTMLInputElement && input.dataset.variantId === selectedVariantId && !input.checked) {
        input.checked = true;
        input.dispatchEvent(new Event('change', { bubbles: true }));
        break;
      }
    }
  }
}

if (!customElements.get('quick-add-component')) {
  customElements.define('quick-add-component', QuickAddComponent);
}

class QuickAddDialog extends DialogComponent {
  #abortController = new AbortController();
  /** @type {symbol | null} */
  #productRequest = null;

  /** @param {string} url */
  startProduct(url) {
    const request = Symbol();
    if (!this.#productRequest) this.showDialog();
    this.#productRequest = request;
    const { dialog } = this.refs;
    const content = this.querySelector('#quick-add-modal-content');
    const status = this.querySelector('[ref="status"]');
    const link = this.querySelector('.lv-quick-shop__product-link');
    dialog.dataset.lvQuickState = 'loading';
    content?.replaceChildren();
    content?.setAttribute('aria-busy', 'true');
    if (status instanceof HTMLElement) status.textContent = status.dataset.loading || '';
    if (link instanceof HTMLAnchorElement) link.href = url;
    return request;
  }

  /** @param {symbol} request */
  isCurrent(request) {
    return this.#productRequest === request;
  }

  /** @param {symbol} request @param {boolean} ready */
  finishProduct(request, ready) {
    if (!this.isCurrent(request)) return;
    this.refs.dialog.dataset.lvQuickState = ready ? 'ready' : 'error';
    const content = this.querySelector('#quick-add-modal-content');
    const status = this.querySelector('[ref="status"]');
    content?.removeAttribute('aria-busy');
    if (ready) this.#syncProductLink();
    if (status instanceof HTMLElement) status.textContent = ready ? '' : status.dataset.error || '';
  }

  connectedCallback() {
    super.connectedCallback();

    this.addEventListener(StandardEvents.cartLinesUpdate, this.handleCartUpdate, {
      signal: this.#abortController.signal,
    });
    this.addEventListener(StandardEvents.productSelect, this.#handleProductSelect);

    this.addEventListener(DialogCloseEvent.eventName, this.#handleDialogClose);
  }

  disconnectedCallback() {
    super.disconnectedCallback();

    this.#abortController.abort();
    this.#productRequest = null;
    this.removeEventListener(DialogCloseEvent.eventName, this.#handleDialogClose);
  }

  /**
   * Closes the dialog on successful cart update
   * @param {CartLinesUpdateEvent} event - The cart lines update event
   */
  handleCartUpdate = (event) => {
    const request = this.#productRequest;
    event.promise
      ?.then(({ detail }) => {
        if (!request || !this.isCurrent(request) || detail?.didError) return;
        this.closeDialog();
      })
      .catch((error) => {
        if (error?.name !== 'AbortError') console.warn('[quick-add] Event promise rejected:', error);
      });
  };

  /** @param {ProductSelectEvent} event - The product select event */
  #handleProductSelect = (event) => {
    const request = this.#productRequest;
    event.promise
      .then(({ detail }) => {
        if (!request || !this.isCurrent(request) || !detail?.html) return;

        const { html } = detail;
        const currentMedia = this.querySelector('[data-lv-quick-shop-media]');
        const nextMedia = html.querySelector('[data-lv-quick-shop-media]');
        if (currentMedia && nextMedia) {
          currentMedia.toggleAttribute('hidden', nextMedia.hasAttribute('hidden'));
          morph(currentMedia, nextMedia);
        }

        const currentTitle = this.querySelector('.view-product-title');
        const nextTitle = html.querySelector('.view-product-title');
        if (currentTitle && nextTitle) morph(currentTitle, nextTitle);
        this.#syncProductLink();
      })
      .catch((error) => {
        if (error?.name !== 'AbortError') console.warn('[quick-add] Event promise rejected:', error);
      });
  };

  #syncProductLink() {
    const selectedProductUrl = this.querySelector('.view-product-title a')?.getAttribute('href');
    const link = this.querySelector('.lv-quick-shop__product-link');
    if (selectedProductUrl && link instanceof HTMLAnchorElement) link.href = selectedProductUrl;
  }

  #handleDialogClose = () => {
    this.#productRequest = null;
    const iosVersion = getIOSVersion();
    /**
     * This is a patch to solve an issue with the UI freezing when the dialog is closed.
     * To reproduce it, use iOS 16.0.
     */
    if (!iosVersion || iosVersion.major >= 17 || (iosVersion.major === 16 && iosVersion.minor >= 4)) return;

    requestAnimationFrame(() => {
      /** @type {HTMLElement | null} */
      const grid = document.querySelector('#ResultsList [product-grid-view]');
      if (grid) {
        const currentWidth = grid.getBoundingClientRect().width;
        grid.style.width = `${currentWidth - 1}px`;
        requestAnimationFrame(() => {
          grid.style.width = '';
        });
      }
    });
  };
}

if (!customElements.get('quick-add-dialog')) {
  customElements.define('quick-add-dialog', QuickAddDialog);
}
