const detailZoomPointer = window.matchMedia('(min-width: 750px) and (any-hover: hover) and (any-pointer: fine)');
const keyboardPan = {
  ArrowLeft: [-12, 0],
  ArrowRight: [12, 0],
  ArrowUp: [0, -12],
  ArrowDown: [0, 12],
};

const percentage = (value) => Math.max(0, Math.min(100, value));

class InlineZoom extends HTMLElement {
  #active = null;

  connectedCallback() {
    this.addEventListener('click', this.#toggle);
    this.setAttribute('data-ready', '');
  }

  disconnectedCallback() {
    this.removeEventListener('click', this.#toggle);
    this.#close();
  }

  #toggle = (event) => {
    const button = event.target instanceof Element ? event.target.closest('button') : null;
    if (!button || !detailZoomPointer.matches) return;

    // A carousel image also handles clicks for the native fullscreen dialog.
    event.stopPropagation();
    if (this.#active) {
      this.#close();
      return;
    }

    const item = this.closest('.product-media-container--image');
    const source = item?.querySelector('.product-media__image');
    const media = source?.parentElement;
    const gallery = this.closest('media-gallery');
    if (!item || !media || !gallery || !(source instanceof HTMLImageElement)) return;

    const previous = gallery.querySelector('lv-inline-zoom[data-active]');
    if (previous instanceof InlineZoom) previous.#close();

    const controller = new AbortController();
    const { signal } = controller;
    const state = { controller, media, button, preview: null };
    this.#active = state;
    this.setAttribute('data-active', '');
    button.setAttribute('aria-pressed', 'true');
    media.setAttribute('data-lv-detail-zoom', '');

    let x = 50;
    let y = 50;
    const pan = (nextX, nextY) => {
      x = percentage(nextX);
      y = percentage(nextY);
      media.style.setProperty('--lv-zoom-origin', `${x}% ${y}%`);
    };

    let frame = 0;
    item.addEventListener('pointermove', (pointer) => {
      if (pointer.pointerType === 'touch') return;
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => {
        const rect = media.getBoundingClientRect();
        if (rect.width && rect.height) {
          pan(100 * (pointer.clientX - rect.left) / rect.width, 100 * (pointer.clientY - rect.top) / rect.height);
        }
      });
    }, { signal, passive: true });
    signal.addEventListener('abort', () => cancelAnimationFrame(frame), { once: true });

    button.addEventListener('keydown', (key) => {
      const step = keyboardPan[key.key];
      if (!Array.isArray(step)) return;
      key.preventDefault();
      key.stopPropagation();
      pan(x + step[0], y + step[1]);
    }, { signal });
    gallery.addEventListener('keydown', (key) => {
      if (key.key !== 'Escape') return;
      key.preventDefault();
      key.stopPropagation();
      this.#close();
    }, { signal });
    gallery.addEventListener('click', this.#close, { signal });
    gallery.addEventListener('slideshow:select', (change) => {
      if (change.detail?.index !== change.detail?.previousIndex) this.#close();
    }, { signal });
    detailZoomPointer.addEventListener('change', this.#close, { signal });

    const url = this.dataset.imageUrl;
    if (!url) return;

    // The regular responsive image is available immediately, including on a
    // failed download. Fetch the higher-resolution image only after activation.
    const preview = new Image();
    const style = getComputedStyle(source);
    preview.className = 'lv-inline-zoom__preview';
    preview.alt = '';
    preview.setAttribute('aria-hidden', 'true');
    preview.style.objectFit = style.objectFit;
    preview.style.objectPosition = style.objectPosition;
    preview.addEventListener('load', () => {
      state.preview = preview;
      media.append(preview);
    }, { once: true, signal });
    preview.src = url;
  };

  #close = () => {
    const state = this.#active;
    if (!state) return;

    this.#active = null;
    state.controller.abort();
    state.preview?.remove();
    state.media.removeAttribute('data-lv-detail-zoom');
    state.media.style.removeProperty('--lv-zoom-origin');
    state.button.setAttribute('aria-pressed', 'false');
    this.removeAttribute('data-active');
  };
}

if (!customElements.get('lv-inline-zoom')) {
  customElements.define('lv-inline-zoom', InlineZoom);
}
