import { subscribeRail } from './lavishta-frame.js';

class CampaignPagination extends HTMLElement {
  connectedCallback() {
    const track = this.previousElementSibling;
    if (!track?.matches('.lv-home-campaigns__track')) return;

    const controller = new AbortController();
    this.controller = controller;
    const buttons = [...this.querySelectorAll('button')];
    const slides = [...track.children];
    let stops = [];

    buttons.forEach((button, index) => {
      button.addEventListener('click', () => {
        const direction = getComputedStyle(track).direction === 'rtl' ? -1 : 1;
        track.scrollTo({
          left: stops[index] * direction,
          behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth',
        });
      }, { signal: controller.signal });
    });

    this.release = subscribeRail(track, ({ max, scrollLeft }) => {
      const origin = slides[0].offsetLeft;
      stops = slides.map(slide => Math.min(max, Math.abs(slide.offsetLeft - origin)))
        .filter((stop, index, positions) => index === 0 || stop - positions[index - 1] > 2);

      const position = Math.abs(scrollLeft);
      const active = stops.reduce((nearest, stop, index) => (
        Math.abs(stop - position) < Math.abs(stops[nearest] - position) ? index : nearest
      ), 0);

      this.hidden = stops.length < 2;
      buttons.forEach((button, index) => {
        button.hidden = index >= stops.length;
        button.setAttribute('aria-current', String(index === active));
      });
    }, { children: true });
  }

  disconnectedCallback() {
    this.controller?.abort();
    this.release?.();
  }
}

if (!customElements.get('lv-campaign-pagination')) {
  customElements.define('lv-campaign-pagination', CampaignPagination);
}
