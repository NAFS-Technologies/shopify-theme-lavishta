import { insertedRoots } from './lavishta-frame.js';
/** Load only optional components present in server or dynamically inserted markup.
 * Keep native shopping controls eager; optional discovery/media formatting must
 * preserve their server-rendered fallback while the module loads.
 */
export function createComponentLoader(rules, importer = url => import(url)) {
  const pending = new Map();
  const ready = new Set();
  // Most app and section insertions contain no optional components. Reject
  // those subtrees once, and drop upgraded elements from future queries.
  let unresolved;
  function relevant(root) {
    unresolved ??= rules.filter(rule => !ready.has(rule.url)).map(rule => rule.selector).join(',');
    return unresolved && (root.matches(unresolved) || (root.firstElementChild && root.querySelector(unresolved)));
  }
  function prepare(root) {
    if (root?.nodeType === 1 && !relevant(root)) return Promise.resolve([]);
    const requests = [];
    for (const { selector, url } of rules) {
      // A registered custom element upgrades future instances automatically.
      if (ready.has(url)) continue;
      if (!root?.matches?.(selector) && !root?.querySelector?.(selector)) continue;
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
let storefrontLoader;
export function prepareOptionalComponents(root) {
  const config = typeof document !== 'undefined' && document.getElementById('lv-component-modules');
  if (!config) return Promise.resolve([]);
  storefrontLoader ||= createComponentLoader(JSON.parse(config.textContent));
  return storefrontLoader.prepare(root);
}
if (typeof document !== 'undefined') {
  const config = document.getElementById('lv-component-modules');
  if (config) {
    const loader = { prepare: prepareOptionalComponents };
    loader.prepare(document);
    new MutationObserver(records => {
      for (const root of insertedRoots(records)) loader.prepare(root);
    }).observe(document.body, { subtree: true, childList: true });
  }
}
