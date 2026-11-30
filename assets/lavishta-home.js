/** Accessible, progressively enhanced storefront merchandising. */
class LavishtaHero extends HTMLElement {
  connectedCallback() {
    if (this.controller) return;
    this.controller = new AbortController();
    const { signal } = this.controller;
    this.track = this.querySelector('[data-lv-hero-track]');
    this.slides = [...this.querySelectorAll('[data-lv-hero-slide]')];
    if (!this.track || !this.slides.length) return;
    this.dots = [...this.querySelectorAll('[data-lv-hero-go]')];
    this.index = 0;
    this.userPaused = false;
    this.hovering = false;
    this.focused = false;
    this.pointerDown = false;
    this.reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
    this.querySelector('[data-lv-hero-controls]')?.removeAttribute('hidden');
    this.setAttribute('data-lv-enhanced', '');
    this.querySelector('[data-lv-hero-previous]')?.addEventListener('click', () => this.move(-1), { signal });
    this.querySelector('[data-lv-hero-next]')?.addEventListener('click', () => this.move(1), { signal });
    this.dots.forEach((dot, index) => dot.addEventListener('click', () => this.go(index), { signal }));
    this.pauseButton = this.querySelector('[data-lv-hero-pause]');
    this.pauseButton?.addEventListener('click', () => {
      this.userPaused = !this.userPaused;
      this.updatePauseButton();
      this.schedule();
    }, { signal });
    this.addEventListener('mouseenter', () => { this.hovering = true; this.schedule(); }, { signal });
    this.addEventListener('mouseleave', () => { this.hovering = false; this.schedule(); }, { signal });
    this.addEventListener('focusin', () => { this.focused = true; this.schedule(); }, { signal });
    this.addEventListener('focusout', (event) => {
      if (!this.contains(event.relatedTarget)) { this.focused = false; this.schedule(); }
    }, { signal });
    this.addEventListener('keydown', (event) => {
      if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) return;
      if (event.target.matches('input, textarea, select')) return;
      event.preventDefault();
      if (event.key === 'Home') this.go(0);
      else if (event.key === 'End') this.go(this.slides.length - 1);
      else {
        const direction = getComputedStyle(this).direction === 'rtl' ? -1 : 1;
        this.move((event.key === 'ArrowRight' ? 1 : -1) * direction);
      }
    }, { signal });
    this.track.addEventListener('scroll', () => {
      cancelAnimationFrame(this.frame);
      this.frame = requestAnimationFrame(() => this.syncIndex());
    }, { passive: true, signal });
    this.track.addEventListener('pointerdown', () => { this.pointerDown = true; this.schedule(); }, { signal });
    document.addEventListener('pointerup', () => { this.pointerDown = false; this.schedule(); }, { signal });
    document.addEventListener('pointercancel', () => { this.pointerDown = false; this.schedule(); }, { signal });
    document.addEventListener('visibilitychange', () => this.schedule(), { signal });
    this.reducedMotion.addEventListener('change', () => {
      this.updatePauseButton();
      this.schedule();
    }, { signal });
    document.addEventListener('shopify:block:select', (event) => {
      const slide = event.target.closest('[data-lv-hero-slide]');
      const index = this.slides.indexOf(slide);
      if (index < 0) return;
      this.userPaused = true;
      this.go(index);
      this.updatePauseButton();
    }, { signal });
    if ('IntersectionObserver' in window) {
      this.observer = new IntersectionObserver(([entry]) => {
        this.offscreen = !entry.isIntersecting || entry.intersectionRatio < 0.15;
        this.schedule();
      }, { threshold: 0.15 });
      this.observer.observe(this);
    }
    if ('ResizeObserver' in window) {
      this.resizeObserver = new ResizeObserver(() => {
        const slide = this.slides[this.index];
        if (!slide) return;
        const offset = slide.getBoundingClientRect().left - this.track.getBoundingClientRect().left;
        if (Math.abs(offset) > 1) this.track.scrollTo({ left: this.track.scrollLeft + offset, behavior: 'instant' });
      });
      this.resizeObserver.observe(this.track);
    }
    this.syncIndex();
    this.updatePauseButton();
    this.schedule();
  }

  disconnectedCallback() {
    this.controller?.abort();
    this.controller = null;
    this.observer?.disconnect();
    this.resizeObserver?.disconnect();
    clearTimeout(this.timer);
    cancelAnimationFrame(this.frame);
  }

  move(direction) {
    this.go((this.index + direction + this.slides.length) % this.slides.length);
  }

  go(index) {
    const slide = this.slides[index];
    if (!slide) return;
    const focusedSlide = this.slides.find((item) => item.contains(document.activeElement));
    if (focusedSlide && focusedSlide !== slide) this.pendingFocus = index;
    const offset = slide.getBoundingClientRect().left - this.track.getBoundingClientRect().left;
    this.track.scrollTo({ left: this.track.scrollLeft + offset, behavior: this.reducedMotion.matches ? 'auto' : 'smooth' });
    this.schedule();
  }

  syncIndex() {
    const trackRect = this.track.getBoundingClientRect();
    let nearest = 0;
    let distance = Infinity;
    this.slides.forEach((slide, index) => {
      const nextDistance = Math.abs(slide.getBoundingClientRect().left - trackRect.left);
      if (nextDistance < distance) { nearest = index; distance = nextDistance; }
    });
    const changed = this.index !== nearest;
    this.index = nearest;
    this.slides.forEach((slide, index) => {
      const active = index === nearest;
      slide.inert = !active;
      slide.setAttribute('aria-hidden', String(!active));
      slide.classList.toggle('is-active', active);
    });
    this.dots.forEach((dot, index) => dot.setAttribute('aria-pressed', String(index === nearest)));
    if (this.pendingFocus === nearest) {
      this.slides[nearest].querySelector('a,button,[tabindex="0"]')?.focus({ preventScroll: true });
      this.pendingFocus = null;
    }
    if (changed) this.schedule();
  }

  updatePauseButton() {
    if (!this.pauseButton) return;
    const paused = this.userPaused || this.reducedMotion.matches;
    this.pauseButton.setAttribute('aria-pressed', String(paused));
    this.pauseButton.setAttribute('aria-label', paused ? (this.pauseButton.dataset.playLabel || 'Play slideshow') : (this.pauseButton.dataset.pauseLabel || 'Pause slideshow'));
    this.pauseButton.querySelector('[data-lv-pause-icon]').textContent = paused ? '▷' : 'Ⅱ';
    this.pauseButton.hidden = this.reducedMotion.matches;
  }

  schedule() {
    clearTimeout(this.timer);
    if (this.dataset.autoplay !== 'true' || this.slides.length < 2 || this.userPaused || this.hovering || this.focused || this.pointerDown || this.offscreen || document.hidden || this.reducedMotion.matches || window.Shopify?.designMode) return;
    const interval = Math.max(4000, Number(this.dataset.interval) || 7000);
    this.timer = setTimeout(() => { this.move(1); }, interval);
  }
}

class LavishtaProductTabs extends HTMLElement {
  connectedCallback() {
    if (this.controller) return;
    this.controller = new AbortController();
    const { signal } = this.controller;
    this.tabs = [...this.querySelectorAll('[data-lv-tab]')];
    this.panels = [...this.querySelectorAll('[data-lv-tab-panel]')];
    if (!this.tabs.length) return;
    this.setAttribute('data-lv-enhanced', '');
    if (this.tabs.length > 1) this.querySelector('[data-lv-tabs]')?.removeAttribute('hidden');
    this.tabs.forEach((tab, index) => {
      tab.addEventListener('click', () => this.select(index), { signal });
      tab.addEventListener('keydown', (event) => {
        if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) return;
        event.preventDefault();
        const direction = getComputedStyle(this).direction === 'rtl' ? -1 : 1;
        let next = index;
        if (event.key === 'Home') next = 0;
        else if (event.key === 'End') next = this.tabs.length - 1;
        else next = (index + (event.key === 'ArrowRight' ? 1 : -1) * direction + this.tabs.length) % this.tabs.length;
        this.select(next);
        this.tabs[next].focus();
      }, { signal });
    });
    document.addEventListener('shopify:block:select', (event) => {
      const panel = event.target.closest('[data-lv-tab-panel]');
      const index = this.panels.indexOf(panel);
      if (index >= 0) this.select(index);
    }, { signal });
    this.select(0);
  }

  disconnectedCallback() { this.controller?.abort(); this.controller = null; }

  select(index) {
    const current = this.tabs[index];
    if (!current) return;
    this.tabs.forEach((tab, i) => { tab.setAttribute('aria-selected', String(i === index)); tab.tabIndex = i === index ? 0 : -1; });
    this.panels.forEach((panel) => { panel.hidden = panel.dataset.lvTabPanel !== current.dataset.lvTab; });
  }
}

if (!customElements.get('lv-hero')) customElements.define('lv-hero', LavishtaHero);
if (!customElements.get('lv-product-tabs')) customElements.define('lv-product-tabs', LavishtaProductTabs);
