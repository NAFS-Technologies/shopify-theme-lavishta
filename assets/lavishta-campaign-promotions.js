import { campaignActive, nextCampaignDelay } from './lavishta-refinement-model.js';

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

customElements.define('lv-campaign-shortcut', CampaignShortcut);
customElements.define('lv-scheduled-promotions', ScheduledPromotions);
