let nextId = 0;

class MoreLess extends HTMLElement {
  #observer;
  #text;
  #viewport;
  #button;
  #fullText;
  #preview;
  #width;

  connectedCallback() {
    this.#text = this.querySelector('.lv-more-less__text');
    this.#viewport = this.querySelector('.lv-more-less__viewport');
    this.#button = this.querySelector('button');
    if (!this.#text || !this.#viewport || !this.#button || !CSS.supports('height', '1lh')) return;

    this.#viewport.id ||= `lv-more-less-${++nextId}`;
    this.#button.setAttribute('aria-controls', this.#viewport.id);
    if (this.classList.contains('lv-pdp-pilot__summary') && !this.#preview) {
      this.#fullText = this.#text.textContent.trim();
      this.#preview = document.createTextNode(this.#fullText);
      this.#text.replaceChildren(this.#preview, this.#button);
    }
    this.#button.addEventListener('click', this.#toggle);
    this.#text.addEventListener('focusin', this.#revealFocusedLink);
    this.#observer = new ResizeObserver(() => {
      const width = this.getBoundingClientRect().width;
      if (this.#preview && width === this.#width) return;
      this.#width = width;
      this.#measure();
    });
    this.#observer.observe(this.#preview ? this : this.#text);
    document.fonts?.addEventListener('loadingdone', this.#measure);
    document.fonts?.ready.then(() => { if (this.isConnected) this.#measure(); });
    this.#measure();
  }

  disconnectedCallback() {
    this.#observer?.disconnect();
    this.#button?.removeEventListener('click', this.#toggle);
    this.#text?.removeEventListener('focusin', this.#revealFocusedLink);
    document.fonts?.removeEventListener('loadingdone', this.#measure);
  }

  #measure = () => {
    if (this.#preview) return this.#measureInline();
    const height = this.#text.getBoundingClientRect().height;
    if (!height) return;

    const style = getComputedStyle(this.#viewport);
    const lines = Number(style.getPropertyValue('--lv-more-less-lines'));
    const preview = parseFloat(style.lineHeight) * lines;
    this.style.setProperty('--lv-more-less-height', `${height}px`);
    this.toggleAttribute('data-collapsible', height > preview + 1);
    this.#button.hidden = !this.hasAttribute('data-collapsible');
  };

  #measureInline() {
    this.#preview.data = this.#fullText;
    const position = this.#button.style.position;
    this.#button.style.position = 'absolute';
    const height = this.#text.getBoundingClientRect().height;
    this.#button.style.position = position;
    if (!height) return;
    const limit = parseFloat(getComputedStyle(this.#text).lineHeight) * 2;
    const collapsible = height > limit + 1;
    this.toggleAttribute('data-collapsible', collapsible);
    this.#button.hidden = !collapsible;
    if (!collapsible) return;
    this.#preview.data += ' ';
    if (this.hasAttribute('data-expanded')) return;

    const words = this.#fullText.split(/\s+/);
    let low = 0;
    let high = words.length;
    while (low < high) {
      const middle = Math.ceil((low + high) / 2);
      this.#preview.data = words.slice(0, middle).join(' ') + '… ';
      if (this.#text.getBoundingClientRect().height <= limit + 1) low = middle;
      else high = middle - 1;
    }
    this.#preview.data = words.slice(0, low).join(' ') + '… ';
  }

  #setExpanded(expanded) {
    this.toggleAttribute('data-expanded', expanded);
    this.#button.setAttribute('aria-expanded', String(expanded));
    if (this.#preview) this.#measureInline();
  }

  #toggle = () => this.#setExpanded(!this.hasAttribute('data-expanded'));

  #revealFocusedLink = ({ target }) => {
    if (target === this.#button) return;
    if (!this.hasAttribute('data-collapsible') || this.hasAttribute('data-expanded')) return;
    const preview = this.#viewport.getBoundingClientRect();
    if (target.getBoundingClientRect().bottom > preview.top + preview.height * 0.6) {
      this.#setExpanded(true);
    }
  };
}

customElements.define('lv-more-less', MoreLess);
