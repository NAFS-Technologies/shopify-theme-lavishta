import { mediaQueryLarge, startViewTransition } from '@theme/utilities';
import PaginatedList from '@theme/paginated-list';
import { insertedRoots } from './lavishta-frame.js';

const PRODUCT_CARD_IMAGE_SELECTOR = '.product-media__image';

/**
 * A custom element that renders a paginated results list.
 */
export default class ResultsList extends PaginatedList {
  /** @type {WeakMap<HTMLImageElement, string>} */
  #defaultImageSizes = new WeakMap();

  /** @type {string | undefined} */
  #layout;
  #layoutRevision = 0;

  // Filter responses can append dozens of cards. Update only new images.
  #gridObserver = new MutationObserver(records => {
    for (const root of insertedRoots(records)) this.#syncProductCardImageSizes(root);
  });

  connectedCallback() {
    super.connectedCallback();

    mediaQueryLarge.addEventListener('change', this.#handleMediaQueryChange);
    this.#observeGrid();
    this.setAttribute('initialized', '');
  }

  updatedCallback() {
    super.updatedCallback();
    this.#observeGrid();
  }

  disconnectedCallback() {
    super.disconnectedCallback();
    this.#layoutRevision += 1;
    mediaQueryLarge.removeEventListener('change', this.#handleMediaQueryChange);
    this.#gridObserver.disconnect();
    this.#defaultImageSizes = new WeakMap();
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
    this.#gridObserver.disconnect();
    this.#syncProductCardImageSizes(grid);
    // The default grid uses Liquid's native sizes without overrides.
    if (this.#layout !== 'default') this.#gridObserver.observe(grid, { childList: true, subtree: true });
  }

  #observeGrid() {
    this.#gridObserver.disconnect();

    const { grid } = this.refs;
    if (!grid) return;

    this.#setLayout(this.#layout ?? this.#storedLayout() ?? grid.getAttribute('product-grid-view') ?? 'default');
  }

  /** @param {Element} root */
  #syncProductCardImageSizes(root) {
    const view = this.#layout;
    const displaySize = view === 'list'
      ? (mediaQueryLarge.matches ? '215px' : '150px')
      : (view === 'mobile-single' ? '100vw' : undefined);
    const images = root.matches(PRODUCT_CARD_IMAGE_SELECTOR) ? [root] : root.querySelectorAll(PRODUCT_CARD_IMAGE_SELECTOR);

    for (const image of images) {
      if (!(image instanceof HTMLImageElement)) continue;
      if (displaySize && !this.#defaultImageSizes.has(image)) this.#defaultImageSizes.set(image, image.sizes);

      const sizes = displaySize ?? this.#defaultImageSizes.get(image);
      if (sizes !== undefined && image.sizes !== sizes) image.sizes = sizes;
      if (!displaySize) this.#defaultImageSizes.delete(image);
    }
  }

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
