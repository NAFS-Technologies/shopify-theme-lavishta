import { insertedRoots } from './lavishta-frame.js';
// Enhance server-rendered and dynamically inserted optional components.
export function createComponentLoader(rules, importer = url => import(url)) {
  const pending = new Map();
  const ready = new Set();
  // Find candidates in one pass and drop upgraded modules from future queries.
  let unresolved;
  function prepare(root) {
    unresolved ??= rules.filter(rule => !ready.has(rule.url)).map(rule => rule.selector).join(',');
    if (!unresolved) return Promise.resolve([]);
    const candidates = [];
    if (root?.matches?.(unresolved)) candidates.push(root);
    if (root?.querySelectorAll && root.firstElementChild) {
      for (const element of root.querySelectorAll(unresolved)) candidates.push(element);
    }
    const present = root?.querySelectorAll
      ? selector => candidates.some(element => element.matches(selector))
      : selector => root?.matches?.(selector) || root?.querySelector?.(selector);
    if (root?.querySelectorAll && !candidates.length) return Promise.resolve([]);
    const requests = [];
    for (const { selector, url } of rules) {
      // A registered custom element upgrades future instances automatically.
      if (ready.has(url)) continue;
      if (!present(selector)) continue;
      if (!pending.has(url)) {
        const loading = Promise.resolve().then(() => importer(url)).then(() => {
          ready.add(url);
          unresolved = undefined;
          pending.delete(url);
        }).catch(error => {
          if (selector === 'lv-more-less') {
            globalThis.document?.querySelectorAll(selector).forEach(node => node.setAttribute('data-lv-load-failed', ''));
          }
          pending.delete(url);
          console.warn('[Lavishta] Optional component failed to load:', selector, error);
        });
        pending.set(url, loading);
      }
      requests.push(pending.get(url));
    }
    return Promise.all(requests);
  }
  return { prepare };
}
const config = globalThis.document?.getElementById('lv-component-modules');
const loader = config && createComponentLoader(JSON.parse(config.textContent));
export function prepareOptionalComponents(root) {
  return loader ? loader.prepare(root) : Promise.resolve([]);
}
if (loader) {
  loader.prepare(document);
  new MutationObserver(records => {
    for (const root of insertedRoots(records)) loader.prepare(root);
  }).observe(document.body, { subtree: true, childList: true });
}
