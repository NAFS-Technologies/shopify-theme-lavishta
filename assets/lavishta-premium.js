import { recentSearches } from './lavishta-premium-model.js';
import { frameTask } from './lavishta-frame.js';

const historyKey = 'lavishta:session:search-history:v1';
const readHistory = () => { try { return recentSearches(sessionStorage.getItem(historyKey)); } catch { return []; } };
function remember(query) {
  try { sessionStorage.setItem(historyKey, JSON.stringify(recentSearches(sessionStorage.getItem(historyKey), query))); } catch { /* no storage, no history */ }
}

class SearchHistory extends HTMLElement {
  connectedCallback() {
    this.controller?.abort();
    this.controller = new AbortController();
    const {signal} = this.controller;
    this.form = this.closest('form');
    this.input = this.form?.querySelector('input[name="q"]');
    if (!this.form || !this.input) return;
    if (this.dataset.emptyQuery) remember(this.dataset.emptyQuery);
    this.list = this.querySelector('[data-lv-history-list]');
    this.input.addEventListener('input', () => this.refresh(), {signal});
    this.form.addEventListener('lv:search-reset', () => this.refresh(), {signal});
    this.form.addEventListener('submit', () => remember(this.input.value), {signal});
    this.closest('dialog')?.addEventListener('close', () => this.refresh(), {signal});
    this.querySelector('[data-lv-clear-history]')?.addEventListener('click', () => {
      try { sessionStorage.removeItem(historyKey); } catch { /* storage unavailable */ }
      this.input.focus();
      this.refresh();
    }, {signal});
    this.refresh();
  }
  disconnectedCallback() { this.controller?.abort(); }
  refresh() {
    if (!this.list) return;
    const terms = readHistory();
    this.hidden = Boolean(this.input?.value.trim()) || !terms.length;
    if (this.hidden) return;
    const links = terms.map(term => {
      const li = document.createElement('li');
      const anchor = document.createElement('a');
      const url = new URL(this.dataset.searchUrl, location.origin);
      url.searchParams.set('q', term);
      url.searchParams.set('type','product');
      anchor.href = url.pathname + url.search;
      anchor.textContent = term;
      li.append(anchor);
      return li;
    });
    this.list.replaceChildren(...links);
  }
}
class FooterLinks extends HTMLElement {
  connectedCallback() {
    this.controller?.abort();
    this.controller = new AbortController();
    this.media = window.matchMedia('(max-width: 749px)');
    this.media.addEventListener('change', () => this.update(), {signal:this.controller.signal});
    this.update();
  }
  disconnectedCallback(){this.controller?.abort()}
  update() {
    this.querySelectorAll('details.lv-footer-group').forEach(details => {
      details.open = this.dataset.collapse !== 'true' || !this.media.matches;
    });
  }
}
for(const [name,component] of [['lv-search-history',SearchHistory],['lv-footer-links',FooterLinks]]) {
  if(!customElements.get(name))customElements.define(name,component);
}
if (document.querySelector('lv-search-history')) {
  // Record completed GET searches even when native predictive search bypasses the submit event.
  const searchHistory = document.querySelector('lv-search-history');
  const url = new URL(location.href);
  if (url.pathname === new URL(searchHistory.dataset.searchUrl,location.origin).pathname && url.searchParams.has('q')) {
    remember(url.searchParams.get('q'));
  }
}
// Native swipe rails remain scrollable; controls are optional enhancements for mouse/keyboard users.
const enhancedRails = new Map();
const railViewport = window.matchMedia('(min-width: 750px)');
function releaseRail(rail) {
  const entry=enhancedRails.get(rail);
  if (!entry) return;
  entry.controller.abort();entry.schedule?.cancel();entry.resize?.disconnect();entry.controls?.remove();enhancedRails.delete(rail);
}
function enhanceRails(root = document) {
  if (!railViewport.matches || document.body.dataset.lvRailNavigation !== 'true') return;
  for (const rail of enhancedRails.keys()) if (!rail.isConnected) releaseRail(rail);
  root.querySelectorAll('.lv-product-rail,.lv-brands__rail,.lv-categories__rail,.lv-video-rail').forEach(rail => {
    if(enhancedRails.has(rail) || rail.closest('[data-lv-tab-panel][hidden]'))return;
    const controller = new AbortController();
    const {signal} = controller;
    const cleanup = {controller,resize:null,controls:null};
    enhancedRails.set(rail,cleanup);
    const controls=document.createElement('div');
    controls.className='lv-rail-controls';
    cleanup.controls=controls;
    const bn=document.documentElement.lang==='bn';
    const prev=document.createElement('button'), next=document.createElement('button');
    for(const [button,label,mark,delta] of [[prev,bn?'আগের পণ্য':'Previous items','‹',-1],[next,bn?'পরের পণ্য':'Next items','›',1]]) {
      button.type='button';button.setAttribute('aria-label',label);button.textContent=mark;
      button.addEventListener('click',()=>rail.scrollBy({left:delta*rail.clientWidth*.8*(getComputedStyle(rail).direction==='rtl'?-1:1),behavior:matchMedia('(prefers-reduced-motion: reduce)').matches?'auto':'smooth'}),{signal});
    }
    controls.append(prev,next);
    const controlsTarget=rail.parentElement?.querySelector('[data-lv-rail-controls]');
    if(controlsTarget)controlsTarget.append(controls);
    else rail.before(controls);
    const update=()=>{const max=rail.scrollWidth-rail.clientWidth;const pos=Math.abs(rail.scrollLeft);controls.hidden=max<4;prev.disabled=pos<3;next.disabled=max-pos<3;};
    cleanup.schedule = frameTask(update);
    rail.addEventListener('scroll',cleanup.schedule,{passive:true,signal});
    // A shared resize listener is not needed: ResizeObserver is tied to the actual rail.
    if ('ResizeObserver' in window) { cleanup.resize=new ResizeObserver(cleanup.schedule);cleanup.resize.observe(rail); }
    update();
  });
}
enhanceRails();
railViewport.addEventListener('change',()=>{if(railViewport.matches)enhanceRails();else for(const rail of enhancedRails.keys())releaseRail(rail);});
document.addEventListener('shopify:section:load',e=>enhanceRails(e.target));
document.addEventListener('lv:tab-change',e=>enhanceRails(e.target));

document.addEventListener('shopify:section:unload',e=>{
  e.target.querySelectorAll('.lv-product-rail,.lv-brands__rail,.lv-categories__rail,.lv-video-rail').forEach(rail=>{
    releaseRail(rail);
  });
});

/* Comparison is an intentional shopping mode, not an extra control on every card. */
function setCompareMode(enabled) {
  document.body.toggleAttribute('data-lv-comparing', enabled);
  document.querySelectorAll('[data-lv-compare-mode]').forEach(button => button.setAttribute('aria-pressed', String(enabled)));
  document.querySelectorAll('.lv-compare-instruction').forEach(note => { note.hidden = !enabled; });
  document.dispatchEvent(new Event('lv:compare-mode-change'));
}

function closeCompareMode(preview) {
  const results = preview.closest('results-list, .lv-page-catalog-results');
  const destination = results?.querySelector('[data-lv-compare-mode], #ResultsList');
  setCompareMode(false);
  destination?.focus();
}

document.addEventListener('click',event=>{
  const close = event.target.closest?.('[data-lv-compare-preview-close]');
  if (close) {
    closeCompareMode(close.closest('lv-compare-preview'));
    return;
  }
  const button=event.target.closest?.('[data-lv-compare-mode]');
  if(button)setCompareMode(!document.body.hasAttribute('data-lv-comparing'));
});

document.addEventListener('keydown', (event) => {
  const preview = event.target.closest?.('lv-compare-preview');
  if (event.key !== 'Escape' || event.defaultPrevented || !preview) return;
  event.preventDefault();
  closeCompareMode(preview);
});

const syncCompareMode = () => setCompareMode(document.body.hasAttribute('data-lv-comparing'));
document.addEventListener('shopify:section:load', syncCompareMode);
document.addEventListener('shopify:collection:update', (event) => {
  Promise.resolve(event.promise).then(syncCompareMode).catch(() => {});
});
