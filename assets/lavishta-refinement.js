import { getIntersectionRoot, scrollContainerMediaQuery } from '@theme/scroll-container';

import { frameTask, outermostElements } from './lavishta-frame.js';

// Only one user-started video plays.
document.addEventListener('play', (event) => {
  if (!(event.target instanceof HTMLVideoElement) || !event.target.matches('.lv-video-tile__video')) return;
  document.querySelectorAll('.lv-video-tile__video').forEach((video) => { if (video !== event.target && !video.paused) video.pause(); });
}, true);

const motionPreference = window.matchMedia?.('(prefers-reduced-motion: reduce)');
const revealTargets = [
  '[data-lv-reveal]',
  '.lv-home-shelf__heading',
  '.lv-section-heading:not(.lv-home-shelf__heading *)',
  '.lv-product-rail :is(.lv-retail-card, .lv-retail-native-card)',
  '.lv-beauty-pairings__grid .lv-retail-card',
  'product-recommendations .lv-retail-native-card',
  '.product-grid:not([product-grid-view="zoom-out"]) > .product-grid__item',
  '.lv-category',
  '.lv-brand',
  '.lv-ingredient',
  '.lv-campaign__copy',
  '.lv-campaign__visual',
  '.lv-store-teaser__copy',
  '.lv-discovery-links__rail > li',
  '.lv-trust-strip__list > li',
  '.lv-lookbook__rail-heading',
  '.lv-lookbook__spotlight-copy',
  '.lv-lookbook__edit-copy',
  '.lv-native-journal__featured > .blog-post-item',
  '.lv-native-journal .blog-posts-container > .blog-post-item',
  '.lv-native-article-related > ul > li',
  '.lv-native-collections .resource-list > .resource-list__item',
  '.lv-purevea-footer__photos > div',
].join(', ');

const motionEnabled = () => (
  document.body.matches('.lv-purevea[data-lv-motion="true"]') &&
  !motionPreference?.matches &&
  !window.Shopify?.designMode
);
const hiddenTarget = '[hidden], [inert], [aria-hidden="true"]';
const excludedTarget = `${hiddenTarget}, .lv-home-hero--immersive`;


function observeStorefrontReveals() {
  const roots = document.querySelectorAll('.page-wrapper > :is(main, footer)');
  const revealed = new WeakSet();
  const pending = new Set();
  const observed = new Set();
  let initialEntries = new WeakSet();
  const active = new Map();
  let intersections;
  let needsCleanup = false;

  const clear = (element) => {
    active.get(element)?.abort();
    active.delete(element);
    element.removeAttribute('data-lv-entering');
    element.style.removeProperty('--lv-store-reveal-delay');
  };

  function reveal(entries, observer) {
    const enabled = motionEnabled();
    const groups = new Map();
    for (const { target, isIntersecting, boundingClientRect: rect, rootBounds } of entries) {
      const firstEntry = initialEntries.delete(target);
      if (!isIntersecting) continue;
      // The only margin is the 10% lead below the viewport.
      const bottom = rootBounds ? rootBounds.top + rootBounds.height / 1.1 : window.innerHeight;
      const initiallyVisible = firstEntry && rect.width && rect.height && rect.top < bottom;
      observer.unobserve(target);
      observed.delete(target);
      if (!target.isConnected || !enabled || target.closest(hiddenTarget)) continue;
      revealed.add(target);
      if (initiallyVisible || target.matches(':focus-within') || target.hasAttribute('data-lv-entering')) continue;

      const group = target.closest('.product-grid, .lv-product-rail, .resource-list, .lv-beauty-pairings__grid, .lv-purevea-footer__photos') || target.parentElement;
      const order = groups.get(group) ?? 0;
      groups.set(group, order + 1);
      const controller = new AbortController();
      const complete = (event) => {
        if (event.target === target && event.animationName === 'lv-store-reveal') clear(target);
      };
      target.addEventListener('animationend', complete, { signal: controller.signal });
      target.addEventListener('animationcancel', complete, { signal: controller.signal });
      target.addEventListener('focusin', () => clear(target), { signal: controller.signal, once: true });
      active.set(target, controller);
      target.style.setProperty('--lv-store-reveal-delay', String(Math.min(order,2)));
      target.setAttribute('data-lv-entering', '');
    }
  }

  function register(element) {
    if (revealed.has(element) || observed.has(element) ||
        element.closest(excludedTarget) ||
        element.parentElement?.closest('[data-lv-reveal]')) return;
    observed.add(element);
    initialEntries.add(element);
    intersections.observe(element);
  }

  function collect(root) {
    if (root.closest(excludedTarget) || root.parentElement?.closest('[data-lv-reveal]')) return;
    if (root.matches(revealTargets)) register(root);
    if (root.firstElementChild && !root.hasAttribute('data-lv-reveal')) root.querySelectorAll(revealTargets).forEach(register);
  }

  const collectChanges = frameTask(() => {
    if (needsCleanup) {
      needsCleanup = false;
      for (const element of observed) {
        if (element.isConnected) continue;
        intersections.unobserve(element);
        observed.delete(element);
      }
      for (const element of active.keys()) if (!element.isConnected) clear(element);
    }
    const roots = outermostElements(pending);
    pending.clear();
    if (motionEnabled()) for (const root of roots) collect(root);
  });

  const changes = new MutationObserver((records) => {
    for (const record of records) {
      if (record.type === 'attributes') {
        if (record.oldValue !== null && !record.target.hidden) pending.add(record.target);
        continue;
      }
      for (const node of record.addedNodes) {
        if (node.nodeType === 1 && node.isConnected) pending.add(node);
      }
      if (!needsCleanup) {
        for (const node of record.removedNodes) {
          if (node.nodeType !== 1 || node.isConnected) continue;
          needsCleanup = true;
          break;
        }
      }
    }
    if (pending.size || needsCleanup) collectChanges();
  });

  function sync() {
    collectChanges.cancel();
    pending.clear();
    needsCleanup = false;
    intersections?.disconnect();
    observed.clear();
    initialEntries = new WeakSet();
    changes.disconnect();
    active.forEach((_, element) => clear(element));
    if (!motionEnabled()) return;
    intersections = new IntersectionObserver(reveal, {
      root: getIntersectionRoot(),
      rootMargin: '0px 0px 10% 0px',
      threshold: .08,
    });
    for (const root of roots) {
      collect(root);
      changes.observe(root, {
        childList: true,
        subtree: true,
        attributes: true,
        attributeFilter: ['hidden'],
        attributeOldValue: true,
      });
    }
  }

  sync();
  motionPreference?.addEventListener('change', sync);
  scrollContainerMediaQuery.addEventListener('change', sync);
}

if ('IntersectionObserver' in window && document.body.dataset.lvMotion === 'true' && !window.Shopify?.designMode) {
  observeStorefrontReveals();
}
