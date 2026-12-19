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
  #collapsedText;
  #widthProbe;
  #width = 0;
  #families = '';

  connectedCallback() {
    this.#text = this.querySelector('.lv-more-less__text');
    this.#viewport = this.querySelector('.lv-more-less__viewport');
    this.#button = this.querySelector('button');
    if (!this.#text || !this.#viewport || !this.#button || !CSS.supports('height', '1lh')) return;

    this.#viewport.id ||= `lv-more-less-${++nextId}`;
    this.#button.setAttribute('aria-controls', this.#viewport.id);
    if (this.classList.contains('lv-pdp-pilot__summary') && !this.#preview) {
      this.setAttribute('data-lv-measuring', '');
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
    // The preview changes the text height during fitting. Observe only the
    // available width so this write cannot resize its own observation target.
    if (!this.#widthProbe) {
      this.#widthProbe = document.createElement('div');
      this.#widthProbe.setAttribute('aria-hidden', 'true');
      this.#widthProbe.style.blockSize = '0';
      this.#viewport.append(this.#widthProbe);
    }
    this.#observer = new ResizeObserver(([entry]) => {
      const { width } = entry.contentRect;
      if (width === this.#width) return;
      this.#width = width;
      if (width) this.#measureInline();
    });
    this.#observer.observe(this.#widthProbe);
    document.fonts?.addEventListener('loadingdone', this.#refreshInline);
  }

  disconnectedCallback() {
    this.#observer?.disconnect();
    if (this.#text && !this.#preview) MoreLess.#descriptions?.unobserve(this.#text);
    this.#button?.removeEventListener('click', this.#toggle);
    this.#text?.removeEventListener('focusin', this.#revealFocusedLink);
    document.fonts?.removeEventListener('loadingdone', this.#refreshInline);
    this.#width = 0;
  }

  #refreshInline = ({ fontfaces }) => {
    if (!this.#width) return;
    if (fontfaces?.length && !fontfaces.some(face => this.#families.includes(face.family.toLowerCase().replace(/['"]/g, '')))) return;
    this.#measureInline();
  };

  #measureInline() {
    const style = getComputedStyle(this.#text);
    const limit = parseFloat(style.lineHeight) * 2 + 1;
    this.#families = (style.fontFamily + ',' + getComputedStyle(this.#button).fontFamily).toLowerCase().replace(/['"]/g, '');

    // Fit the actual translated button and text in a contained copy. Probing
    // candidate line breaks inside the visible text would reflow the page.
    const measure = document.createElement('div');
    Object.assign(measure.style, {
      position: 'absolute',
      inset: '0 auto auto 0',
      inlineSize: `${this.#width}px`,
      blockSize: '0',
      contain: 'strict',
      visibility: 'hidden',
    });
    measure.inert = true;
    measure.setAttribute('aria-hidden', 'true');
    const text = this.#text.cloneNode(false);
    const sample = document.createTextNode(this.#fullText);
    const button = this.#button.cloneNode(true);
    button.removeAttribute('aria-controls');
    button.setAttribute('aria-expanded', 'false');
    button.hidden = true;
    text.append(sample, button);
    measure.append(text);
    this.#text.append(measure);

    let collapsedText = this.#fullText;
    if (text.getBoundingClientRect().height > limit) {
      button.hidden = false;
      const words = this.#fullText.split(/\s+/);
      let low = 0;
      let high = words.length;
      while (low < high) {
        const middle = Math.ceil((low + high) / 2);
        sample.data = words.slice(0, middle).join(' ') + '… ';
        if (text.getBoundingClientRect().height <= limit) low = middle;
        else high = middle - 1;
      }
      collapsedText = words.slice(0, low).join(' ') + '… ';
    }
    measure.remove();
    this.#applyInlinePreview(collapsedText);
  }

  #applyInlinePreview(collapsedText) {
    this.#collapsedText = collapsedText;
    const collapsible = collapsedText !== this.#fullText;
    this.toggleAttribute('data-collapsible', collapsible);
    this.#button.hidden = !collapsible;
    this.#renderInline();
    this.removeAttribute('data-lv-measuring');
  }

  #renderInline() {
    let text = this.#fullText;
    if (!this.#button.hidden) {
      text = this.hasAttribute('data-expanded') ? `${text} ` : this.#collapsedText;
    }
    if (this.#preview.data !== text) this.#preview.data = text;
  }

  #setExpanded(expanded) {
    this.toggleAttribute('data-expanded', expanded);
    this.#button.setAttribute('aria-expanded', String(expanded));
    if (this.#preview) this.#renderInline();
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
