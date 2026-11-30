import { facetMatches, buildDiscoveryURL } from './lavishta-experience-model.js';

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

class SearchShortcuts extends HTMLElement {
  connectedCallback() {
    this.controller?.abort();
    this.controller = new AbortController();
    this.input = this.closest('form')?.querySelector('input[type="search"]');
    if (!this.input) return;
    this.input.addEventListener('input', () => this.update(), { signal: this.controller.signal });
    this.closest('dialog')?.addEventListener('close', () => this.update(), { signal: this.controller.signal });
    this.observer = new MutationObserver(() => this.update());
    this.observer.observe(this.closest('form'), { childList: true, subtree: true });
    this.update();
  }
  disconnectedCallback() { this.controller?.abort(); this.observer?.disconnect(); }
  update() { this.hidden = Boolean(this.input?.value.trim()); }
}

class DiscoveryFinder extends HTMLElement {
  connectedCallback() {
    this.controller?.abort();
    this.controller = new AbortController();
    const { signal } = this.controller;
    this.form = this.querySelector('form');
    if (!this.form) return;
    this.form.addEventListener('submit', event => {
      try {
        const url = buildDiscoveryURL(this.form.action, new FormData(this.form), location.origin);
        event.preventDefault();
        location.assign(url);
      } catch { /* The native GET form is the fallback. */ }
    }, { signal });
    this.form.addEventListener('reset', () => this.querySelector('select')?.focus(), { signal });
  }
  disconnectedCallback() { this.controller?.abort(); }
}

class CampaignShortcut extends HTMLElement {
  connectedCallback() {
    this.controller?.abort();
    this.controller = new AbortController();
    const key = 'lv-shortcut:' + this.dataset.key;
    try { if (sessionStorage.getItem(key) === 'dismissed') return; } catch { /* optional storage */ }
    this.hidden = false;
    this.querySelector('button')?.addEventListener('click', () => {
      this.hidden = true;
      try { sessionStorage.setItem(key, 'dismissed'); } catch { /* optional storage */ }
    }, { signal: this.controller.signal });
  }
  disconnectedCallback() { this.controller?.abort(); }
}
for (const [name, ctor] of [['lv-facet-search',FacetSearch],['lv-search-shortcuts',SearchShortcuts],['lv-discovery-finder',DiscoveryFinder],['lv-campaign-shortcut',CampaignShortcut]]) {
  if (!customElements.get(name)) customElements.define(name, ctor);
}
