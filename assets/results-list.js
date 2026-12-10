import { mediaQueryLarge, startViewTransition } from '@theme/utilities';
import PaginatedList from '@theme/paginated-list';
import { getScrollEventTarget, getScrollTop, scrollContainerMediaQuery } from '@theme/scroll-container';

const PRODUCT_CARD_IMAGE_SELECTOR = '.product-media__image';
const TOOLBAR_SELECTOR = ':is(.lv-page-catalog-results--collection, .lv-page-search-results) > .lv-facet-toolbar';
const TOOLBAR_SCROLL_THRESHOLD = 16;

/**
 * A custom element that renders a paginated results list.
 */
export default class ResultsList extends PaginatedList {
  /** @type {WeakMap<HTMLImageElement, string>} */
  #defaultImageSizes = new WeakMap();

  /** @type {string | undefined} */
  #layout;
  #layoutRevision = 0;
  #toolbarHidden = false;
  #toolbarScrollAnchor = 0;
  /** @type {EventTarget | undefined} */
  #toolbarScrollTarget;
  #toolbarScrollFrame = 0;

  #gridObserver = new MutationObserver(() => this.#syncProductCardImageSizes());

  connectedCallback() {
    super.connectedCallback();

    mediaQueryLarge.addEventListener('change', this.#handleMediaQueryChange);
    this.#observeGrid();
    this.#observeToolbar();
    this.setAttribute('initialized', '');
  }

  updatedCallback() {
    super.updatedCallback();
    this.#observeGrid();
    this.#observeToolbar();
  }

  disconnectedCallback() {
    super.disconnectedCallback();
    this.#layoutRevision += 1;
    mediaQueryLarge.removeEventListener('change', this.#handleMediaQueryChange);
    this.#gridObserver.disconnect();
    this.#defaultImageSizes = new WeakMap();
    this.#stopObservingToolbar();
  }

  #observeToolbar() {
    const toolbar = this.querySelector(TOOLBAR_SELECTOR);
    if (!toolbar || window.Shopify?.designMode) {
      this.#stopObservingToolbar();
      return;
    }
    this.setAttribute('data-lv-toolbar-scroll', '');
    this.toggleAttribute('data-lv-toolbar-hidden', this.#toolbarHidden);
    if (this.#toolbarScrollTarget) return;
    this.#bindToolbarScroll();
    scrollContainerMediaQuery.addEventListener('change', this.#bindToolbarScroll);
  }

  #stopObservingToolbar() {
    scrollContainerMediaQuery.removeEventListener('change', this.#bindToolbarScroll);
    this.#toolbarScrollTarget?.removeEventListener('scroll', this.#onToolbarScroll);
    this.#toolbarScrollTarget = undefined;
    cancelAnimationFrame(this.#toolbarScrollFrame);
    this.#toolbarScrollFrame = 0;
    this.#toolbarHidden = false;
    this.removeAttribute('data-lv-toolbar-scroll');
    this.removeAttribute('data-lv-toolbar-hidden');
  }

  #bindToolbarScroll = () => {
    this.#toolbarScrollTarget?.removeEventListener('scroll', this.#onToolbarScroll);
    this.#toolbarScrollTarget = getScrollEventTarget();
    this.#toolbarScrollTarget.addEventListener('scroll', this.#onToolbarScroll, { passive: true });
    this.#toolbarScrollAnchor = Math.max(0, getScrollTop());
    this.#toolbarHidden = false;
    this.removeAttribute('data-lv-toolbar-hidden');
  };

  #onToolbarScroll = () => {
    if (this.#toolbarScrollFrame) return;
    this.#toolbarScrollFrame = requestAnimationFrame(() => {
      this.#toolbarScrollFrame = 0;
      this.#syncToolbarVisibility();
    });
  };

  #syncToolbarVisibility() {
    const scrollTop = Math.max(0, getScrollTop());
    const delta = scrollTop - this.#toolbarScrollAnchor;
    if (document.documentElement.hasAttribute('scroll-lock')) {
      this.#toolbarScrollAnchor = scrollTop;
      return;
    }
    if (this.#toolbarHidden) {
      this.#toolbarScrollAnchor = Math.max(scrollTop, this.#toolbarScrollAnchor);
      if (scrollTop > 0 && delta > -TOOLBAR_SCROLL_THRESHOLD) return;
    } else {
      this.#toolbarScrollAnchor = Math.min(scrollTop, this.#toolbarScrollAnchor);
      if (delta < TOOLBAR_SCROLL_THRESHOLD) return;
      // Let the toolbar scroll normally until it reaches its sticky edge.
      const toolbar = this.querySelector(TOOLBAR_SELECTOR);
      if (!toolbar) return;
      const scrollRoot = this.#toolbarScrollTarget;
      const viewportTop = scrollRoot instanceof Element ? scrollRoot.getBoundingClientRect().top + scrollRoot.clientTop : 0;
      const stickyTop = viewportTop + parseFloat(getComputedStyle(toolbar).insetBlockStart);
      if (toolbar.getBoundingClientRect().top > stickyTop + 1) return;
    }
    this.#toolbarScrollAnchor = scrollTop;
    this.#toolbarHidden = !this.#toolbarHidden;
    this.toggleAttribute('data-lv-toolbar-hidden', this.#toolbarHidden);
  }

  /**
   * Updates the layout.
   *
   * @param {Event} event
   */
  updateLayout({ target }) {
    if (!(target instanceof HTMLInputElement) || !target.checked) return;

    const viewport = mediaQueryLarge.matches ? 'desktop' : 'mobile';
    const value = target.value;
    try { sessionStorage.setItem(`product-grid-view-${viewport}`, value); } catch {}

    const revision = ++this.#layoutRevision;
    const applyLayout = () => {
      if (revision === this.#layoutRevision && this.isConnected) this.#setLayout(value);
    };
    if (this.refs.grid) startViewTransition(applyLayout, ['product-grid']);
    else applyLayout();
  }

  /**
   * Keeps the selected control in sync when Shopify replaces a results fragment.
   *
   * @param {string} value
   */
  #setLayout(value) {
    const name = mediaQueryLarge.matches ? 'grid' : 'grid-mobile';
    const controls = this.querySelectorAll(`input[type="radio"][name="${name}"]`);
    const option = Array.from(controls).find((control) => control.value === value);
    this.#layout = option ? value : 'default';
    const selected = option ?? Array.from(controls).find((control) => control.value === 'default');
    if (selected instanceof HTMLInputElement) selected.checked = true;

    const { grid } = this.refs;
    if (!grid) return;
    grid.setAttribute('product-grid-view', this.#layout);
    this.#syncProductCardImageSizes();
  }

  #observeGrid() {
    this.#gridObserver.disconnect();

    const { grid } = this.refs;
    if (!grid) return;

    this.#setLayout(this.#layout ?? this.#storedLayout() ?? grid.getAttribute('product-grid-view') ?? 'default');
    this.#gridObserver.observe(grid, { childList: true, subtree: true });
  }

  #syncProductCardImageSizes = () => {
    const { grid } = this.refs;
    if (!grid) return;

    const view = grid.getAttribute('product-grid-view');
    const displaySize = view === 'list'
      ? (mediaQueryLarge.matches ? '215px' : '150px')
      : (view === 'mobile-single' ? '100vw' : undefined);
    const images = /** @type {NodeListOf<HTMLImageElement>} */ (grid.querySelectorAll(PRODUCT_CARD_IMAGE_SELECTOR));

    for (const image of images) {
      if (!this.#defaultImageSizes.has(image)) this.#defaultImageSizes.set(image, image.sizes);

      const sizes = displaySize ?? this.#defaultImageSizes.get(image);
      if (sizes !== undefined && image.sizes !== sizes) image.sizes = sizes;
    }
  };

  #storedLayout() {
    const viewport = mediaQueryLarge.matches ? 'desktop' : 'mobile';
    try { return sessionStorage.getItem(`product-grid-view-${viewport}`); } catch { return null; }
  }

  #handleMediaQueryChange = () => {
    this.#layoutRevision += 1;
    this.#setLayout(this.#storedLayout() ?? 'default');
  };
}

if (!customElements.get('results-list')) {
  customElements.define('results-list', ResultsList);
}
