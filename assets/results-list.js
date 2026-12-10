import { mediaQueryLarge, startViewTransition } from '@theme/utilities';
import PaginatedList from '@theme/paginated-list';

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

  #gridObserver = new MutationObserver(() => this.#syncProductCardImageSizes());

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
