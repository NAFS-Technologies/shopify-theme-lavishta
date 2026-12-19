import { Component } from '@theme/component';
import {
  supportsViewTransitions,
  startViewTransition,
  onAnimationEnd,
  prefersReducedMotion,
  debounce,
  isLowPowerDevice,
  lockScroll,
  unlockScroll,
} from '@theme/utilities';
import { scrollIntoView } from '@theme/scrolling';
import { ZoomMediaSelectedEvent } from '@theme/events';
import { DialogCloseEvent } from '@theme/dialog';
/**
 * A custom element that renders a zoom dialog.
 *
 * @typedef {object} Refs
 * @property {HTMLDialogElement} dialog - The dialog element.
 * @property {HTMLElement[]} media - The media elements.
 * @property {HTMLElement} thumbnails - The thumbnails elements.
 * @property {HTMLElement} [viewerStage] - The editorial viewer's image area.
 * @property {HTMLElement} [viewerCount] - The current image number.
 * @property {HTMLButtonElement} [viewerPrevious] - The previous media control.
 * @property {HTMLButtonElement} [viewerNext] - The next media control.
 * @property {HTMLButtonElement} [viewerZoom] - The zoom toggle.
 * @property {HTMLAnchorElement} [viewerDownload] - Downloads the current image.
 *
 * @extends Component<Refs>
 */
export class ZoomDialog extends Component {
  requiredRefs = ['dialog', 'media', 'thumbnails'];

  #highResImagesLoaded = new WeakSet();
  #highResImagesPending = new WeakSet();
  #listeners;
  #viewerIndex = 0;
  #openedIndex = 0;
  #returnFocus;
  #swipeStart;
  #initialized = false;
  #dragReady;

  connectedCallback() {
    if (this.querySelector(':scope > template[data-lv-viewer-template]')) return;
    this.#initialize();
  }

  #initialize() {
    if (this.#initialized) return;
    super.connectedCallback();
    this.#initialized = true;
    this.#listeners = new AbortController();
    const { signal } = this.#listeners;
    const { dialog, viewerStage } = this.refs;
    dialog.addEventListener('close', this.#onDialogClose, { signal });

    if (viewerStage) {
      dialog.addEventListener('keydown', this.#handleViewerKeys, { signal });
      viewerStage.addEventListener('touchstart', this.#startSwipe, { signal, passive: true });
      viewerStage.addEventListener('touchend', this.#finishSwipe, { signal, passive: true });
      viewerStage.addEventListener('touchcancel', this.#clearSwipe, { signal, passive: true });
      viewerStage.addEventListener('zoomchange', this.#syncViewerZoom, { signal });
    } else {
      dialog.addEventListener('scroll', this.handleScroll, { signal });
    }
  }

  disconnectedCallback() {
    if (!this.#initialized) return;
    super.disconnectedCallback();
    unlockScroll(this.refs.dialog);
    this.#listeners?.abort();
    this.#initialized = false;
  }

  #ensureViewer() {
    const template = this.querySelector(':scope > template[data-lv-viewer-template]');
    if (template) template.replaceWith(template.content);
    const module = this.dataset.lvDragModule;
    if (module && !customElements.get('drag-zoom-wrapper') && !this.#dragReady) {
      this.#dragReady = import(module).catch(error => {
        this.#dragReady = undefined;
        console.warn('[Lavishta] Could not load image zoom', error);
      });
    }
    this.#initialize();
  }

  /**
   * Announces the close on `window` however the dialog closed, including the
   * browser closing it on a close request such as the Android Back button.
   */
  #onDialogClose = () => {
    unlockScroll(this.refs.dialog);
    if (this.refs.viewerStage) this.#restoreViewerFocus();
    window.dispatchEvent(new DialogCloseEvent());
  };

  /**
   * Opens the zoom dialog.
   *
   * @param {number} index - The index of the media to zoom.
   * @param {PointerEvent} event - The pointer event.
   */
  async open(index, event) {
    const origin = event.composedPath()[0];
    if (origin instanceof Element && origin.closest('lv-inline-zoom')) return;
    event.preventDefault();
    this.#ensureViewer();

    const { dialog, media, thumbnails } = this.refs;
    const targetImage = media[index];
    const targetThumbnail = thumbnails.children[index];
    if (!targetImage || dialog.open) return;

    if (this.refs.viewerStage) {
      this.#openedIndex = index;
      this.#returnFocus = origin instanceof Element
        ? origin.closest('button') || origin.closest('slideshow-slide')?.querySelector('.lv-gallery-zoom-button')
        : null;
      dialog.showModal();
      lockScroll(dialog);
      this.#showMedia(index);
      dialog.querySelector('.dialog-zoomed-gallery__close-button')?.focus({ preventScroll: true });
      return;
    }

    const open = () => {
      if (dialog.open) return;
      dialog.showModal();
      lockScroll(dialog);
      this.loadHighResolutionImage(targetImage);
      dialog.querySelector('.dialog-zoomed-gallery__close-button')?.focus({preventScroll:true});

      for (const target of [targetThumbnail, targetImage]) {
        target?.scrollIntoView({ behavior: 'instant' });
      }
    };

    /** @type {HTMLElement | null} */
    const sourceImage = event.target instanceof Element ? event.target.closest('li,slideshow-slide') : null;

    if (!supportsViewTransitions() || prefersReducedMotion() || isLowPowerDevice() || !sourceImage) { open(); this.selectThumbnail(index,{behavior:'instant'}); return; }

    const itemTransitionName = `gallery-item-open`;
    sourceImage.style.setProperty('view-transition-name', itemTransitionName);

    const focalPoint = sourceImage.dataset.focalPoint;
    if (focalPoint) {
      document.documentElement.style.setProperty('--gallery-media-focal-point', focalPoint);
    }

    await startViewTransition(() => {
      open();
      sourceImage.style.removeProperty('view-transition-name');
      targetImage.style.setProperty('view-transition-name', itemTransitionName);
    });

    document.documentElement.style.removeProperty('--gallery-media-focal-point');
    targetImage.style.removeProperty('view-transition-name');

    this.selectThumbnail(index, { behavior: 'instant' });
  }

  /**
   * @param {number} index
   * @param {boolean} [animate]
   */
  #showMedia(index, animate = false) {
    const { media, thumbnails, viewerCount, viewerPrevious, viewerNext, viewerZoom, viewerDownload } = this.refs;
    if (!Number.isInteger(index) || !media[index]) return;

    const next = media[index];
    const previous = media[this.#viewerIndex];
    previous?.querySelector('drag-zoom-wrapper')?.resetZoom?.();
    if (!animate) next.removeAttribute('data-lv-slide-direction');
    if (index !== this.#viewerIndex) {
      previous?.querySelector('deferred-media, product-model')?.pauseMedia?.();
      previous?.removeAttribute('data-lv-slide-direction');
      if (animate && previous?.classList.contains('product-media-container--image') && next.classList.contains('product-media-container--image')) {
        next.dataset.lvSlideDirection = index > this.#viewerIndex ? 'forward' : 'back';
      }
    }
    this.#viewerIndex = index;
    media.forEach((item, i) => { item.hidden = i !== index; });

    const buttons = thumbnails.querySelectorAll('button');
    buttons.forEach((button, i) => button.setAttribute('aria-current', String(i === index)));
    if (buttons[index]) {
      scrollIntoView(buttons[index], { ancestor: thumbnails, behavior: 'instant', inline: 'center' });
    }

    if (viewerCount) viewerCount.textContent = String(index + 1);
    viewerPrevious?.setAttribute('aria-disabled', String(index === 0));
    viewerNext?.setAttribute('aria-disabled', String(index === media.length - 1));
    if (viewerZoom) viewerZoom.hidden = !media[index].querySelector('drag-zoom-wrapper');
    if (viewerDownload) {
      const source = media[index].querySelector('drag-zoom-wrapper img')?.getAttribute('data_max_resolution');
      viewerDownload.hidden = !source;
      if (source) viewerDownload.href = source;
      else viewerDownload.removeAttribute('href');
    }
    this.#syncViewerZoom();
    this.#showLoadedPreview(media[index]);
  }

  get #currentZoom() {
    return /** @type {import('./drag-zoom-wrapper').DragZoomWrapper | null} */ (
      this.refs.media[this.#viewerIndex]?.querySelector('drag-zoom-wrapper')
    );
  }

  #syncViewerZoom = () => {
    const zoomed=this.#currentZoom?.hasAttribute('data-zoomed')??false;
    this.refs.viewerZoom?.setAttribute('aria-pressed', String(zoomed));
    if(zoomed&&this.refs.viewerStage)this.loadHighResolutionImage(this.refs.media[this.#viewerIndex]);
  };

  async toggleZoom() {
    const target = this.#currentZoom;
    if (!target) return;
    if (!target.toggleZoom) await this.#dragReady;
    if (this.isConnected && this.refs.dialog.open && target === this.#currentZoom) target.toggleZoom?.();
  }

  /** @param {HTMLElement} item */
  #showLoadedPreview(item) {
    const media = item.querySelector('.product-media[data-media-id]');
    const image = media?.querySelector('.product-media__image');
    if (!(image instanceof HTMLImageElement) || image.naturalWidth) return;
    const gallery = this.closest('media-gallery');
    const existing = [...(gallery?.querySelectorAll('.product-media[data-media-id]') || [])].find((candidate) => {
      if (candidate.getAttribute('data-media-id') !== media?.getAttribute('data-media-id') || this.contains(candidate)) return false;
      const img = candidate.querySelector('img');
      return img?.naturalWidth && img.currentSrc;
    })?.querySelector('img');
    if (!existing?.currentSrc) return;
    // Use the already-decoded image as a fallback, but keep the viewer's
    // responsive candidates so a larger viewport never stays thumbnail-sized.
    image.src = existing.currentSrc;
  }

  #restoreViewerFocus() {
    const gallery = /** @type {import('./media-gallery').MediaGallery | null} */ (this.closest('media-gallery'));
    const index = this.#viewerIndex;
    const origin = this.#returnFocus;
    this.#returnFocus = null;
    this.dispatchEvent(new ZoomMediaSelectedEvent(index));

    requestAnimationFrame(() => {
      if (!gallery?.isConnected || this.refs.dialog.open) return;
      if (index === this.#openedIndex && origin instanceof HTMLElement && origin.isConnected && origin.getClientRects().length) {
        origin.focus({ preventScroll: true });
        return;
      }

      const gridItem = gallery.media?.[index];
      const isGrid = Boolean(gridItem?.getClientRects().length);
      const item = isGrid ? gridItem : gallery.slideshow?.slides?.[index];
      const target = item?.querySelector('.product-media-container__zoom-button, .lv-gallery-zoom-button, button');
      if (isGrid) item?.scrollIntoView({ behavior: 'instant', block: 'nearest', inline: 'nearest' });
      const focusTarget = target || (origin instanceof HTMLElement && origin.getClientRects().length ? origin : gallery);
      if (focusTarget === gallery) gallery.tabIndex = -1;
      if (focusTarget instanceof HTMLElement) focusTarget.focus({ preventScroll: true });
    });
  }

  /** @param {number} direction */
  move(direction) {
    if (!this.refs.dialog.open || !this.refs.viewerStage) return;
    this.#showMedia(this.#viewerIndex + direction, true);
  }

  /** @param {KeyboardEvent} event */
  #handleViewerKeys = (event) => {
    if (event.defaultPrevented || event.altKey || event.metaKey || event.ctrlKey) return;
    if (event.target instanceof Element && event.target.closest('input, textarea, select, video, product-model')) return;
    if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return;
    event.preventDefault();
    this.#movePhysically(event.key === 'ArrowRight' ? 1 : -1);
  };

  #movePhysically(direction) {
    const rtl = getComputedStyle(this.refs.dialog).direction === 'rtl';
    this.move(rtl ? -direction : direction);
  }

  /** @param {TouchEvent} event */
  #startSwipe = (event) => {
    this.#clearSwipe();
    const touch = event.touches[0];
    if (!touch || event.touches.length !== 1 || !(event.target instanceof Element)) return;
    const zoom = event.target.closest('drag-zoom-wrapper');
    if (!zoom || Number(zoom.style.getPropertyValue('--drag-zoom-scale')) > 1) return;
    this.#swipeStart = { x: touch.clientX, y: touch.clientY, zoom };
  };

  #clearSwipe = () => { this.#swipeStart = null; };

  /** @param {TouchEvent} event */
  #finishSwipe = (event) => {
    const start = this.#swipeStart;
    this.#clearSwipe();
    const touch = event.changedTouches[0];
    if (!start || !touch || event.touches.length || Number(start.zoom.style.getPropertyValue('--drag-zoom-scale')) > 1) return;
    const dx = touch.clientX - start.x;
    const dy = touch.clientY - start.y;
    if (Math.abs(dx) < 44 || Math.abs(dx) <= Math.abs(dy) * 1.5) return;
    this.#movePhysically(dx < 0 ? 1 : -1);
  };

  /**
   * Loads a high-resolution image for a specific media container
   * @param {HTMLElement} mediaContainer - The media container element
   */
  loadHighResolutionImage(mediaContainer) {
    if (!mediaContainer.classList.contains('product-media-container--image')) return false;

    const image = mediaContainer.querySelector('img.product-media__image');
    if (!image || !(image instanceof HTMLImageElement)) return false;

    const highResolutionUrl = image.getAttribute('data_max_resolution');
    if (!highResolutionUrl || this.#highResImagesLoaded.has(image) || this.#highResImagesPending.has(image)) return false;
    this.#highResImagesPending.add(image);
    const preloader = new Image();
    preloader.onload = () => {
      this.#highResImagesPending.delete(image);
      if (!image.isConnected || image.getAttribute('data_max_resolution') !== highResolutionUrl) return;
      image.removeAttribute('srcset'); image.removeAttribute('sizes'); image.src = highResolutionUrl;
      this.#highResImagesLoaded.add(image);
    };
    preloader.onerror = () => this.#highResImagesPending.delete(image);
    preloader.src = highResolutionUrl;
  }

  /**
   * Handles the scroll event of the dialog, which is used to update the active thumbnail when the corresponding image is visible in the main view.
   * @param {Event} event - The scroll event.
   */
  handleScroll = debounce(async () => {
    const { media, thumbnails } = this.refs;
    if (!this.refs.dialog.open) return;

    const mostVisibleElement = await getMostVisibleElement(media);
    if (!this.refs.dialog.open) return;
    const activeIndex = media.indexOf(mostVisibleElement);
    const targetThumbnail = thumbnails.children[activeIndex];

    if (!mostVisibleElement || activeIndex < 0) return;

    Array.from(thumbnails.querySelectorAll('button')).forEach((button, i) => {
      button.setAttribute('aria-selected', `${i === activeIndex}`);
    });

    this.loadHighResolutionImage(mostVisibleElement);
    this.dispatchEvent(new ZoomMediaSelectedEvent(activeIndex));
  }, 50);

  /**
   * Closes the zoom dialog.
   */
  async close() {
    const { dialog, media } = this.refs;
    if (!dialog.open) return;
    if (this.refs.viewerStage) return this.closeDialog();

    if (!supportsViewTransitions() || prefersReducedMotion() || isLowPowerDevice()) return this.closeDialog();

    // Find the most visible image using IntersectionObserver
    const mostVisibleElement = await getMostVisibleElement(media);

    // Get the index and set up transition
    const activeIndex = media.indexOf(mostVisibleElement);
    const itemTransitionName = `gallery-item-close`;

    const mediaGallery = /** @type {import('./media-gallery').MediaGallery | undefined} */ (
      this.closest('media-gallery')
    );

    const slideshowActive = mediaGallery?.presentation === 'carousel';

    const slide = slideshowActive ? mediaGallery.slideshow?.slides?.[activeIndex] : mediaGallery?.media?.[activeIndex];

    if (!slide) return this.closeDialog();
    const focalPoint = slide.dataset.focalPoint;
    if (focalPoint) {
      document.documentElement.style.setProperty('--gallery-media-focal-point', focalPoint);
    }

    dialog.classList.add('dialog--closed');

    await onAnimationEnd(this.refs.thumbnails);

    mostVisibleElement.style.setProperty('view-transition-name', itemTransitionName);

    await startViewTransition(() => {
      mostVisibleElement.style.removeProperty('view-transition-name');
      slide.style.setProperty('view-transition-name', itemTransitionName);
      this.closeDialog();
    });

    slide.style.removeProperty('view-transition-name');
    dialog.classList.remove('dialog--closed');
    document.documentElement.style.removeProperty('--gallery-media-focal-point');
  }

  closeDialog() {
    const { dialog } = this.refs;
    dialog.close();
  }

  /**
   * Closes the dialog when the user presses the escape key.
   *
   * @param {KeyboardEvent} event - The keyboard event.
   */
  handleKeyDown(event) {
    if (event.key !== 'Escape') return;

    event.preventDefault();
    this.close();
  }

  /**
   * Handles the click event of a thumbnail.
   * @param {number} index - The index of the thumbnail to select.
   */
  async handleThumbnailClick(index) {
    if (this.refs.viewerStage) return this.#showMedia(index, true);
    const behavior = prefersReducedMotion() ? 'instant' : 'smooth';
    this.selectThumbnail(index, { behavior });
  }

  /**
   * Handles the pointer enter event of a thumbnail.
   * @param {number} index - The index of the thumbnail to load the high-resolution image for.
   */
  async handleThumbnailPointerEnter(index) {
    const { media } = this.refs;
    if (this.refs.viewerStage || !media[index]) return;

    this.loadHighResolutionImage(media[index]);
  }

  /**
   * Handles the selection of a thumbnail.
   * @param {number} index - The index of the thumbnail to select.
   * @param {Object} options - The options for the selection.
   * @param {ScrollBehavior} options.behavior - The behavior of the scroll.
   */
  async selectThumbnail(index, options = { behavior: 'smooth' }) {
    if (!this.refs.thumbnails || !Number.isInteger(index) || index < 0 || index >= this.refs.media.length) return;

    const { media, thumbnails } = this.refs;
    const targetThumbnail = thumbnails.children[index];

    Array.from(thumbnails.querySelectorAll('button')).forEach((button, i) => {
      button.setAttribute('aria-selected', `${i === index}`);
    });

    if (targetThumbnail instanceof HTMLElement) scrollIntoView(targetThumbnail, {
      ancestor: thumbnails,
      behavior: options.behavior,
      block: 'center',
      inline: 'center',
    });

    const targetImage = media[index];

    if (targetImage) {
      targetImage.scrollIntoView({
        behavior: options.behavior,
      });

      this.loadHighResolutionImage(targetImage);
    }
    this.dispatchEvent(new ZoomMediaSelectedEvent(index));
  }
}

if (!customElements.get('zoom-dialog')) {
  customElements.define('zoom-dialog', ZoomDialog);
}

/**
 * Get the most visible element from a list of elements.
 * @param {HTMLElement[]} elements - The elements to get the most visible element from.
 * @returns {Promise<HTMLElement>} A promise that resolves to the most visible element.
 */
function getMostVisibleElement(elements) {
  return new Promise((resolve) => {
    const observer = new IntersectionObserver(
      (entries) => {
        const mostVisible = entries.reduce((prev, current) =>
          current.intersectionRatio > prev.intersectionRatio ? current : prev
        );
        observer.disconnect();
        resolve(/** @type {HTMLElement} */ (mostVisible.target));
      },
      {
        threshold: Array.from({ length: 100 }, (_, i) => i / 100),
      }
    );

    for (const element of elements) {
      observer.observe(element);
    }
  });
}
