class LavishtaIngredientCarousel extends HTMLElement {
  connectedCallback() {
    const track = this.querySelector('[data-ingredient-track]');
    const controls = this.querySelector('[data-ingredient-controls]');
    if (!track || !controls || this.controller) return;

    this.controller = new AbortController();
    const { signal } = this.controller;
    const previous = controls.querySelector('[data-ingredient-previous]');
    const next = controls.querySelector('[data-ingredient-next]');
    const motion = window.matchMedia('(prefers-reduced-motion: reduce)');
    const update = () => {
      const range = track.scrollWidth - track.clientWidth;
      const position = Math.abs(track.scrollLeft);
      controls.hidden = range < 2;
      previous.disabled = position < 2;
      next.disabled = range - position < 2;
    };

    for (const [button, distance] of [[previous, -1], [next, 1]]) {
      button.addEventListener('click', () => {
        const direction = getComputedStyle(track).direction === 'rtl' ? -1 : 1;
        const first = track.firstElementChild;
        const gap = Number.parseFloat(getComputedStyle(track).columnGap) || 0;
        track.scrollBy({
          left: distance * direction * (first.getBoundingClientRect().width + gap),
          behavior: motion.matches ? 'instant' : 'smooth',
        });
      }, { signal });
    }

    track.addEventListener('scroll', update, { passive: true, signal });
    this.observer = new ResizeObserver(update);
    this.observer.observe(track);
    update();
  }

  disconnectedCallback() {
    this.controller?.abort();
    this.observer?.disconnect();
    this.controller = null;
  }
}

if (!customElements.get('lv-ingredient-carousel')) {
  customElements.define('lv-ingredient-carousel', LavishtaIngredientCarousel);
}
