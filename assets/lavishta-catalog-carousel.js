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
    let copies = [];
    let travel = 0;
    let direction = 1;
    let frame = 0;
    let refreshFrame = 0;
    let positionFrame = 0;
    let overflow;
    let visible = false;
    let paused = playback.hasAttribute('data-paused');
    let hovering = rail.matches(':hover');
    let focused = rail.matches(':focus-within');

    const scrollDistance = () => travel && !paused ? travel : (overflow ??= rail.scrollWidth - rail.clientWidth);

    const update = () => {
      if (positionFrame) return;
      positionFrame = requestAnimationFrame(() => {
        positionFrame = 0;
        const distance = travel && !touchMotion.matches ? 0 : scrollDistance();
        const hidden = distance <= 2;
        const value = hidden ? 0 : Math.min(100, Math.round(100 * Math.abs(rail.scrollLeft) / distance));
        if (position.hidden !== hidden) position.hidden = hidden;
        if (!hidden && position.valueAsNumber !== value) position.value = String(value);
      });
    };

    const removeCopies = () => {
      for (const copy of copies) copy.remove();
      copies = [];
    };

    const canMove = () => travel && visible && !paused && !document.hidden
      && !focused && (!desktopMotion.matches || !hovering);

    const sync = () => {
      if (!canMove()) {
        cancelAnimationFrame(frame);
        frame = 0;
        return;
      }
      if (frame) return;
      let previous;
      let offset;
      const move = (now) => {
        if (!canMove()) {
          frame = 0;
          return;
        }
        if (previous === undefined) {
          offset = Math.abs(rail.scrollLeft);
        } else {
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
      update();
      sync();
    };

    const refresh = () => {
      refreshFrame = 0;
      const style = getComputedStyle(rail);
      direction = style.direction === 'rtl' ? -1 : 1;
      const itemWidth = originals[0]?.getBoundingClientRect().width ?? 0;
      const gap = Number.parseFloat(style.columnGap) || 0;
      const distance = (itemWidth + gap) * originals.length;
      const autoplay = document.body.dataset.lvMotion !== 'false'
        && (desktopMotion.matches || touchMotion.matches)
        && !window.Shopify?.designMode;
      const previousTravel = travel;
      travel = autoplay && originals.length > 1 ? distance : 0;
      const needed = travel > 0 ? Math.ceil((rail.clientWidth + gap) / travel) : 0;
      const rebuild = needed * originals.length !== copies.length;
      const offset = rebuild ? Math.abs(rail.scrollLeft) : 0;
      overflow = undefined;
      rail.toggleAttribute('data-lv-catalog-marquee', Boolean(travel));
      if (rebuild) {
        removeCopies();
        for (let index = 0; index < needed; index += 1) {
          for (const item of originals) {
            const copy = item.cloneNode(true);
            copy.dataset.lvCatalogCopy = '';
            copy.setAttribute('aria-hidden', 'true');
            copy.querySelector('a')?.setAttribute('tabindex', '-1');
            copies.push(copy);
          }
        }
        if (copies.length) rail.append(...copies);
        rail.scrollLeft = direction * (distance > 0 ? offset % distance : offset);
      }
      if (playback.hidden !== !travel) playback.hidden = !travel;
      if (rebuild || previousTravel !== travel) {
        cancelAnimationFrame(frame);
        frame = 0;
      }
      update();
      sync();
    };
    const scheduleRefresh = () => {
      if (!refreshFrame) refreshFrame = requestAnimationFrame(refresh);
    };

    rail.addEventListener('scroll', () => { if (!position.hidden) update(); }, { passive: true, signal });
    rail.addEventListener('pointerdown', (event) => {
      if (travel && (event.pointerType === 'touch' || event.pointerType === 'pen')) setPaused(true);
    }, { passive: true, signal });
    rail.addEventListener('mousedown', (event) => {
      if (event.target instanceof Element && event.target.closest('[data-lv-catalog-copy]')) event.preventDefault();
    }, { signal });
    rail.addEventListener('pointerenter', () => { hovering = true; sync(); }, { signal });
    rail.addEventListener('pointerleave', () => { hovering = false; sync(); }, { signal });
    rail.addEventListener('focusin', (event) => {
      focused = true;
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
    rail.addEventListener('focusout', () => queueMicrotask(() => {
      if (signal.aborted) return;
      focused = rail.matches(':focus-within');
      sync();
    }), { signal });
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
    desktopMotion.addEventListener('change', scheduleRefresh, { signal });
    touchMotion.addEventListener('change', scheduleRefresh, { signal });
    document.addEventListener('visibilitychange', sync, { signal });
    const resize = new ResizeObserver(scheduleRefresh);
    resize.observe(rail);
    if (originals.length) resize.observe(originals[0]);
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
      cancelAnimationFrame(refreshFrame);
      cancelAnimationFrame(positionFrame);
      removeCopies();
    };
    refresh();
  }

  disconnectedCallback() {
    this.#disconnect?.();
  }
}

if (!customElements.get('lv-catalog-carousel')) customElements.define('lv-catalog-carousel', LavishtaCatalogCarousel);
