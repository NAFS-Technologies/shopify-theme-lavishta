let nextId = 0;

class MoreLess extends HTMLElement {
  #observer;
  #text;
  #viewport;
  #button;

  connectedCallback() {
    this.#text = this.querySelector('.lv-more-less__text');
    this.#viewport = this.querySelector('.lv-more-less__viewport');
    this.#button = this.querySelector('button');
    if (!this.#text || !this.#viewport || !this.#button || !CSS.supports('height', '1lh')) return;

    this.#viewport.id ||= `lv-more-less-${++nextId}`;
    this.#button.setAttribute('aria-controls', this.#viewport.id);
    this.#button.addEventListener('click', this.#toggle);
    this.#text.addEventListener('focusin', this.#revealFocusedLink);
    this.#observer = new ResizeObserver(this.#measure);
    this.#observer.observe(this.#text);
    this.#measure();
  }

  disconnectedCallback() {
    this.#observer?.disconnect();
    this.#button?.removeEventListener('click', this.#toggle);
    this.#text?.removeEventListener('focusin', this.#revealFocusedLink);
  }

  #measure = () => {
    const height = this.#text.getBoundingClientRect().height;
    if (!height) return;

    const style = getComputedStyle(this.#viewport);
    const lines = Number(style.getPropertyValue('--lv-more-less-lines'));
    const preview = parseFloat(style.lineHeight) * lines;
    this.style.setProperty('--lv-more-less-height', `${height}px`);
    this.toggleAttribute('data-collapsible', height > preview + 1);
    this.#button.hidden = !this.hasAttribute('data-collapsible');
  };

  #setExpanded(expanded) {
    this.toggleAttribute('data-expanded', expanded);
    this.#button.setAttribute('aria-expanded', String(expanded));
  }

  #toggle = () => this.#setExpanded(!this.hasAttribute('data-expanded'));

  #revealFocusedLink = ({ target }) => {
    if (!this.hasAttribute('data-collapsible') || this.hasAttribute('data-expanded')) return;
    const preview = this.#viewport.getBoundingClientRect();
    if (target.getBoundingClientRect().bottom > preview.top + preview.height * 0.6) {
      this.#setExpanded(true);
    }
  };
}

customElements.define('lv-more-less', MoreLess);
