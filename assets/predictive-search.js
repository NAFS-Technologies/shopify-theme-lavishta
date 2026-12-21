import { shoppingQuery, shoppingURL } from './lv-search-intent.js';
import { Component } from '@theme/component';
import { normalizeSectionId } from '@theme/section-renderer';
import { RecentlyViewed } from '@theme/recently-viewed-products';
import { DialogCloseEvent, DialogOpenEvent } from '@theme/dialog';
import { SearchUpdateEvent } from '@shopify/events';
import { createFragmentCache } from './lavishta-fragment-cache.js';

// Short-lived, document-only cache keyed by active locale and section URL.
const searchResults = createFragmentCache({ ttlMs: 15_000, maxEntries: 12 });

const SEARCH_DEBOUNCE = 150;
const UNSUPPORTED_LOCALE_STATUS = 417;
const RESULT_SELECTOR = '[ref="resultsItems[]"] a[href]:not([data-lv-quick-view])';
const RESULTS_ID = 'predictive-search-results';
const OPTIONS_ID = 'predictive-search-options';
const INLINE_SELECTOR = 'predictive-search-component[data-search-inline]';
const INLINE_MEDIA = window.matchMedia('(min-width: 992px) and (hover: hover) and (pointer: fine)');

class PredictiveSearchComponent extends Component {
  requiredRefs = ['searchInput', 'predictiveSearchResults', 'resetButton', 'searchBody', 'searchStatus', 'searchPending', 'searchError', 'searchPopup'];

  #listeners;
  #request;
  #recentRequest;
  #idleResults;
  #selectedOption;
  #inlineReturnFocus;
  #searchTimer;
  #announceTimer;
  #predictiveSearchSupported = true;

  connectedCallback() {
    super.connectedCallback();

    this.#listeners = new AbortController();
    this.#idleResults = this.#results.cloneNode(true);

    const { signal } = this.#listeners;
    this.addEventListener('scroll', this.#updateProductRail, { signal, capture: true, passive: true });

    if (this.#inline) {
      this.#connectInline(signal);
    } else {
      this.#connectModal(signal);
    }

    this.refs.searchInput.addEventListener('compositionend', (event) => this.search(event), { signal });
    this.refs.searchInput.addEventListener('blur', () => this.#selectOption(null), { signal });
  }

  get #inline() {
    return this.hasAttribute('data-search-inline');
  }

  get #idSuffix() {
    return this.#inline ? '-inline' : '';
  }

  #connectModal(signal) {
    const dialog = this.closest('dialog-component');
    if (!dialog) return;

    dialog.addEventListener(DialogOpenEvent.eventName, () => {
      this.#hydrateIdleProducts();
      this.refs.searchInput.focus({ preventScroll: true });
      this.#alignWithHeader();
      this.#loadRecentlyViewed();
    }, { signal });
    dialog.addEventListener(DialogCloseEvent.eventName, () => {
      this.#recentRequest?.abort();
      this.#recentRequest = undefined;
      this.#restoreIdle();
    }, { signal });

    // Safari does not focus a button on pointer activation. Give the dialog an opener to restore.
    document.addEventListener('click', (event) => {
      if (this.closest('dialog')?.open || !(event.target instanceof Element)) return;
      event.target.closest('[aria-controls="search-modal-dialog"], [data-lv-search]')?.focus({ preventScroll: true });
    }, { signal, capture: true });

    window.addEventListener('resize', this.#alignWithHeader, { signal, passive: true });
  }

  #connectInline(signal) {
    const { searchInput } = this.refs;
    searchInput.addEventListener('focus', () => this.#openInline(), { signal });
    searchInput.addEventListener('click', () => this.#openInline(), { signal });
    this.addEventListener('focusout', (event) => {
      if (event.relatedTarget && !this.contains(event.relatedTarget)) this.closeInline();
    }, { signal });
    this.addEventListener('keydown', (event) => {
      if (event.key !== 'Escape' || event.isComposing || this.refs.searchPopup.hidden) return;
      event.preventDefault();
      this.dismissInline();
    }, { signal });
    document.addEventListener('pointerdown', (event) => {
      if (!this.contains(event.target)) this.closeInline();
    }, { signal, capture: true });
    INLINE_MEDIA.addEventListener('change', ({ matches }) => {
      if (!matches) this.closeInline();
    }, { signal });

    // The GET input can be used before the predictive component is upgraded.
    if (document.activeElement === searchInput && this.#openInline() && searchInput.value.trim()) {
      this.search();
    }
  }

  focusSearch({ returnFocus } = {}) {
    this.#inlineReturnFocus = returnFocus;
    this.refs.searchInput.focus({ preventScroll: true });
    this.#openInline();
  }

  dismissInline() {
    const target = this.#inlineReturnFocus;
    const focusTarget = target?.getClientRects().length ? target : this.refs.searchInput;
    focusTarget.focus({ preventScroll: true });
    this.closeInline();
  }

  restoreQuickViewFocus(trigger) {
    if (this.#openInline(false)) {
      const target = this.contains(trigger) && trigger.getClientRects().length ? trigger : this.refs.searchInput;
      target.focus({ preventScroll: true });
      return true;
    }

    const openers = this.closest('header-component')?.querySelectorAll('[aria-controls="search-modal-dialog"]');
    const compactOpener = Array.from(openers ?? []).find((button) => button.getClientRects().length);
    compactOpener?.focus({ preventScroll: true });
    return Boolean(compactOpener);
  }

  #openInline(resume = true) {
    if (!INLINE_MEDIA.matches || !this.getClientRects().length) return false;
    if (!this.refs.searchPopup.hidden) return true;

    this.closest('header-component')?.querySelectorAll('.lv-nav-disclosure[open]').forEach((menu) => { menu.open = false; });
    this.#hydrateIdleProducts();
    this.refs.searchPopup.hidden = false;
    this.refs.searchPopup.inert = false;
    this.setAttribute('data-search-open', '');
    this.#updateCombobox();

    if (resume) {
      if (this.dataset.searchState === 'pending') this.search();
      this.#loadRecentlyViewed();
    }
    return true;
  }

  closeInline() {
    this.#inlineReturnFocus = undefined;
    if (this.refs.searchPopup.hidden) return;
    this.refs.searchPopup.hidden = true;
    this.refs.searchPopup.inert = true;
    this.removeAttribute('data-search-open');
    this.#cancelSearch();
    this.#recentRequest?.abort();
    this.#recentRequest = undefined;
    this.#selectOption(null);
    this.#updateCombobox();
  }

  disconnectedCallback() {
    this.#listeners?.abort();
    this.#recentRequest?.abort();
    this.#cancelSearch();
    super.disconnectedCallback();
  }

  #alignWithHeader = () => {
    const panel = this.closest('dialog');
    if (!panel?.open) return;
    const header = document.querySelector('#header-component');
    if (header && INLINE_MEDIA.matches) {
      const headerBounds = header.getBoundingClientRect();
      const headerBottom = headerBounds.top < 0 ? headerBounds.height : headerBounds.bottom;
      panel.style.setProperty('--lv-search-header-bottom', headerBottom + 'px');
      const trigger = [...header.querySelectorAll('[aria-controls="search-modal-dialog"]')]
        .map((node) => node.getBoundingClientRect())
        .find((bounds) => bounds.width >= 100 && bounds.top >= 0);

      if (trigger) {
        panel.style.setProperty('--lv-search-field-left', trigger.left + 'px');
        panel.style.setProperty('--lv-search-field-top', (trigger.top + (trigger.height - 44) / 2) + 'px');
        panel.style.setProperty('--lv-search-field-width', trigger.width + 'px');
      } else {
        panel.style.removeProperty('--lv-search-field-left');
        panel.style.removeProperty('--lv-search-field-top');
        panel.style.removeProperty('--lv-search-field-width');
      }
    }
  };

  moveProducts(direction, event) {
    if (event.target.getAttribute('aria-disabled') === 'true') return;

    const rail = event.target.closest('.predictive-search-results__products')?.querySelector('.predictive-search-results__wrapper-products');
    const item = rail?.firstElementChild;
    if (!item) return;

    const rtl = getComputedStyle(rail).direction === 'rtl';
    const distance = item.getBoundingClientRect().width + 8;
    rail.scrollBy({
      left: direction * distance * (rtl ? -1 : 1),
      behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth',
    });
  }

  #updateProductRail = ({ target }) => {
    if (!(target instanceof HTMLElement) || !target.matches('.predictive-search-results__wrapper-products')) return;

    const group = target.closest('.predictive-search-results__products');
    const previous = group?.querySelector('[data-lv-search-prev]');
    const next = group?.querySelector('[data-lv-search-next]');
    const position = Math.abs(target.scrollLeft);

    previous?.setAttribute('aria-disabled', String(position < 2));
    next?.setAttribute('aria-disabled', String(target.scrollWidth - target.clientWidth - position < 2));
  };

  get #results() {
    return this.refs.predictiveSearchResults.querySelector('#' + RESULTS_ID + this.#idSuffix);
  }

  get #options() {
    return Array.from(this.#results.querySelectorAll(RESULT_SELECTOR + ' ,button[role="option"]'));
  }

  #cancelSearch() {
    clearTimeout(this.#searchTimer);
    clearTimeout(this.#announceTimer);
    this.#request?.abort();
    this.#request = undefined;
  }

  #setState(state, status = '') {
    const { predictiveSearchResults, searchStatus } = this.refs;
    const pending = state === 'pending';
    if (!pending || this.dataset.searchState !== 'pending') searchStatus.textContent = status;
    this.dataset.searchState = state;
    predictiveSearchResults.inert = pending;
    predictiveSearchResults.setAttribute('aria-busy', String(pending));
    this.#updateCombobox();
  }

  #updateCombobox() {
    const { searchInput, searchPopup } = this.refs;
    const expanded = this.dataset.searchState === 'results' && !searchPopup.hidden;
    searchInput.setAttribute('aria-expanded', String(expanded));
    if (expanded) searchInput.setAttribute('aria-controls', OPTIONS_ID + this.#idSuffix);
    else searchInput.removeAttribute('aria-controls');
  }

  #selectOption(option) {
    this.#selectedOption?.setAttribute('aria-selected', 'false');
    this.#selectedOption = option;

    if (option) {
      option.setAttribute('aria-selected', 'true');
      this.refs.searchInput.setAttribute('aria-activedescendant', option.id);
      option.scrollIntoView({ block: 'nearest' });
    } else {
      this.refs.searchInput.removeAttribute('aria-activedescendant');
    }
  }

  onSearchKeyDown(event) {
    if (event.target !== this.refs.searchInput || event.isComposing) return;
    if (this.#inline && this.refs.searchPopup.hidden) {
      if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return;
      if (!this.#openInline()) return;
      event.preventDefault();
    }
    if (this.dataset.searchState !== 'results') return;

    if (event.key === 'Enter' && this.#selectedOption) {
      event.preventDefault();
      this.#selectedOption.click();
      return;
    }

    if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return;

    const options = this.#options;
    if (!options.length) return;

    event.preventDefault();
    const index = options.indexOf(this.#selectedOption);
    const nextIndex = event.key === 'ArrowDown' ? index + 1 : index > 0 ? index - 1 : options.length - 1;
    this.#selectOption(options[nextIndex % options.length]);
  }

  resetSearch() {
    this.#restoreIdle();
    this.refs.searchInput.focus({ preventScroll: true });
  }

  #hydrateIdleProducts() {
    const deferred = this.#results?.querySelector('template[data-lv-search-idle-template]');
    if (!deferred) return;
    const shared = document.querySelector('template[data-lv-search-idle-products]');
    if (!shared) return;

    const products = shared.content.cloneNode(true);
    products.firstElementChild?.setAttribute('data-testid', deferred.dataset.productsTestId);
    deferred.replaceWith(products);
  }

  #restoreIdle() {
    this.#cancelSearch();
    this.#selectOption(null);
    this.refs.searchInput.value = '';
    this.refs.resetButton.hidden = true;
    this.refs.searchInput.dispatchEvent(new CustomEvent('lv:search-reset', { bubbles: true }));
    if (this.dataset.searchState !== 'idle') this.#results.replaceWith(this.#idleResults.cloneNode(true));
    if (this.#inline ? !this.refs.searchPopup.hidden : this.closest('dialog')?.open) this.#hydrateIdleProducts();
    this.refs.searchBody.scrollTop = 0;
    this.#setState('idle');
  }

  search(event) {
    if (event?.isComposing) return;
    if (this.#inline && !this.#openInline(false)) return;

    const query = this.refs.searchInput.value.trim();
    if (!query) {
      this.#restoreIdle();
      return;
    }

    this.#cancelSearch();
    this.#selectOption(null);
    this.refs.resetButton.hidden = false;
    const intent = shoppingQuery(query);
    if (intent.maximum) {
      // Predictive search cannot filter by price. Submit to the filtered catalog.
      const submit = document.createElement('button');
      submit.type = 'submit';
      submit.className = 'button';
      submit.textContent = (document.documentElement.lang === 'bn' ? 'খুঁজুন' : 'Search') + ' · ' + intent.q + ' ≤ ৳' + intent.maximum;
      const list = document.createElement('div');
      list.id = OPTIONS_ID + this.#idSuffix;
      list.setAttribute('role', 'listbox');
      list.setAttribute('aria-label', submit.textContent);
      submit.setAttribute('role', 'option');
      submit.setAttribute('aria-selected', 'false');
      submit.id = 'lv-search-budget' + this.#idSuffix;
      list.append(submit);
      this.#results.replaceChildren(list);
      this.#setState('results', submit.textContent);
      return;
    }
    if (!this.#predictiveSearchSupported) {
      this.#results.replaceChildren();
      this.#setState('unavailable', this.refs.searchError.textContent.trim());
      return;
    }

    this.#setState('pending');
    if (!this.refs.searchStatus.textContent) {
      this.#announceTimer = setTimeout(() => {
        this.refs.searchStatus.textContent = this.refs.searchPending.textContent.trim();
      }, 300);
    }
    this.#searchTimer = setTimeout(() => this.#loadResults(query), SEARCH_DEBOUNCE);
  }

  async #loadResults(query) {
    const request = new AbortController();
    this.#request = request;

    const deferred = SearchUpdateEvent.createPromise();
    // Some storefronts have no listener for this optional analytics event.
    deferred.promise.catch(() => {});
    this.dispatchEvent(new SearchUpdateEvent({ search: { query }, promise: deferred.promise }));

    try {
      const url = new URL(Theme.routes.predictive_search_url, location.origin);
      url.searchParams.set('q', shoppingQuery(query).q);
      url.searchParams.set('resources[type]', 'query,product,collection,page,article');
      url.searchParams.set('resources[limit]', '8');
      url.searchParams.set('resources[limit_scope]', 'each');
      url.searchParams.set('section_id', normalizeSectionId(this.dataset.sectionId));

      const cachedMarkup = await searchResults.read(url.href, async signal => {
        const response = await fetch(url, { signal });
        signal.throwIfAborted();
        if (!response.ok) throw Object.assign(new Error('Predictive search returned ' + response.status), { status: response.status });
        const markup = new DOMParser().parseFromString(await response.text(), 'text/html').getElementById(RESULTS_ID);
        if (!markup) throw new Error('Predictive search returned no results markup');
        return markup;
      }, { signal: request.signal });
      request.signal.throwIfAborted();
      const markup = cachedMarkup.cloneNode(true);
      if (this.refs.searchInput.value.trim() !== query) {
        deferred.reject(new DOMException('Search input changed', 'AbortError'));
        return;
      }

      this.#scopeResults(markup);
      const options = Array.from(markup.querySelectorAll(RESULT_SELECTOR));
      const productOptionIds = [];
      options.forEach((option, index) => {
        option.id = 'lv-search-option-' + index + this.#idSuffix;
        option.setAttribute('role', 'option');
        option.setAttribute('aria-selected', 'false');
        if (option.classList.contains('resource-card__link')) {
          productOptionIds.push(option.id);
          option.closest('.resource-card')?.querySelector('.resource-card__media')?.setAttribute('aria-hidden', 'true');
        } else {
          option.closest('li').setAttribute('role', 'presentation');
        }
        if (option.classList.contains('predictive-search-results__pill') && !option.hasAttribute('data-lv-brand-suggestion')) {
          const url = new URL(option.href, location.origin);
          url.searchParams.set('type', 'product');
          url.searchParams.set('options[prefix]', 'last');
          option.href = url.href;
        }
      });
      if (/[ঀ-৿]/.test(query) && shoppingQuery(query).q !== query) {
        const hint = document.createElement('p');
        hint.textContent = query + ' · ' + shoppingQuery(query).q;
        markup.prepend(hint);
      }
      // Own only the product links. Quick Shop stays in the card's regular tab order.
      markup.querySelector('[data-predictive-product-options]')?.setAttribute('aria-owns', productOptionIds.join(' '));
      this.#results.replaceWith(markup);

      this.refs.searchBody.scrollTop = 0;
      const status = markup.querySelector('[data-search-result-status]')?.textContent.trim();
      this.#setState(options.length ? 'results' : 'empty', status);
      deferred.resolve({ totalCount: options.length });
    } catch (error) {
      deferred.reject(error);
      if (request.signal.aborted) return;
      if (error.status === UNSUPPORTED_LOCALE_STATUS) this.#predictiveSearchSupported = false;

      this.#results.replaceChildren();
      this.#setState('unavailable', this.refs.searchError.textContent.trim());
    } finally {
      if (this.#request === request) {
        clearTimeout(this.#announceTimer);
        this.#request = undefined;
      }
    }
  }

  #scopeResults(markup) {
    if (!this.#inline) return;
    const idMap = new Map();
    for (const node of [markup, ...markup.querySelectorAll('[id]')]) {
      idMap.set(node.id, node.id + this.#idSuffix);
      node.id = idMap.get(node.id);
    }
    for (const node of markup.querySelectorAll('[aria-labelledby]')) {
      const ids = node.getAttribute('aria-labelledby').split(/\s+/);
      node.setAttribute('aria-labelledby', ids.map((id) => idMap.get(id) ?? id).join(' '));
    }
  }

  async #loadRecentlyViewed() {
    let products;
    try {
      products = RecentlyViewed.getProducts().slice(0, 4);
    } catch {
      return;
    }
    const recentContainer = this.refs.searchRecent ?? this.#idleResults.querySelector('.predictive-search-results__inner');
    if (!products.length || this.#recentRequest || !recentContainer || recentContainer.querySelector('.recently-viewed-wrapper')) return;

    const request = new AbortController();
    this.#recentRequest = request;

    try {
      const url = new URL(Theme.routes.search_url, location.origin);
      url.searchParams.set('q', products.map((id) => 'id:' + id).join(' OR '));
      url.searchParams.set('type', 'product');
      url.searchParams.set('section_id', normalizeSectionId(this.dataset.sectionId));
      const response = await fetch(url, { signal: request.signal });
      if (!response.ok) return;

      const document = new DOMParser().parseFromString(await response.text(), 'text/html');
      const recent = document.querySelector('.recently-viewed-wrapper');
      if (request.signal.aborted || !recent?.querySelector('a[href]')) return;

      recentContainer.append(recent);
      if (this.#inline && this.dataset.searchState === 'idle') {
        this.#results.querySelector('.predictive-search-results__inner')?.append(recent.cloneNode(true));
      }
    } catch {
      // Curated products and links remain available when history cannot load.
    } finally {
      if (this.#recentRequest === request) this.#recentRequest = undefined;
    }
  }

  clearRecentlyViewedProducts(event) {
    // Delegated clicks run before the dialog receives them. The clicked button is removed here.
    event.stopPropagation();
    RecentlyViewed.clearProducts();
    this.#idleResults.querySelector('.recently-viewed-wrapper')?.remove();
    this.refs.searchRecent?.replaceChildren();
    this.refs.searchInput.focus({ preventScroll: true });
    this.#results.querySelector('.recently-viewed-wrapper')?.remove();
  }
}

if (!customElements.get('predictive-search-component')) {
  customElements.define('predictive-search-component', PredictiveSearchComponent);

  document.addEventListener('keydown', (event) => {
    if (event.repeat || event.isComposing || !(event.metaKey || event.ctrlKey) || event.key.toLowerCase() !== 'k') return;

    const inline = document.querySelector(INLINE_SELECTOR);
    const modal = document.getElementById('search-modal');
    const activeDialog = document.activeElement?.closest('dialog[open]');
    if (INLINE_MEDIA.matches && !activeDialog && inline?.getClientRects().length) {
      event.preventDefault();
      inline.focusSearch();
    } else if (modal?.querySelector('predictive-search-component') && typeof modal.toggleDialog === 'function') {
      event.preventDefault();
      modal.toggleDialog();
    }
  });
}

document.addEventListener('submit', event => {
  const form = event.target;
  if (event.defaultPrevented || !form.matches('form.predictive-search-form, form.search-page-input__parent')) return;
  const url = new URL(form.action);
  url.search = new URLSearchParams(new FormData(form));
  const target = shoppingURL(url, url.searchParams.get('q') || '');
  if (target) {
    event.preventDefault();
    location.assign(target.href);
  }
});

if (document.body?.dataset.lvPage === 'search') {
  const url = new URL(location.href);
  const target = shoppingURL(url, url.searchParams.get('q') || '');
  if (target && target.href !== url.href) location.replace(target.href);
}
