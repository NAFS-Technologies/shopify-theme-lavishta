class LavishtaRoutineGallery extends HTMLElement {
  #desktop = matchMedia('(min-width: 750px)');
  #reducedMotion = matchMedia('(prefers-reduced-motion: reduce)');
  #controller;
  #observer;
  #track;
  #controls;
  #radios = [];
  #timer;
  #visible = false;
  #focused = false;
  #hovering = false;
  #paused = false;

  connectedCallback() {
    this.#controller = new AbortController();
    const { signal } = this.#controller;
    this.#track = this.querySelector('.lv-routine-gallery__track');
    this.#controls = this.querySelector('.lv-routine-gallery__autoplay');
    this.#radios = [...this.querySelectorAll('.lv-routine-gallery__radio')];
    if (!this.#track) return;

    if (this.hasAttribute('data-expand-on-hover') && this.#radios.length > 1) {
      this.#track.addEventListener('pointermove', this.#expandHoveredPanel, { signal });
    }

    if (this.hasAttribute('data-shopify-editor')) {
      this.addEventListener('shopify:block:select', this.#selectEditorPanel, { signal });
      return;
    }

    if (!this.#controls || this.#radios.length < 2) return;

    this.#observer = new IntersectionObserver(([entry]) => {
      this.#visible = entry.isIntersecting && entry.intersectionRatio >= .25;
      this.#sync();
    }, { threshold: .25 });
    this.#observer.observe(this.#track);

    this.#desktop.addEventListener('change', this.#sync, { signal });
    this.#reducedMotion.addEventListener('change', this.#sync, { signal });
    document.addEventListener('visibilitychange', this.#sync, { signal });
    this.#controls.addEventListener('click', this.#togglePause, { signal });
    this.#track.addEventListener('change', this.#sync, { signal });
    this.#track.addEventListener('focusin', () => {
      this.#focused = true;
      this.#sync();
    }, { signal });
    this.#track.addEventListener('focusout', (event) => {
      this.#focused = this.#track.contains(event.relatedTarget);
      this.#sync();
    }, { signal });
    this.#track.addEventListener('pointerenter', (event) => {
      this.#hovering = event.pointerType === 'mouse';
      this.#sync();
    }, { signal });
    this.#track.addEventListener('pointerleave', () => {
      this.#hovering = false;
      this.#sync();
    }, { signal });
    this.#sync();
  }

  disconnectedCallback() {
    this.#controller?.abort();
    this.#observer?.disconnect();
    clearTimeout(this.#timer);
    this.#visible = false;
    this.#focused = false;
    this.#hovering = false;
  }

  #sync = () => {
    clearTimeout(this.#timer);
    if (!this.isConnected) return;

    const available = this.hasAttribute('data-auto-advance') && this.#desktop.matches && !this.#reducedMotion.matches;
    this.#controls.hidden = !available;
    if (!available || !this.#visible || this.#focused || this.#hovering || this.#paused || document.hidden) return;

    this.#timer = setTimeout(() => {
      const selected = this.#radios.findIndex((radio) => radio.checked);
      this.#radios[(selected + 1) % this.#radios.length].checked = true;
      this.#sync();
    }, 5000);
  };

  #togglePause = () => {
    this.#paused = !this.#paused;
    this.#controls.toggleAttribute('data-paused', this.#paused);
    const { playLabel, pauseLabel } = this.#controls.dataset;
    this.#controls.setAttribute('aria-label', this.#paused ? playLabel : pauseLabel);
    this.#sync();
  };

  #expandHoveredPanel = (event) => {
    if (event.pointerType !== 'mouse' || !this.#desktop.matches || this.#track.querySelector(':focus-visible')) return;

    const panel = event.target.closest?.('[data-routine-panel]');
    const control = panel?.querySelector('.lv-routine-gallery__radio');
    if (control && !control.checked) control.checked = true;
  };

  #selectEditorPanel = (event) => {
    const panel = event.target.closest?.('[data-routine-panel]');
    const control = panel?.querySelector('.lv-routine-gallery__radio');
    if (!control) return;

    control.checked = true;
    if (!this.#desktop.matches) panel.scrollIntoView({ block: 'nearest', inline: 'start' });
  };
}

if (!customElements.get('lv-routine-gallery')) {
  customElements.define('lv-routine-gallery', LavishtaRoutineGallery);
}
