/** Load only optional components present in server or dynamically inserted markup.
 * Keep native shopping controls eager; optional discovery/media formatting must
 * preserve their server-rendered fallback while the module loads.
 */
export function createComponentLoader(rules, importer = url => import(url)) {
  const pending = new Map(),ready=new Set();
  function prepare(root) {
    const requests = [];
    for (const { selector, url } of rules) {
      if(ready.has(url))continue;
      if (!root?.matches?.(selector) && !root?.querySelector?.(selector)) continue;
      if (!pending.has(url)) {
        const loading=Promise.resolve().then(()=>importer(url)).then(value=>{ready.add(url);pending.delete(url);return value}).catch(error=>{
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
    const inserted = new Set();
    let queued = false;
    new MutationObserver(records => {
      for (const record of records) for (const node of record.addedNodes) if (node.nodeType === 1) inserted.add(node);
      if (queued || !inserted.size) return;
      queued = true;
      queueMicrotask(() => {
        queued = false;
        const roots = [...inserted].filter(node => node.isConnected);
        inserted.clear();
        for (const root of roots) if (!roots.some(parent => parent !== root && parent.contains(root))) loader.prepare(root);
      });
    }).observe(document.body, { subtree: true, childList: true });
  }
}
