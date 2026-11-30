import { lockScroll, unlockScroll } from '@theme/utilities';
import { brandMatches, edgeGesture, nextTab } from './lavishta-side-menu-model.js';

const instances = new WeakMap();
const focus = (node) => node?.focus({ preventScroll: true });

export class SideMenu {
  constructor(dialog) {
    this.dialog = dialog;
    this.scroll = dialog.querySelector('[data-lv-sm-scroll]');
    this.tabs = [...dialog.querySelectorAll('[data-lv-sm-tab]')];
    this.panels = [...dialog.querySelectorAll('[data-lv-sm-panel]')];
    this.tablist = dialog.querySelector('[data-lv-sm-tabs]');
    this.backButton = dialog.querySelector('[data-lv-sm-back]');
    this.closeButton = dialog.querySelector('[data-lv-sm-close]');
    this.stack = [];
    this.positions = new Map();
    this.activeTab = this.tabs[0];
    this.active = this.panels.find(panel => panel.id === this.activeTab?.dataset.lvSmTab);
    this.brandLetter = 'all';
    dialog.addEventListener('click', (event) => this.click(event));
    dialog.addEventListener('keydown', (event) => this.keydown(event));
    dialog.addEventListener('cancel', (event) => {
      event.preventDefault();
      if (this.stack.length && window.matchMedia('(max-width: 749px)').matches) this.back();
      else this.close();
    });
    dialog.addEventListener('close', () => this.finish());
    dialog.addEventListener('input', (event) => { if (event.target.matches('[data-lv-sm-brand-search]')) this.filterBrands(); });
    dialog.addEventListener('touchstart', (event) => this.touchStart(event), { passive: true });
    dialog.addEventListener('touchend', (event) => this.touchEnd(event), { passive: true });
    dialog.addEventListener('touchcancel', () => { this.touch = null; });
    this.filterBrands();
  }

  get motion() {
    return this.dialog.dataset.motion !== 'false' && !window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  }

  get rtl() { return getComputedStyle(this.dialog).direction === 'rtl'; }

  open(trigger) {
    if (this.dialog.open || this.closing) return;
    this.trigger = trigger;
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
    this.stack = [];
    this.positions.clear();
    this.activeTab = this.tabs[0];
    this.tabs.forEach(tab => {
      tab.setAttribute('aria-selected', String(tab === this.activeTab));
      tab.tabIndex = tab === this.activeTab ? 0 : -1;
    });
    this.tablist.hidden = false;
    this.backButton.hidden = true;
    this.show(this.activeTab.dataset.lvSmTab, 'none', 0);
    const search = this.dialog.querySelector('[data-lv-sm-brand-search]');
    if (search) search.value = '';
    this.brandLetter = 'all';
    this.filterBrands();
  }

  show(id, direction, top = 0) {
    const panel = this.panels.find(item => item.id === id);
    if (!panel) return false;
    this.animation?.cancel();
    this.panels.forEach(item => { item.hidden = item !== panel; });
    this.active = panel;
    this.scroll.scrollTop = top;
    if (this.motion && direction !== 'none' && typeof panel.animate === 'function') {
      const multiplier = this.rtl ? -1 : 1;
      const shift = direction === 'forward' ? 38 * multiplier : direction === 'back' ? -28 * multiplier : 0;
      this.animation = panel.animate(
        [{ opacity: 0, transform: 'translateX(' + shift + 'px)' }, { opacity: 1, transform: 'translateX(0)' }],
        { duration: direction === 'tab' ? 200 : 280, easing: 'cubic-bezier(.22,.68,0,1)' }
      );
    }
    return true;
  }

  selectTab(tab) {
    if (!tab || this.stack.length || tab === this.activeTab) return;
    this.positions.set(this.active.id, this.scroll.scrollTop);
    this.activeTab = tab;
    this.tabs.forEach(item => {
      item.setAttribute('aria-selected', String(item === tab));
      item.tabIndex = item === tab ? 0 : -1;
    });
    this.show(tab.dataset.lvSmTab, 'tab', this.positions.get(tab.dataset.lvSmTab) || 0);
  }

  push(button) {
    const id = button.dataset.lvSmPush;
    if (!this.panels.some(panel => panel.id === id) || this.stack.some(frame => frame.id === id)) return;
    this.stack.push({ id: this.active.id, top: this.scroll.scrollTop, trigger: button });
    this.tablist.hidden = true;
    this.backButton.hidden = false;
    this.show(id, 'forward');
    focus(this.active.querySelector('h2'));
  }

  back() {
    const frame = this.stack.pop();
    if (!frame) return;
    this.tablist.hidden = this.stack.length > 0;
    this.backButton.hidden = this.stack.length === 0;
    this.show(frame.id, 'back', frame.top);
    focus(frame.trigger);
  }

  close() {
    if (!this.dialog.open || this.closing) return;
    if (!this.motion) { this.dialog.close(); this.finish(); return; }
    this.closing = true;
    this.dialog.dataset.state = 'closing';
    // The timeout is a fallback for backgrounded tabs or a cancelled CSS animation.
    const done = () => {
      clearTimeout(this.closeTimer);
      this.dialog.removeEventListener('animationend', onEnd);
      if (this.dialog.open) this.dialog.close();
      this.finish();
    };
    const onEnd = (event) => { if (event.target === this.dialog && event.animationName === 'lv-sm-out') done(); };
    this.dialog.addEventListener('animationend', onEnd);
    this.closeTimer = setTimeout(done, 320);
    this.closeCleanup = () => { clearTimeout(this.closeTimer); this.dialog.removeEventListener('animationend', onEnd); };
  }

  finish() {
    if (this.dialog.open) return;
    this.closeCleanup?.();
    this.closeCleanup = null;
    this.animation?.cancel();
    this.closing = false;
    delete this.dialog.dataset.state;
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
    const tab = target.closest('[data-lv-sm-tab]');
    if (tab) { this.selectTab(tab); return; }
    const child = target.closest('[data-lv-sm-push]');
    if (child) { this.push(child); return; }
    const letter = target.closest('[data-lv-sm-letter]');
    if (letter) { this.brandLetter = letter.dataset.lvSmLetter; this.filterBrands(); }
    // Search and saved-items use their existing modal handlers, keeping the menu underneath.
  }

  keydown(event) {
    const tab = event.target.closest?.('[data-lv-sm-tab]');
    if (!tab || !['ArrowLeft','ArrowRight','Home','End'].includes(event.key)) return;
    event.preventDefault();
    const index = nextTab(this.tabs.indexOf(tab), this.tabs.length, event.key, this.rtl);
    this.selectTab(this.tabs[index]);
    focus(this.tabs[index]);
  }

  filterBrands() {
    const query = this.dialog.querySelector('[data-lv-sm-brand-search]')?.value || '';
    let count = 0;
    this.dialog.querySelectorAll('[data-lv-sm-brand]').forEach(item => {
      item.hidden = !brandMatches(item.dataset.lvSmBrand, query, this.brandLetter);
      if (!item.hidden) count++;
    });
    this.dialog.querySelectorAll('[data-lv-sm-letter]').forEach(button => button.setAttribute('aria-pressed', String(button.dataset.lvSmLetter === this.brandLetter)));
    const empty = this.dialog.querySelector('[data-lv-sm-no-brands]');
    if (empty) empty.hidden = count > 0;
  }

  touchStart(event) {
    this.touch = null;
    if (this.dialog.dataset.swipe === 'false' || event.touches.length !== 1 || event.target.closest?.('input, textarea, select')) return;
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
