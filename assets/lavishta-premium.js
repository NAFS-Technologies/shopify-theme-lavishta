import { recentSearches } from './lavishta-premium-model.js';
import { subscribeRail } from './lavishta-frame.js';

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
const campaignRail = '.lv-home-campaigns__track';
const railSelector = campaignRail + ',.lv-product-rail:not([data-lv-home-rail]),.lv-brands__rail:not(.lv-v6-brand-grid),.lv-categories__rail,.lv-video-rail';
function releaseRail(rail) {
  const entry=enhancedRails.get(rail);
  if (!entry) return;
  entry.controller.abort();entry.release?.();
  if (entry.reserved) {
    entry.controls.setAttribute('data-lv-rail-idle', '');
    entry.controls.replaceChildren();
  } else entry.controls?.remove();
  enhancedRails.delete(rail);
}
function enhanceRails(root = document) {
  if (document.body.dataset.lvRailNavigation !== 'true') return;
  for (const rail of enhancedRails.keys()) if (!rail.isConnected || rail.closest('[data-lv-tab-panel][hidden]')) releaseRail(rail);
  root.querySelectorAll(railSelector).forEach(rail => {
    const campaign = rail.matches(campaignRail);
    if ((!railViewport.matches && !campaign) || (campaign && rail.children.length < 2) || enhancedRails.has(rail) || rail.closest('[data-lv-tab-panel][hidden]'))return;
    const controller = new AbortController();
    const {signal} = controller;
    const controlsTarget=rail.parentElement?.querySelector('[data-lv-rail-controls]');
    const adjacent = rail.previousElementSibling;
    const reserved = controlsTarget?.querySelector('[data-lv-rail-reserved]') ||
      (adjacent?.matches('[data-lv-rail-reserved]') ? adjacent : null);
    const controls = reserved || document.createElement('div');
    const cleanup = {controller,release:null,controls,reserved};
    enhancedRails.set(rail,cleanup);
    controls.className='lv-rail-controls';
    const bn=document.documentElement.lang==='bn';
    const prev=document.createElement('button'), next=document.createElement('button');
    for(const [button,label,mark,delta] of [[prev,bn?'আগের পণ্য':campaign?'Previous campaign':'Previous items','‹',-1],[next,bn?'পরের পণ্য':campaign?'Next campaign':'Next items','›',1]]) {
      button.type='button';button.setAttribute('aria-label',label);button.textContent=mark;
      if (rail.id) button.setAttribute('aria-controls', rail.id);
      button.addEventListener('click', () => {
        const stride = campaign ? Math.abs(rail.children[1].offsetLeft - rail.children[0].offsetLeft) : rail.clientWidth * .8;
        rail.scrollBy({left:delta*stride*(getComputedStyle(rail).direction==='rtl'?-1:1),behavior:matchMedia('(prefers-reduced-motion: reduce)').matches?'auto':'smooth'});
      }, {signal});
    }
    controls.append(prev,next);
    if (!reserved) {
      if (controlsTarget) controlsTarget.append(controls);
      else rail.before(controls);
    }
    const update = ({max,scrollLeft}) => {
      const pos = Math.abs(scrollLeft);
      if (reserved) controls.toggleAttribute('data-lv-rail-idle', max < 4);
      else controls.hidden = max < 4;
      prev.disabled = pos < 3;
      next.disabled = max - pos < 3;
    };
    cleanup.release = subscribeRail(rail,update);
  });
}
enhanceRails();
railViewport.addEventListener('change', () => {
  if (railViewport.matches) enhanceRails();
  else for (const rail of enhancedRails.keys()) if (!rail.matches(campaignRail)) releaseRail(rail);
});
document.addEventListener('shopify:section:load',e=>enhanceRails(e.target));
document.addEventListener('lv:tab-change',e=>enhanceRails(e.target));

document.addEventListener('shopify:section:unload',e=>{
  e.target.querySelectorAll(railSelector).forEach(rail=>{
    releaseRail(rail);
  });
});
