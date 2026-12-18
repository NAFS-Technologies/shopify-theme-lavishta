import { StandardEvents } from '@shopify/events';
import { createFragmentCache } from './lavishta-fragment-cache.js';

const suggestions = createFragmentCache({ ttlMs: 60_000, maxEntries: 10 });

class LavishtaSearchRefinements extends HTMLElement {
  #request;

  async connectedCallback() {
    const list = this.querySelector('ul');
    const { query, suggestionsUrl, searchUrl, searchTypes } = this.dataset;
    if (!list || !query || !suggestionsUrl || !searchUrl) {
      this.removeAttribute('data-pending');
      return;
    }

    this.#request = new AbortController();
    const { signal } = this.#request;
    document.addEventListener(StandardEvents.searchUpdate, this.#sync, { signal });
    window.addEventListener('popstate', this.#sync, { signal });

    const endpoint = new URL(suggestionsUrl, location.origin);
    endpoint.searchParams.set('q', query);
    endpoint.searchParams.set('resources[type]', 'query');
    endpoint.searchParams.set('resources[limit]', '5');

    try {
      const queries = await suggestions.read(endpoint.href, async (requestSignal) => {
        const response = await fetch(endpoint, { signal: requestSignal });
        if (!response.ok) return [];
        const data = await response.json();
        return data.resources?.results?.queries ?? [];
      }, { signal });
      if (signal.aborted || !Array.isArray(queries)) return;

      const searchPath = new URL(searchUrl, location.origin).pathname;
      const currentQuery = query.trim();
      const normalizedQuery = currentQuery.toLocaleLowerCase();
      const seen = new Set([normalizedQuery]);
      const links = [];
      for (const suggestion of queries) {
        if (typeof suggestion?.text !== 'string' || typeof suggestion.url !== 'string') continue;
        const label = suggestion.text.trim();
        const key = label.toLocaleLowerCase();
        if (!label || seen.has(key)) continue;

        const destination = new URL(suggestion.url, location.origin);
        if (destination.origin !== location.origin || destination.pathname !== searchPath || !destination.searchParams.get('q')) continue;
        if (searchTypes) destination.searchParams.set('type', searchTypes);
        destination.searchParams.set('options[prefix]', 'last');

        const link = document.createElement('a');
        link.href = destination.href;
        if (key.startsWith(normalizedQuery + ' ')) {
          link.textContent = label.slice(currentQuery.length).trimStart();
          link.setAttribute('aria-label', label);
        } else {
          link.textContent = label;
        }
        const item = document.createElement('li');
        item.append(link);
        links.push(item);
        seen.add(key);
        if (links.length === 3) break;
      }

      list.replaceChildren(...links);
      this.#sync();
    } catch {
      if (!signal.aborted) this.hidden = true;
    } finally {
      if (!signal.aborted) this.removeAttribute('data-pending');
    }
  }

  #sync = () => {
    const params = new URLSearchParams(location.search);
    const links = this.querySelectorAll('a');
    const hasFilters = [...params].some(([key, value]) => key.startsWith('filter.') && value !== '');
    this.hidden = hasFilters || links.length === 0;
    if (this.hidden) return;

    const sortBy = params.get('sort_by') || this.dataset.sortBy;
    for (const link of links) {
      const destination = new URL(link.href);
      if (sortBy) destination.searchParams.set('sort_by', sortBy);
      else destination.searchParams.delete('sort_by');
      link.href = destination.href;
    }
  };

  disconnectedCallback() {
    this.#request?.abort();
  }
}

if (!customElements.get('lv-search-refinements')) {
  customElements.define('lv-search-refinements', LavishtaSearchRefinements);
}
