import { facetMatches, buildDiscoveryURL, isFinderFilter } from './lavishta-experience-model.js';
import { campaignActive, nextCampaignDelay } from './lavishta-refinement-model.js';

class FacetSearch extends HTMLElement {
  connectedCallback() {
    this.controller?.abort();
    this.controller = new AbortController();
    this.panel = this.closest('facet-inputs-component');
    this.input = this.querySelector('input');
    this.status = this.querySelector('[data-lv-facet-count]');
    if (!this.panel || !this.input) return;
    const { signal } = this.controller;
    this.hidden = false;
    this.input.addEventListener('input', event => { event.stopPropagation(); this.update(); }, { signal });
    this.input.addEventListener('change', event => event.stopPropagation(), { signal });
    this.input.addEventListener('keydown', event => {
      if (event.key === 'Enter') { event.preventDefault(); event.stopPropagation(); }
    }, { signal });
    this.observer = new MutationObserver(records => {
      if (records.some(record => record.target !== this.status && !this.status?.contains(record.target))) this.update();
    });
    this.observer.observe(this.panel, { childList: true, subtree: true });
    this.update();
  }
  disconnectedCallback() {
    this.controller?.abort();
    this.observer?.disconnect();
    this.panel?.classList.remove('lv-facet-searching');
    this.panel?.querySelectorAll('[data-lv-facet-match]').forEach(item => delete item.dataset.lvFacetMatch);
  }
  update() {
    const query = this.input.value.trim();
    const rows = [...this.panel.querySelectorAll('[data-lv-facet-label]')];
    this.panel.classList.toggle('lv-facet-searching', Boolean(query));
    let count = 0;
    for (const row of rows) {
      const match = facetMatches(row.dataset.lvFacetLabel, query);
      if (query) row.dataset.lvFacetMatch = String(match);
      else delete row.dataset.lvFacetMatch;
      if (match) count++;
    }
    if (this.status) {
      const message = query ? (this.dataset.countPattern || '__COUNT__ options').replace('__COUNT__', String(count)) : '';
      if (this.status.textContent !== message) this.status.textContent = message;
    }
  }
}

class SearchShortcuts extends HTMLElement {
  connectedCallback() {
    this.controller?.abort();
    this.controller = new AbortController();
    this.input = this.closest('form')?.querySelector('input[type="search"]');
    if (!this.input) return;
    this.input.addEventListener('input', () => this.update(), { signal: this.controller.signal });
    this.input.addEventListener('lv:search-reset', () => this.update(), { signal: this.controller.signal });
    this.closest('dialog')?.addEventListener('close', () => this.update(), { signal: this.controller.signal });
    this.observer = new MutationObserver(() => this.update());
    this.observer.observe(this.closest('form'), { childList: true, subtree: true });
    this.update();
  }
  disconnectedCallback() { this.controller?.abort(); this.observer?.disconnect(); }
  update() { this.hidden = Boolean(this.input?.value.trim()); }
}


// Progressive disclosure retains every selection in the original form / bundle.
// The final purchase or search is always handled by the existing Shopify flow.
function guideSteps(root, panels, signal, { onChange = () => {}, reset = null } = {}) {
  const nav = root.querySelector('[data-lv-steps-nav]');
  if (!nav || panels.length < 2) return;
  const back = nav.querySelector('[data-lv-step-back]');
  const next = nav.querySelector('[data-lv-step-next]');
  const all = nav.querySelector('[data-lv-step-all]');
  const status = nav.querySelector('[data-lv-steps-progress]');
  const stepLinks = [...root.querySelectorAll('[data-lv-step-jump]')];
  const bn = document.documentElement.lang.startsWith('bn');
  const formatStep = new Intl.NumberFormat(bn ? 'bn-BD' : 'en', { useGrouping: false });
  let current = Math.max(0, stepLinks.findIndex(link => link.hash === location.hash));
  let expanded = false;
  const show = (animate = false) => {
    panels.forEach((panel, index) => {
      const active = !expanded && index === current;
      panel.hidden = !expanded && !active;
      panel.toggleAttribute('data-lv-step-enter', animate && active);
    });
    stepLinks.forEach((link, index) => {
      if (!expanded && index === current) link.setAttribute('aria-current', 'step');
      else link.removeAttribute('aria-current');
    });
    back.disabled = expanded || current === 0;
    next.disabled = expanded || current === panels.length - 1;
    all.setAttribute('aria-pressed', String(expanded));
    all.textContent = expanded ? (bn ? 'একটি ধাপ দেখুন' : 'One step at a time') : (bn ? 'সব ধাপ দেখুন' : 'View all steps');
    status.textContent = expanded
      ? (bn ? 'সব ধাপ' : 'All steps')
      : `${bn ? 'ধাপ' : 'Step'} ${formatStep.format(current + 1)} / ${formatStep.format(panels.length)}`;
    onChange(expanded ? null : panels[current]);
  };
  const moveTo = index => {
    const animate = expanded || current !== index;
    current = index;
    expanded = false;
    show(animate);
    const heading = panels[current].querySelector('h3, select, input, a');
    if (!heading) return;
    if (heading.tagName === 'H3') heading.tabIndex = -1;
    heading.focus({ preventScroll: true });

    const { top, bottom } = heading.getBoundingClientRect();
    const headerBottom = document.getElementById('header-component')?.getBoundingClientRect().bottom ?? 0;
    if (top < Math.max(0, headerBottom) || bottom > window.innerHeight) {
      heading.scrollIntoView({ block: 'center', inline: 'nearest', behavior: 'instant' });
    }
  };
  back.addEventListener('click', () => moveTo(Math.max(0, current - 1)), { signal });
  next.addEventListener('click', () => moveTo(Math.min(panels.length - 1, current + 1)), { signal });
  stepLinks.forEach((link, index) => link.addEventListener('click', (event) => {
    if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    event.preventDefault();
    moveTo(index);
  }, { signal }));
  all.addEventListener('click', () => { expanded = !expanded; show(!expanded); }, { signal });
  reset?.addEventListener('reset', () => queueMicrotask(() => { current = 0; expanded = false; show(); }), { signal });
  signal.addEventListener('abort', () => {
    panels.forEach(panel => { panel.hidden = false; panel.removeAttribute('data-lv-step-enter'); });
    stepLinks.forEach(link => link.removeAttribute('aria-current'));
    nav.hidden = true;
    onChange(null);
  }, { once: true });
  nav.hidden = false; show();
}
class RoutineFlow extends HTMLElement {
  connectedCallback() {
    this.controller?.abort(); this.controller = new AbortController();
    if (!this.hasAttribute('data-lv-editor')) guideSteps(this, [...this.querySelectorAll('[data-lv-step]')], this.controller.signal);
  }
  disconnectedCallback() { this.controller?.abort(); }
}

class DiscoveryFinder extends HTMLElement {
  connectedCallback() {
    this.controller?.abort();
    this.controller = new AbortController();
    const { signal } = this.controller;
    const form = this.querySelector('form');
    if (!form) return;
    if (form.hidden && this.hasAttribute('data-lv-load-filters')) {
      this.loadFilters(form, signal);
    } else {
      this.bindForm(form, signal);
    }
  }
  disconnectedCallback() { this.controller?.abort(); }
  async loadFilters(form, signal) {
    const loading = this.querySelector('[data-lv-finder-loading]');
    if (loading) loading.hidden = false;
    try {
      const url = new URL(form.action, location.origin);
      if (url.origin !== location.origin) return;
      url.searchParams.set('section_id', 'lv-finder');
      const response = await fetch(url, { signal });
      if (!response.ok) return;
      const html = new DOMParser().parseFromString(await response.text(), 'text/html');
      if (signal.aborted) return;

      const fields = [...html.querySelectorAll('.lv-finder__fields select')]
        .filter(select => isFinderFilter(select.name,this.dataset.mode,this.dataset.showBrand === 'true'))
        .map(select => select.closest('label'));
      const budget = this.dataset.showBudget === 'true' ? html.querySelector('[data-lv-budget-input]') : null;
      if (budget) fields.push(budget.closest('label'));
      if (!fields.length) return;

      form.querySelector('.lv-finder__fields').replaceChildren(...fields);
      const max = budget ? Number(budget.max) : 0;
      form.querySelectorAll('[data-lv-budget]').forEach(button => {
        if (Number(button.dataset.lvBudget) > max) button.remove();
      });
      if (!form.querySelector('[data-lv-budget]')) form.querySelector('.lv-finder__budgets')?.remove();

      form.hidden = false;
      const fallback = this.querySelector('[data-lv-finder-fallback]');
      if (fallback !== document.activeElement) fallback?.remove();
      this.bindForm(form, signal);
    } catch { /* Keep the collection link available when filters cannot load. */ }
    finally {
      if (loading && !signal.aborted) loading.hidden = true;
    }
  }
  bindForm(form, signal) {
    form.addEventListener('submit', event => {
      try {
        const url = buildDiscoveryURL(form.action, new FormData(form), location.origin);
        event.preventDefault();
        location.assign(url);
      } catch { /* The native GET form is the fallback. */ }
    }, { signal });
    const budget = form.querySelector('[data-lv-budget-input]');
    const shortcuts = [...form.querySelectorAll('[data-lv-budget]')];
    form.querySelector('.lv-finder__budgets')?.removeAttribute('hidden');
    const updateBudget = () => shortcuts.forEach(button => button.setAttribute('aria-pressed', String(budget?.value === button.dataset.lvBudget)));
    shortcuts.forEach(button => button.addEventListener('click', () => { if (budget) { budget.value = button.dataset.lvBudget; updateBudget(); } }, { signal }));
    budget?.addEventListener('input', updateBudget, { signal });
    form.addEventListener('reset', () => queueMicrotask(updateBudget), { signal });
    if (this.hasAttribute('data-lv-guided')) {
      const budgets = form.querySelector('.lv-finder__budgets');
      guideSteps(form, [...form.querySelectorAll('.lv-finder__fields > .lv-finder-field')], signal, { reset: form, onChange: panel => { if (budgets) budgets.hidden = Boolean(panel && !panel.contains(budget)); } });
    }
  }
}

class CampaignShortcut extends HTMLElement {
  connectedCallback() {
    this.controller?.abort();
    this.controller = new AbortController();
    const key = 'lv-shortcut:' + this.dataset.key;
    try { if (sessionStorage.getItem(key) === 'dismissed') return; } catch { /* optional storage */ }
    this.hidden = false;
    this.querySelector('button')?.addEventListener('click', () => {
      this.hidden = true;
      try { sessionStorage.setItem(key, 'dismissed'); } catch { /* optional storage */ }
    }, { signal: this.controller.signal });
  }
  disconnectedCallback() { this.controller?.abort(); }
}
class CampaignBar extends HTMLElement {
  connectedCallback() {
    this.controller?.abort();
    clearTimeout(this.rotation);
    clearTimeout(this.poll);
    this.controller = new AbortController();
    const { signal } = this.controller;
    this.messages = [...this.querySelectorAll('[data-lv-bar-message]')];
    this.previous = this.querySelector('[data-lv-bar-prev]');
    this.next = this.querySelector('[data-lv-bar-next]');
    this.pause = this.querySelector('[data-lv-bar-pause]');
    this.current = null;
    this.paused = false;
    this.hovered = false;
    this.focused = false;
    this.motion = window.matchMedia('(prefers-reduced-motion: reduce)');
    this.previous?.addEventListener('click', () => this.move(-1), { signal });
    this.next?.addEventListener('click', () => this.move(1), { signal });
    this.pause?.addEventListener('click', () => { this.paused = !this.paused; this.refresh(); }, { signal });
    this.addEventListener('pointerenter', () => { this.hovered = true; this.schedule(); }, { signal });
    this.addEventListener('pointerleave', () => { this.hovered = false; this.schedule(); }, { signal });
    this.addEventListener('focusin', () => { this.focused = true; this.schedule(); }, { signal });
    this.addEventListener('focusout', event => { if (!this.contains(event.relatedTarget)) { this.focused = false; this.schedule(); } }, { signal });
    document.addEventListener('visibilitychange', () => this.refresh(), { signal });
    this.motion.addEventListener('change', () => this.refresh(), { signal });
    window.addEventListener('pageshow', () => this.refresh(), { signal });
    this.refresh();
  }
  disconnectedCallback() { this.controller?.abort(); clearTimeout(this.rotation); clearTimeout(this.poll); }
  eligible() { return this.messages.filter(message => campaignActive(message.dataset.start, message.dataset.end, Date.now())); }
  refresh(reschedule = true) {
    const available = this.eligible();
    const next = this.dataset.singleMessage === 'true' || !available.includes(this.current) ? available[0] || null : this.current;
    const changed = next !== this.current;
    this.current = next;
    const active = document.activeElement;
    const focusExpired = this.messages.some(message => message !== this.current && message.contains(active));
    this.messages.forEach(message => { message.hidden = message !== this.current; });
    if (focusExpired && this.current) { const nextFocus = this.current.querySelector('a, button') || this; if (nextFocus === this) this.tabIndex = -1; nextFocus.focus({preventScroll:true}); }
    this.hidden = !this.current && !window.Shopify?.designMode;
    const editor = this.querySelector('[data-lv-bar-editor]');
    if (editor) editor.hidden = Boolean(this.current);
    const multiple = available.length > 1 && this.dataset.singleMessage !== 'true';
    if (this.previous) this.previous.hidden = !multiple;
    if (this.next) this.next.hidden = !multiple;
    if (this.pause) {
      this.pause.hidden = !multiple || this.dataset.autoplay !== 'true' || this.motion.matches;
      this.pause.setAttribute('aria-pressed', String(this.paused));
      this.pause.setAttribute('aria-label', this.paused ? this.pause.dataset.playLabel : this.pause.dataset.pauseLabel);
      const icon = this.pause.querySelector('span');
      const symbol = this.paused ? '▷' : 'Ⅱ';
      if (icon && icon.textContent !== symbol) icon.textContent = symbol;
    }
    if (reschedule || changed) this.schedule();
    clearTimeout(this.poll);
    const delay = nextCampaignDelay(this.messages.map(message => ({ start: message.dataset.start, end: message.dataset.end })), Date.now());
    if (delay !== null && !document.hidden) this.poll = setTimeout(() => this.refresh(false), delay);
  }
  move(delta) {
    if (this.dataset.singleMessage === 'true') return;
    const available = this.eligible();
    if (!available.length) { this.refresh(); return; }
    this.current = available[(Math.max(0, available.indexOf(this.current)) + delta + available.length) % available.length];
    this.refresh();
  }
  schedule() {
    clearTimeout(this.rotation);
    if (this.dataset.singleMessage === 'true' || this.dataset.autoplay !== 'true' || this.paused || this.hovered || this.focused || this.motion.matches || document.hidden || window.Shopify?.designMode || this.eligible().length < 2) return;
    this.rotation = setTimeout(() => this.move(1), Math.max(5000, Number(this.dataset.interval) || 8000));
  }
}
class ScheduledPromotions extends HTMLElement {
  connectedCallback() {
    this.controller?.abort();
    clearTimeout(this.timer);
    this.controller = new AbortController();
    const { signal } = this.controller;
    document.addEventListener('visibilitychange', () => this.refresh(), { signal });
    window.addEventListener('pageshow', () => this.refresh(), { signal });
    this.refresh();
  }
  disconnectedCallback() { this.controller?.abort(); clearTimeout(this.timer); }
  refresh() {
    const now = Date.now();
    const designMode = Boolean(window.Shopify?.designMode);
    let active = 0;
    for (const tile of this.querySelectorAll('[data-lv-promo-tile]')) {
      const visible = campaignActive(tile.dataset.lvPromoStart, tile.dataset.lvPromoEnd, now);
      tile.hidden = !visible && !designMode;
      if (visible) active++;
    }
    this.hidden = active === 0 && !designMode;
    clearTimeout(this.timer);
    const windows = [...this.querySelectorAll('[data-lv-promo-tile]')].map(tile => ({ start: tile.dataset.lvPromoStart, end: tile.dataset.lvPromoEnd }));
    const delay = nextCampaignDelay(windows, now);
    if (delay !== null && !document.hidden) this.timer = setTimeout(() => this.refresh(), delay);
  }
}
for (const [name, ctor] of [['lv-routine-flow',RoutineFlow],['lv-scheduled-promotions',ScheduledPromotions],['lv-campaign-bar',CampaignBar],['lv-facet-search',FacetSearch],['lv-search-shortcuts',SearchShortcuts],['lv-discovery-finder',DiscoveryFinder],['lv-campaign-shortcut',CampaignShortcut]]) {
  if (!customElements.get(name)) customElements.define(name, ctor);
}
