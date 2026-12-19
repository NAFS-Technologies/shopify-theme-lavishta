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
      this.#widthProbe.inert = true;
      Object.assign(this.#widthProbe.style, {
        blockSize: '0', contain: 'strict', overflow: 'clip', visibility: 'hidden',
      });
      const sample = this.#text.cloneNode(false);
      sample.textContent = this.#fullText;
      const suffix = document.createElement('span');
      suffix.style.whiteSpace = 'nowrap';
      suffix.style.display = 'inline-block';
      const button = this.#button.cloneNode(true);
      button.removeAttribute('aria-controls');
      button.setAttribute('aria-expanded', 'false');
      button.hidden = false;
      suffix.append('… ', button);
      this.#widthProbe.append(sample, suffix);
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
    const lineHeight = parseFloat(style.lineHeight);
    this.#families = (style.fontFamily + ',' + getComputedStyle(this.#button).fontFamily).toLowerCase().replace(/['"]/g, '');

    // ResizeObserver runs after layout. Read word positions from the same
    // laid-out text instead of changing the sample and forcing layout per word.
    const sample = this.#widthProbe.firstElementChild;
    const box = sample.getBoundingClientRect();
    if (box.height <= lineHeight * 2 + 1) {
      this.#applyInlinePreview(this.#fullText);
      return;
    }

    const suffix = this.#widthProbe.lastElementChild.getBoundingClientRect().width;
    const rtl = style.direction === 'rtl';
    const range = document.createRange();
    const node = sample.firstChild;
    const ends = Array.from(this.#fullText.matchAll(/\S+/g), word => word.index + word[0].length);
    let low = 0;
    let high = ends.length;
    while (low < high) {
      const middle = Math.ceil((low + high) / 2);
      const end = ends[middle - 1];
      range.setStart(node, end - 1);
      range.setEnd(node, end);
      const rect = range.getBoundingClientRect();
      const line = Math.floor(((rect.top + rect.bottom) / 2 - box.top) / lineHeight);
      const remaining = rtl ? rect.left - box.left : box.right - rect.right;
      if (line === 0 || (line === 1 && remaining >= suffix)) low = middle;
      else high = middle - 1;
    }
    this.#applyInlinePreview(this.#fullText.slice(0, ends[low - 1] ?? 0) + '… ');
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
