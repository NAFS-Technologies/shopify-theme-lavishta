import { sectionRenderer } from '@theme/section-renderer';
import { Component } from '@theme/component';
import { debounce, mediaQueryLarge } from '@theme/utilities';
import { convertMoneyToMinorUnits, formatMoney } from '@theme/money-formatting';
import { CollectionUpdateEvent, SearchUpdateEvent, StandardEvents } from '@shopify/events';

/**
 * Search query parameter.
 * @type {string}
 */
const SEARCH_QUERY = 'q';
const lvPendingFilterUpdates = new Map();
const resultCardSelector = '.product-grid:not([product-grid-view="zoom-out"]) > [data-product-id]';

function captureFacetFocus(results, linkUpdate) {
  const control = document.activeElement;
  if (!(control instanceof HTMLElement) || !document.hasFocus() || !results?.contains(control)) return;

  const drawer = control.closest('#filters-drawer');
  let scopeSelector;
  if (drawer) {
    if (!drawer.matches('[open]') || !control.closest('dialog[open]')) return;
    scopeSelector = '#filters-drawer[open] dialog[open]';
  } else if (control.closest('.lv-facet-sidebar')) {
    scopeSelector = '.lv-facet-sidebar';
  } else if (control.closest('.lv-facet-toolbar') || (linkUpdate && control.closest('.lv-page-catalog-shortcuts'))) {
    scopeSelector = '.lv-facet-toolbar';
  } else {
    return;
  }

  const input = control instanceof HTMLInputElement
    ? { type: control.type, name: control.name, value: control.value }
    : undefined;
  return { scopeSelector, id: control.id, groupId: control.closest('details')?.id, input };
}

function restoreFacetFocus(results, previous) {
  if (!previous || !document.hasFocus() || document.activeElement !== document.body) return;
  const scope = results?.querySelector(previous.scopeSelector);
  if (!scope) return;

  const { input } = previous;
  const matchesControl = (candidate) => !input || (
    candidate instanceof HTMLInputElement &&
    candidate.type === input.type &&
    candidate.name === input.name &&
    (!['checkbox', 'radio'].includes(input.type) || candidate.value === input.value)
  );
  const restore = (candidate) => {
    if (
      !(candidate instanceof HTMLElement) || !scope.contains(candidate) ||
      candidate.matches(':disabled') || candidate.closest('[inert], [hidden], dialog:not([open])') ||
      candidate.getClientRects().length === 0 || getComputedStyle(candidate).visibility === 'hidden'
    ) return false;
    candidate.focus({ preventScroll: true });
    return document.activeElement === candidate;
  };

  const sameId = previous.id ? document.getElementById(previous.id) : null;
  if (matchesControl(sameId) && restore(sameId)) return;
  if (input?.name) {
    for (const replacement of scope.querySelectorAll('input')) {
      if (matchesControl(replacement) && restore(replacement)) return;
    }
  }

  const group = previous.groupId ? document.getElementById(previous.groupId) : null;
  if (restore(group?.querySelector(':scope > summary'))) return;
  for (const fallback of scope.querySelectorAll('.lv-facet-trigger, .lv-filter-drawer__apply, .lv-facet-sort__trigger, .facets__summary')) {
    if (restore(fallback)) return;
  }
}

/**
 * Handles the main facets form functionality
 *
 * @typedef {Object} FacetsFormRefs
 * @property {HTMLFormElement} facetsForm - The main facets form element
 * @property {HTMLElement | undefined} facetStatus - The facet status element
 *
 * @extends {Component<FacetsFormRefs>}
 */
class FacetsFormComponent extends Component {
  requiredRefs = ['facetsForm'];

  connectedCallback() {
    super.connectedCallback();
    // In vertical filter mode the in-page filters take over at ≥750px, so a
    // drawer left open across a mobile→desktop resize would render duplicate
    // filter UI. `data-filter-style` is only set on the drawer variant (see
    // blocks/filters.liquid), so matching "vertical" here uniquely targets it.
    if (this.dataset.filterStyle === 'vertical') {
      mediaQueryLarge.addEventListener('change', this.#onBreakpointChange);
    }
  }

  disconnectedCallback() {
    super.disconnectedCallback();
    mediaQueryLarge.removeEventListener('change', this.#onBreakpointChange);
  }

  #onBreakpointChange = (/** @type {MediaQueryListEvent} */ event) => {
    if (!event.matches) return;
    const drawer = document.getElementById('filters-drawer');
    if (drawer && 'close' in drawer && typeof drawer.close === 'function') {
      drawer.close();
    }
  };

  /**
   * Creates URL parameters from form data
   * @param {FormData} [formData] - Optional form data to use instead of the main form
   * @returns {URLSearchParams} The processed URL parameters
   */
  createURLParameters(formData = new FormData(this.refs.facetsForm)) {
    let newParameters = new URLSearchParams(/** @type any */ (formData));

    const currency = this.dataset.currency || 'USD';
    const majorUnit = convertMoneyToMinorUnits('1', currency);
    for (const name of ['filter.v.price.gte', 'filter.v.price.lte']) {
      const value = newParameters.get(name);
      if (value === null) continue;
      const amount = convertMoneyToMinorUnits(value, currency);
      if (amount === null || !majorUnit) newParameters.delete(name);
      else newParameters.set(name, String(amount / majorUnit));
    }
    const sorts = newParameters.getAll('sort_by');
    if (sorts.length > 1) newParameters.set('sort_by', sorts[0]);

    newParameters.delete('page');
    newParameters.delete('grid');
    newParameters.delete('grid-mobile');

    const currentParameters = new URL(window.location.href).searchParams;
    const templateView = currentParameters.get('view');
    if (templateView) newParameters.set('view', templateView);

    const searchQuery = currentParameters.get(SEARCH_QUERY);
    if (searchQuery) newParameters.set(SEARCH_QUERY, searchQuery);
    if (this.dataset.pageType === 'search' && !newParameters.has('type')) {
      const searchTypes = currentParameters.get('type');
      if (searchTypes) newParameters.set('type', searchTypes);
    }

    return newParameters;
  }

  /**
   * Gets the search query parameter from the current URL
   * @returns {string} The search query
   */
  #getSearchQuery() {
    const url = new URL(window.location.href);
    return url.searchParams.get(SEARCH_QUERY) ?? '';
  }

  get sectionId() {
    const id = this.getAttribute('section-id');
    if (!id) throw new Error('Section ID is required');
    return id;
  }

  /**
   * Updates filters and renders the section
   */
  updateFilters = () => {
    const url = new URL(window.location.href);
    url.search = this.createURLParameters().toString();
    this.#updateSection(url);
  };

  /** @param {SubmitEvent} event */
  submitFilters(event) {
    event.preventDefault();
    this.updateFilters();
  }

  /**
   * Keeps the current results in place until the section response is ready.
   * @param {URL} url
   * @param {{ restoreHistory?: boolean, linkUpdate?: boolean }} [options]
   */
  async #updateSection(url, { restoreHistory = false, linkUpdate = false } = {}) {
    const id = this.sectionId;
    const token = {};
    lvPendingFilterUpdates.set(id, token);
    const isLatest = () => lvPendingFilterUpdates.get(id) === token;
    const results = () => document.querySelector(`results-list[section-id="${CSS.escape(id)}"]`);
    const currentResults = results();
    currentResults?.setAttribute('aria-busy', 'true');
    currentResults?.removeAttribute('data-lv-filter-error');
    const progress = window.setTimeout(() => {
      if (isLatest()) results()?.setAttribute('data-lv-filter-waiting', '');
    }, 160);

    try {
      let focusBeforeMorph;
      let previousCardIds;
      await sectionRenderer.renderSection(id, {
        url: new URL(url),
        shouldRender: () => {
          if (!isLatest()) return false;
          // Sample at morph time so focus reflects any interaction during the request.
          const current = results();
          if (!restoreHistory) focusBeforeMorph = captureFacetFocus(current, linkUpdate);
          previousCardIds = Array.from(current?.querySelectorAll(resultCardSelector) ?? [], (card) => card.dataset.productId);
          return true;
        },
      });
      if (!isLatest()) return;
      if (!restoreHistory && url.href !== window.location.href) history.pushState(null, '', url);

      const newResults = results();
      for (const price of newResults?.querySelectorAll('price-facet-component') ?? []) {
        if (price instanceof PriceFacetComponent) price.syncPriceRange();
      }
      const updatedForm = newResults?.querySelector('facets-form-component') || this;
      if (updatedForm instanceof FacetsFormComponent) {
        if (updatedForm.dataset.pageType === 'search') updatedForm.#dispatchSearchUpdateEvent();
        else updatedForm.#dispatchCollectionUpdateEvent();
      }
      restoreFacetFocus(newResults, focusBeforeMorph);

      const changedCards = Array.from(newResults?.querySelectorAll(resultCardSelector) ?? [])
        .filter((card, index) => card.dataset.productId !== previousCardIds?.[index]);
      if (changedCards.length) {
        newResults.dispatchEvent(new CustomEvent('lavishta:filter-results-rendered', { bubbles: true, detail: changedCards }));
      }
      return true;
    } catch {
      if (!isLatest()) return;
      results()?.querySelectorAll('.lv-results-retry a, [data-lv-filter-retry]').forEach((retry) => {
        if (retry instanceof HTMLAnchorElement) retry.href = url.href;
      });
      results()?.setAttribute('data-lv-filter-error', '');
    } finally {
      window.clearTimeout(progress);
      if (isLatest()) {
        lvPendingFilterUpdates.delete(id);
        results()?.removeAttribute('aria-busy');
        results()?.removeAttribute('data-lv-filter-waiting');
      }
    }
  }

  /**
   * Dispatches search:update event if on the search page.
   */
  #dispatchSearchUpdateEvent() {
    const query = this.#getSearchQuery();

    const deferredPromise = SearchUpdateEvent.createPromise();
    const productFilters = SearchUpdateEvent.parseProductFilters();

    this.dispatchEvent(
      new SearchUpdateEvent({
        search: {
          query,
          ...(productFilters && { productFilters }),
          sortKey: SearchUpdateEvent.getSortKey(),
        },
        promise: deferredPromise.promise,
      })
    );

    deferredPromise.resolve({ totalCount: this.#getResultsCount() });
  }

  /**
   * Gets the count of product results from the server-rendered data attribute.
   * @returns {number}
   */
  #getResultsCount() {
    return Number(this.dataset.resultsCount) || 0;
  }

  /**
   * Updates filters based on a provided URL
   * @param {string} url - The URL to update filters with
   */
  async updateFiltersByURL(url) {
    const currentUrl = new URL(window.location.href);
    const destination = new URL(url, currentUrl);
    const preserved = ['sort_by', 'q', 'type', 'options[prefix]'];
    if (destination.origin === currentUrl.origin && destination.pathname === currentUrl.pathname) preserved.push('view');
    for (const name of preserved) {
      const value = currentUrl.searchParams.get(name);
      if (value !== null && !destination.searchParams.has(name)) destination.searchParams.set(name, value);
    }
    await this.#updateSection(destination, { linkUpdate: true });
  }

  /** @param {string} url */
  restoreFiltersFromHistory(url) {
    this.#updateSection(new URL(url), { restoreHistory: true });
  }

  /**
   * Dispatches collection:update event if on a collection page.
   */
  #dispatchCollectionUpdateEvent() {
    // Build collection object with available identifiers
    // Only use numeric IDs — non-numeric values like "all" fail GID validation
    /** @type {any} */
    const rawId = this.dataset.collectionId;
    const collectionData = {
      id: rawId && /^\d+$/.test(rawId) ? rawId : null,
      handle: /** @type {string} */ (this.dataset.collectionHandle),
      productsCount: this.#getResultsCount(),
    };

    const deferredPromise = CollectionUpdateEvent.createPromise();
    const productFilters = CollectionUpdateEvent.parseProductFilters();

    this.dispatchEvent(
      new CollectionUpdateEvent({
        collection: collectionData,
        ...(productFilters && { productFilters }),
        sortKey: CollectionUpdateEvent.getSortKey(),
        promise: deferredPromise.promise,
      })
    );

    deferredPromise.resolve({ productsCount: this.#getResultsCount() });
  }
}

if (!customElements.get('facets-form-component')) {
  customElements.define('facets-form-component', FacetsFormComponent);
}

/**
 * @typedef {Object} FacetInputsRefs
 * @property {HTMLInputElement[]} facetInputs - The facet input elements
 */

/**
 * Handles individual facet input functionality
 * @extends {Component<FacetInputsRefs>}
 */
class FacetInputsComponent extends Component {
  get sectionId() {
    const id = this.closest('.shopify-section')?.id;
    if (!id) throw new Error('FacetInputs component must be a child of a section');
    return id;
  }

  /**
   * Updates filters and the selected facet summary
   */
  updateFilters() {
    const facetsForm = this.closest('facets-form-component');

    if (!(facetsForm instanceof FacetsFormComponent)) return;

    facetsForm.updateFilters();
    this.#updateSelectedFacetSummary();
  }

  /**
   * Handles keydown events for the facets form
   * @param {KeyboardEvent} event - The keydown event
   */
  handleKeyDown(event) {
    if (!(event.target instanceof HTMLElement)) return;
    const closestInput = event.target.querySelector('input');

    if (!(closestInput instanceof HTMLInputElement)) return;

    if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault();
      closestInput.checked = !closestInput.checked;
      this.updateFilters();
    }
  }

  /**
   * Fires immediately on pointerdown so a quick tap triggers the prefetch.
   * @param {PointerEvent} event
   */
  prefetchPageImmediate(event) {
    if (!(event.target instanceof HTMLElement)) return;
    this.#prefetchOption(event.target);
  }

  /**
   * Reads `checked` at call time, so callers must invoke it before the toggle
   * for the predicted post-toggle URL to be correct.
   * @param {HTMLElement} optionElement
   */
  #prefetchOption(optionElement) {
    const form = this.closest('form');
    if (!form) return;

    const inputElement = optionElement.querySelector('input');
    if (!(inputElement instanceof HTMLInputElement) || inputElement.disabled) return;

    const facetsForm = this.closest('facets-form-component');
    if (!(facetsForm instanceof FacetsFormComponent)) return;

    const formData = new FormData(form);
    if (!inputElement.checked) formData.append(inputElement.name, inputElement.value);

    const urlParameters = facetsForm.createURLParameters(formData);
    const url = new URL(window.location.pathname, window.location.origin);

    for (const [key, value] of urlParameters) url.searchParams.append(key, value);

    if (inputElement.checked) url.searchParams.delete(inputElement.name, inputElement.value);

    sectionRenderer.getSectionHTML(this.sectionId, true, url).catch(() => {});
  }

  /**
   * @param {PointerEvent} event
   */
  prefetchPage = debounce((event) => {
    if (!(event.target instanceof HTMLElement)) return;
    this.#prefetchOption(event.target);
  }, 200);

  cancelPrefetchPage = () => this.prefetchPage.cancel();

  /**
   * Updates the selected facet summary
   */
  #updateSelectedFacetSummary() {
    if (!this.refs.facetInputs) return;

    const checkedInputElements = this.refs.facetInputs.filter((input) => input.checked);
    const details = this.closest('details');
    const statusComponent = details?.querySelector('facet-status-component');

    if (!(statusComponent instanceof FacetStatusComponent)) return;

    statusComponent.updateListSummary(checkedInputElements);
  }
}

if (!customElements.get('facet-inputs-component')) {
  customElements.define('facet-inputs-component', FacetInputsComponent);
}

/**
 * @typedef {Object} PriceFacetRefs
 * @property {HTMLInputElement} minInput - The minimum price input
 * @property {HTMLInputElement} maxInput - The maximum price input
 * @property {HTMLElement | undefined} priceSlider
 * @property {HTMLInputElement | undefined} minRange
 * @property {HTMLInputElement | undefined} maxRange
 */

/**
 * Handles price facet functionality
 * @extends {Component<PriceFacetRefs>}
 */
class PriceFacetComponent extends Component {
  /** @type {string} */
  currency;
  /** @type {string} */
  moneyFormat;

  connectedCallback() {
    super.connectedCallback();
    this.addEventListener('keydown', this.#onKeyDown);
    this.addEventListener('focusin', this.#onFocusIn);
    this.addEventListener('focusout', this.#onFocusOut);
    this.currency = this.dataset.currency ?? 'USD';
    this.moneyFormat = this.#extractMoneyPlaceholder(this.dataset.moneyFormat ?? '{{amount}}');
    this.syncPriceRange();
  }

  disconnectedCallback() {
    super.disconnectedCallback();
    this.removeEventListener('keydown', this.#onKeyDown);
    this.removeEventListener('focusin', this.#onFocusIn);
    this.removeEventListener('focusout', this.#onFocusOut);
  }

  /**
   * Marks the focused price input so a section morph triggered by the other price input
   * refreshes server-owned attributes without clobbering digits the shopper is still typing.
   * skipsValueUpdate wants the marker on both nodes plus live focus; PRESERVED_ATTRIBUTES
   * supplies the incoming node's copy, and it ignores empty values, hence 'true' and not ''.
   * @param {FocusEvent} event
   */
  #onFocusIn = (event) => {
    if (!(event.target instanceof HTMLInputElement) || event.target.type !== 'text') return;
    event.target.setAttribute('data-skip-value-update', 'true');
  };

  /**
   * Clears the marker when the edit ends. Hygiene rather than load-bearing: skipsValueUpdate
   * requires live focus too, so a marker left behind is inert once focus moves on.
   * `change` fires before `focusout`, so the typed value is already applied by this point.
   * @param {FocusEvent} event
   */
  #onFocusOut = (event) => {
    if (!(event.target instanceof HTMLInputElement) || event.target.type !== 'text') return;
    event.target.removeAttribute('data-skip-value-update');
  };

  /**
   * Extracts the placeholder from a money format string, removing currency symbols.
   * @param {string} format - The money format (e.g., "${{amount}}", "{{amount}} USD")
   * @returns {string} Just the placeholder (e.g., "{{amount}}")
   */
  #extractMoneyPlaceholder(format) {
    const match = format.match(/{{\s*\w+\s*}}/);
    return match ? match[0] : '{{amount}}';
  }

  /**
   * Handles keydown events to restrict input to valid characters
   * @param {KeyboardEvent} event - The keydown event
   */
  #onKeyDown = (event) => {
    if (event.target !== this.refs.minInput && event.target !== this.refs.maxInput) return;
    if (event.metaKey || event.ctrlKey) return;

    const pattern = /[0-9]|\.|,|'| |Tab|Backspace|Enter|ArrowUp|ArrowDown|ArrowLeft|ArrowRight|Delete|Escape/;
    if (!event.key.match(pattern)) event.preventDefault();
  };

  /** @param {Event} event */
  updatePriceRangePreview(event) {
    const { minInput, maxInput, minRange, maxRange } = this.refs;
    if (!minRange || !maxRange) return;

    const lower = minRange.valueAsNumber;
    const upper = maxRange.valueAsNumber;
    const control = event.composedPath()[0];
    if (control === minRange) {
      const amount = Math.min(lower, upper);
      minInput.value = amount === 0 ? '' : formatMoney(amount, this.moneyFormat, this.currency);
    } else if (control === maxRange) {
      const amount = Math.max(lower, upper);
      maxInput.value = amount === Number(maxRange.max) ? '' : formatMoney(amount, this.moneyFormat, this.currency);
    } else {
      return;
    }
    this.syncPriceRange();
  }

  syncPriceRange() {
    const { priceSlider, minRange, maxRange, minInput, maxInput } = this.refs;
    if (!priceSlider || !minRange || !maxRange || !minInput || !maxInput) return;

    const cap = this.#parseDisplayValue(maxInput.dataset.max ?? '', this.currency);
    priceSlider.hidden = cap <= 0;
    if (cap <= 0) return;

    const lower = Math.min(cap, this.#parseDisplayValue(minInput.value, this.currency));
    const upper = maxInput.value ? Math.max(lower, Math.min(cap, this.#parseDisplayValue(maxInput.value, this.currency))) : cap;
    const majorUnit = this.#parseDisplayValue('1', this.currency);
    const usesWholeAmounts = majorUnit > 0 && [cap, lower, upper].every((amount) => amount % majorUnit === 0);
    minRange.step = maxRange.step = usesWholeAmounts ? String(majorUnit) : '1';
    minRange.max = maxRange.max = String(cap);
    minRange.value = String(lower);
    maxRange.value = String(upper);
    minRange.setAttribute('aria-valuetext', `${formatMoney(lower, this.moneyFormat, this.currency)} ${this.currency}`);
    maxRange.setAttribute('aria-valuetext', `${formatMoney(upper, this.moneyFormat, this.currency)} ${this.currency}`);
    priceSlider.style.setProperty('--lv-price-lower', `${lower / cap * 100}%`);
    priceSlider.style.setProperty('--lv-price-upper', `${upper / cap * 100}%`);
  }

  /** @param {Event} [event] */
  updatePriceFilterAndResults(event) {
    const { minInput, maxInput } = this.refs;
    if (event) this.updatePriceRangePreview(event);

    this.#adjustToValidValues(minInput);
    this.#adjustToValidValues(maxInput);
    this.syncPriceRange();

    const facetsForm = this.closest('facets-form-component');
    if (!(facetsForm instanceof FacetsFormComponent)) return;

    facetsForm.updateFilters();
    this.#setMinAndMaxValues();
    this.#updateSummary();
  }

  /**
   * Parses a formatted money value into minor units
   * displayValue can come from user input or API response
   * @param {string} displayValue - The display value (e.g., "10.50" for USD, "9,50" for EUR, "1000" for JPY)
   * @param {string} currency - The currency code
   * @returns {number} The value in minor units
   */
  #parseDisplayValue(displayValue, currency) {
    return convertMoneyToMinorUnits(displayValue, currency) ?? 0;
  }

  /**
   * Adjusts input values to be within valid range
   * @param {HTMLInputElement} input - The input element to adjust
   */
  #adjustToValidValues(input) {
    if (input.value.trim() === '') return;

    const { currency, moneyFormat } = this;
    // Parse the user's input value using currency-aware parsing
    const value = this.#parseDisplayValue(input.value, currency);

    // data-min and data-max now contain raw minor unit values (not formatted)
    const min = this.#parseDisplayValue(input.getAttribute('data-min') ?? '0', currency);
    const max = this.#parseDisplayValue(input.getAttribute('data-max') ?? '0', currency);

    if (value < min) {
      input.value = formatMoney(min, moneyFormat, currency);
    } else if (value > max) {
      input.value = formatMoney(max, moneyFormat, currency);
    }
  }

  /**
   * Sets min and max values for the inputs
   */
  #setMinAndMaxValues() {
    const { minInput, maxInput } = this.refs;

    if (maxInput.value) minInput.setAttribute('data-max', maxInput.value);
    if (minInput.value) maxInput.setAttribute('data-min', minInput.value);
    if (minInput.value === '') maxInput.setAttribute('data-min', '0');
    if (maxInput.value === '') minInput.setAttribute('data-max', maxInput.getAttribute('data-max') ?? '');
  }

  /**
   * Updates the price summary
   */
  #updateSummary() {
    const { minInput, maxInput } = this.refs;
    const details = this.closest('details');
    const statusComponent = details?.querySelector('facet-status-component');

    if (!(statusComponent instanceof FacetStatusComponent)) return;

    statusComponent?.updatePriceSummary(minInput, maxInput);
  }
}

if (!customElements.get('price-facet-component')) {
  customElements.define('price-facet-component', PriceFacetComponent);
}

/**
 * Handles clearing of facet filters
 * @extends {Component}
 */
class FacetClearComponent extends Component {
  requiredRefs = ['clearButton'];

  connectedCallback() {
    super.connectedCallback();
    this.addEventListener('keyup', this.#handleKeyUp);
    document.addEventListener(StandardEvents.searchUpdate, this.#handleFilterUpdate);
    document.addEventListener(StandardEvents.collectionUpdate, this.#handleFilterUpdate);
  }

  disconnectedCallback() {
    super.disconnectedCallback();
    document.removeEventListener(StandardEvents.searchUpdate, this.#handleFilterUpdate);
    document.removeEventListener(StandardEvents.collectionUpdate, this.#handleFilterUpdate);
  }

  /**
   * Clears the filter
   * @param {Event} event - The click event
   */
  clearFilter(event) {
    if (!(event.target instanceof HTMLElement)) return;

    if (event instanceof KeyboardEvent) {
      if (event.key !== 'Enter' && event.key !== ' ') {
        return;
      }
      event.preventDefault();
    }

    const price = event.target.closest('price-facet-component');
    if (price instanceof PriceFacetComponent) {
      const { minInput, maxInput } = price.refs;
      if (minInput) minInput.value = '';
      if (maxInput) maxInput.value = '';
      price.syncPriceRange();
    }

    const container = event.target.closest('facet-inputs-component');
    for (const input of container?.querySelectorAll('input[type="checkbox"]:checked') ?? []) {
      if (input instanceof HTMLInputElement) input.checked = false;
    }

    const details = event.target.closest('details');
    const statusComponent = details?.querySelector('facet-status-component');

    if (!(statusComponent instanceof FacetStatusComponent)) return;

    statusComponent.clearSummary();

    const facetsForm = this.closest('facets-form-component');
    if (!(facetsForm instanceof FacetsFormComponent)) return;

    facetsForm.updateFilters();
  }

  /**
   * Handles keyup events
   * @param {KeyboardEvent} event - The keyup event
   */
  #handleKeyUp = (event) => {
    if (event.metaKey) return;
    if (event.key === 'Enter') this.clearFilter(event);
  };

  /**
   * Toggle clear button visibility when filters are applied. Happens before the
   * Section Rendering Request resolves.
   *
   * @param {SearchUpdateEvent | CollectionUpdateEvent} event
   */
  #handleFilterUpdate = (/** @type {SearchUpdateEvent | CollectionUpdateEvent} */ event) => {
    // Ignore events from other sections (e.g. predictive search in header)
    const eventSection = /** @type {Element | null} */ (event.target)?.closest('.shopify-section');
    const mySection = this.closest('.shopify-section');
    if (eventSection && mySection && eventSection !== mySection) return;

    const { clearButton } = this.refs;
    if (clearButton instanceof Element) {
      const filters =
        event instanceof SearchUpdateEvent ? event.search?.productFilters ?? [] : event.productFilters ?? [];
      clearButton.classList.toggle('facets__clear--active', filters.length > 0);
    }
  };
}

if (!customElements.get('facet-clear-component')) {
  customElements.define('facet-clear-component', FacetClearComponent);
}

/**
 * @typedef {Object} FacetRemoveComponentRefs
 * @property {HTMLInputElement | undefined} clearButton - The button to clear filters
 */

/**
 * Handles removal of individual facet filters
 * @extends {Component<FacetRemoveComponentRefs>}
 */
class FacetRemoveComponent extends Component {
  connectedCallback() {
    super.connectedCallback();
    document.addEventListener(StandardEvents.searchUpdate, this.#handleFilterUpdate);
    document.addEventListener(StandardEvents.collectionUpdate, this.#handleFilterUpdate);
  }

  disconnectedCallback() {
    super.disconnectedCallback();
    document.removeEventListener(StandardEvents.searchUpdate, this.#handleFilterUpdate);
    document.removeEventListener(StandardEvents.collectionUpdate, this.#handleFilterUpdate);
  }

  /**
   * Removes the filter
   * @param {Object} data - The data object
   * @param {string} data.form - The form to remove the filter from
   * @param {Event} event - The click event
   */
  removeFilter({ form }, event) {
    if (event instanceof KeyboardEvent) {
      if (event.key !== 'Enter' && event.key !== ' ') {
        return;
      }
      event.preventDefault();
    }

    const url = this.dataset.url;
    if (!url) return;

    const facetsForm = form ? document.getElementById(form) : this.closest('facets-form-component');

    if (!(facetsForm instanceof FacetsFormComponent)) return;
    if (event instanceof MouseEvent && (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey)) return;

    event.preventDefault();
    facetsForm.updateFiltersByURL(url);
  }

  /**
   * Toggle clear button visibility when filters are applied. Happens before the
   * Section Rendering Request resolves.
   *
   * @param {SearchUpdateEvent | CollectionUpdateEvent} event
   */
  #handleFilterUpdate = (/** @type {SearchUpdateEvent | CollectionUpdateEvent} */ event) => {
    // Ignore events from other sections (e.g. predictive search in header)
    const eventSection = /** @type {Element | null} */ (event.target)?.closest('.shopify-section');
    const mySection = this.closest('.shopify-section');
    if (eventSection && mySection && eventSection !== mySection) return;

    const { clearButton } = this.refs;
    if (clearButton instanceof Element) {
      const activeClass = this.getAttribute('active-class') || 'active';
      const filters =
        event instanceof SearchUpdateEvent ? event.search?.productFilters ?? [] : event.productFilters ?? [];
      clearButton.classList.toggle(activeClass, filters.length > 0);
    }
  };
}

if (!customElements.get('facet-remove-component')) {
  customElements.define('facet-remove-component', FacetRemoveComponent);
}

class SortingFilterComponent extends Component {
  /** @param {Event} event */
  updateFilterAndSorting(event) {
    const control = event.composedPath()[0];
    if (!(control instanceof HTMLInputElement) || control.name !== 'sort_by' || !control.checked) return;

    const value = this.querySelector('.lv-facet-sort__value');
    if (value) {
      value.textContent = control.closest('label')?.textContent?.trim() ?? '';
      this.#closePopover();
    }

    const facetsForm = this.closest('facets-form-component');
    if (facetsForm instanceof FacetsFormComponent) facetsForm.updateFilters();
  }

  /** @param {KeyboardEvent} event */
  closeWithEscape(event) {
    if (event.key === 'Escape' && this.#closePopover()) event.stopPropagation();
  }

  #closePopover() {
    const details = this.querySelector('details[open]:not(.lv-facet-sort__disclosure--drawer)');
    if (!(details instanceof HTMLDetailsElement)) return false;
    details.open = false;
    details.querySelector('summary')?.focus();
    return true;
  }
}

if (!customElements.get('sorting-filter-component')) {
  customElements.define('sorting-filter-component', SortingFilterComponent);
}

/**
 * @typedef {Object} FacetStatusRefs
 * @property {HTMLElement} facetStatus - The facet status element
 */

/**
 * Handles facet status display
 * @extends {Component<FacetStatusRefs>}
 */
class FacetStatusComponent extends Component {
  /**
   * Updates the list summary
   * @param {HTMLInputElement[]} checkedInputElements - The checked input elements
   */
  updateListSummary(checkedInputElements) {
    const checkedInputElementsCount = checkedInputElements.length;

    this.getAttribute('facet-type') === 'swatches'
      ? this.#updateSwatchSummary(checkedInputElements, checkedInputElementsCount)
      : this.#updateBubbleSummary(checkedInputElements, checkedInputElementsCount);
  }

  /**
   * Updates the swatch summary
   * @param {HTMLInputElement[]} checkedInputElements - The checked input elements
   * @param {number} checkedInputElementsCount - The number of checked inputs
   */
  #updateSwatchSummary(checkedInputElements, checkedInputElementsCount) {
    const { facetStatus } = this.refs;
    facetStatus.classList.remove('facets__bubble');

    if (checkedInputElementsCount === 0) {
      facetStatus.innerHTML = '';
      return;
    }

    if (checkedInputElementsCount > 3) {
      facetStatus.innerHTML = checkedInputElementsCount.toString();
      facetStatus.classList.add('facets__bubble');
      return;
    }

    facetStatus.innerHTML = Array.from(checkedInputElements)
      .map((inputElement) => {
        const swatch = inputElement.parentElement?.querySelector('span.swatch');
        const span = document.createElement('span');
        span.className = 'visually-hidden';
        span.textContent = inputElement.getAttribute('aria-label') ?? '';
        return (swatch?.outerHTML ?? '') + span.outerHTML;
      })
      .join('');
  }

  /**
   * Updates the bubble summary
   * @param {HTMLInputElement[]} checkedInputElements - The checked input elements
   * @param {number} checkedInputElementsCount - The number of checked inputs
   */
  #updateBubbleSummary(checkedInputElements, checkedInputElementsCount) {
    const { facetStatus } = this.refs;
    const filterStyle = this.dataset.filterStyle;

    facetStatus.classList.remove('facets__bubble');

    if (checkedInputElementsCount === 0) {
      facetStatus.innerHTML = '';
      return;
    }

    if (filterStyle === 'horizontal' && checkedInputElementsCount === 1) {
      facetStatus.textContent = checkedInputElements[0]?.dataset.label ?? '';
      return;
    }

    facetStatus.innerHTML = checkedInputElementsCount.toString();
    facetStatus.classList.add('facets__bubble');
  }

  /**
   * Updates the price summary
   * @param {HTMLInputElement} minInput - The minimum price input
   * @param {HTMLInputElement} maxInput - The maximum price input
   */
  updatePriceSummary(minInput, maxInput) {
    const minInputValue = minInput.value;
    const maxInputValue = maxInput.value;
    const { facetStatus } = this.refs;

    if (!minInputValue && !maxInputValue) {
      facetStatus.innerHTML = '';
      return;
    }

    const currency = facetStatus.dataset.currency || '';
    const minInputNum = this.#parseCents(minInputValue, '0', currency);
    const maxInputNum = this.#parseCents(maxInputValue, facetStatus.dataset.rangeMax, currency);
    facetStatus.innerHTML = `<bdi>${this.#formatMoney(minInputNum)}–${this.#formatMoney(maxInputNum)}</bdi>`;
  }

  /**
   * Parses a decimal number as minor units (cents for most currencies, but adjusted for zero-decimal currencies)
   * @param {string} value - The stringified decimal number to parse
   * @param {string} fallback - The fallback value in case `value` is invalid (formatted string like "11,400")
   * @param {string} currency - The currency code (e.g., 'USD', 'JPY', 'KRW')
   * @returns {number} The money value in minor units
   */
  #parseCents(value, fallback = '0', currency = '') {
    // Try to parse the value
    const result = convertMoneyToMinorUnits(value, currency);
    if (result !== null) return result;

    // Fall back to parsing the fallback string (which may have formatting like "11,400")
    const fallbackResult = convertMoneyToMinorUnits(fallback, currency);
    if (fallbackResult !== null) return fallbackResult;

    // Last resort: clean and parse as integer
    const cleanFallback = fallback.replace(/[^\d]/g, '');
    return parseInt(cleanFallback, 10) || 0;
  }

  /**
   * Formats money, replicated the implementation of the `money` liquid filters
   * @param {number} moneyValue - The money value
   * @returns {string} The formatted money value
   */
  #formatMoney(moneyValue) {
    if (!(this.refs.moneyFormat instanceof HTMLTemplateElement)) return '';

    const format = this.refs.moneyFormat.content.textContent || '{{amount}}';
    const currency = this.refs.facetStatus.dataset.currency || '';

    return formatMoney(moneyValue, format, currency);
  }

  /**
   * Clears the summary
   */
  clearSummary() {
    this.refs.facetStatus.innerHTML = '';
  }
}

if (!customElements.get('facet-status-component')) {
  customElements.define('facet-status-component', FacetStatusComponent);
}
