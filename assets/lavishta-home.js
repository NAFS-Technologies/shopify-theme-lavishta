/** Accessible, progressively enhanced storefront merchandising. */
class LavishtaHero extends HTMLElement {
  connectedCallback() {
    if (this.controller) return;
    this.controller = new AbortController();
    const { signal } = this.controller;
    this.track = this.querySelector('[data-lv-hero-track]');
    this.slides = [...this.querySelectorAll('[data-lv-hero-slide]')];
    if (!this.track || !this.slides.length) return;
    this.pendingSlide = null;
    this.shownIndex = undefined;
    this.stops = null;
    this.resizeObserver = null;
    this.fade = this.dataset.lvHeroEffect === 'fade' && this.closest('body')?.classList.contains('lv-purevea');
    if (this.fade) {
      this.setAttribute('data-lv-fade', '');
      this.captions = [...this.querySelectorAll('.lv-v6-hero-copy')];
      this.captionHeights = new Map();
      this.clearance = undefined;
      this.observeHeroImages(signal);
    }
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
    if (!this.fade) {
      this.track.addEventListener('scroll', () => {
        if (this.frame) return;
        this.frame = requestAnimationFrame(() => {
          this.frame = 0;
          this.syncIndex();
        });
      }, { passive: true, signal });
    }
    this.track.addEventListener('pointerdown', (event) => {
      this.pointerDown = true;
      if (this.fade && event.pointerType !== 'mouse' && !event.target.closest('a,button,input')) {
        this.swipe = { id: event.pointerId, x: event.clientX, y: event.clientY };
      }
      this.schedule();
    }, { signal });
    const finishGesture = (event) => {
      this.pointerDown = false;
      if (event.type === 'pointerup' && this.swipe && this.swipe.id === event.pointerId) {
        const x = event.clientX - this.swipe.x;
        const y = event.clientY - this.swipe.y;
        if (Math.abs(x) >= 44 && Math.abs(x) > Math.abs(y) * 1.3) {
          const direction = getComputedStyle(this).direction === 'rtl' ? -1 : 1;
          this.move(Math.sign(-x) * direction);
        }
      }
      this.swipe = null;
      this.schedule();
    };
    document.addEventListener('pointerup', finishGesture, { signal });
    document.addEventListener('pointercancel', finishGesture, { signal });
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
      this.resizeObserver = new ResizeObserver((entries) => {
        if (this.fade) {
          for (const { target, borderBoxSize } of entries) {
            const box = borderBoxSize?.[0] ?? borderBoxSize;
            this.captionHeights.set(target, box ? Math.round(box.blockSize) : target.offsetHeight);
          }
          this.positionControls(this.captionHeights.values());
          return;
        }
        this.stops = null;
        const slide = this.slides[this.index];
        if (!slide) return;
        const offset = slide.getBoundingClientRect().left - this.track.getBoundingClientRect().left;
        if (Math.abs(offset) > 1) this.track.scrollTo({ left: this.track.scrollLeft + offset, behavior: 'instant' });
      });
      if (this.fade) {
        for (const caption of this.captions) this.resizeObserver.observe(caption, { box: 'border-box' });
      } else this.resizeObserver.observe(this.track);
    }
    if (this.fade) {
      if (!this.resizeObserver) this.positionControls(this.captions.map(caption => caption.offsetHeight));
      this.showSlide(0);
    }
    else this.syncIndex();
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
    this.frame = 0;
  }

  observeHeroImages(signal) {
    const selector = 'img.lv-v6-hero-image, img.lv-home-hero__thumb';
    const lead = this.slides[0]?.querySelector('img.lv-v6-hero-image');
    const warmSlides = () => {
      if (!this.hasAttribute('data-lv-defer-hero-art')) return;
      requestAnimationFrame(() => {
        const warm = () => {
          if (!signal.aborted) this.removeAttribute('data-lv-defer-hero-art');
        };
        if (typeof window.requestIdleCallback === 'function') window.requestIdleCallback(warm, { timeout: 700 });
        else requestAnimationFrame(warm);
      });
    };
    const update = (image) => image.toggleAttribute('data-lv-hero-image-failed', image.complete && image.naturalWidth === 0);
    const onImageEvent = ({ target }) => {
      if (!(target instanceof HTMLImageElement) || !target.matches(selector)) return;
      update(target);
      if (target === lead) warmSlides();
      if (!target.classList.contains('lv-v6-hero-image')) return;
      if (this.slides[this.pendingSlide]?.contains(target)) this.go(this.pendingSlide);
      else if (this.slides[this.index]?.contains(target)) this.schedule();
    };
    this.querySelectorAll(selector).forEach(update);
    this.addEventListener('load', onImageEvent, { capture: true, signal });
    this.addEventListener('error', onImageEvent, { capture: true, signal });
    if (!lead || lead.complete) warmSlides();
  }

  move(direction) {
    this.go(((this.pendingSlide ?? this.index) + direction + this.slides.length) % this.slides.length);
  }

  go(index) {
    const slide = this.slides[index];
    if (!slide) return;
    const image = this.fade && slide.querySelector('img.lv-v6-hero-image');
    if (image && !image.complete) {
      this.pendingSlide = index;
      image.fetchPriority = 'auto';
      image.loading = 'eager';
      this.schedule();
      return;
    }
    this.pendingSlide = null;
    const focusedSlide = this.slides.find((item) => item.contains(document.activeElement));
    if (focusedSlide && focusedSlide !== slide) this.pendingFocus = index;
    if (this.fade) {
      this.showSlide(index);
    } else {
      const offset = slide.getBoundingClientRect().left - this.track.getBoundingClientRect().left;
      this.track.scrollTo({ left: this.track.scrollLeft + offset, behavior: this.reducedMotion.matches ? 'auto' : 'smooth' });
    }
    this.schedule();
  }

  syncIndex() {
    const position = this.track.scrollLeft;
    let stops = this.stops;
    if (!stops) {
      const origin = this.track.getBoundingClientRect().left - position;
      stops = this.slides.map((slide) => slide.getBoundingClientRect().left - origin);
      if (this.resizeObserver) this.stops = stops;
    }
    let nearest = 0;
    let distance = Infinity;
    stops.forEach((stop, index) => {
      const nextDistance = Math.abs(stop - position);
      if (nextDistance < distance) { nearest = index; distance = nextDistance; }
    });
    this.showSlide(nearest);
  }

  showSlide(nearest) {
    const changed = this.index !== nearest;
    this.index = nearest;
    const update = (slide, index) => {
      const active = index === nearest;
      slide.inert = !active;
      slide.setAttribute('aria-hidden', String(!active));
      slide.classList.toggle('is-active', active);
      this.dots[index]?.setAttribute('aria-pressed', String(active));
    };
    if (this.shownIndex === undefined) this.slides.forEach(update);
    else if (this.shownIndex !== nearest) {
      update(this.slides[this.shownIndex], this.shownIndex);
      update(this.slides[nearest], nearest);
    }
    this.shownIndex = nearest;
    if (this.pendingFocus === nearest) {
      this.slides[nearest].querySelector('a,button,[tabindex="0"]')?.focus({ preventScroll: true });
      this.pendingFocus = null;
    }
    if (changed) {
      this.setAttribute('data-lv-slide-changed', '');
      this.schedule();
    }
  }

  positionControls(heights) {
    const maxHeight = Math.max(...heights);
    if (!Number.isFinite(maxHeight)) return;
    const clearance = maxHeight + 32;
    if (this.clearance === clearance) return;
    this.clearance = clearance;
    this.style.setProperty('--lv-home-controls-clearance', `${clearance}px`);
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
    const activeImage = this.fade && this.slides[this.index]?.querySelector('.lv-v6-hero-image');
    const waitingForImage = this.pendingSlide != null || (activeImage && !activeImage.complete);
    const paused = this.dataset.autoplay !== 'true' || this.slides.length < 2 || this.userPaused || this.hovering || this.focused || this.pointerDown || this.offscreen || document.hidden || this.reducedMotion.matches || window.Shopify?.designMode || waitingForImage;
    if (this.fade) this.toggleAttribute('data-lv-hero-ticking', !paused);
    if (paused) return;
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
    this.collectionLinks = [...this.querySelectorAll('[data-lv-tab-collection]')];
    this.panels = [...this.querySelectorAll('[data-lv-tab-panel]')];
    this.tabLoads = new Map();
    if (!this.tabs.length) return;
    this.setAttribute('data-lv-enhanced', '');
    if (this.tabs.length < 2) return;
    const tablist = this.querySelector('[data-lv-tabs]');
    tablist?.setAttribute('role', 'tablist');
    tablist?.removeAttribute('hidden');
    this.tabs.forEach((tab, index) => {
      tab.setAttribute('role', 'tab');
      tab.removeAttribute('aria-current');
      const panel = this.panels.find((item) => item.dataset.lvTabPanel === tab.dataset.lvTab);
      if (panel?.id && tab.id) {
        tab.setAttribute('aria-controls', panel.id);
        panel.setAttribute('role', 'tabpanel');
        panel.setAttribute('aria-labelledby', tab.id);
        panel.tabIndex = 0;
      }
      tab.addEventListener('click', (event) => {
        if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
        event.preventDefault();
        this.select(index);
      }, { signal });
      tab.addEventListener('keydown', (event) => {
        if (event.key === ' ' && tab.matches('a')) {
          event.preventDefault();
          this.select(index);
          return;
        }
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
    this.addEventListener('shopify:block:select', (event) => {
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
    const changed = this.activeTab !== undefined && this.activeTab !== current;
    if (changed) this.setAttribute('data-lv-tab-changed', '');
    this.activeTab = current;
    this.collectionLinks.forEach(link => { link.hidden = link.dataset.lvTabCollection !== current.dataset.lvTab; });
    this.tabs.forEach((tab, i) => { tab.setAttribute('aria-selected', String(i === index)); tab.tabIndex = i === index ? 0 : -1; });
    this.panels.forEach((panel) => {
      const active = panel.dataset.lvTabPanel === current.dataset.lvTab;
      if (active) {
        const deferred = panel.querySelector(':scope > template[data-lv-tab-template]');
        if (deferred) deferred.replaceWith(deferred.content);
      }
      panel.inert = !active;
      panel.hidden = !active;
      if (active) this.loadPanel(panel);
    });
    if (changed) this.dispatchEvent(new Event('lv:tab-change', { bubbles: true }));
  }

  async loadPanel(panel) {
    const target = panel.querySelector('[data-lv-tab-url]');
    if (!target || this.tabLoads.has(target)) return;
    const controller = this.controller;
    const { signal } = controller;
    const loads = this.tabLoads;
    const section = target.dataset.lvTabSection;
    if (!['lv-tab-card-fragment','lv-tab-available-fragment','lv-tab-editorial-fragment'].includes(section)) return;
    panel.querySelector('[data-lv-tab-status]')?.remove();
    const status = document.createElement('p');
    status.setAttribute('data-lv-tab-status','');
    status.setAttribute('role','status');
    status.className = 'lv-list-note';
    const placeholders = target.querySelectorAll('[data-lv-tab-placeholder]');
    if (placeholders.length) {
      status.classList.add('visually-hidden');
      for (const placeholder of placeholders) placeholder.hidden = false;
    }
    const bn = document.documentElement.lang.startsWith('bn');
    status.textContent = bn ? 'পণ্য লোড হচ্ছে…' : 'Loading products…';
    target.before(status);
    target.setAttribute('aria-busy','true');
    loads.set(target,true);
    try {
      const url = new URL(target.dataset.lvTabUrl,location.href);
      if (url.origin !== location.origin) throw Error('Invalid collection URL');
      url.searchParams.set('section_id',section);
      const response = await fetch(url,{signal,credentials:'same-origin',headers:{Accept:'text/html'}});
      if (!response.ok || (response.url && new URL(response.url).origin !== location.origin)) throw Error('Collection response unavailable');
      const html = new DOMParser().parseFromString(await response.text(),'text/html');
      const fragment = html.querySelector('[data-lv-tab-fragment]');
      if (!fragment || signal.aborted || controller !== this.controller) throw Error('Collection response unavailable');
      const limit = Math.max(1,Math.min(12,Number(target.dataset.lvTabLimit)||8));
      const nodes = [...fragment.children].slice(0,limit);
      const prefix = panel.id+'-';
      // The same collection can occur in several merchant tabs; scope every
      // form/control ID and reference before adopting server-rendered cards.
      const ids = new Map();
      for (const node of nodes) for (const item of [node,...node.querySelectorAll('[id]')]) {
        if (!item.id) continue;
        ids.set(item.id,prefix+item.id);item.id=prefix+item.id;
      }
      for (const node of nodes) for (const item of [node,...node.querySelectorAll('[for],[form],[aria-controls],[aria-labelledby],[aria-describedby],[aria-owns]')]) {
        for (const attr of ['for','form','aria-controls','aria-labelledby','aria-describedby','aria-owns']) {
          if(item.hasAttribute(attr))item.setAttribute(attr,item.getAttribute(attr).split(/\s+/).map(id=>ids.get(id)||id).join(' '));
        }
      }
      target.replaceChildren(...nodes);
      target.removeAttribute('data-lv-tab-url');
      if (nodes.length) status.remove();
      else {
        status.classList.remove('visually-hidden');
        status.textContent = bn ? 'এই সংগ্রহে কোনো পণ্য নেই।' : 'No products in this collection.';
      }
      this.dispatchEvent(new Event('lv:tab-change',{bubbles:true}));
    } catch (error) {
      if (signal.aborted) {status.remove();return}
      for (const placeholder of placeholders) placeholder.hidden = true;
      status.classList.remove('visually-hidden');
      status.textContent=bn?'পণ্য লোড করা যায়নি। ':'Products could not be loaded. ';
      const retry=document.createElement('button');retry.type='button';retry.className='lv-text-link';retry.textContent=bn?'আবার চেষ্টা করুন':'Try again';
      retry.addEventListener('click',()=>{status.remove();this.loadPanel(panel)},{once:true,signal});
      const link=document.createElement('a');link.className='lv-text-link';link.href=target.dataset.lvTabUrl;link.textContent=bn?' সংগ্রহ দেখুন':' View collection';
      status.append(retry,link);
    } finally {
      loads.delete(target);
      target.removeAttribute('aria-busy');
    }
  }
}

if (!customElements.get('lv-hero')) customElements.define('lv-hero', LavishtaHero);
if (!customElements.get('lv-product-tabs')) customElements.define('lv-product-tabs', LavishtaProductTabs);
