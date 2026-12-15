import { catalogURLKey, catalogReturn, canRestoreAnchor } from './lavishta-shopping-model.js';
import { getScrollTop, scrollTo } from '@theme/scroll-container';

export function mountCatalogReturn(doc = document, win = window) {
  const result = () => doc.querySelector('results-list');
  const facets = () => result()?.querySelector('facets-form-component');
  if (!result()) return;
  let lastKey = catalogURLKey(win.location.href);
  let active = true;
  doc.addEventListener('click', event => {
    if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    const link = event.target?.closest?.('a[href]');
    if (!link || (link.target && link.target !== '_self') || link.hasAttribute('download') || link.hasAttribute('data-lv-quick-view')) return;
    const destination = new URL(link.href, win.location.href);
    if (destination.origin !== win.location.origin) return;
    if (destination.pathname === win.location.pathname && link.closest('results-list .lv-page-catalog-shortcuts')) {
      const form = facets();
      if (typeof form?.updateFiltersByURL === 'function') {
        event.preventDefault();
        form.updateFiltersByURL(destination.href);
      }
      return;
    }
    const card = link.closest('results-list [data-product-id][data-page]');
    if (!card || card.querySelector('product-card') || !/\/products\/[^/]+\/?$/.test(destination.pathname)) return;
    const next = catalogReturn(win.location.href,card.dataset.productId,Number(card.dataset.page),card.getBoundingClientRect().top);
    if (!next) return;
    try {
      const prior = win.history.state;
      win.history.replaceState({...((prior && typeof prior==='object')?prior:{}), lvCatalogAnchor:next.anchor, scrollTop:getScrollTop()},'',next.url);
    } catch { /* Native browser back remains available. */ }
  });
  // Reapply history selections through the same renderer as live controls.
  const remember = () => { lastKey = catalogURLKey(win.location.href); };
  for (const name of ['shopify:collection:update','shopify:search:update']) {
    doc.addEventListener(name,event => {
      if (!event.target.closest?.('results-list') && !event.target.closest?.('facets-form-component')) return;
      remember();
    });
  }
  win.addEventListener('popstate', () => {
    const key = catalogURLKey(win.location.href);
    if (!active || key === lastKey) return;
    lastKey = key;
    const form = facets();
    if (typeof form?.restoreFiltersFromHistory === 'function') form.restoreFiltersFromHistory(win.location.href);
    else win.location.reload();
  });
  const restore = (event) => {
    if (event?.persisted) { remember(); return; }
    const navigation = win.performance?.getEntriesByType?.('navigation')?.[0];
    if (navigation?.type!=='back_forward') return;
    const anchor=win.history.state?.lvCatalogAnchor;
    if (!canRestoreAnchor(anchor,win.location.href)) return;
    win.requestAnimationFrame(()=>win.requestAnimationFrame(()=>{
      if (!active) return;
      const card=[...(result()?.querySelectorAll('[data-product-id][data-page]')||[])].find(node=>node.dataset.productId===anchor.productId && Number(node.dataset.page)===anchor.page);
      if (!card) return;
      const top=Math.max(0,getScrollTop()+card.getBoundingClientRect().top-anchor.offset);
      scrollTo({top,behavior:'instant'});
    }));
  };
  win.addEventListener('pageshow',event=>{active=true;restore(event);});
  win.addEventListener('pagehide',()=>{active=false;});
  if (doc.readyState==='complete') restore();
}
function revealCatalogFocus({ target }) {
  const grid = target.closest?.('results-list .product-grid');
  if (!grid || !target.matches(':focus-visible')) return;

  const toolbar = grid.closest('results-list')?.querySelector('.lv-facet-toolbar');
  // Native focus scrolling does not account for controls covered by sticky content.
  const reposition = (attempts) => requestAnimationFrame(() => {
    if (document.activeElement !== target) return;

    const headerBottom = document.getElementById('header-component')?.getBoundingClientRect().bottom ?? 0;
    const focusRect = target.getBoundingClientRect();
    const toolbarRect = toolbar?.getBoundingClientRect();
    const overlapsToolbar = toolbarRect && toolbarRect.top < focusRect.bottom && toolbarRect.bottom > focusRect.top;
    const clearance = Math.max(0, headerBottom, overlapsToolbar ? toolbarRect.bottom : 0);
    const offset = focusRect.top - clearance - 6;
    const scrollTop = getScrollTop();
    if (offset < 0 && scrollTop > 0) {
      scrollTo({ top: Math.max(0, scrollTop + offset), behavior: 'instant' });
    }
    if (attempts > 1) reposition(attempts - 1);
  });
  reposition(3);
}

function mountCompareMode() {
  const comparing = () => document.body.hasAttribute('data-lv-comparing');
  const setCompareMode = (enabled) => {
    document.body.toggleAttribute('data-lv-comparing', enabled);
    document.querySelectorAll('[data-lv-compare-mode]').forEach(button => button.setAttribute('aria-pressed', String(enabled)));
    document.querySelectorAll('.lv-compare-instruction').forEach(note => { note.hidden = !enabled; });
    document.dispatchEvent(new Event('lv:compare-mode-change'));
  };
  const closeCompareMode = (preview) => {
    const destination = preview.closest('results-list, .lv-page-catalog-results')?.querySelector('[data-lv-compare-mode], #ResultsList');
    setCompareMode(false);
    destination?.focus({ preventScroll: true });
  };
  document.addEventListener('click', (event) => {
    const close = event.target.closest?.('[data-lv-compare-preview-close]');
    if (close) closeCompareMode(close.closest('lv-compare-preview'));
    if (event.target.closest?.('[data-lv-compare-mode]')) setCompareMode(!comparing());
    const browse = event.target.closest?.('[data-lv-compare-browse]');
    if (!browse || event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    const toolbar = [...document.querySelectorAll('[data-lv-compare-mode]')].find(button => button.getClientRects().length);
    const dialog = browse.closest('dialog[open]');
    if (!toolbar || !dialog || document.querySelectorAll('dialog[open]').length > 1) return;
    event.preventDefault();
    setCompareMode(true);
    dialog.addEventListener('close', () => toolbar.focus(), { once: true });
    dialog.close();
  });
  document.addEventListener('keydown', (event) => {
    const preview = event.target.closest?.('lv-compare-preview');
    if (event.key !== 'Escape' || event.defaultPrevented || !preview) return;
    event.preventDefault();
    closeCompareMode(preview);
  });
  const syncCompareMode = () => setCompareMode(comparing());
  if (new URLSearchParams(window.location.search).get('compare') === '1' && document.querySelector('[data-lv-compare-mode]')) {
    setCompareMode(true);
  }
  document.addEventListener('shopify:section:load', syncCompareMode);
  for (const type of ['shopify:collection:update', 'shopify:search:update']) {
    document.addEventListener(type, event => {
      Promise.resolve(event.promise).then(syncCompareMode).catch(() => {});
    });
  }
}

if (typeof document !== 'undefined') {
  mountCatalogReturn();
  mountCompareMode();
  document.addEventListener('focusin', revealCatalogFocus);
}
