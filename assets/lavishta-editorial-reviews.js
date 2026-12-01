import { subscribeRail } from './lavishta-frame.js';

class EditorialCarousel extends HTMLElement {
  connectedCallback() {
    this.cleanup?.();
    this.cancelActivation?.();
    if(!('IntersectionObserver' in window)||window.Shopify?.designMode){this.initialize();return}
    const activation=new AbortController();
    const observer=new IntersectionObserver(entries=>{if(entries.some(entry=>entry.isIntersecting))start()},{rootMargin:'600px 0px'});
    const start=()=>{
      this.cancelActivation?.();
      this.cancelActivation=null;
      if(this.isConnected)this.initialize();
    };
    this.cancelActivation=()=>{observer.disconnect();activation.abort()};
    this.addEventListener('focusin',start,{once:true,signal:activation.signal});
    this.addEventListener('pointerdown',start,{once:true,capture:true,signal:activation.signal});
    observer.observe(this);
  }
  initialize() {
    this.cleanup?.();
    const track = this.querySelector('[data-lv-editorial-track]');
    const controls = this.querySelector('[data-lv-editorial-controls]');
    const slides = Array.from(track?.querySelectorAll('[data-lv-editorial-slide]') || []);
    if (!controls || slides.length < 2) return;

    const prev = controls.querySelector('[data-lv-editorial-prev]');
    const next = controls.querySelector('[data-lv-editorial-next]');
    const dots = Array.from(controls.querySelectorAll('[data-lv-editorial-dot]'));
    const pause = controls.querySelector('[data-lv-editorial-pause]');
    const motion = matchMedia('(prefers-reduced-motion: reduce)');
    const interval = Number(this.dataset.interval);
    const center = this.hasAttribute('data-center-slides');
    const controller = new AbortController();
    const { signal } = controller;
    let timer;
    let visible = !('IntersectionObserver' in window);
    let paused = false;
    let hovering = false;
    let focused = false;
    let active = 0;
    let canMove = false;
    let atEnd = false;

    const slideOffset = () => {
      const bounds = track.getBoundingClientRect();
      if (center) {
        const centerpoint = (bounds.left + bounds.right) / 2;
        return (slide) => {
          const box = slide.getBoundingClientRect();
          return (box.left + box.right) / 2 - centerpoint;
        };
      }
      const style = getComputedStyle(track);
      const padding = parseFloat(style.paddingInlineStart) || 0;
      if (style.direction === 'rtl') {
        return (slide) => slide.getBoundingClientRect().right - bounds.right + padding;
      }
      return (slide) => slide.getBoundingClientRect().left - bounds.left - padding;
    };
    const go = (index, instant = false) => {
      const slide = slides[Math.min(Math.max(index, 0), slides.length - 1)];
      track.scrollBy({ left: slideOffset()(slide), behavior: instant || motion.matches ? 'instant' : 'smooth' });
    };
    const updateTimer = () => {
      clearTimeout(timer);
      if (!pause || motion.matches || !canMove || !visible || paused || hovering || focused || document.hidden) return;
      timer = setTimeout(() => {
        go(atEnd ? 0 : active + 1, atEnd);
        updateTimer();
      }, interval);
    };
    const markPaused = (value) => {
      paused = value;
      if (pause) {
        pause.toggleAttribute('data-paused', value);
        pause.setAttribute('aria-label', value ? pause.dataset.playLabel : pause.dataset.pauseLabel);
      }
      updateTimer();
    };
    const refresh = ({ max, scrollLeft }) => {
      const position = Math.abs(scrollLeft);
      canMove = max > 3;
      atEnd = max - position < 3;
      controls.hidden = !canMove;
      prev.setAttribute('aria-disabled', String(position < 3));
      next.setAttribute('aria-disabled', String(atEnd));
      if (pause) pause.hidden = motion.matches;
      const offset = slideOffset();
      let closest = Infinity;
      slides.forEach((slide, index) => {
        const distance = Math.abs(offset(slide));
        if (distance < closest) {
          closest = distance;
          active = index;
        }
      });
      dots.forEach((dot, index) => {
        if (index === active) dot.setAttribute('aria-current', 'true');
        else dot.removeAttribute('aria-current');
      });
    };

    prev.addEventListener('click', () => {
      if (prev.getAttribute('aria-disabled') === 'true') return;
      markPaused(true);
      go(active - 1);
    }, { signal });
    next.addEventListener('click', () => {
      if (next.getAttribute('aria-disabled') === 'true') return;
      markPaused(true);
      go(active + 1);
    }, { signal });
    dots.forEach((dot, index) => dot.addEventListener('click', () => {
      markPaused(true);
      go(index);
    }, { signal }));
    pause?.addEventListener('click', () => markPaused(!paused), { signal });
    track.addEventListener('pointerdown', () => markPaused(true), { signal, passive: true });
    track.addEventListener('keydown', (event) => {
      if (event.target !== track || !['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) return;
      event.preventDefault();
      const rtl = getComputedStyle(track).direction === 'rtl';
      markPaused(true);
      if (event.key === 'Home') go(0);
      else if (event.key === 'End') go(slides.length - 1);
      else go(active + ((event.key === 'ArrowLeft') === rtl ? 1 : -1));
    }, { signal });
    this.addEventListener('pointerenter', (event) => {
      if (event.pointerType !== 'mouse') return;
      hovering = true;
      updateTimer();
    }, { signal });
    this.addEventListener('pointerleave', () => {
      hovering = false;
      updateTimer();
    }, { signal });
    this.addEventListener('focusin', () => {
      focused = true;
      updateTimer();
    }, { signal });
    this.addEventListener('focusout', (event) => {
      focused = this.contains(event.relatedTarget);
      updateTimer();
    }, { signal });
    this.addEventListener('shopify:block:select', (event) => {
      const index = slides.indexOf(event.target.closest('[data-lv-editorial-slide]'));
      if (index >= 0) go(index, true);
    }, { signal });
    document.addEventListener('visibilitychange', updateTimer, { signal });
    motion.addEventListener('change', () => {
      if (pause) pause.hidden = motion.matches;
      updateTimer();
    }, { signal });

    const observer = 'IntersectionObserver' in window ? new IntersectionObserver(([entry]) => {
      visible = entry.isIntersecting;
      updateTimer();
    }) : null;
    observer?.observe(track);
    const release = subscribeRail(track, (geometry) => {
      const previousCanMove = canMove;
      refresh(geometry);
      if (previousCanMove !== canMove) updateTimer();
    }, { children: true });
    this.cleanup = () => {
      controller.abort();
      observer?.disconnect();
      release();
      clearTimeout(timer);
    };
  }

  disconnectedCallback() {
    this.cancelActivation?.();
    this.cancelActivation=null;
    this.cleanup?.();
  }
}

if (!customElements.get('lv-editorial-carousel')) customElements.define('lv-editorial-carousel', EditorialCarousel);

class CustomerVideos extends HTMLElement {
  connectedCallback() {
    this.controller?.abort();
    this.controller = new AbortController();
    const { signal } = this.controller;
    for (const button of this.querySelectorAll('[data-lv-video-play]')) {
      const video = button.previousElementSibling;
      if (!(video instanceof HTMLVideoElement)) continue;
      if (video.paused && video.currentTime === 0) {
        button.hidden = false;
        video.controls = false;
      }
      button.addEventListener('click', () => {
        const wasFocused = document.activeElement === button;
        button.hidden = true;
        video.controls = true;
        if (wasFocused) video.focus({ preventScroll: true });
        video.play().catch(() => {}); // Native controls remain available to retry.
      }, { signal });
      video.addEventListener('play', () => {
        for (const other of this.querySelectorAll('video')) {
          if (other !== video && !other.paused) other.pause();
        }
      }, { signal });
    }
  }

  disconnectedCallback() {
    this.controller?.abort();
  }
}

if (!customElements.get('lv-customer-videos')) customElements.define('lv-customer-videos', CustomerVideos);
