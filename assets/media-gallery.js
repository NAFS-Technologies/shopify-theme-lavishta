import { sameMediaOrder } from './lavishta-shopping-model.js';
import { Component } from '@theme/component';
import { SlideshowSelectEvent, ThemeEvents, ZoomMediaSelectedEvent } from '@theme/events';
import { StandardEvents, ProductSelectEvent } from '@shopify/events';
import { scrollIntoView } from '@theme/scrolling';

const leadImageWaitMs = 420;

/**
 * A custom element that renders a media gallery.
 *
 * @typedef {object} Refs
 * @property {import('./zoom-dialog').ZoomDialog} [zoomDialogComponent] - The zoom dialog component.
 * @property {import('./slideshow').Slideshow} [slideshow] - The slideshow component.
 * @property {HTMLElement[]} [media] - The media elements.
 * @property {HTMLElement} [mobileMediaCount] - The current mobile gallery position.
 *
 * @extends Component<Refs>
 */
export class MediaGallery extends Component {
  connectedCallback() {
    super.connectedCallback();

    this.#controller = new AbortController();
    const { signal } = this.#controller;
    const target = this.closest('.shopify-section, dialog');

    target?.addEventListener(StandardEvents.productSelect, this.#handleProductSelect, { signal });
    this.refs.zoomDialogComponent?.addEventListener(ThemeEvents.zoomMediaSelected, this.#handleZoomMediaSelected, {
      signal,
    });
    this.refs.slideshow?.addEventListener(SlideshowSelectEvent.eventName, this.#updateMobileCount, { signal });
  }

  #controller = new AbortController();
  #lvRevision = 0;

  disconnectedCallback() {
    super.disconnectedCallback();

    this.#controller.abort();
  }

  /**
   * Handles a product select event by replacing the current media gallery with a new one.
   *
   * @param {ProductSelectEvent} event - The product select event.
   */
  #handleProductSelect = (event) => {
    if (!(event.target instanceof Element) || event.target.closest('product-card')) return;

    const revision = ++this.#lvRevision;
    this.removeAttribute('data-lv-variant-pending');
    event.promise
      .then(async ({ detail }) => {
        if (revision !== this.#lvRevision || !this.isConnected || !detail?.html) return;

        const { html } = detail;
        const primaryGallery = this.hasAttribute('data-lv-product-gallery');
        const newMediaGallery = html.querySelector(primaryGallery ? 'media-gallery[data-lv-product-gallery]' : 'media-gallery');
        if (!newMediaGallery) return;

        const ids = (gallery) =>
          [...gallery.querySelectorAll('slideshow-slide .product-media[data-media-id]')].map((node) => node.dataset.mediaId);
        const currentIds = ids(this);
        const nextIds = ids(newMediaGallery);
        if (!detail.newProduct && this.dataset.presentation === newMediaGallery.dataset.presentation && sameMediaOrder(currentIds, nextIds)) return;

        const incoming = /** @type {Element} */ (newMediaGallery.cloneNode(true));
        if (primaryGallery && nextIds[0] && currentIds[0] !== nextIds[0]) {
          this.setAttribute('data-lv-variant-pending', '');
          let prepared;
          try {
            prepared = await this.#prepareLeadImage(newMediaGallery);
          } finally {
            if (revision === this.#lvRevision) this.removeAttribute('data-lv-variant-pending');
          }
          if (revision !== this.#lvRevision || !this.isConnected) return;
          if (prepared) incoming.setAttribute('data-lv-variant-arriving', '');
        }
        await this.#waitForViewer();
        if (revision !== this.#lvRevision || !this.isConnected) return;
        this.#replaceGallery(incoming);
      })
      .catch((error) => {
        if (error?.name !== 'AbortError') console.warn('[media-gallery] Event promise rejected:', error);
      });
  };

  /**
   * Keep the current image visible while the newly selected shade image decodes.
   * @param {Element} gallery
   */
  async #prepareLeadImage(gallery) {
    const desktopGrid = gallery.getAttribute('data-presentation') === 'grid' && matchMedia('(min-width: 750px)').matches;
    const nextImage = gallery.querySelector(desktopGrid
      ? '.media-gallery__grid > li:first-child .product-media__image'
      : 'slideshow-slide:first-child .product-media__image');
    if (!(nextImage instanceof HTMLImageElement) || !nextImage.getAttribute('src')) return false;

    const image = new Image();
    image.sizes = nextImage.sizes;
    image.srcset = nextImage.srcset;
    image.src = nextImage.src;

    // Commit the selected shade even when its image fails to decode or takes longer to load.
    let deadline;
    try {
      return await Promise.race([
        image.decode().then(() => true, () => false),
        new Promise((resolve) => { deadline = setTimeout(() => resolve(false), leadImageWaitMs); }),
      ]);
    } finally {
      clearTimeout(deadline);
    }
  }

  #waitForViewer() {
    const dialog = this.refs.zoomDialogComponent?.refs?.dialog;
    if (!dialog?.open) return;
    return new Promise((resolve) => {
      const listener = new AbortController();
      let frame;
      const finish = () => {
        if (frame !== undefined) cancelAnimationFrame(frame);
        listener.abort();
        resolve(undefined);
      };
      // The viewer restores focus to the selected photo on the next frame.
      dialog.addEventListener('close', () => { frame = requestAnimationFrame(finish); }, { once: true, signal: listener.signal });
      this.#controller.signal.addEventListener('abort', finish, { once: true, signal: listener.signal });
    });
  }

  /** @param {Element} incoming */
  #replaceGallery(incoming) {
    const focused = document.activeElement;
    const hadFocus = focused instanceof HTMLElement && this.contains(focused);
    const previousTile = hadFocus ? focused.closest('.media-gallery__grid > li, slideshow-slide') : null;
    const mediaId = previousTile?.querySelector('.product-media[data-media-id]')?.getAttribute('data-media-id');
    this.replaceWith(incoming);
    if (!hadFocus) return;

    const desktopGrid = incoming.getAttribute('data-presentation') === 'grid' && matchMedia('(min-width: 750px)').matches;
    const tiles = incoming.querySelectorAll(desktopGrid ? '.media-gallery__grid > li' : 'slideshow-slide[aria-hidden="false"]');
    const nextTile = [...tiles].find((tile) => mediaId &&
      tile.querySelector('.product-media[data-media-id]')?.getAttribute('data-media-id') === mediaId) || tiles[0];
    const isDetailControl = focused.closest('lv-inline-zoom');
    const detail = isDetailControl ? nextTile?.querySelector('lv-inline-zoom button') : null;
    const target = detail?.getClientRects().length ? detail : nextTile?.querySelector('button[data-lv-zoom-opener]');
    if (target instanceof HTMLElement) target.focus({ preventScroll: true });
    else if (incoming instanceof HTMLElement) {
      incoming.tabIndex = -1;
      incoming.focus({ preventScroll: true });
    }
  }

  /** @param {SlideshowSelectEvent} event */
  #updateMobileCount = (event) => {
    const { index } = event.detail;
    if (this.refs.mobileMediaCount) this.refs.mobileMediaCount.textContent = String(index + 1);
    if (!this.hasAttribute('data-lv-product-gallery')) return;
    const dot = this.refs.slideshow?.refs.dots?.[index];
    const rail = dot?.closest('.slideshow-controls__dots');
    if (dot && rail?.clientWidth && rail.scrollWidth > rail.clientWidth) {
      scrollIntoView(dot, { ancestor: rail, behavior: 'instant', inline: 'center' });
    }
  };

  /**
   * Handles the 'zoom-media:selected' event.
   * @param {ZoomMediaSelectedEvent} event - The zoom-media:selected event.
   */
  #handleZoomMediaSelected = async (event) => {
    this.slideshow?.select(event.detail.index, undefined, { animate: false });
  };

  /**
   * Zooms the media gallery.
   *
   * @param {number} index - The index of the media to zoom.
   * @param {PointerEvent} event - The pointer event.
   */
  zoom(index, event) {
    this.refs.zoomDialogComponent?.open?.(index, event);
  }

  /**
   * Preloads an image.
   * @param {number} index - The index of the media to preload.
   */
  preloadImage(index) {
    const zoomDialogMedia = this.refs.zoomDialogComponent?.refs?.media?.[index];
    if (!zoomDialogMedia) return;

    this.refs.zoomDialogComponent?.loadHighResolutionImage(zoomDialogMedia);
  }

  get slideshow() {
    return this.refs.slideshow;
  }

  get media() {
    return this.refs.media;
  }

  get presentation() {
    return this.dataset.presentation;
  }
}

if (!customElements.get('media-gallery')) {
  customElements.define('media-gallery', MediaGallery);
}
