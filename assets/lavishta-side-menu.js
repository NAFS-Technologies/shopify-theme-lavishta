import { lockScroll, unlockScroll } from '@theme/utilities';
import { brandMatches, edgeGesture } from './lavishta-side-menu-model.js';

const instances = new WeakMap();
const focus = (node) => node?.focus({ preventScroll: true });

export class SideMenu {
  constructor(dialog) {
    this.dialog = dialog;
    this.scroll = dialog.querySelector('[data-lv-sm-scroll]');
    this.readPanels();
    this.backButton = dialog.querySelector('[data-lv-sm-back]');
    this.closeButton = dialog.querySelector('[data-lv-sm-close]');
    this.currentLabel = dialog.querySelector('[data-lv-sm-current]');
    this.stack = [];
    this.active = this.rootPanel;
    this.brandLetter = 'all';
    dialog.addEventListener('click', (event) => this.click(event));
    dialog.addEventListener('keydown', (event) => {
      if (event.key !== 'Escape' || !this.stack.length) return;
      event.preventDefault();
      event.stopPropagation();
      this.back();
    });
    dialog.addEventListener('cancel', (event) => {
      event.preventDefault();
      if (this.stack.length) this.back();
      else this.close();
    });
    dialog.addEventListener('close', () => this.finish());
    dialog.addEventListener('input', (event) => {
      if (event.target !== this.brandSearch) return;
      this.filterBrands();
      this.scroll.scrollTop = 0;
    });
    dialog.addEventListener('touchstart', (event) => this.touchStart(event), { passive: true });
    dialog.addEventListener('touchend', (event) => this.touchEnd(event), { passive: true });
    dialog.addEventListener('touchcancel', () => { this.touch = null; });
    this.filterBrands();
  }

  readPanels() {
    this.panels = [...this.dialog.querySelectorAll('[data-lv-sm-panel]')];
    this.rootPanel = this.dialog.querySelector('[data-lv-sm-root]') || this.panels[0];
    this.brandSearch = this.dialog.querySelector('[data-lv-sm-brand-search]');
    this.featuredBrands = this.dialog.querySelector('[data-lv-sm-featured-brands]');
  }

  get motion() {
    return this.dialog.dataset.motion !== 'false' && !window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  }

  get rtl() { return getComputedStyle(this.dialog).direction === 'rtl'; }

  open(trigger) {
    if (this.dialog.open || this.closing) return;
    // Keep closed drawer panels outside the document until the first open.
    const panels = this.dialog.querySelector('template[data-lv-sm-panels]');
    if (panels) {
      panels.replaceWith(panels.content);
      this.readPanels();
    }
    this.trigger = trigger;
    delete this.dialog.dataset.searchHandoff;
    this.reset();
    try {
      this.dialog.showModal();
      lockScroll(this.dialog);
    } catch { return; }
    this.scroll.scrollTop = 0;
    document.querySelectorAll('.lv-nav-list--desktop details[open]').forEach(item => { item.open = false; });
    this.dialog.dataset.state = 'open';
    this.syncTriggers(true);
    focus(this.closeButton);
    this.dialog.querySelector('[data-lv-menu-recent]')?.render?.();
  }

  syncTriggers(expanded) {
    document.querySelectorAll('[data-lv-dialog="lv-menu-dialog"]').forEach(trigger => {
      trigger.setAttribute('aria-expanded', String(expanded));
    });
  }

  reset() {
    this.stack.forEach(({ trigger }) => trigger.setAttribute('aria-expanded', 'false'));
    this.stack = [];
    this.syncDepth();
    this.show(this.rootPanel.id, 'none', 0);
    if (this.brandSearch) this.brandSearch.value = '';
    this.brandLetter = 'all';
    this.filterBrands();
  }

  syncDepth() {
    const drillDown = this.stack.length > 0;
    this.backButton.hidden = !drillDown;
    this.dialog.toggleAttribute('data-lv-sm-child', drillDown);
  }

  show(id, direction, top = 0) {
    const panel = this.panels.find(item => item.id === id);
    if (!panel) return false;
    this.animation?.cancel();
    this.panels.forEach(item => {
      const hidden = item !== panel;
      if (item.hidden !== hidden) item.hidden = hidden;
    });
    this.active = panel;
    if (id === 'lv-sm-brands') {
      const template = panel.querySelector('[data-lv-sm-vendor-template]');
      if (template) {
        template.replaceWith(template.content);
        this.filterBrands();
      }
    }
    if (this.currentLabel) {
      this.currentLabel.textContent = this.stack.at(-1)?.trigger.textContent.trim() ?? '';
    }
    this.scroll.scrollTop = top;
    if (this.motion && direction !== 'none' && typeof panel.animate === 'function') {
      const multiplier = this.rtl ? -1 : 1;
      const shift = (direction === 'forward' ? 24 : -18) * multiplier;
      this.animation = panel.animate(
        [{ transform: `translateX(${shift}px)` }, { transform: 'translateX(0)' }],
        { duration: 210, easing: 'cubic-bezier(.22,.68,.3,1)' }
      );
    }
    return true;
  }

  push(button) {
    const id = button.dataset.lvSmPush;
    if (!this.panels.some(panel => panel.id === id) || this.stack.some(frame => frame.id === id)) return;
    this.stack.push({ id: this.active.id, top: this.scroll.scrollTop, trigger: button });
    button.setAttribute('aria-expanded', 'true');
    this.syncDepth();
    this.show(id, 'forward');
    focus(this.active.querySelector('h2'));
  }

  back() {
    const frame = this.stack.pop();
    if (!frame) return;
    frame.trigger.setAttribute('aria-expanded', 'false');
    this.syncDepth();
    this.show(frame.id, 'back', frame.top);
    focus(frame.trigger);
  }

  close(immediate = false) {
    if (!this.dialog.open || this.closing) return;
    if (immediate || !this.motion) { this.dialog.close(); this.finish(); return; }
    this.closing = true;
    this.dialog.dataset.state = 'closing';
    // The timeout is a fallback for backgrounded tabs or a cancelled CSS transition.
    const done = () => {
      clearTimeout(this.closeTimer);
      this.dialog.removeEventListener('transitionend', onEnd);
      if (this.dialog.open) this.dialog.close();
      this.finish();
    };
    const onEnd = (event) => { if (event.target === this.dialog && event.propertyName === 'transform') done(); };
    this.dialog.addEventListener('transitionend', onEnd);
    this.closeTimer = setTimeout(done, 280);
    this.closeCleanup = () => { clearTimeout(this.closeTimer); this.dialog.removeEventListener('transitionend', onEnd); };
  }

  finish() {
    if (this.dialog.open) return;
    this.closeCleanup?.();
    this.closeCleanup = null;
    this.animation?.cancel();
    this.closing = false;
    delete this.dialog.dataset.state;
    if (this.dialog.dataset.searchHandoff === 'modal') delete this.dialog.dataset.searchHandoff;
    unlockScroll(this.dialog);
    this.syncTriggers(false);
    if (this.trigger?.isConnected) focus(this.trigger);
    this.trigger = null;
  }

  click(event) {
    if (!(event.target instanceof Element)) return;
    if (this.closing || (this.swipeUntil || 0) > performance.now()) { event.preventDefault(); event.stopPropagation(); return; }
    const target = event.target;
    if (target === this.dialog) {
      const rect = this.dialog.getBoundingClientRect();
      if (event.clientX < rect.left || event.clientX > rect.right || event.clientY < rect.top || event.clientY > rect.bottom) this.close();
      return;
    }
    if (target.closest('[data-lv-sm-close]')) { this.close(); return; }
    if (target.closest('[data-lv-sm-back]')) { this.back(); return; }
    if (target.closest('[data-lv-sm-search]') && event.button === 0 && !event.metaKey && !event.ctrlKey && !event.shiftKey && !event.altKey) {
      const inline = document.querySelector('#header-component predictive-search-component[data-search-inline]');
      const field = inline?.querySelector('[ref="searchInput"]')?.getBoundingClientRect();
      if (typeof inline?.focusSearch === 'function' && field?.width > 0 && field.top >= 0 && field.bottom <= window.innerHeight) {
        event.preventDefault();
        const returnFocus = this.trigger;
        if (this.motion) this.dialog.dataset.searchHandoff = 'inline';
        this.close(true);
        inline.focusSearch({ returnFocus });
        return;
      }

      const search = document.getElementById('search-modal');
      const searchPanel = search?.querySelector('#search-modal-dialog');
      if (typeof search?.showDialog === 'function' && searchPanel && !searchPanel.open) {
        event.preventDefault();
        const returnFocus = this.trigger;
        const animate = this.motion;
        searchPanel.dataset.searchFromSideMenu = animate ? 'animated' : 'instant';
        search.addEventListener('dialog:close', () => {
          if (this.dialog.open && this.closing) {
            this.dialog.close();
            this.finish();
          }
          delete searchPanel.dataset.searchFromSideMenu;
          if (returnFocus?.getClientRects().length) focus(returnFocus);
        }, { once: true });

        if (animate) {
          this.trigger = null;
          this.dialog.dataset.searchHandoff = 'modal';
          search.showDialog({ immediate: true });
          this.close();
        } else {
          this.close(true);
          search.showDialog({ immediate: true });
        }
        return;
      }
    }
    const child = target.closest('[data-lv-sm-push]');
    if (child) { this.push(child); return; }
    const letter = target.closest('[data-lv-sm-letter]');
    if (letter) {
      this.brandLetter = letter.dataset.lvSmLetter;
      this.filterBrands();
      this.scroll.scrollTop = 0;
    }
    // Saved-items uses its existing modal handler, keeping the menu underneath.
  }

  filterBrands() {
    // Keep the full vendor list inert until the Brands panel is first opened.
    if (this.dialog.querySelector('[data-lv-sm-vendor-template]')) return;
    const query = this.brandSearch?.value.trim() || '';
    this.featuredBrands?.toggleAttribute('hidden', Boolean(query) || this.brandLetter !== 'all');
    let count = 0;
    this.dialog.querySelectorAll('[data-lv-sm-brand]').forEach(item => {
      const hidden = !brandMatches(item.dataset.lvSmBrand, query, this.brandLetter);
      if (item.hidden !== hidden) item.hidden = hidden;
      if (!hidden) count++;
    });
    this.dialog.querySelectorAll('[data-lv-sm-letter]').forEach(button => button.setAttribute('aria-pressed', String(button.dataset.lvSmLetter === this.brandLetter)));
    const empty = this.dialog.querySelector('[data-lv-sm-no-brands]');
    if (empty) empty.hidden = count > 0;
  }

  touchStart(event) {
    this.touch = null;
    if (this.dialog.dataset.swipe === 'false' || event.touches.length !== 1 || event.target.closest?.('input, textarea, select, .lv-sm-alphabet, .lv-sm-features')) return;
    const t = event.touches[0], bounds = this.dialog.getBoundingClientRect();
    const x = t.clientX - bounds.left;
    if (x > 32 && x < bounds.width - 32) return;
    this.touch = { x, y: t.clientY, time: performance.now(), id: t.identifier, width: bounds.width, left: bounds.left };
  }

  touchEnd(event) {
    const start = this.touch;
    this.touch = null;
    if (!start) return;
    const t = [...event.changedTouches].find(touch => touch.identifier === start.id);
    if (!t) return;
    const action = edgeGesture(start, { x: t.clientX - start.left, y: t.clientY, time: performance.now() }, start.width, this.stack.length > 0, this.rtl);
    if (action) {
      this.swipeUntil = performance.now() + 400;
      if (action === 'back') this.back();
      else this.close();
    }
  }
}

function initialize(root = document) {
  const dialog = root.querySelector('[data-lv-side-menu]');
  if (dialog && !instances.has(dialog)) {
    const menu = new SideMenu(dialog);
    instances.set(dialog, menu);
    menu.syncTriggers(dialog.open);
  }
}

if (typeof document !== 'undefined') {
  initialize();
  document.addEventListener('shopify:section:load', () => initialize());
  window.addEventListener('resize', () => {
    const dialog = document.getElementById('lv-menu-dialog');
    const menu = instances.get(dialog);
    if (!dialog?.open || menu?.trigger?.getClientRects().length !== 0) return;
    dialog.close();
    menu.finish();
  });
  document.addEventListener('click', (event) => {
    const trigger = event.target.closest?.('[data-lv-dialog="lv-menu-dialog"]');
    if (!trigger || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    const dialog = document.getElementById('lv-menu-dialog');
    const menu = instances.get(dialog);
    if (!menu || typeof dialog.showModal !== 'function') return;
    event.preventDefault();
    event.stopImmediatePropagation();
    menu.open(trigger);
  }, true);
}
