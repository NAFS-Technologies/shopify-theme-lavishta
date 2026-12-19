import { facetMatches } from './lavishta-experience-model.js';

class FacetSearch extends HTMLElement {
  connectedCallback() {
    this.controller?.abort();
    this.controller = new AbortController();
    this.panel = this.closest('facet-inputs-component');
    this.input = this.querySelector('input');
    this.status = this.querySelector('[data-lv-facet-count]');
    if (!this.panel || !this.input) return;
    const { signal } = this.controller;
    this.hidden = false;
    this.input.addEventListener('input', event => { event.stopPropagation(); this.update(); }, { signal });
    this.input.addEventListener('change', event => event.stopPropagation(), { signal });
    this.input.addEventListener('keydown', event => {
      if (event.key === 'Enter') { event.preventDefault(); event.stopPropagation(); }
    }, { signal });
    this.observer = new MutationObserver(records => {
      if (records.some(record => record.target !== this.status && !this.status?.contains(record.target))) this.update();
    });
    this.observer.observe(this.panel, { childList: true, subtree: true });
    this.update();
  }
  disconnectedCallback() {
    this.controller?.abort();
    this.observer?.disconnect();
    this.panel?.classList.remove('lv-facet-searching');
    this.panel?.querySelectorAll('[data-lv-facet-match]').forEach(item => delete item.dataset.lvFacetMatch);
  }
  update() {
    const query = this.input.value.trim();
    const rows = [...this.panel.querySelectorAll('[data-lv-facet-label]')];
    this.panel.classList.toggle('lv-facet-searching', Boolean(query));
    let count = 0;
    for (const row of rows) {
      const match = facetMatches(row.dataset.lvFacetLabel, query);
      if (query) row.dataset.lvFacetMatch = String(match);
      else delete row.dataset.lvFacetMatch;
      if (match) count++;
    }
    if (this.status) {
      const message = query ? (this.dataset.countPattern || '__COUNT__ options').replace('__COUNT__', String(count)) : '';
      if (this.status.textContent !== message) this.status.textContent = message;
    }
  }
}

if (!customElements.get('lv-facet-search')) customElements.define('lv-facet-search', FacetSearch);
