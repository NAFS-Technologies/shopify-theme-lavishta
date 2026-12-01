class LavishtaPdpPairings extends HTMLElement {
  #request;
  #loaded = false;
  #content;
  #gallerySlot;
  #desktop;

  connectedCallback() {
    this.#content ??= this.querySelector('.lv-pdp-pairings');
    if (!this.#content || !this.dataset.url) return;
    // Keep the theme editor's block target around the visible content.
    if (!window.Shopify?.designMode) {
      this.#gallerySlot = this.closest('.lv-page-pdp-grid')?.querySelector('[data-lv-pdp-gallery-pairings]');
      if (this.#gallerySlot) {
        this.#desktop = matchMedia('(min-width: 750px)');
        this.#desktop.addEventListener('change', this.#placeContent);
        if (this.#loaded) this.#placeContent();
      }
    }
    if (!this.#loaded) this.#load();
  }

  disconnectedCallback() {
    this.#request?.abort();
    this.#desktop?.removeEventListener('change', this.#placeContent);
    if (this.#gallerySlot && this.#content?.parentElement === this.#gallerySlot) {
      this.append(this.#content);
    }
    this.#gallerySlot = undefined;
    this.#desktop = undefined;
  }

  #placeContent = () => {
    const parent = this.#desktop?.matches ? this.#gallerySlot : this;
    if (!parent || this.#content.hidden || this.#content.parentElement === parent) return;
    const activeElement = document.activeElement;
    const restoreFocus = this.#content.contains(activeElement);
    parent.append(this.#content);
    if (restoreFocus) activeElement.focus({ preventScroll: true });
  };

  async #load() {
    this.#request?.abort();
    const request = new AbortController();
    this.#request = request;

    try {
      const response = await fetch(this.dataset.url, { signal: request.signal, priority: 'low' });
      if (!response.ok) return;
      const html = new DOMParser().parseFromString(await response.text(), 'text/html');
      if (request.signal.aborted || !this.isConnected) return;

      this.#loaded = true;
      const list = html.querySelector('[data-lv-pairings-list]');
      if (!list?.children.length) return;

      list.querySelectorAll('form[id]').forEach((form) => {
        form.setAttribute('id', this.id + '-' + form.getAttribute('id'));
      });
      this.#content.querySelector('[data-lv-pairings-editor-note]')?.remove();
      this.#content.append(list);
      this.#content.hidden = false;
      this.#placeContent();
    } catch {
      // Recommendations are optional and must never delay or block a purchase.
    } finally {
      if (this.#request === request) this.#request = undefined;
    }
  }
}

if (!customElements.get('lv-pdp-pairings')) customElements.define('lv-pdp-pairings', LavishtaPdpPairings);
