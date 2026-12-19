import { Component } from '@theme/component';
import { compactHeaderState } from './lavishta-premium-model.js';
import { onDocumentLoaded, changeMetaThemeColor, setHeaderMenuStyle } from '@theme/utilities';
import {
  getScrollTop,
  getScrollEventTarget,
  getIntersectionRoot,
  scrollContainerMediaQuery,
} from '@theme/scroll-container';

/**
 * @typedef {Object} HeaderComponentRefs
 * @property {HTMLDivElement} headerDrawerContainer - The header drawer container element
 * @property {HTMLElement} headerMenu - The header menu element
 * @property {HTMLElement} headerRowTop - The header top row element
 */

/**
 * @typedef {CustomEvent<{ minimumReached: boolean }>} OverflowMinimumEvent
 */

/** @param {ResizeObserverEntry} entry */
function roundedBorderHeight(entry) {
  return Math.round(entry.borderBoxSize?.[0]?.blockSize ?? /** @type {HTMLElement} */ (entry.target).offsetHeight);
}

/**
 * A custom element that manages the site header.
 *
 * @extends {Component<HeaderComponentRefs>}
 */

class HeaderComponent extends Component {
  requiredRefs = ['headerDrawerContainer', 'headerMenu', 'headerRowTop'];

  /**
   * Width of window when header drawer was hidden
   * @type {number | null}
   */
  #menuDrawerHiddenWidth = null;

  /**
   * An intersection observer for monitoring sticky header position
   * @type {IntersectionObserver | null}
   */
  #intersectionObserver = null;

  /** @type {EventTarget | null} */
  #scrollContainer = null;

  /**
   * Whether the header has been scrolled offscreen, when sticky behavior is 'scroll-up'
   * @type {boolean}
   */
  #offscreen = false;

  /**
   * The last recorded scrollTop of the document, when sticky behavior is 'scroll-up
   * @type {number}
   */
  #lastScrollTop = 0;
  #lvScrollState = null;
  #lvScrollTop = null;
  #lvNav = null;
  #lvMeasuredHeaderHeight = null;
  #lvMeasuredNavHeight = null;
  #lvNeedsExpandedHeight = false;
  #lvHeaderListeners = null;
  #lvHeaderLead = 0;
  #lvDensity = 0;
  #lvReveal = 1;
  #lvMotionTime = 0;
  #lvReducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
  #lvCompactMenu = window.matchMedia('(max-width: 991px), (hover: none), (pointer: coarse)');

  /**
   * A timeout to allow for hiding animation, when sticky behavior is 'scroll-up'
   * @type {number | null}
   */
  #timeout = null;

  /**
   * RAF ID for scroll handler throttling
   * @type {number | null}
   */
  #scrollRafId = null;

  /**
   * Keeps the global `--header-height` custom property up to date,
   * which other theme components can then consume
   */
  #resizeObserver = new ResizeObserver((entries) => {
    const headerEntry = entries.find(({ target }) => target === this);
    const navEntry = entries.find(({ target }) => target === this.#lvNav);
    const topRow = entries.find(({ target }) => target === this.refs.headerRowTop);
    // Read the fractional size before updating the adaptive grid or the header.
    const topRowHeight = topRow?.borderBoxSize?.[0]?.blockSize ?? topRow?.target.getBoundingClientRect().height;

    if (headerEntry) this.#lvMeasuredHeaderHeight = roundedBorderHeight(headerEntry);
    if (navEntry) this.#lvMeasuredNavHeight = roundedBorderHeight(navEntry);
    if (this.#lvNav && (navEntry || (headerEntry && this.#lvNeedsExpandedHeight))) {
      this.#measureAdaptiveHeader(this.#lvMeasuredNavHeight ?? undefined, this.#lvMeasuredHeaderHeight);
    }
    if (topRowHeight !== undefined) {
      const size = `${topRowHeight}px`;
      if (this.style.getPropertyValue('--top-row-height') !== size) this.style.setProperty('--top-row-height', size);
    }
    if (!headerEntry) return;

    // Match the integer offsetHeight used by the first-paint measurement.
    const height = `${this.#lvMeasuredHeaderHeight}px`;
    if (document.body.style.getPropertyValue('--header-height') !== height) {
      document.body.style.setProperty('--header-height', height);
    }

    // Check if the menu drawer should be hidden in favor of the header menu
    if (this.#menuDrawerHiddenWidth && window.innerWidth > this.#menuDrawerHiddenWidth) {
      this.#updateMenuVisibility(false);
    }
  });

  get #hasTransparentNavigation() {
    return this.matches('[data-lv-navigation][transparent="not-sticky"]');
  }

  /** @param {number} scrollTop */
  #syncTransparentStickyState(scrollTop) {
    const stickyState = scrollTop > 1 ? 'active' : 'inactive';
    if (this.dataset.stickyState === stickyState) return;

    this.dataset.stickyState = stickyState;
    if (this.dataset.themeColor) changeMetaThemeColor(this.dataset.themeColor);
  }

  /**
   * Observes the header while scrolling the viewport to track when its actively sticky
   * @param {Boolean} alwaysSticky - Determines if we need to observe when the header is offscreen
   */
  #observeStickyPosition = (alwaysSticky = true) => {
    if (this.#intersectionObserver) return;

    // The overlay is absolutely positioned, so its intersection does not mark its sticky boundary.
    if (alwaysSticky && this.#hasTransparentNavigation) {
      this.#lvScrollTop = getScrollTop();
      this.#syncTransparentStickyState(this.#lvScrollTop);
      return;
    }

    const config = {
      threshold: alwaysSticky ? 1 : 0,
      root: getIntersectionRoot(),
    };

    this.#intersectionObserver = new IntersectionObserver(([entry]) => {
      if (!entry) return;

      const { isIntersecting } = entry;

      if (alwaysSticky) {
        this.dataset.stickyState = isIntersecting ? 'inactive' : 'active';
        if (this.dataset.themeColor) changeMetaThemeColor(this.dataset.themeColor);
      } else {
        this.#offscreen = !isIntersecting || this.dataset.stickyState === 'active';
      }
    }, config);

    this.#intersectionObserver.observe(this);
  };

  /**
   * Handles the overflow minimum event from the header menu
   * @param {OverflowMinimumEvent} event
   */
  #handleOverflowMinimum = (event) => {
    this.#updateMenuVisibility(event.detail.minimumReached);
  };

  /**
   * Updates the visibility of the menu and drawer
   * @param {boolean} hideMenu - Whether to hide the menu and show the drawer
   */
  #updateMenuVisibility(hideMenu) {
    if (hideMenu) {
      this.#menuDrawerHiddenWidth = window.innerWidth;
    } else {
      this.#menuDrawerHiddenWidth = null;
      // The drawer squeeze can trigger minimum-reached at desktop widths where
      // it normally wouldn't. Once the menu hides, the overflow-list is
      // display:none and can't measure to clear it. Resetting it here so
      // setHeaderMenuStyle() sees a clean state.
      const overflowList = this.querySelector('overflow-list');
      if (overflowList) overflowList.removeAttribute('minimum-reached');
    }
    setHeaderMenuStyle();
  }

  /**
   * Rebinds the scroll listener and IntersectionObserver when the viewport
   * crosses the squeeze breakpoint (990px). The scroll container switches
   * between `.page-wrapper` (desktop) and `document.scrollingElement` (mobile),
   * so cached bindings from initialization become stale after a resize.
   */
  #handleBreakpointChange = () => {
    const stickyMode = this.getAttribute('sticky');
    if (!stickyMode) return;
    this.#lvScrollState = null;
    this.#lvScrollTop = null;
    this.dataset.scrollDirection = 'none';
    this.parentElement?.style.removeProperty('--lv-expanded-header-height');
    if (this.#lvNav) this.#measureAdaptiveHeader();

    // Rebind scroll listener
    if (this.#scrollContainer) {
      this.#scrollContainer.removeEventListener('scroll', this.#handleWindowScroll);
      this.#scrollContainer = getScrollEventTarget();
      this.#scrollContainer.addEventListener('scroll', this.#handleWindowScroll, { passive: true });
    }

    // Recreate IntersectionObserver with the new root
    this.#intersectionObserver?.disconnect();
    this.#intersectionObserver = null;
    this.#observeStickyPosition(stickyMode === 'always');
  };

  #handleWindowScroll = (event) => {
    // Focus, resize and animation updates can reuse the most recent offset.
    if (event?.type === 'scroll') this.#lvScrollTop = null;
    if (this.#scrollRafId !== null) return;

    this.#scrollRafId = requestAnimationFrame((time) => {
      this.#scrollRafId = null;
      this.#updateScrollState(time);
    });
  };

  #updateScrollState = (time) => {
    const stickyMode = this.getAttribute('sticky');
    if (!this.#offscreen && stickyMode !== 'always') return;

    const scrollTop = this.#lvNav ? (this.#lvScrollTop ??= getScrollTop()) : getScrollTop();
    if (stickyMode === 'always') {
      if (this.#hasTransparentNavigation) this.#syncTransparentStickyState(scrollTop);

      if (this.#lvNav) {
        this.#updateAdaptiveHeader(scrollTop, time);
        this.#lastScrollTop = scrollTop;
        return;
      }
    }

    const headerTop = this.getBoundingClientRect().top;
    const isScrollingUp = scrollTop < this.#lastScrollTop;
    const isAtTop = headerTop >= 0;

    if (this.#timeout) {
      clearTimeout(this.#timeout);
      this.#timeout = null;
    }

    if (stickyMode === 'always') {
      if (isAtTop) {
        this.dataset.scrollDirection = 'none';
      } else if (isScrollingUp) {
        this.dataset.scrollDirection = 'up';
      } else {
        this.dataset.scrollDirection = 'down';
      }

      this.#lastScrollTop = scrollTop;
      return;
    }

    if (isScrollingUp) {
      if (isAtTop) {
        // reset sticky state when header is scrolled up to natural position
        this.#offscreen = false;
        this.dataset.stickyState = 'inactive';
        this.dataset.scrollDirection = 'none';
      } else {
        // show sticky header when scrolling up
        this.dataset.stickyState = 'active';
        this.dataset.scrollDirection = 'up';
      }
    } else if (this.dataset.stickyState === 'active') {
      this.dataset.scrollDirection = 'none';

      this.dataset.stickyState = 'idle';
    } else {
      this.dataset.scrollDirection = 'none';
      this.dataset.stickyState = 'idle';
    }

    this.#lastScrollTop = scrollTop;
  };

  /**
   * @param {number | undefined} [navHeight]
   * @param {number | null} [headerHeight]
   */
  #measureAdaptiveHeader(navHeight = this.#lvNav?.offsetHeight, headerHeight = null) {
    const section = this.parentElement;
    if (!section || navHeight === undefined) return;
    this.#lvNeedsExpandedHeight = false;
    this.#lvHeaderLead = 0;
    for (let preceding = section.previousElementSibling; preceding; preceding = preceding.previousElementSibling) {
      this.#lvHeaderLead += preceding.offsetHeight;
    }
    // Read measurements together, before updating either custom property.
    const expandedHeight = this.hasAttribute('transparent')
      ? null
      : (headerHeight ?? this.offsetHeight) +
        (this.#lvCompactMenu.matches ? 0 : 12) * this.#lvDensity +
        navHeight * (1 - this.#lvReveal);
    this.#lvScrollTop ??= getScrollTop();
    const navSize = `${navHeight}px`;
    if (this.style.getPropertyValue('--lv-nav-expanded-height') !== navSize) {
      this.style.setProperty('--lv-nav-expanded-height', navSize);
      // The next header entry reflects the grid row sized from this nav height.
      this.#lvNeedsExpandedHeight = expandedHeight !== null;
    }
    // Keep the natural row height until the folding grid has its exact measurement.
    this.toggleAttribute('data-lv-adaptive-header', true);
    if (expandedHeight !== null) {
      const expandedSize = `${Math.ceil(expandedHeight)}px`;
      if (section.style.getPropertyValue('--lv-expanded-header-height') !== expandedSize)
        section.style.setProperty('--lv-expanded-header-height', expandedSize);
    }
    this.#handleWindowScroll();
  }

  #updateAdaptiveHeader(scrollTop, time) {
    const navigationFocused = this.#lvNav.contains(document.activeElement);
    const keyboardInHeader = this.contains(document.activeElement) && document.activeElement?.matches(':focus-visible');
    const menuOpen = this.#lvNav.querySelector('.lv-nav-disclosure[open]');
    const overlayOpen = Boolean(document.querySelector('dialog[open], .lv-search-inline [data-search-open], #filters-drawer[open]'));
    const browsing = !overlayOpen && (navigationFocused || keyboardInHeader || Boolean(menuOpen));
    const locked = overlayOpen || browsing;
    const next = compactHeaderState(this.#lvScrollState, scrollTop, this.#lvHeaderLead, locked);
    if (locked) {
      next.density = this.#lvDensity;
      next.reveal = browsing ? 1 : this.#lvReveal;
    }
    this.#lvScrollState = next;
    if (this.dataset.scrollDirection !== next.direction) this.dataset.scrollDirection = next.direction;

    const elapsed = this.#lvMotionTime ? Math.min(50, time - this.#lvMotionTime) : 16;
    const blend = 1 - Math.exp(-elapsed / 40);
    const approach = (current, target) => locked || this.#lvReducedMotion.matches || Math.abs(target - current) < .01
      ? target
      : current + (target - current) * blend;
    this.#lvDensity = approach(this.#lvDensity, next.density);
    this.#lvReveal = approach(this.#lvReveal, next.reveal);
    const density = this.#lvDensity.toFixed(4), reveal = this.#lvReveal.toFixed(4);
    if (this.style.getPropertyValue('--lv-header-density') !== density) this.style.setProperty('--lv-header-density', density);
    if (this.style.getPropertyValue('--lv-nav-reveal') !== reveal) this.style.setProperty('--lv-nav-reveal', reveal);
    const folding = this.#lvReveal < 1;
    if (this.#lvNav.inert !== folding) {
      this.#lvNav.inert = folding;
      this.#lvNav.toggleAttribute('data-lv-nav-folding', folding);
    }

    const moving = this.#lvDensity !== next.density || this.#lvReveal !== next.reveal;
    this.#lvMotionTime = moving ? time : 0;
    if (moving) this.#handleWindowScroll();
  }

  #connectAdaptiveHeader() {
    if (!this.matches('[data-lv-navigation][data-lv-compact-enabled="true"][sticky="always"]') || window.Shopify?.designMode) return;
    this.#lvNav = this.querySelector('.header__row--top .lv-desktop-navigation:has(.lv-department-nav)');
    if (!this.#lvNav) return;
    this.#lvNeedsExpandedHeight = true;
    this.#resizeObserver.observe(this.#lvNav, { box: 'border-box' });
    this.#lvHeaderListeners = new AbortController();
    const { signal } = this.#lvHeaderListeners;
    for (const type of ['focusin', 'focusout', 'toggle', 'close']) {
      document.addEventListener(type, this.#handleWindowScroll, { capture: true, signal });
    }
  }

  connectedCallback() {
    super.connectedCallback();
    this.#connectAdaptiveHeader();
    this.#resizeObserver.observe(this, { box: 'border-box' });
    if (this.refs.headerRowTop) this.#resizeObserver.observe(this.refs.headerRowTop, { box: 'border-box' });
    this.addEventListener('overflowMinimum', this.#handleOverflowMinimum);

    const stickyMode = this.getAttribute('sticky');
    if (stickyMode) {
      this.#observeStickyPosition(stickyMode === 'always');

      if (stickyMode === 'scroll-up' || stickyMode === 'always') {
        this.#scrollContainer = getScrollEventTarget();
        this.#scrollContainer.addEventListener('scroll', this.#handleWindowScroll, { passive: true });
      }

      scrollContainerMediaQuery.addEventListener('change', this.#handleBreakpointChange);
    }
  }

  disconnectedCallback() {
    super.disconnectedCallback();
    this.#lvHeaderListeners?.abort();
    this.#lvMeasuredHeaderHeight = null;
    this.#lvMeasuredNavHeight = null;
    this.#lvNeedsExpandedHeight = false;
    if (this.#lvNav) {
      this.#lvNav.inert = false;
      this.#lvNav.removeAttribute('data-lv-nav-folding');
      this.#lvNav = null;
    }
    this.#lvScrollState = null;
    this.#lvScrollTop = null;
    this.#lvDensity = 0;
    this.#lvReveal = 1;
    this.removeAttribute('data-lv-adaptive-header');
    this.style.removeProperty('--lv-header-density');
    this.style.removeProperty('--lv-nav-reveal');
    this.style.removeProperty('--lv-nav-expanded-height');
    this.parentElement?.style.removeProperty('--lv-expanded-header-height');
    this.#resizeObserver.disconnect();
    this.#intersectionObserver?.disconnect();
    this.#intersectionObserver = null;
    this.removeEventListener('overflowMinimum', this.#handleOverflowMinimum);
    scrollContainerMediaQuery.removeEventListener('change', this.#handleBreakpointChange);
    this.#scrollContainer?.removeEventListener('scroll', this.#handleWindowScroll);
    this.#scrollContainer = null;
    if (this.#scrollRafId !== null) {
      cancelAnimationFrame(this.#scrollRafId);
      this.#scrollRafId = null;
    }
    document.body.style.setProperty('--header-height', '0px');
  }
}

if (!customElements.get('header-component')) {
  customElements.define('header-component', HeaderComponent);
}

// Anchor the shopify-account dialog to the bottom of the account button itself.
document.addEventListener(
  'open',
  (event) => {
    const { target } = event;
    if (!(target instanceof HTMLElement) || !target.matches('shopify-account')) return;

    const bottom = Math.max(0, Math.round(target.getBoundingClientRect().bottom));
    target.style.setProperty('--account-dialog-top', `${bottom}px`);
  },
  true
);

onDocumentLoaded(() => {
  const headerGroup = document.querySelector('#header-group');

  // Restore only a fresh back/forward document; native bfcache preserves the rail.
  const mobileRail = () => [...(headerGroup?.querySelectorAll('[data-lv-navigation] :is(.lv-department-nav, .menu-list--mobile .menu-list__scroll-container)') || [])].find(rail => rail.clientWidth && rail.scrollWidth > rail.clientWidth);
  const historyKey = 'lv-header-scroll:' + location.pathname + location.search;
  if (performance.getEntriesByType('navigation')[0]?.type === 'back_forward') {
    const rail = mobileRail();
    if (rail?.clientWidth) try {
      const position = sessionStorage.getItem(historyKey);
      if (position !== null && Number.isFinite(Number(position))) rail.scrollLeft = Number(position);
    } catch { /* storage may be disabled */ }
  }
  window.addEventListener('pagehide', () => {
    const rail = mobileRail();
    if (rail?.clientWidth) try {
      sessionStorage.setItem(historyKey, String(rail.scrollLeft));
    } catch { /* storage may be disabled */ }
  });
});

// First-paint consumers are measured in theme.liquid. Keep the group in sync
// with subsequent changes using the border boxes the browser already computed.
const headerGroup = document.querySelector('#header-group');
if (headerGroup) {
  /** @type {Map<HTMLElement, number>} */
  const heights = new Map();
  /** @type {HTMLElement[]} */
  let sections = [];
  /** @type {HTMLElement | null} */
  let overlay = null;
  let groupFrame = 0;

  const updateGroupHeight = () => {
    let total = overlay ? (heights.get(overlay) ?? 0) : 0;
    for (const section of sections) total += heights.get(section) ?? 0;
    const height = `${total}px`;
    if (document.body.style.getPropertyValue('--header-group-height') !== height) {
      document.body.style.setProperty('--header-group-height', height);
    }
  };
  const resizeObserver = new ResizeObserver((entries) => {
    for (const entry of entries) {
      if (entry.target instanceof HTMLElement && heights.has(entry.target)) {
        heights.set(entry.target, roundedBorderHeight(entry));
      }
    }
    updateGroupHeight();
  });
  const observeGroup = () => {
    sections = Array.from(headerGroup.children).filter((element) => element instanceof HTMLElement);
    const header = headerGroup.querySelector('header-component[transparent]');
    // An absolutely positioned header adds height only when another section follows it.
    overlay = header instanceof HTMLElement && header.parentElement?.nextElementSibling ? header : null;
    const targets = new Set(overlay ? [...sections, overlay] : sections);

    for (const target of heights.keys()) {
      if (targets.has(target)) continue;
      heights.delete(target);
      resizeObserver.unobserve(target);
    }
    for (const target of targets) {
      if (heights.has(target)) continue;
      heights.set(target, 0);
      resizeObserver.observe(target, { box: 'border-box' });
    }
  };

  observeGroup();
  const mutationObserver = new MutationObserver(() => {
    observeGroup();
    // Removing or reordering sections may change the sum without resizing a target.
    if (groupFrame) return;
    groupFrame = requestAnimationFrame(() => {
      groupFrame = 0;
      // If a target was added, let its initial border-box entry arrive first.
      setTimeout(updateGroupHeight, 0);
    });
  });
  mutationObserver.observe(headerGroup, { childList: true });
}
