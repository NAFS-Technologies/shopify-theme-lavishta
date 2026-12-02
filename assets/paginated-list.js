import { Component } from '@theme/component';
import { sectionRenderer } from '@theme/section-renderer';
import { requestIdleCallback, viewTransition, yieldToMainThread } from '@theme/utilities';
import { PaginatedListAspectRatioHelper } from '@theme/paginated-list-aspect-ratio';
import { StandardEvents } from '@shopify/events';
import { getIntersectionRoot, getScrollTop, scrollContainerMediaQuery, scrollTo } from '@theme/scroll-container';

/**
 * A custom element that renders a paginated list of items.
 *
 * @typedef {object} Refs
 * @property {HTMLUListElement} [grid] - The grid element.
 * @property {HTMLSpanElement} [viewMorePrevious] - The view more previous button.
 * @property {HTMLSpanElement} [viewMoreNext] - The view more next button.
 * @property {HTMLElement[]} [cards] - The cards elements.
 *
 * @extends Component<Refs>
 */
export default class PaginatedList extends Component {
  /**
   * @type {Map<number, string>}
   */
  pages = new Map();

  /** @type {IntersectionObserver | undefined} */
  infinityScrollObserver;

  /** @type {PaginatedListAspectRatioHelper} */
  #aspectRatioHelper;
  #catalogGeneration = 0;
  #rendering = new Map();

  connectedCallback() {
    super.connectedCallback();

    /** @type {HTMLElement | null} */
    const templateCard = this.querySelector('[ref="cardGallery"]');
    if (templateCard) {
      this.#aspectRatioHelper = new PaginatedListAspectRatioHelper({
        templateCard,
      });
    }

    this.#fetchPage('next');
    this.#fetchPage('previous');
    this.#observeViewMore();
    scrollContainerMediaQuery.addEventListener('change', this.#rebindObserver);

    // Listen for filter updates to clear cached pages
    document.addEventListener(StandardEvents.searchUpdate, this.#handleFilterUpdate);
    document.addEventListener(StandardEvents.collectionUpdate, this.#handleFilterUpdate);
  }

  disconnectedCallback() {
    super.disconnectedCallback();
    this.infinityScrollObserver?.disconnect();
    this.infinityScrollObserver = undefined;
    scrollContainerMediaQuery.removeEventListener('change', this.#rebindObserver);
    // Remove the filter update listeners
    document.removeEventListener(StandardEvents.searchUpdate, this.#handleFilterUpdate);
    document.removeEventListener(StandardEvents.collectionUpdate, this.#handleFilterUpdate);
  }

  #rebindObserver = () => {
    this.infinityScrollObserver?.disconnect();
    this.infinityScrollObserver = undefined;
    this.#observeViewMore();
  };

  #observeViewMore() {
    const { viewMorePrevious, viewMoreNext } = this.refs;

    // Return if neither element exists
    if (!viewMorePrevious && !viewMoreNext) return;

    // Create observer if it doesn't exist
    if (!this.infinityScrollObserver) {
      const root = getIntersectionRoot();
      // Start the append while the last results still fill the desktop scroller.
      const forwardMargin = root ? root.clientHeight || window.innerHeight : 100;
      this.infinityScrollObserver = new IntersectionObserver(
        async (entries, observer) => {
          // Wait for any in-progress view transitions to finish
          if (viewTransition.current) await viewTransition.current;
          if (observer !== this.infinityScrollObserver || !this.isConnected) return;

          for (const entry of entries) {
            if (entry.isIntersecting) {
              // Use current refs to check which element triggered
              const { viewMorePrevious, viewMoreNext } = this.refs;

              if (entry.target === viewMorePrevious) {
                this.#renderPreviousPage();
              } else if (entry.target === viewMoreNext) {
                this.#renderNextPage();
              }
            }
          }
        },
        {
          root,
          rootMargin: `100px 0px ${forwardMargin}px`,
        }
      );
    }

    // Observe the view more elements
    if (viewMorePrevious) {
      this.infinityScrollObserver.observe(viewMorePrevious);
    }

    if (viewMoreNext) {
      this.infinityScrollObserver.observe(viewMoreNext);
    }
  }

  /**
   * @param {{ page: number, url?: URL } | undefined} pageInfo - The page info
   * @returns {boolean} Whether to use the page
   */
  #shouldUsePage(pageInfo) {
    if (!pageInfo) return false;

    const { grid } = this.refs;
    const lastPage = grid?.dataset.lastPage;

    if (!lastPage || pageInfo.page < 1 || pageInfo.page > Number(lastPage)) return false;

    return true;
  }

  /**
   * @param {"previous" | "next"} type
   */
  async #fetchPage(type) {
    if (this.matches('results-list[infinite-scroll="false"]')) return;
    const page = this.#getPage(type);

    if (!page || !this.#shouldUsePage(page)) return;
    try { await this.#fetchSpecificPage(page.page, page.url); }
    catch (error) { if (error?.name !== 'AbortError') console.warn('[catalog] Page fetch failed:', error); }
  }

  /**
   * @param {number} pageNumber - The page number to fetch
   * @param {URL} [url] - Optional URL, will be constructed if not provided
   */
  async #fetchSpecificPage(pageNumber, url = undefined) {
    const pageInfo = { page: pageNumber, url };

    if (!url) {
      const newUrl = new URL(window.location.href);
      newUrl.searchParams.set('page', pageNumber.toString());
      newUrl.hash = '';
      pageInfo.url = newUrl;
    }

    if (!this.#shouldUsePage(pageInfo)) return;
    const generation = this.#catalogGeneration;
    const pageContent = await sectionRenderer.getSectionHTML(this.sectionId, true, pageInfo.url);
    if (this.isConnected && generation === this.#catalogGeneration) this.pages.set(pageNumber, pageContent);
  }

  async #renderNextPage() {
    if (this.getAttribute('aria-busy') === 'true') return;
    const generation = this.#catalogGeneration;
    if (this.#rendering.get('next') === generation) return;
    this.#rendering.set('next',generation);
    try {
      const { grid } = this.refs;

      if (!grid) return;

      const nextPage = this.#getPage('next');

      if (!nextPage || !this.#shouldUsePage(nextPage)) return;
      let nextPageItemElements = this.#getGridForPage(nextPage.page);

      if (!nextPageItemElements) {
        await this.#fetchPage('next');
        if (generation !== this.#catalogGeneration) return;
        nextPageItemElements = this.#getGridForPage(nextPage.page);
        if (!nextPageItemElements) return;
      }

      if (generation !== this.#catalogGeneration || !this.isConnected || this.refs.grid !== grid || this.getAttribute('aria-busy') === 'true') return;
      grid.append(...nextPageItemElements);

      this.#aspectRatioHelper?.processNewElements();

      await yieldToMainThread();

      if (generation !== this.#catalogGeneration || !this.isConnected || this.getAttribute('aria-busy') === 'true') return;
      // Catalog cards record their page on navigation. Appended rows stay in the current entry.
      if (!this.matches('results-list')) history.pushState('', '', nextPage.url.toString());

      requestIdleCallback(() => {
        this.#fetchPage('next');
      });
    } finally { if (this.#rendering.get('next')===generation) this.#rendering.delete('next'); }
  }

  async #renderPreviousPage() {
    if (this.getAttribute('aria-busy') === 'true') return;
    const generation = this.#catalogGeneration;
    if (this.#rendering.get('previous') === generation) return;
    this.#rendering.set('previous',generation);
    try {
      const { grid } = this.refs;

      if (!grid) return;

      const previousPage = this.#getPage('previous');
      if (!previousPage || !this.#shouldUsePage(previousPage)) return;

      let previousPageItemElements = this.#getGridForPage(previousPage.page);
      if (!previousPageItemElements) {
        await this.#fetchPage('previous');
        if (generation !== this.#catalogGeneration) return;
        previousPageItemElements = this.#getGridForPage(previousPage.page);
        if (!previousPageItemElements) return;
      }

      if (generation !== this.#catalogGeneration || !this.isConnected || this.refs.grid !== grid || this.getAttribute('aria-busy') === 'true') return;
      // The list can begin with a layout script. Anchor to a visible result instead.
      const firstCard = this.refs.cards?.[0];
      const oldTop = firstCard?.getBoundingClientRect().top;

      // Prepend the new elements
      grid.prepend(...previousPageItemElements);

      this.#aspectRatioHelper?.processNewElements();

      // Calculate and adjust scroll position to maintain the same view
      if (firstCard && oldTop !== undefined) {
        const offset = firstCard.getBoundingClientRect().top - oldTop;
        scrollTo({
          top: getScrollTop() + offset,
          behavior: 'instant',
        });
      }

      await yieldToMainThread();

      if (generation !== this.#catalogGeneration || !this.isConnected || this.getAttribute('aria-busy') === 'true') return;
      if (!this.matches('results-list')) history.pushState('', '', previousPage.url.toString());

      requestIdleCallback(() => {
        this.#fetchPage('previous');
      });
    } finally { if (this.#rendering.get('previous')===generation) this.#rendering.delete('previous'); }
  }

  /**
   * @param {"previous" | "next"} type
   * @returns {{ page: number, url: URL } | undefined}
   */
  #getPage(type) {
    const { cards } = this.refs;
    const isPrevious = type === 'previous';

    if (!Array.isArray(cards)) return;

    const targetCard = cards[isPrevious ? 0 : cards.length - 1];

    if (!targetCard) return;

    const currentCardPage = Number(targetCard.dataset.page);
    const page = isPrevious ? currentCardPage - 1 : currentCardPage + 1;

    const url = new URL(window.location.href);
    url.searchParams.set('page', page.toString());
    url.hash = '';

    return {
      page,
      url,
    };
  }

  /**
   * @param {number} page
   * @returns {NodeListOf<Element> | undefined}
   */
  #getGridForPage(page) {
    const pageHTML = this.pages.get(page);

    if (!pageHTML) return;

    const parsedPage = new DOMParser().parseFromString(pageHTML, 'text/html');
    const gridElement = parsedPage.querySelector('[ref="grid"]');
    if (!gridElement) return;
    return gridElement.querySelectorAll(':scope > [ref="cards[]"]');
  }

  get sectionId() {
    const id = this.getAttribute('section-id');

    if (!id) throw new Error('The section-id attribute is required');

    return id;
  }

  /**
   * Handle filter updates by clearing cached pages.
   * Only reacts to events from the same section (ignores e.g. predictive search in the header).
   * @param {Event} event
   */
  #handleFilterUpdate = (event) => {
    const eventSection = /** @type {Element | null} */ (event.target)?.closest('[id^="shopify-section-"]');
    if (eventSection && eventSection.id !== `shopify-section-${this.sectionId}`) return;
    this.#catalogGeneration++;
    this.pages.clear();

    // Wait for the section render even if the filtered page count does not change.
    const generation = this.#catalogGeneration;
    Promise.resolve(event.promise).then(() => {
      if (!this.isConnected || generation !== this.#catalogGeneration) return;
      this.infinityScrollObserver?.disconnect();
      this.#observeViewMore();
      this.#fetchPage('next');
      this.#fetchPage('previous');
    }).catch(() => {});
  };
}
