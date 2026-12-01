import { facetMatches } from './lavishta-experience-model.js';
import { campaignActive, nextCampaignDelay } from './lavishta-refinement-model.js';
import { frameTask } from './lavishta-frame.js';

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
    this.track = this.querySelector('[data-lv-announcement-track]');
    this.announcementSet = this.track?.firstElementChild;
    this.tickerResize?.disconnect();
    this.tickerLayout?.cancel();
    this.tickerLayout=frameTask(()=>this.layoutTicker());
    if (this.announcementSet && typeof ResizeObserver === 'function') {
      this.tickerResize = new ResizeObserver(this.tickerLayout);
      this.tickerResize.observe(this.track.parentElement);
      this.tickerResize.observe(this.announcementSet);
    }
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
  disconnectedCallback() {
    this.controller?.abort();
    this.tickerResize?.disconnect();
    this.tickerLayout?.cancel();
    clearTimeout(this.rotation);
    clearTimeout(this.poll);
  }
  eligible() { return this.messages.filter(message => campaignActive(message.dataset.start, message.dataset.end, Date.now())); }
  refresh(reschedule = true) {
    const available = this.eligible();
    const ticker = Boolean(this.track && available.length > 1);
    this.toggleAttribute('data-ticker', ticker);
    const next = this.dataset.singleMessage === 'true' || !available.includes(this.current) ? available[0] || null : this.current;
    const changed = next !== this.current;
    this.current = next;
    const active = document.activeElement;
    const shown = ticker ? available : [this.current];
    const focusExpired = this.messages.some(message => !shown.includes(message) && message.contains(active));
    this.messages.forEach(message => { message.hidden = !shown.includes(message); });
    if (focusExpired && this.current) { const nextFocus = this.current.querySelector('a, button') || this; if (nextFocus === this) this.tabIndex = -1; nextFocus.focus({preventScroll:true}); }
    this.hidden = !this.current && !window.Shopify?.designMode;
    const editor = this.querySelector('[data-lv-bar-editor]');
    if (editor) editor.hidden = Boolean(this.current);
    const multiple = !ticker && available.length > 1 && this.dataset.singleMessage !== 'true';
    if (this.previous) this.previous.hidden = !multiple;
    if (this.next) this.next.hidden = !multiple;
    if (this.pause) {
      this.pause.hidden = this.motion.matches || (!ticker && (!multiple || this.dataset.autoplay !== 'true'));
      this.pause.setAttribute('aria-pressed', String(this.paused));
      this.pause.setAttribute('aria-label', this.paused ? this.pause.dataset.playLabel : this.pause.dataset.pauseLabel);
      const icon = this.pause.querySelector('span');
      const symbol = this.paused ? '▷' : 'Ⅱ';
      if (icon && icon.textContent !== symbol) icon.textContent = symbol;
    }
    this.layoutTicker();
    if (reschedule || changed) this.schedule();
    clearTimeout(this.poll);
    const delay = nextCampaignDelay(this.messages.map(message => ({ start: message.dataset.start, end: message.dataset.end })), Date.now());
    if (delay !== null && !document.hidden) this.poll = setTimeout(() => this.refresh(false), delay);
  }
  layoutTicker() {
    if (!this.track) return;
    const showing = this.hasAttribute('data-ticker') && !this.motion.matches && !window.Shopify?.designMode;
    const width = showing ? Math.ceil(this.announcementSet.getBoundingClientRect().width) : 0;
    const viewport = this.track.parentElement.clientWidth;
    const messages = width ? this.messages.filter(message => !message.hidden) : [];
    // Cap clones even for malformed/very short messages; retain enough
    // content for ordinary viewports while bounding runaway DOM growth.
    const count = width ? Math.min(24,Math.ceil(viewport / width) + 1) : 0;
    const same = this.tickerCount === count && messages.length === this.tickerMessages?.length &&
      messages.every((message, index) => message === this.tickerMessages[index]);
    if (!same) {
      this.track.querySelectorAll('[data-lv-announcement-copy]').forEach(copy => copy.remove());
      for (let index = 0; index < count; index++) {
        const copy = document.createElement('div');
        copy.className = this.announcementSet.className;
        copy.dataset.lvAnnouncementCopy = '';
        copy.setAttribute('aria-hidden', 'true');
        for (const message of messages) {
          const item = document.createElement('div');
          const content = message.firstElementChild.cloneNode(true);
          if (content instanceof HTMLAnchorElement) content.tabIndex = -1;
          item.append(content);
          copy.append(item);
        }
        this.track.append(copy);
      }
      this.tickerCount = count;
      this.tickerMessages = messages;
    }
    const direction = getComputedStyle(this).direction === 'rtl' ? 1 : -1;
    this.style.setProperty('--lv-announcement-shift', (direction * width) + 'px');
    this.style.setProperty('--lv-announcement-duration', Math.max(14, width / 45) + 's');
    this.toggleAttribute('data-ticker-ready', Boolean(width));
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
    this.toggleAttribute('data-ticker-paused', this.paused || this.hovered || this.focused || document.hidden);
    if (this.hasAttribute('data-ticker') || this.dataset.singleMessage === 'true' || this.dataset.autoplay !== 'true' || this.paused || this.hovered || this.focused || this.motion.matches || document.hidden || window.Shopify?.designMode || this.eligible().length < 2) return;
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
for (const [name, ctor] of [['lv-scheduled-promotions',ScheduledPromotions],['lv-campaign-bar',CampaignBar],['lv-facet-search',FacetSearch],['lv-search-shortcuts',SearchShortcuts],['lv-campaign-shortcut',CampaignShortcut]]) {
  if (!customElements.get(name)) customElements.define(name, ctor);
}
