import { subscribeRail } from './lavishta-frame.js';

class CampaignPagination extends HTMLElement {
  connectedCallback() {
    const track = this.previousElementSibling;
    if (!track?.matches('.lv-home-campaigns__track')) return;

    const gallery = track.parentElement;
    const pause = this.querySelector('[data-lv-campaign-pause]');
    const controller = new AbortController();
    const { signal } = controller;
    const motion = matchMedia('(prefers-reduced-motion: reduce)');
    const designMode = Boolean(window.Shopify?.designMode);
    this.controller = controller;
    const buttons = [...this.querySelectorAll('[data-lv-campaign-dot]')];
    const slides = [...track.children];
    let stops = [];
    let previousWidth;
    let previousMax;
    let active = 0;
    let playing = !motion.matches && !designMode;
    let hovering = false;
    let pauseFocused = false;
    let onscreen = !('IntersectionObserver' in window);

    const go = (index) => {
      const direction = getComputedStyle(track).direction === 'rtl' ? -1 : 1;
      track.scrollTo({
        left: stops[index] * direction,
        behavior: motion.matches ? 'auto' : 'smooth',
      });
    };

    const schedule = () => {
      clearTimeout(this.timer);
      if (!playing || hovering || pauseFocused || !onscreen || document.hidden || stops.length < 2) return;
      this.timer = setTimeout(() => {
        go((active + 1) % stops.length);
        schedule();
      }, 6000);
    };

    const updatePause = () => {
      pause.hidden = designMode || motion.matches;
      pause.setAttribute('aria-label', playing ? 'Pause banner rotation' : 'Play banner rotation');
      pause.toggleAttribute('data-paused', !playing);
    };

    const stop = () => {
      playing = false;
      updatePause();
      schedule();
    };

    buttons.forEach((button, index) => {
      button.addEventListener('click', () => {
        stop();
        go(index);
      }, { signal });
    });

    pause.addEventListener('click', () => {
      playing = !playing;
      pauseFocused = false;
      updatePause();
      schedule();
    }, { signal });

    gallery.addEventListener('focusin', (event) => {
      if (event.target === pause) {
        pauseFocused = true;
        schedule();
      } else stop();
    }, { signal });
    pause.addEventListener('blur', () => {
      pauseFocused = false;
      schedule();
    }, { signal });
    track.addEventListener('pointerdown', stop, { signal, passive: true });
    track.addEventListener('pointerenter', (event) => {
      if (event.pointerType !== 'mouse') return;
      hovering = true;
      schedule();
    }, { signal });
    track.addEventListener('pointerleave', () => {
      hovering = false;
      schedule();
    }, { signal });
    motion.addEventListener('change', stop, { signal });
    document.addEventListener('visibilitychange', schedule, { signal });

    if ('IntersectionObserver' in window) {
      this.visibility = new IntersectionObserver(([entry]) => {
        onscreen = entry.intersectionRatio >= 0.25;
        schedule();
      }, { threshold: 0.25 });
      this.visibility.observe(gallery);
    }

    updatePause();
    this.release = subscribeRail(track, ({ clientWidth, max, scrollLeft }) => {
      if (!slides.length) return;
      // Only the active dot changes during a swipe. Measure the cards on resize.
      const resized = clientWidth !== previousWidth || max !== previousMax;
      if (resized) {
        previousWidth = clientWidth;
        previousMax = max;
        const origin = slides[0].offsetLeft;
        stops = slides.map(slide => Math.min(max, Math.abs(slide.offsetLeft - origin)))
          .filter((stop, index, positions) => index === 0 || stop - positions[index - 1] > 2);
        this.hidden = stops.length < 2;
        buttons.forEach((button, index) => { button.hidden = index >= stops.length; });
      }

      const position = Math.abs(scrollLeft);
      const next = stops.reduce((nearest, stop, index) => (
        Math.abs(stop - position) < Math.abs(stops[nearest] - position) ? index : nearest
      ), 0);
      if (!resized && next === active) return;
      buttons[active]?.removeAttribute('aria-current');
      active = next;
      buttons[active]?.setAttribute('aria-current', 'true');
      schedule();
    }, { children: true });
  }

  disconnectedCallback() {
    this.controller?.abort();
    this.release?.();
    this.visibility?.disconnect();
    clearTimeout(this.timer);
  }
}

if (!customElements.get('lv-campaign-pagination')) {
  customElements.define('lv-campaign-pagination', CampaignPagination);
}
