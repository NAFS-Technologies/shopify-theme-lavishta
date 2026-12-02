const PAGE_WRAPPER_SELECTOR = '.page-wrapper';
const SQUEEZE_MIN_WIDTH = 990;
const SQUEEZE_QUERY = window.matchMedia(`(min-width: ${SQUEEZE_MIN_WIDTH}px)`);

/**
 * Returns the current page scroll container.
 * In the squeeze layout (desktop ≥990px), `.page-wrapper` is the scroll container instead of
 * `document.scrollingElement`. On mobile, the document root scrolls natively so the address bar
 * can hide/show.
 *
 * @returns {Element} The scroll container element
 */
function getScrollContainer() {
  if (SQUEEZE_QUERY.matches) {
    return document.querySelector(PAGE_WRAPPER_SELECTOR) ?? document.scrollingElement ?? document.documentElement;
  }
  return document.scrollingElement ?? document.documentElement;
}

/**
 * Returns the current scroll position of the page scroll container.
 *
 * @returns {number} The scrollTop value
 */
function getScrollTop() {
  return getScrollContainer().scrollTop;
}

/**
 * Scrolls the page scroll container to the specified position.
 *
 * @param {ScrollToOptions} options - The scroll options (top, left, behavior)
 */
function scrollTo(options) {
  getScrollContainer().scrollTo(options);
}

/**
 * Manual scroll restoration for `.page-wrapper` as scroll container.
 *
 * On desktop (≥990px), native restoration targets the document. We store and
 * restore the active wrapper's position through `history.state`.
 *
 * On mobile (<990px), leave native restoration enabled for entries saved on mobile.
 * A history entry saved on desktop has no native document offset to restore.
 *
 * Save: `pagehide` — fires exactly once per navigation, captures the exact scroll position
 * at the moment the user leaves. More accurate than debounced scroll (which can be stale
 * if the user scrolls and immediately clicks a link).
 *
 * Restore: unconditional `pageshow` — Horizon uses cross-document view transitions, so
 * `pageshow` fires on every navigation (both bfcache and fresh loads). `popstate` is not
 * used because it doesn't fire for cross-document back navigation.
 */
let usingWrapper = SQUEEZE_QUERY.matches;
let lastScrollTop = 0;

function syncScrollRestoration() {
  const savedOnWrapper = history.state?.lvScrollOnWrapper === true;
  const restoreManually = (usingWrapper || savedOnWrapper) && document.querySelector(PAGE_WRAPPER_SELECTOR);
  history.scrollRestoration = restoreManually ? 'manual' : 'auto';
}
syncScrollRestoration();

// Responsive CSS can clear an old scroll offset before the media-query
// callback runs. Compare the viewport width directly to ignore those scroll events.
document.addEventListener('scroll', ({ target }) => {
  if ((window.innerWidth >= SQUEEZE_MIN_WIDTH) !== usingWrapper) return;
  if (usingWrapper ? !(target instanceof Element && target.matches(PAGE_WRAPPER_SELECTOR)) : target !== document) return;
  lastScrollTop = getScrollTop();
}, { capture: true, passive: true });

SQUEEZE_QUERY.addEventListener('change', ({ matches }) => {
  if (matches === usingWrapper || matches !== SQUEEZE_QUERY.matches) return;

  const root = document.scrollingElement ?? document.documentElement;
  const wrapper = document.querySelector(PAGE_WRAPPER_SELECTOR);
  usingWrapper = matches;
  syncScrollRestoration();
  if (!wrapper) return;

  const from = matches ? root : wrapper;
  const scrollTop = Math.max(0, from.scrollTop || lastScrollTop);
  restoreSavedScrollTop(scrollTop);
  lastScrollTop = getScrollTop();
});

/**
 * Saves the current scroll position into the current history entry.
 */
function saveScrollPosition(scrollTop = getScrollTop()) {
  try {
    const currentState = typeof history.state === 'object' && history.state !== null ? history.state : {};
    const lvScrollOnWrapper = history.scrollRestoration === 'manual';
    history.replaceState({ ...currentState, scrollTop, lvScrollOnWrapper }, '');
  } catch (_) {
    // replaceState can throw if the state object exceeds the browser's size limit
  }
}

window.addEventListener('pagehide', () => saveScrollPosition());

/**
 * Restores a saved scroll position onto the current scroll container.
 *
 * @param {number} savedScrollTop
 */
function restoreSavedScrollTop(savedScrollTop) {
  if (!Number.isFinite(savedScrollTop) || savedScrollTop < 0) return;

  const container = getScrollContainer();
  const root = document.scrollingElement ?? document.documentElement;
  // The browser can keep a document offset when a narrow history entry returns in the wrapper layout.
  if (container !== root && root.scrollTop) root.scrollTo({ top: 0, behavior: 'instant' });
  const maxScrollTop = Math.max(0, container.scrollHeight - container.clientHeight);
  const targetScrollTop = Math.min(savedScrollTop, maxScrollTop);

  // Use scrollTo with 'instant' to override CSS scroll-behavior: smooth on .page-wrapper
  container.scrollTo({ top: targetScrollTop, behavior: 'instant' });
}

window.addEventListener('pageshow', () => {
  usingWrapper = SQUEEZE_QUERY.matches;
  syncScrollRestoration();
  const { scrollTop, lvScrollOnWrapper } = history.state ?? {};
  if ((usingWrapper || lvScrollOnWrapper) && scrollTop != null && scrollTop !== getScrollTop()) {
    restoreSavedScrollTop(scrollTop);
  }
});

/**
 * Same-document scroll restoration for pushState navigation.
 *
 * `pagehide`/`pageshow` only fire for cross-document navigations. For same-document
 * pushState navigation (filters, pagination), we patch pushState to auto-save scroll
 * position before each new entry, and restore on popstate (back/forward).
 */
const originalPushState = history.pushState.bind(history);
function pushScrollState(state, url, previousScrollTop) {
  saveScrollPosition(previousScrollTop);
  originalPushState(state, '', url);
  syncScrollRestoration();
}
history.pushState = (state, title, url) => {
  saveScrollPosition();
  originalPushState(state, title, url);
  syncScrollRestoration();
};

window.addEventListener('popstate', () => {
  syncScrollRestoration();
  const scrollTop = history.state?.scrollTop;
  if (scrollTop == null) return;

  requestAnimationFrame(() => {
    restoreSavedScrollTop(scrollTop);
  });
});

/**
 * Returns the appropriate target for listening to scroll events.
 * On desktop (≥990px), `.page-wrapper` emits scroll events directly.
 * On mobile, the document root scrolls natively and scroll events bubble to `document`.
 *
 * @returns {EventTarget} The target to call addEventListener('scroll', ...) on
 */
function getScrollEventTarget() {
  if (SQUEEZE_QUERY.matches) {
    return document.querySelector(PAGE_WRAPPER_SELECTOR) ?? document;
  }
  return document;
}

/**
 * Returns the appropriate root for an IntersectionObserver monitoring the scroll container.
 * On desktop (≥990px), `.page-wrapper` must be set as the explicit root.
 * On mobile, `null` uses the viewport root (the IntersectionObserver default).
 *
 * @returns {Element | null} The root option for IntersectionObserver
 */
function getIntersectionRoot() {
  if (SQUEEZE_QUERY.matches) {
    return document.querySelector(PAGE_WRAPPER_SELECTOR) ?? null;
  }
  return null;
}

export {
  getScrollContainer,
  getScrollTop,
  scrollTo,
  getScrollEventTarget,
  getIntersectionRoot,
  pushScrollState,
  restoreSavedScrollTop,
  SQUEEZE_QUERY as scrollContainerMediaQuery,
};
