let nextId = 0;

class MoreLess extends HTMLElement {
  // Grid descriptions are hidden until the shopper chooses list view.
  // Read visible text sizes in a single batch before changing any card styles.
  static #descriptions;
  static #resizeDescriptions(entries) {
    const updates = [];
    for (const entry of entries) {
      const height = entry.borderBoxSize?.[0]?.blockSize ?? entry.contentRect.height;
      if (!height || !entry.target.isConnected) continue;
      const component = entry.target.closest('lv-more-less');
      if (!component || component.#text !== entry.target) continue;
      const style = getComputedStyle(component.#viewport);
      const limit = parseFloat(style.lineHeight) * Number(style.getPropertyValue('--lv-more-less-lines'));
      updates.push({component, height, collapsible: height > limit + 1});
    }
    for (const {component, height, collapsible} of updates) {
      component.style.setProperty('--lv-more-less-height', `${height}px`);
      component.toggleAttribute('data-collapsible', collapsible);
      component.#button.hidden = !collapsible;
    }
  }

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
    if (!this.#preview) {
      MoreLess.#descriptions ??= new ResizeObserver(MoreLess.#resizeDescriptions);
      MoreLess.#descriptions.observe(this.#text);
      return;
    }
    this.#observer = new ResizeObserver(() => {
      if (this.getBoundingClientRect().width !== this.#width) this.#measureInline();
    });
    this.#observer.observe(this);
    document.fonts?.addEventListener('loadingdone', this.#measureInline);
    this.#measureInline();
  }

  disconnectedCallback() {
    this.#observer?.disconnect();
    if (this.#text && !this.#preview) MoreLess.#descriptions?.unobserve(this.#text);
    this.#button?.removeEventListener('click', this.#toggle);
    this.#text?.removeEventListener('focusin', this.#revealFocusedLink);
    document.fonts?.removeEventListener('loadingdone', this.#measureInline);
  }

  #measureInline = () => {
    this.#preview.data = this.#fullText;
    const position = this.#button.style.position;
    this.#button.style.position = 'absolute';
    const height = this.#text.getBoundingClientRect().height;
    this.#width = this.getBoundingClientRect().width;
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
  };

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
