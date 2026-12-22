/** Progressively enhance the server-rendered, real-vendor brand directory. */
export function normaliseBrand(value) {
  return String(value).normalize('NFD').replace(/[\u0300-\u036f]/g, '').trim().toLocaleLowerCase();
}

function initial(value) {
  const first = value.charAt(0).toUpperCase();
  return /^[A-Z]$/.test(first) ? first : '#';
}

function brandSearchKey(value) {
  return value.replace(/[\p{P}\p{S}\s]+/gu, '');
}

export function brandMatches(name, query = '', letter = 'all') {
  const value = normaliseBrand(name);
  return (letter === 'all' || initial(value) === letter) &&
    brandSearchKey(value).includes(brandSearchKey(normaliseBrand(query)));
}

if (typeof window !== 'undefined' && !customElements.get('lv-brand-directory')) {
  class BrandDirectory extends HTMLElement {
    connectedCallback() {
      this.abort?.abort();
      this.abort = new AbortController();
      const options = { signal: this.abort.signal };
      this.items = Array.from(this.querySelectorAll('[data-lv-brand-name]'), node => {
        const name = normaliseBrand(node.dataset.lvBrandName);
        return { node, searchKey: brandSearchKey(name), letter: initial(name) };
      });
      const availableLetters = new Set(this.items.map(item => item.letter));
      const section = this.closest('.lv-page-brand-directory') || this;
      const searchControls = section.querySelector('[data-lv-brand-search-controls]');
      this.input = searchControls?.querySelector('[data-lv-brand-search]') || this.querySelector('[data-lv-brand-search]');
      this.featured = section.querySelector('[data-lv-brand-featured]');
      this.letters = [...this.querySelectorAll('[data-lv-brand-letter]')];
      this.count = section.querySelector('[data-lv-brand-count]');
      this.empty = this.querySelector('[data-lv-brand-empty]');
      this.reset = this.querySelector('[data-lv-brand-reset]');
      this.activeLetter = 'all';
      this.input?.addEventListener('input', () => {
        this.activeLetter = 'all';
        this.filter();
      }, options);
      this.letters.forEach((button) => {
        const letter = button.dataset.lvBrandLetter;
        button.disabled = letter !== 'all' && !availableLetters.has(letter);
        button.addEventListener('click', () => {
          this.activeLetter = letter;
          this.filter();
          if (this.querySelector('.lv-brand-list')?.getBoundingClientRect().top > window.innerHeight - 180) {
            this.scrollIntoView({ block: 'start' });
          }
        }, options);
      });
      const clear = () => {
        this.activeLetter = 'all';
        if (this.input) this.input.value = '';
        this.filter();
        this.input?.focus();
      };
      this.reset?.addEventListener('click', clear, options);
      searchControls?.querySelector('[data-lv-brand-clear]')?.addEventListener('click', clear, options);
      this.filter();
      searchControls?.removeAttribute('inert');
      this.querySelector('[data-lv-brand-controls]')?.removeAttribute('inert');
    }

    disconnectedCallback() {
      this.abort?.abort();
    }

    filter() {
      const query = brandSearchKey(normaliseBrand(this.input?.value || ''));
      this.toggleAttribute('data-searching', Boolean(query));
      let visible = 0;
      for (const { node, searchKey, letter } of this.items) {
        const matches = (this.activeLetter === 'all' || this.activeLetter === letter) && searchKey.includes(query);
        if (node.hidden === matches) node.hidden = !matches;
        if (matches) visible += 1;
      }
      for (const button of this.letters) button.setAttribute('aria-pressed', String(button.dataset.lvBrandLetter === this.activeLetter));
      const message = (visible === 1 ? (this.dataset.countSingular || '__COUNT__ brand') : (this.dataset.countPlural || '__COUNT__ brands')).replace('__COUNT__', String(visible));
      if (this.count && this.count.textContent !== message) this.count.textContent = message;
      if (this.empty) this.empty.hidden = visible > 0;
      if (this.reset) this.reset.hidden = !query && this.activeLetter === 'all';
      if (this.featured) this.featured.hidden = Boolean(query);
    }
  }
  customElements.define('lv-brand-directory', BrandDirectory);
}
