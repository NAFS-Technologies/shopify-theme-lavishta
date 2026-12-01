class LavishtaCatalogCarousel extends HTMLElement {
  #disconnect;

  connectedCallback() {
    this.#disconnect?.();
    const controller = new AbortController();
    const { signal } = controller;
    const rail = this.querySelector('[data-lv-catalog-scroll]');
    const position = this.querySelector('[data-lv-catalog-position]');
    const playback = this.querySelector('[data-lv-catalog-playback]');
    if (!rail || !position || !playback) return;

    const originals = [...rail.children];
    const desktopMotion = window.matchMedia('(min-width: 750px) and (hover: hover) and (pointer: fine) and (prefers-reduced-motion: no-preference)');
    const touchMotion = window.matchMedia('(pointer: coarse) and (prefers-reduced-motion: no-preference)');
    let copies = 0;
    let travel = 0;
    let direction = 1;
    let frame = 0;
    let visible = false;
    let paused = playback.hasAttribute('data-paused');

    const scrollDistance = () => travel > 0 && !paused ? travel : rail.scrollWidth - rail.clientWidth;

    const update = () => {
      if (position.hidden) return;
      const distance = scrollDistance();
      position.value = distance > 2 ? Math.min(100, Math.round(100 * Math.abs(rail.scrollLeft) / distance)) : 0;
    };

    const refreshPosition = () => {
      const distance = scrollDistance();
      position.hidden = distance <= 2 || (travel > 0 && !touchMotion.matches);
      if (!position.hidden) {
        const thumbWidth = position.clientWidth * rail.clientWidth / (rail.clientWidth + distance);
        position.style.setProperty('--lv-category-scroll-thumb', `${Math.round(thumbWidth)}px`);
        update();
      }
    };

    const removeCopies = () => {
      rail.querySelectorAll('[data-lv-catalog-copy]').forEach((copy) => copy.remove());
    };

    const canMove = () => travel && visible && !paused && !document.hidden
      && !rail.matches(':focus-within') && (!desktopMotion.matches || !rail.matches(':hover'));

    const sync = () => {
      if (!canMove()) {
        cancelAnimationFrame(frame);
        frame = 0;
        return;
      }
      if (frame) return;
      let previous;
      let offset = Math.abs(rail.scrollLeft);
      const move = (now) => {
        if (!canMove()) {
          frame = 0;
          return;
        }
        if (previous !== undefined) {
          const speed = touchMotion.matches ? .088 : .035;
          offset = (offset + Math.min(now - previous, 50) * speed) % travel;
          rail.scrollLeft = direction * offset;
        }
        previous = now;
        frame = requestAnimationFrame(move);
      };
      frame = requestAnimationFrame(move);
    };

    const setPaused = (next) => {
      if (paused === next) return;
      paused = next;
      if (!paused && travel) rail.scrollLeft = direction * (Math.abs(rail.scrollLeft) % travel);
      playback.toggleAttribute('data-paused', paused);
      playback.setAttribute('aria-label', paused ? playback.dataset.playLabel : playback.dataset.pauseLabel);
      refreshPosition();
      sync();
    };

    const refresh = () => {
      const style = getComputedStyle(rail);
      direction = style.direction === 'rtl' ? -1 : 1;
      const itemWidth = originals[0]?.getBoundingClientRect().width ?? 0;
      const gap = Number.parseFloat(style.columnGap) || 0;
      const distance = (itemWidth + gap) * originals.length;
      const autoplay = document.body.dataset.lvMotion !== 'false'
        && (desktopMotion.matches || touchMotion.matches)
        && !window.Shopify?.designMode;
      travel = autoplay && originals.length > 1 ? distance : 0;
      rail.toggleAttribute('data-lv-catalog-marquee', Boolean(travel));
      const needed = travel > 0 ? Math.ceil((rail.clientWidth + gap) / travel) : 0;
      if (needed !== copies) {
        let offset = Math.abs(rail.scrollLeft);
        if (distance > 0) offset %= distance;
        removeCopies();
        for (let index = 0; index < needed; index += 1) {
          rail.append(...originals.map((item) => {
            const copy = item.cloneNode(true);
            copy.dataset.lvCatalogCopy = '';
            copy.setAttribute('aria-hidden', 'true');
            copy.querySelector('a')?.setAttribute('tabindex', '-1');
            return copy;
          }));
        }
        copies = needed;
        rail.scrollLeft = direction * offset;
      }
      playback.hidden = !travel;
      refreshPosition();
      sync();
    };

    rail.addEventListener('scroll', update, { passive: true, signal });
    rail.addEventListener('pointerdown', (event) => {
      if (travel && (event.pointerType === 'touch' || event.pointerType === 'pen')) setPaused(true);
    }, { passive: true, signal });
    rail.addEventListener('mousedown', (event) => {
      if (event.target instanceof Element && event.target.closest('[data-lv-catalog-copy]')) event.preventDefault();
    }, { signal });
    rail.addEventListener('pointerenter', sync, { signal });
    rail.addEventListener('pointerleave', sync, { signal });
    rail.addEventListener('focusin', (event) => {
      sync();
      if (!(event.target instanceof HTMLElement)) return;
      const card = event.target.getBoundingClientRect();
      const viewport = rail.getBoundingClientRect();
      if (card.left < viewport.left) {
        rail.scrollBy({ left: card.left - viewport.left, behavior: 'instant' });
      } else if (card.right > viewport.right) {
        rail.scrollBy({ left: card.right - viewport.right, behavior: 'instant' });
      }
    }, { signal });
    rail.addEventListener('focusout', () => queueMicrotask(sync), { signal });
    const pauseForScrubbing = () => {
      if (travel) setPaused(true);
    };
    position.addEventListener('focus', pauseForScrubbing, { signal });
    position.addEventListener('pointerdown', pauseForScrubbing, { passive: true, signal });
    position.addEventListener('input', () => {
      const fraction = position.valueAsNumber / 100;
      pauseForScrubbing();
      rail.scrollLeft = direction * scrollDistance() * fraction;
    }, { signal });
    playback.addEventListener('click', () => {
      if (paused && rail.contains(document.activeElement)) playback.focus({ preventScroll: true });
      setPaused(!paused);
    }, { signal });
    desktopMotion.addEventListener('change', refresh, { signal });
    touchMotion.addEventListener('change', refresh, { signal });
    document.addEventListener('visibilitychange', sync, { signal });
    const resize = new ResizeObserver(refresh);
    resize.observe(rail);
    const view = new IntersectionObserver(([entry]) => {
      visible = entry.isIntersecting;
      sync();
    });
    view.observe(rail);
    this.#disconnect = () => {
      controller.abort();
      resize.disconnect();
      view.disconnect();
      cancelAnimationFrame(frame);
      removeCopies();
    };
    refresh();
  }

  disconnectedCallback() {
    this.#disconnect?.();
  }
}

if (!customElements.get('lv-catalog-carousel')) customElements.define('lv-catalog-carousel', LavishtaCatalogCarousel);
