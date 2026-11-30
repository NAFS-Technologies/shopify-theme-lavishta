/** Progressively enhance the server-rendered, real-vendor brand directory. */
export function normaliseBrand(value) {
  return String(value).normalize('NFD').replace(/[\u0300-\u036f]/g, '').trim().toLocaleLowerCase();
}

export function brandMatches(name, query = '', letter = 'all') {
  const value = normaliseBrand(name);
  const first = value.charAt(0).toUpperCase();
  const matchesLetter = letter === 'all' || (letter === '#' ? !/^[A-Z]$/.test(first) : first === letter);
  return matchesLetter && value.includes(normaliseBrand(query));
}

if (typeof window !== 'undefined' && !customElements.get('lv-brand-directory')) {
  class BrandDirectory extends HTMLElement {
    connectedCallback() {
      this.abort?.abort();
      this.abort = new AbortController();
      const options = { signal: this.abort.signal };
      this.items = [...this.querySelectorAll('[data-lv-brand-name]')];
      this.input = this.querySelector('[data-lv-brand-search]');
      this.letters = [...this.querySelectorAll('[data-lv-brand-letter]')];
      this.count = this.querySelector('[data-lv-brand-count]');
      this.empty = this.querySelector('[data-lv-brand-empty]');
      this.reset = this.querySelector('[data-lv-brand-reset]');
      this.activeLetter = 'all';
      this.input?.addEventListener('input', () => this.filter(), options);
      this.letters.forEach((button) => {
        const letter = button.dataset.lvBrandLetter;
        button.disabled = letter !== 'all' && !this.items.some((item) => brandMatches(item.dataset.lvBrandName, '', letter));
        button.addEventListener('click', () => {
          this.activeLetter = letter;
          this.filter();
        }, options);
      });
      this.reset?.addEventListener('click', () => {
        this.activeLetter = 'all';
        if (this.input) this.input.value = '';
        this.filter();
        this.input?.focus();
      }, options);
      const controls = this.querySelector('[data-lv-brand-controls]');
      if (controls) controls.hidden = false;
      this.filter();
    }

    disconnectedCallback() {
      this.abort?.abort();
    }

    filter() {
      const query = this.input?.value || '';
      let visible = 0;
      for (const item of this.items) {
        const matches = brandMatches(item.dataset.lvBrandName, query, this.activeLetter);
        item.hidden = !matches;
        if (matches) visible += 1;
      }
      for (const button of this.letters) button.setAttribute('aria-pressed', String(button.dataset.lvBrandLetter === this.activeLetter));
      if (this.count) this.count.textContent = (visible === 1 ? (this.dataset.countSingular || '__COUNT__ brand') : (this.dataset.countPlural || '__COUNT__ brands')).replace('__COUNT__', String(visible));
      if (this.empty) this.empty.hidden = visible > 0;
      if (this.reset) this.reset.hidden = !query && this.activeLetter === 'all';
    }
  }
  customElements.define('lv-brand-directory', BrandDirectory);
}
