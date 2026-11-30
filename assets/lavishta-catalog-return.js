import { catalogURLKey, catalogReturn, canRestoreAnchor } from './lavishta-shopping-model.js';

export function mountCatalogReturn(doc = document, win = window) {
  const media = win.matchMedia('(max-width: 749px)');
  const result = () => doc.querySelector('results-list');
  if (!result()) return;
  let lastKey = catalogURLKey(win.location.href);
  let active = true;
  const scrollRoot = () => doc.scrollingElement || doc.documentElement;
  doc.addEventListener('click', event => {
    if (!media.matches || event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    const link = event.target.closest?.('a[href]');
    const card = link?.closest('results-list [data-product-id][data-page]');
    if (!card || card.querySelector('product-card') || link.target === '_blank' || link.hasAttribute('download') || link.hasAttribute('data-lv-quick-view')) return;
    const destination = new URL(link.href, win.location.href);
    if (destination.origin !== win.location.origin || !/\/products\/[^/]+\/?$/.test(destination.pathname)) return;
    const next = catalogReturn(win.location.href,card.dataset.productId,Number(card.dataset.page),card.getBoundingClientRect().top);
    if (!next) return;
    try {
      const prior = win.history.state;
      win.history.replaceState({...((prior && typeof prior==='object')?prior:{}), lvCatalogAnchor:next.anchor, scrollTop:scrollRoot().scrollTop},'',next.url);
    } catch { /* Native browser back remains available. */ }
  });
  // Facets intentionally create history entries. Reload actual server results
  // when traversing those entries instead of displaying stale filters.
  const remember = () => { lastKey = catalogURLKey(win.location.href); };
  for (const name of ['shopify:collection:update','shopify:search:update']) {
    doc.addEventListener(name,event => {
      if (!event.target.closest?.('results-list') && !event.target.closest?.('facets-form-component')) return;
      remember();
    });
  }
  win.addEventListener('popstate', () => {
    if (!media.matches || !active) return;
    if (catalogURLKey(win.location.href)!==lastKey) win.location.reload();
  });
  const restore = (event) => {
    if (!media.matches || event?.persisted) { remember(); return; }
    const navigation = win.performance?.getEntriesByType?.('navigation')?.[0];
    if (navigation?.type!=='back_forward') return;
    const anchor=win.history.state?.lvCatalogAnchor;
    if (!canRestoreAnchor(anchor,win.location.href)) return;
    win.requestAnimationFrame(()=>win.requestAnimationFrame(()=>{
      if (!active || !media.matches) return;
      const card=[...(result()?.querySelectorAll('[data-product-id][data-page]')||[])].find(node=>node.dataset.productId===anchor.productId && Number(node.dataset.page)===anchor.page);
      if (!card) return;
      const top=Math.max(0,scrollRoot().scrollTop+card.getBoundingClientRect().top-anchor.offset);
      win.scrollTo({top,behavior:'instant'});
    }));
  };
  win.addEventListener('pageshow',event=>{active=true;restore(event);});
  win.addEventListener('pagehide',()=>{active=false;});
  if (doc.readyState==='complete') restore();
}
if (typeof document !== 'undefined') mountCatalogReturn();
