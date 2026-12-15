import { LIST_LIMITS } from './lavishta-commerce-model.js';

export function registerComparePreview({
  compareCache, compareNumber, copy, element, enabled, fetchProduct,
  mapLimited, refreshLists, rememberRemovalFocus, root, saved,
}) {
  class ComparePreview extends HTMLElement {
    controller;

    constructor() {
      super();
      this.addEventListener('click', (event) => {
        const toggle = event.target.closest?.('[data-lv-compare-preview-toggle]');
        if (toggle) {
          toggle.setAttribute('aria-expanded', String(!this.toggleAttribute('data-collapsed')));
          return;
        }
        const clear = event.target.closest?.('[data-lv-compare-preview-clear]');
        if (clear && !clear.disabled) {
          saved.write('compare', []);
          refreshLists('compare');
          this.headerControl()?.focus({ preventScroll: true });
        }
      });
    }

    connectedCallback() { this.render(); }
    disconnectedCallback() { this.controller?.abort(); }

    headerControl() {
      const compact = window.matchMedia?.('(max-width: 749px)').matches;
      if (compact && !this.hasAttribute('data-has-selection')) {
        return this.closest('results-list')?.querySelector('[data-lv-compare-mode]');
      }
      const selector = compact ? '[data-lv-compare-preview-toggle]' : '[data-lv-compare-preview-close]';
      return this.querySelector(selector);
    }

    async render() {
      this.controller?.abort();
      const open = enabled('compare') && document.body.hasAttribute('data-lv-comparing');
      const wasHidden = this.hidden;
      this.hidden = !open;
      if (!open) return;

      const toggle = this.querySelector('[data-lv-compare-preview-toggle]');
      if (wasHidden) {
        const compact = window.matchMedia?.('(max-width: 749px)').matches === true;
        this.toggleAttribute('data-collapsed', compact);
        toggle?.setAttribute('aria-expanded', String(!compact));
      }
      const list = this.querySelector('[data-lv-compare-preview-products]');
      const action = this.querySelector('.lv-compare-preview__open');
      const clear = this.querySelector('[data-lv-compare-preview-clear]');
      const status = this.querySelector('[data-lv-compare-preview-status]');
      if (!list || !action || !clear || !status) return;

      const handles = saved.read('compare');
      const minimum = 2;
      this.toggleAttribute('data-has-selection', handles.length > 0);
      action.disabled = handles.length === 0;
      clear.disabled = handles.length === 0;
      const count = compareNumber.format(handles.length);
      const maximum = compareNumber.format(LIST_LIMITS.compare);
      const minimumCount = compareNumber.format(minimum);
      const countStatus = copy(
        `${count} of ${maximum} selected.`,
        `${maximum}টির মধ্যে ${count}টি নির্বাচিত।`,
      );
      status.textContent = countStatus + (handles.length < minimum ? copy(
        ` Select at least ${minimumCount} items to compare.`,
        ` তুলনা করতে অন্তত ${minimumCount}টি পণ্য বেছে নিন।`,
      ) : ''
      );
      const restoreFocus = rememberRemovalFocus(list, 'data-lv-compare');
      const tiles = Array.from({ length: LIST_LIMITS.compare }, (_, index) => this.tile(handles[index]));
      list.replaceChildren(...tiles);
      restoreFocus?.(this.headerControl());

      if (!handles.length) {
        list.removeAttribute('aria-busy');
        return;
      }
      const controller = new AbortController();
      this.controller = controller;
      list.setAttribute('aria-busy', 'true');
      const products = await mapLimited(handles, (handle) => fetchProduct(handle, controller.signal, 'compare'), 4, controller.signal);
      if (controller.signal.aborted || !this.isConnected) return;
      const current = saved.read('compare');
      if (current.length !== handles.length || current.some((handle, index) => handle !== handles[index])) {
        refreshLists('compare');
        return;
      }
      products.forEach((result, index) => this.paintTile(tiles[index], result.value));
      list.removeAttribute('aria-busy');
    }

    tile(handle) {
      const tile = element('li', 'lv-compare-preview__item');
      if (!handle) {
        tile.setAttribute('aria-hidden', 'true');
        return tile;
      }
      const name = handle.replace(/[-_]/g, ' ');
      const link = element('a', 'lv-compare-preview__product');
      link.href = `${root}products/${encodeURIComponent(handle)}`;
      link.setAttribute('aria-label', name);
      link.append(element('span', 'lv-compare-preview__fallback', name));
      const remove = element('button', 'lv-compare-preview__remove', '×');
      remove.type = 'button';
      remove.setAttribute('data-lv-compare', handle);
      remove.setAttribute('aria-pressed', 'true');
      tile.append(link, remove);
      this.paintTile(tile, compareCache.peek(handle));
      return tile;
    }

    paintTile(tile, product) {
      const template = product?.querySelector('template[data-lv-comparison]');
      const source = template?.content.querySelector('.lv-comparison-product');
      const link = tile.querySelector('a');
      const remove = tile.querySelector('button');
      const name = source?.querySelector('span')?.textContent?.trim() || link.getAttribute('aria-label');
      const href = source?.getAttribute('href');
      const photo = source?.querySelector('img');
      link.setAttribute('aria-label', name);
      remove.setAttribute('aria-label', copy(`Remove ${name} from comparison`, `তুলনা থেকে ${name} সরান`));
      if (href) link.setAttribute('href', href);
      if (photo) {
        if (link.querySelector('img')) return;
        const image = photo.cloneNode(false);
        image.alt = '';
        image.className = 'lv-compare-preview__image';
        image.sizes = '(min-width: 750px) 132px, 80px';
        link.replaceChildren(image);
      } else {
        const fallback = link.querySelector('span');
        if (fallback) fallback.textContent = name;
      }
    }
  }

  if (!customElements.get('lv-compare-preview')) customElements.define('lv-compare-preview', ComparePreview);
}
