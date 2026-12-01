import { getScrollContainer, getScrollEventTarget, scrollContainerMediaQuery } from '@theme/scroll-container';

const clampProgress = (distance, height) => Math.min(1, Math.max(0, distance / Math.max(1, height)));

class LavishtaEditorialStack extends HTMLElement {
  connectedCallback() {
    this.cards = Array.from(this.querySelectorAll('[data-lv-story-card]'));
    if (this.cards.length < 2 || window.Shopify?.designMode || document.body.dataset.lvMotion === 'false') return;

    this.controller = new AbortController();
    const { signal } = this.controller;
    this.media = window.matchMedia('(min-width: 768px) and (min-height: 620px) and (prefers-reduced-motion: no-preference)');
    this.media.addEventListener('change', this.updateMode, { signal });
    scrollContainerMediaQuery.addEventListener('change', this.bindScroll, { signal });
    window.addEventListener('resize', this.updateMode, { passive: true, signal });

    this.resizeObserver = new ResizeObserver(this.updateMode);
    this.cards.forEach((card) => this.resizeObserver.observe(card));
    this.bindScroll();
  }

  disconnectedCallback() {
    this.controller?.abort();
    this.observer?.disconnect();
    this.resizeObserver?.disconnect();
    cancelAnimationFrame(this.frame);
    this.frame = 0;
    this.inView = false;
  }

  bindScroll = () => {
    this.scrollTarget?.removeEventListener('scroll', this.schedule);
    this.scrollTarget = getScrollEventTarget();
    this.scrollTarget.addEventListener('scroll', this.schedule, { passive: true, signal: this.controller.signal });
    this.scroller = getScrollContainer();

    this.observer?.disconnect();
    this.observer = new IntersectionObserver(([entry]) => {
      this.inView = entry.isIntersecting;
      this.schedule();
    }, { root: this.scroller === document.scrollingElement ? null : this.scroller, rootMargin: '50% 0px' });
    this.observer.observe(this);
    this.updateMode();
  };

  updateMode = () => {
    this.toggleAttribute('data-lv-layered', this.media.matches);
    if (!this.media.matches) return;

    this.stickyTop = parseFloat(getComputedStyle(this.cards[0]).insetBlockStart);
    const availableHeight = this.scroller.clientHeight - this.stickyTop;
    if (this.cards.some((card) => card.offsetHeight > availableHeight)) {
      this.removeAttribute('data-lv-layered');
      return;
    }
    this.schedule();
  };

  schedule = () => {
    if (this.frame || !this.inView || !this.hasAttribute('data-lv-layered')) return;
    this.frame = requestAnimationFrame(() => {
      this.frame = 0;
      if (this.hasAttribute('data-lv-layered')) this.updateProgress();
    });
  };

  updateProgress() {
    const viewportHeight = this.scroller.clientHeight;
    const positions = this.cards.map((card) => card.getBoundingClientRect());

    this.cards.forEach((card, index) => {
      const current = positions[index];
      const next = positions[index + 1];
      const entry = clampProgress(viewportHeight - current.top, current.height);
      card.style.setProperty('--lv-story-entry', entry);
      if (next) {
        const threshold = Math.min(viewportHeight, this.stickyTop + next.height);
        card.style.setProperty('--lv-story-layer', clampProgress(threshold - next.top, next.height));
      }
    });
  }
}

if (!customElements.get('lv-editorial-stack')) customElements.define('lv-editorial-stack', LavishtaEditorialStack);
