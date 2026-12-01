import { buildDiscoveryURL, isFinderFilter } from './lavishta-experience-model.js';

// Progressive disclosure retains every selection in the original form / bundle.
// The final purchase or search is always handled by the existing Shopify flow.
function guideSteps(root, panels, signal, { onChange = () => {}, reset = null } = {}) {
  const nav = root.querySelector('[data-lv-steps-nav]');
  if (!nav || panels.length < 2) return;
  const back = nav.querySelector('[data-lv-step-back]');
  const next = nav.querySelector('[data-lv-step-next]');
  const all = nav.querySelector('[data-lv-step-all]');
  const status = nav.querySelector('[data-lv-steps-progress]');
  const stepLinks = [...root.querySelectorAll('[data-lv-step-jump]')];
  const bn = document.documentElement.lang.startsWith('bn');
  const formatStep = new Intl.NumberFormat(bn ? 'bn-BD' : 'en', { useGrouping: false });
  let current = Math.max(0, stepLinks.findIndex(link => link.hash === location.hash));
  let expanded = false;
  const show = (animate = false) => {
    panels.forEach((panel, index) => {
      const active = !expanded && index === current;
      panel.hidden = !expanded && !active;
      panel.toggleAttribute('data-lv-step-enter', animate && active);
    });
    stepLinks.forEach((link, index) => {
      if (!expanded && index === current) link.setAttribute('aria-current', 'step');
      else link.removeAttribute('aria-current');
    });
    back.disabled = expanded || current === 0;
    next.disabled = expanded || current === panels.length - 1;
    all.setAttribute('aria-pressed', String(expanded));
    all.textContent = expanded ? (bn ? 'একটি ধাপ দেখুন' : 'One step at a time') : (bn ? 'সব ধাপ দেখুন' : 'View all steps');
    status.textContent = expanded
      ? (bn ? 'সব ধাপ' : 'All steps')
      : `${bn ? 'ধাপ' : 'Step'} ${formatStep.format(current + 1)} / ${formatStep.format(panels.length)}`;
    onChange(expanded ? null : panels[current]);
  };
  const moveTo = index => {
    const animate = expanded || current !== index;
    current = index;
    expanded = false;
    show(animate);
    const heading = panels[current].querySelector('h3, select, input, a');
    if (!heading) return;
    if (heading.tagName === 'H3') heading.tabIndex = -1;
    heading.focus({ preventScroll: true });

    const { top, bottom } = heading.getBoundingClientRect();
    const headerBottom = document.getElementById('header-component')?.getBoundingClientRect().bottom ?? 0;
    if (top < Math.max(0, headerBottom) || bottom > window.innerHeight) {
      heading.scrollIntoView({ block: 'center', inline: 'nearest', behavior: 'instant' });
    }
  };
  back.addEventListener('click', () => moveTo(Math.max(0, current - 1)), { signal });
  next.addEventListener('click', () => moveTo(Math.min(panels.length - 1, current + 1)), { signal });
  stepLinks.forEach((link, index) => link.addEventListener('click', (event) => {
    if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    event.preventDefault();
    moveTo(index);
  }, { signal }));
  all.addEventListener('click', () => { expanded = !expanded; show(!expanded); }, { signal });
  reset?.addEventListener('reset', () => queueMicrotask(() => { current = 0; expanded = false; show(); }), { signal });
  signal.addEventListener('abort', () => {
    panels.forEach(panel => { panel.hidden = false; panel.removeAttribute('data-lv-step-enter'); });
    stepLinks.forEach(link => link.removeAttribute('aria-current'));
    nav.hidden = true;
    onChange(null);
  }, { once: true });
  nav.hidden = false; show();
}
class RoutineFlow extends HTMLElement {
  connectedCallback() {
    this.controller?.abort(); this.controller = new AbortController();
    if (!this.hasAttribute('data-lv-editor')) guideSteps(this, [...this.querySelectorAll('[data-lv-step]')], this.controller.signal);
  }
  disconnectedCallback() { this.controller?.abort(); }
}

class DiscoveryFinder extends HTMLElement {
  connectedCallback() {
    this.controller?.abort();
    this.controller = new AbortController();
    const { signal } = this.controller;
    const form = this.querySelector('form');
    if (!form) return;
    if (form.hidden && this.hasAttribute('data-lv-load-filters')) {
      this.loadFilters(form, signal);
    } else {
      this.bindForm(form, signal);
    }
  }
  disconnectedCallback() { this.controller?.abort(); }
  async loadFilters(form, signal) {
    const loading = this.querySelector('[data-lv-finder-loading]');
    if (loading) loading.hidden = false;
    try {
      const url = new URL(form.action, location.origin);
      if (url.origin !== location.origin) return;
      url.searchParams.set('section_id', 'lv-finder');
      const response = await fetch(url, { signal });
      if (!response.ok) return;
      const html = new DOMParser().parseFromString(await response.text(), 'text/html');
      if (signal.aborted) return;

      const fields = [...html.querySelectorAll('.lv-finder__fields select')]
        .filter(select => isFinderFilter(select.name,this.dataset.mode,this.dataset.showBrand === 'true'))
        .map(select => select.closest('label'));
      const budget = this.dataset.showBudget === 'true' ? html.querySelector('[data-lv-budget-input]') : null;
      if (budget) fields.push(budget.closest('label'));
      if (!fields.length) return;

      form.querySelector('.lv-finder__fields').replaceChildren(...fields);
      const max = budget ? Number(budget.max) : 0;
      form.querySelectorAll('[data-lv-budget]').forEach(button => {
        if (Number(button.dataset.lvBudget) > max) button.remove();
      });
      if (!form.querySelector('[data-lv-budget]')) form.querySelector('.lv-finder__budgets')?.remove();

      form.hidden = false;
      const fallback = this.querySelector('[data-lv-finder-fallback]');
      if (fallback !== document.activeElement) fallback?.remove();
      this.bindForm(form, signal);
    } catch { /* Keep the collection link available when filters cannot load. */ }
    finally {
      if (loading && !signal.aborted) loading.hidden = true;
    }
  }
  bindForm(form, signal) {
    form.addEventListener('submit', event => {
      try {
        const url = buildDiscoveryURL(form.action, new FormData(form), location.origin);
        event.preventDefault();
        location.assign(url);
      } catch { /* The native GET form is the fallback. */ }
    }, { signal });
    const budget = form.querySelector('[data-lv-budget-input]');
    const shortcuts = [...form.querySelectorAll('[data-lv-budget]')];
    form.querySelector('.lv-finder__budgets')?.removeAttribute('hidden');
    const updateBudget = () => shortcuts.forEach(button => button.setAttribute('aria-pressed', String(budget?.value === button.dataset.lvBudget)));
    shortcuts.forEach(button => button.addEventListener('click', () => { if (budget) { budget.value = button.dataset.lvBudget; updateBudget(); } }, { signal }));
    budget?.addEventListener('input', updateBudget, { signal });
    form.addEventListener('reset', () => queueMicrotask(updateBudget), { signal });
    if (this.hasAttribute('data-lv-guided')) {
      const budgets = form.querySelector('.lv-finder__budgets');
      guideSteps(form, [...form.querySelectorAll('.lv-finder__fields > .lv-finder-field')], signal, { reset: form, onChange: panel => { if (budgets) budgets.hidden = Boolean(panel && !panel.contains(budget)); } });
    }
  }
}


for (const [name, ctor] of [['lv-routine-flow', RoutineFlow], ['lv-discovery-finder', DiscoveryFinder]]) {
  if (!customElements.get(name)) customElements.define(name, ctor);
}
