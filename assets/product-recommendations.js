import { Component } from '@theme/component';
import { getIntersectionRoot, scrollContainerMediaQuery } from '@theme/scroll-container';
import { morphSection } from '@theme/section-renderer';

class ProductRecommendations extends Component {
  /**
   * The observer for the product recommendations
   * @type {IntersectionObserver}
   */
  #intersectionObserver;

  #observe = () => {
    this.#intersectionObserver?.disconnect();
    if (this.dataset.recommendationsPerformed === 'true' || this.#activeFetch) return;
    this.#intersectionObserver = new IntersectionObserver((entries, observer) => {
      if (!entries.some((entry) => entry.isIntersecting)) return;
      observer.disconnect();
      this.#loadRecommendations();
    }, {
      root: getIntersectionRoot(),
      // Give the first shelf a head start without fetching both during mobile startup.
      rootMargin: scrollContainerMediaQuery.matches ? '700px 0px'
        : this.dataset.intent === 'complementary' ? '560px 0px' : '440px 0px',
    });
    this.#intersectionObserver.observe(this);
  };

  /**
   * Observing changes to the elements attributes
   * @type {MutationObserver}
   */
  #mutationObserver = new MutationObserver((mutations) => {
    if (mutations.every((mutation) => mutation.attributeName === 'data-recommendations-performed') &&
        this.dataset.recommendationsPerformed === 'true') return;
    this.#intersectionObserver?.disconnect();
    this.#loadRecommendations();
  });

  /**
   * The cached recommendations
   * @type {Record<string, string>}
   */
  #cachedRecommendations = {};

  /**
   * An abort controller for the active fetch (if there is one)
   * @type {{ url: string, controller: AbortController } | null}
   */
  #activeFetch = null;

  connectedCallback() {
    super.connectedCallback();
    if (this.hasAttribute('data-lv-load-early')) {
      this.#loadRecommendations();
    } else {
      this.#observe();
      scrollContainerMediaQuery.addEventListener('change', this.#observe);
    }
    this.#mutationObserver.observe(this, {
      attributeFilter: ['data-url', 'data-product-id', 'data-section-id', 'data-intent', 'data-recommendations-performed'],
    });
  }

  disconnectedCallback() {
    super.disconnectedCallback();
    this.#intersectionObserver?.disconnect();
    this.#mutationObserver.disconnect();
    scrollContainerMediaQuery.removeEventListener('change', this.#observe);
    this.#activeFetch?.controller.abort();
    this.#activeFetch = null;
  }

  /**
   * Load the product recommendations
   */
  async #loadRecommendations() {
    const { productId, recommendationsPerformed, sectionId, intent } = this.dataset;
    if (!productId || !sectionId || recommendationsPerformed === 'true') return;

    const url = `${this.dataset.url}&product_id=${productId}&section_id=${sectionId}&intent=${intent}`;
    if (this.#activeFetch?.url === url) return;
    this.#activeFetch?.controller.abort();
    const controller = new AbortController();
    const request = { url, controller };
    this.#activeFetch = request;

    try {
      let html = this.#cachedRecommendations[url];
      if (!html) {
        const response = await fetch(url, { signal: controller.signal, priority: 'low' });
        // An editor preview can refer to a section that Shopify has yet to save.
        if (!response.ok) {
          if (!window.Shopify?.designMode) throw new Error(`Server returned ${response.status}`);
          return;
        }
        html = await response.text();
      }

      if (controller.signal.aborted || !this.isConnected) return;
      if (!html.trim()) throw new Error('No recommendations available');
      this.#cachedRecommendations[url] = html;
      this.dataset.recommendationsPerformed = 'true';
      await morphSection(sectionId, html, { mode: 'hydration', injectStylesheet: true });
    } catch (error) {
      if (!controller.signal.aborted && this.isConnected) this.#handleError(error);
    } finally {
      if (this.#activeFetch === request) this.#activeFetch = null;
    }
  }

  /**
   * Handle errors in a consistent way
   * @param {Error} error
   */
  #handleError(error) {
    console.error('Product recommendations error:', error.message);
    this.classList.add('hidden');
    this.dataset.error = 'Error loading product recommendations';
  }
}

if (!customElements.get('product-recommendations')) {
  customElements.define('product-recommendations', ProductRecommendations);
}
