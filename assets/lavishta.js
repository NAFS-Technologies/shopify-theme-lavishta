/** Small progressive enhancements around Horizon's native storefront. */
import { backdropClick, plainClick, releasePanel, showPanel } from './lavishta-dialog.js';

const desktopMenuSelector = '.lv-nav-list--desktop > li > .lv-nav-disclosure';
const hoverMenus = new WeakSet();
const hoverTimers = new WeakMap();
const hasEditorialHeader = document.body.classList.contains('lv-purevea');
const desktopMenuMedia = window.matchMedia(hasEditorialHeader ? '(min-width: 992px) and (hover: hover) and (pointer: fine)' : '(min-width: 750px)');

document.addEventListener('click', (event) => {
  const target = event.target instanceof Element ? event.target : null;
  if (!target) return;
  if (target.closest('a') && !plainClick(event)) return;
  const trigger = target.closest('[data-lv-dialog]');
  if (trigger) {
    const dialog = document.getElementById(trigger.dataset.lvDialog);
    if (dialog?.matches('dialog[data-lv-native-dialog]') && showPanel(dialog, trigger)) {
      event.preventDefault();
      (dialog.querySelector('[data-lv-dialog-close]') || dialog.querySelector('input, button, a'))?.focus({ preventScroll: true });
    }
  }
  const close = target.closest('[data-lv-dialog-close]');
  if (close) close.closest('dialog[open]')?.close();
  if (target.matches('dialog[data-lv-native-dialog][open]') && backdropClick(event, target)) target.close();
  const search = target.closest('[data-lv-search]');
  if (search) {
    const modal = document.querySelector('#search-modal');
    if (typeof modal?.showDialog === 'function') { event.preventDefault(); modal.showDialog(); }
  }
  const cart = target.closest('[data-lv-cart]');
  if (cart) {
    const drawer = document.querySelector('theme-drawer#cart-drawer');
    if (typeof drawer?.open === 'function') { event.preventDefault(); drawer.open(); }
  }
  const menu = target.closest(desktopMenuSelector);
  if (menu && target.closest('summary') === menu.firstElementChild && hoverMenus.has(menu)) {
    event.preventDefault();
    hoverMenus.delete(menu);
  }
  if (!menu) {
    document.querySelectorAll(`${desktopMenuSelector}[open]`).forEach((item) => { item.open = false; });
  }
});

document.addEventListener('keydown', (event) => {
  const target = event.target instanceof Element ? event.target : null;
  const menu = target?.closest(desktopMenuSelector);
  if (event.key === 'ArrowDown' && menu?.firstElementChild === target) {
    event.preventDefault();
    clearTimeout(hoverTimers.get(menu));
    hoverMenus.delete(menu);
    menu.open = true;
    menu.querySelector('.lv-mega-panel :is(a, summary)')?.focus();
  }
  if (event.key !== 'Escape' || target?.closest('dialog[open]')) return;
  const disclosure = target?.closest('details[open]');
  if (menu && disclosure && menu.contains(disclosure)) {
    event.preventDefault();
    disclosure.open = false;
    disclosure.firstElementChild?.focus({ preventScroll: true });
    return;
  }
  document.querySelectorAll(`${desktopMenuSelector}[open]`).forEach((item) => {
    item.open = false;
  });
});

document.addEventListener('toggle', (event) => {
  const details = event.target;
  if (!(details instanceof HTMLDetailsElement) || !details.matches(desktopMenuSelector)) return;
  if (!details.open) {
    hoverMenus.delete(details);
    return;
  }
  details.closest('ul')?.querySelectorAll(':scope > li > details[open]').forEach((other) => { if (other !== details) other.open = false; });
}, true);

function handleDesktopMenuHover(event) {
  const menu = event.target;
  if (!desktopMenuMedia.matches || event.pointerType !== 'mouse' || !(menu instanceof HTMLDetailsElement) || !menu.matches(desktopMenuSelector)) return;
  clearTimeout(hoverTimers.get(menu));

  if (event.type === 'pointerenter' && !menu.open) {
    hoverTimers.set(menu, setTimeout(() => {
      const focusedMenu = document.activeElement?.closest(desktopMenuSelector);
      if (menu.open || (focusedMenu?.open && focusedMenu !== menu)) return;
      if (menu.closest('header-component')?.querySelector('[data-search-inline][data-search-open]')) return;
      hoverMenus.add(menu);
      menu.open = true;
    }, 90));
  } else if (event.type === 'pointerleave' && hoverMenus.has(menu)) {
    hoverTimers.set(menu, setTimeout(() => {
      if (hoverMenus.has(menu) && !menu.contains(document.activeElement)) menu.open = false;
    }, 160));
  }
}

document.addEventListener('pointerenter', handleDesktopMenuHover, true);
document.addEventListener('pointerleave', handleDesktopMenuHover, true);

desktopMenuMedia.addEventListener('change', ({ matches }) => {
  if (matches) return;
  document.querySelectorAll(desktopMenuSelector).forEach((menu) => {
    clearTimeout(hoverTimers.get(menu));
    menu.open = false;
  });
});

document.addEventListener('focusout', (event) => {
  const menu = event.target instanceof Element ? event.target.closest(desktopMenuSelector) : null;
  if (!menu) return;
  if (!desktopMenuMedia.matches && !event.relatedTarget) {
    const mobile = window.matchMedia('(max-width: 749px)').matches;
    const tab = mobile && document.querySelector('.lv-mobile-bar [data-lv-dialog="lv-menu-dialog"]');
    (tab || menu.closest('#header-component')?.querySelector('.lv-mobile-menu-trigger button'))?.focus({ preventScroll: true });
  } else if (menu.open && event.relatedTarget instanceof Element && !menu.contains(event.relatedTarget)) {
    menu.open = false;
  }
});

document.addEventListener('close', ({ target }) => {
  if (!target.matches?.('dialog[data-lv-native-dialog]')) return;
  const trigger = releasePanel(target);
  if (trigger?.isConnected) trigger.focus({ preventScroll: true });
}, true);

const categoryPreviewSelection = new WeakMap();
function showCategoryPreview(event) {
  if (!(event.target instanceof Element)) return;
  if (event.type === 'pointerover' && (event.pointerType === 'touch' || !desktopMenuMedia.matches)) return;
  const link = event.target.closest('.lv-mega-department__categories > li > a');
  if (!link || (event.type === 'pointerover' && link.contains(event.relatedTarget))) return;
  const panel = link.closest('.lv-mega-department');
  const feature = panel?.querySelector('[data-lv-category-feature]');
  if (!feature || feature.contains(document.activeElement)) return;
  const template = link.parentElement.querySelector(':scope > template[data-lv-category-preview]') || panel.querySelector('template[data-lv-category-default]');
  if (!template || categoryPreviewSelection.get(feature) === template) return;
  feature.replaceChildren(template.content.cloneNode(true));
  categoryPreviewSelection.set(feature, template);
  const tile = feature.firstElementChild;
  if (tile?.animate && document.body.dataset.lvMotion !== 'false' && !window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
    tile.animate([{ opacity: .45 }, { opacity: 1 }], { duration: 180, easing: 'ease-out' });
  }
}
document.addEventListener('pointerover', showCategoryPreview);
document.addEventListener('focusin', showCategoryPreview);
document.addEventListener('toggle', (event) => {
  if (!(event.target instanceof Element) || !event.target.matches('.lv-nav-disclosure') || event.target.open) return;
  event.target.querySelectorAll('[data-lv-category-feature]').forEach((feature) => {
    const template = feature.parentElement.querySelector('template[data-lv-category-default]');
    if (template && categoryPreviewSelection.has(feature)) feature.replaceChildren(template.content.cloneNode(true));
    categoryPreviewSelection.delete(feature);
  });
}, true);
