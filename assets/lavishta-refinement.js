import { campaignDeadline, remainingUnits } from './lavishta-refinement-model.js';
import { getIntersectionRoot, getScrollEventTarget, getScrollTop, scrollContainerMediaQuery } from '@theme/scroll-container';

let timer;
function updateDeadlines() {
  const sections = document.querySelectorAll('[data-lv-deadline]');
  let active = false;
  for (const section of sections) {
    const end = campaignDeadline(section.dataset.lvDeadline);
    const remaining = remainingUnits(end, Date.now());
    const clock = section.querySelector('[data-lv-deadline-clock]');
    if (!remaining) {
      section.hidden = !window.Shopify?.designMode;
      if (clock) clock.hidden = true;
      continue;
    }
    active = true;
    if (section.hidden) section.hidden = false;
    if (clock) {
      if (clock.hidden) clock.hidden = false;
      clock.querySelectorAll('[data-lv-deadline-unit]').forEach((node, index) => {
        const value = String(remaining[index]).padStart(2, '0');
        if (node.textContent !== value) node.textContent = value;
      });
    }
  }
  clearTimeout(timer);
  if (active && !document.hidden) timer = setTimeout(updateDeadlines, 1000);
}
updateDeadlines();
document.addEventListener('shopify:section:load', updateDeadlines);
document.addEventListener('shopify:section:unload', () => queueMicrotask(updateDeadlines));
document.addEventListener('visibilitychange', updateDeadlines);

// Pause other videos when a shopper starts playing one. Never autoplay.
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

function observeStorefrontReveals() {
  const roots = document.querySelectorAll('.page-wrapper > :is(main, footer)');
  const revealed = new WeakSet();
  const pending = new Set();
  const observed = new Set();
  const active = new Map();
  let intersections;
  let frame;

  const clear = (element) => {
    active.get(element)?.abort();
    active.delete(element);
    element.removeAttribute('data-lv-entering');
    element.style.removeProperty('--lv-store-reveal-delay');
  };

  function reveal(entries, observer) {
    const groups = new Map();
    for (const { target, isIntersecting } of entries) {
      if (!isIntersecting) continue;
      observer.unobserve(target);
      observed.delete(target);
      if (!target.isConnected || !motionEnabled() || target.closest('[hidden], [inert], [aria-hidden="true"]')) continue;
      revealed.add(target);
      if (target.matches(':focus-within') || target.hasAttribute('data-lv-entering')) continue;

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
      target.style.setProperty('--lv-store-reveal-delay', `${Math.min(order, 3) * 100}ms`);
      target.setAttribute('data-lv-entering', '');
    }
  }

  function register(element) {
    if (revealed.has(element) || observed.has(element) ||
        element.closest('[hidden], [inert], [aria-hidden="true"], .lv-home-hero--immersive') ||
        element.parentElement?.closest('[data-lv-reveal]')) return;
    const rect = element.getBoundingClientRect();
    if (!rect.width || !rect.height) return;
    // Content already painted at the top of the viewport must not dim when scripts arrive.
    if (rect.top < window.innerHeight * .78 && rect.bottom > 0 && rect.left < window.innerWidth && rect.right > 0) {
      revealed.add(element);
      return;
    }
    observed.add(element);
    intersections.observe(element);
  }

  function collect(root) {
    if (root.matches(revealTargets)) register(root);
    root.querySelectorAll(revealTargets).forEach(register);
  }

  const changes = new MutationObserver((records) => {
    for (const record of records) {
      if (record.type === 'attributes' && !record.target.hidden) pending.add(record.target);
      for (const node of record.addedNodes) if (node instanceof HTMLElement) pending.add(node);
    }
    if (records.some((record) => record.removedNodes.length)) {
      for (const element of observed) {
        if (element.isConnected) continue;
        intersections.unobserve(element);
        observed.delete(element);
      }
      for (const element of active.keys()) if (!element.isConnected) clear(element);
    }
    if (!pending.size || frame) return;
    frame = requestAnimationFrame(() => {
      frame = undefined;
      const roots = [...pending].filter(element => element.isConnected);
      pending.clear();
      if (motionEnabled()) for (const element of roots) {
        if (!roots.some(parent => parent !== element && parent.contains(element))) collect(element);
      }
    });
  });

  function sync() {
    intersections?.disconnect();
    observed.clear();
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
      changes.observe(root, { childList: true, subtree: true, attributes: true, attributeFilter: ['hidden'] });
    }
  }

  sync();
  motionPreference?.addEventListener('change', sync);
  scrollContainerMediaQuery.addEventListener('change', sync);
}

if ('IntersectionObserver' in window && document.body.dataset.lvMotion === 'true' && !window.Shopify?.designMode) {
  observeStorefrontReveals();
}

function moveHomeWordmark() {
  const wordmark = document.querySelector('.lv-home-hero--immersive .lv-home-hero__wordmark');
  const header = document.querySelector('#header-component[data-lv-navigation][transparent][sticky="always"]');
  if (!wordmark || !header) return;

  const compact = window.matchMedia('(max-width: 767px)');
  const direction = getComputedStyle(wordmark).direction === 'rtl' ? -1 : 1;
  const style = wordmark.style;
  const body = document.body;
  let lastPosition = -1;
  let frame;
  let scrollTarget;
  let desktopTravel = 0;

  function measure() {
    // Locate the untransformed wordmark start before measuring the distance to the compact logo.
    const offsetParent = wordmark.offsetParent?.getBoundingClientRect();
    if (offsetParent) {
      const edge = direction === 1
        ? offsetParent.left + wordmark.offsetLeft
        : window.innerWidth - offsetParent.left - wordmark.offsetLeft - wordmark.offsetWidth;
      desktopTravel = Math.max(0, window.innerWidth / 2 - edge - wordmark.offsetWidth * .12);
    }
    lastPosition = -1;
    update();
  }

  function update() {
    frame = undefined;
    const enabled = motionEnabled();
    const handoff = compact.matches ? 175 : 300;
    const position = enabled ? Math.max(0, Math.min(getScrollTop(), handoff + 35)) : 0;
    body.toggleAttribute('data-lv-home-logo-motion', enabled);
    body.toggleAttribute('data-lv-home-logo-morph', enabled && position > 1 && position < handoff);
    if (position === lastPosition) return;
    lastPosition = position;
    if (position < 2) {
      style.removeProperty('--lv-store-logo-scale');
      style.removeProperty('--lv-store-logo-x');
      style.removeProperty('--lv-store-logo-y');
      style.removeProperty('--lv-store-logo-opacity');
      return;
    }

    const factor = compact.matches ? Math.min(position / 190, 1) : Math.min(position / 328, 1);
    const inset = compact.matches ? Math.min(position * .18, 26) : desktopTravel * factor;
    const lift = compact.matches
      ? Math.min(position, 45) * .16 + Math.max(position - 45, 0) * .23
      : Math.min(position, 50) * .46 + Math.max(Math.min(position, 100) - 50, 0) * .22 + Math.max(position - 100, 0) * .025;
    style.setProperty('--lv-store-logo-scale', String(1 - factor * (compact.matches ? .474 : .8)));
    style.setProperty('--lv-store-logo-x', `${inset * direction}px`);
    style.setProperty('--lv-store-logo-y', `${position - lift}px`);
    style.setProperty('--lv-store-logo-opacity', position < handoff ? '1' : '0');
  }

  function schedule() {
    if (!frame) frame = requestAnimationFrame(update);
  }

  function bindScroll() {
    scrollTarget?.removeEventListener('scroll', schedule);
    scrollTarget = getScrollEventTarget();
    scrollTarget.addEventListener('scroll', schedule, { passive: true });
    measure();
  }

  scrollContainerMediaQuery.addEventListener('change', bindScroll);
  window.addEventListener('resize', measure, { passive: true });
  window.addEventListener('pageshow', measure);
  motionPreference?.addEventListener('change', measure);
  document.fonts?.ready.then(measure);
  bindScroll();
}

if (document.body.dataset.lvMotion === 'true' && !window.Shopify?.designMode) moveHomeWordmark();
