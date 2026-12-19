export function frameTask(callback, {
 request = globalThis.requestAnimationFrame?.bind(globalThis),
 cancel = globalThis.cancelAnimationFrame?.bind(globalThis),
 postRender = false,
} = {}) {
 let frame = null;
 let timer = null;
 const schedule = () => {
  if (frame !== null || timer !== null) return;
  if (!request) return callback();
  frame = request(() => {
   frame = null;
   if (postRender) {
    timer = setTimeout(() => { timer = null; callback(); }, 0);
   } else callback();
  });
 };
 schedule.cancel = () => {
  if (frame !== null) cancel?.(frame);
  if (timer !== null) clearTimeout(timer);
  frame = null;
  timer = null;
 };
 return schedule;
}
/** Share one observer and batch geometry reads before visual writes. */
export function createRailMonitor({ Resize = globalThis.ResizeObserver, frame = frameTask, deferInitial = false } = {}) {
 const states = new Map(), targets = new Map(), dirty = new Set();
 const drain = frame(() => {
  const batch = [...dirty].map(state => {
   const values = geometry(state.rail);
   const prior = state.geometry;
   const unchanged = prior && values.clientWidth === prior.clientWidth &&
    values.scrollWidth === prior.scrollWidth && values.scrollLeft === prior.scrollLeft;
   const notify = state.refresh || !unchanged;
   state.geometry = values;
   state.refresh = false;
   return [state, values, notify];
  });
  dirty.clear();
  for (const [state, values, notify] of batch) {
   if (notify) for (const fn of state.callbacks.keys()) fn(values);
  }
 });
 const observer = Resize ? new Resize(entries => {
  const affected = new Set();
  for (const entry of entries) for (const state of targets.get(entry.target) || []) affected.add(state);
  for (const state of affected) state.schedule();
 }) : null;
 const geometry = rail => {
  const {clientWidth,scrollWidth,scrollLeft} = rail;
  return { clientWidth, scrollWidth, scrollLeft, max: Math.max(0, scrollWidth - clientWidth) };
 };
 function observe(state, target) {
  if (state.targets.has(target)) return;
  state.targets.add(target);
  if (!targets.has(target)) { targets.set(target, new Set()); observer?.observe(target); }
  targets.get(target).add(state);
 }
 function unobserve(state, target) {
  state.targets.delete(target);
  const users = targets.get(target);
  users?.delete(state);
  if (!users?.size) { observer?.unobserve(target); targets.delete(target); }
 }
 function syncChildren(state) {
  const children = [...state.callbacks.values()].some(Boolean) ? new Set(state.rail.children) : new Set();
  for (const target of state.targets) if (target !== state.rail && !children.has(target)) unobserve(state, target);
  for (const child of children) observe(state, child);
 }
 function subscribe(rail, callback, { children = false } = {}) {
  let state = states.get(rail);
  if (!state) {
   state = { rail, callbacks: new Map(), targets: new Set() };
   state.schedule = () => { dirty.add(state); drain(); };
   states.set(rail, state);
   rail.addEventListener('scroll', state.schedule, { passive: true });
   observe(state, rail);
  }
  state.callbacks.set(callback, children);
  if (children) syncChildren(state);
  if (deferInitial) {
   state.refresh = true;
   state.schedule();
  }
  else callback(geometry(rail));
  const release = () => {
   if (!state.callbacks.delete(callback)) return;
   if (!state.callbacks.size) {
    rail.removeEventListener('scroll', state.schedule);
    dirty.delete(state);
    if (!dirty.size) drain.cancel();
    for (const target of state.targets) unobserve(state, target);
    states.delete(rail);
   } else if (children) syncChildren(state);
  };
  release.refresh = ({ descendantsOnly = false } = {}) => {
   if (!state.callbacks.has(callback)) return;
   // Descendant edits can change overflow but not the set of direct children.
   if (!descendantsOnly) {
    if (children) syncChildren(state);
    state.refresh = true;
   }
   state.schedule();
  };
  return release;
 }
 return { subscribe };
}
let railMonitor;
export function subscribeRail(rail, callback, options) {
 // Measure after frame writers finish.
 railMonitor ||= createRailMonitor({
  deferInitial: true,
  frame: callback => frameTask(callback, { postRender: true }),
 });
 return railMonitor.subscribe(rail, callback, options);
}

/** Only visit the outermost connected insertion in each mutation batch. */
export function insertedRoots(records) {
  const roots = new Set();
  for (const record of records) {
    for (const node of record.addedNodes) {
      if (node.nodeType === 1 && node.isConnected) roots.add(node);
    }
  }
  return outermostElements(roots);
}

export function outermostElements(elements) {
 const roots = new Set(elements);
 for (const node of roots) {
  if (!node.isConnected) {
   roots.delete(node);
   continue;
  }
  let parent = node.parentElement;
  while (parent && !roots.has(parent)) parent = parent.parentElement;
  if (parent) roots.delete(node);
 }
 return roots;
}


/** Discover rail enhancements together, including section responses and editor updates. */
export function createRailLifecycle(doc, frame = frameTask) {
 const features = [];
 const rails = new Map();
 const unloaded = new WeakSet();
 const roots = new Set();
 const changed = new Map();
 let selector = '';
 let needsCleanup = false;

 function dispose(rail, mounted) {
  for (const release of mounted.values()) release();
  rails.delete(rail);
 }

 function reconcile(rail, descendantsOnly) {
  if (!rail.isConnected || rail.ownerDocument !== doc) return;
  for (let parent = rail; parent; parent = parent.parentElement) {
   if (unloaded.has(parent)) return;
  }
  const mounted = rails.get(rail) || new Map();
  const hidden = rail.closest('[data-lv-tab-panel][hidden]');
  for (const feature of features) {
   const release = mounted.get(feature);
   const enabled = rail.matches(feature.selector) && feature.enabled?.(rail) !== false &&
    (!hidden || feature.includeHidden);
   if (enabled && !release) mounted.set(feature, feature.mount(rail));
   else if (enabled) release.refresh?.({ descendantsOnly });
   else if (release) {
    release();
    mounted.delete(feature);
   }
  }
  if (mounted.size) rails.set(rail, mounted);
  else rails.delete(rail);
 }

 const drain = frame(() => {
  if (needsCleanup) {
   needsCleanup = false;
   for (const [rail, mounted] of rails) {
    if (!rail.isConnected || rail.ownerDocument !== doc) dispose(rail, mounted);
   }
  }
  const candidates = new Map(changed);
  for (const root of roots.has(doc) ? [doc] : outermostElements(roots)) {
   if (root.matches?.(selector)) candidates.set(root, false);
   if (root.firstElementChild) for (const rail of root.querySelectorAll(selector)) candidates.set(rail, false);
  }
  roots.clear();
  changed.clear();
  for (const [rail, descendantsOnly] of candidates) reconcile(rail, descendantsOnly);
 });

 function scan(root) {
  roots.add(root);
  drain();
 }

 const observer = new doc.defaultView.MutationObserver(records => {
  const visited = new Set();
  for (const { target, addedNodes, removedNodes } of records) {
   let elementsChanged = false;
   for (const node of addedNodes) {
    if (node.nodeType !== 1) continue;
    elementsChanged = true;
    if (node.isConnected) roots.add(node);
   }
   for (const node of removedNodes) {
    if (node.nodeType !== 1) continue;
    elementsChanged = true;
    if ((!node.isConnected || node.ownerDocument !== doc) && (node.firstElementChild || rails.has(node))) needsCleanup = true;
   }
   // ResizeObserver covers text-only changes within cards.
   if (rails.has(target)) changed.set(target, false);
   else if (!elementsChanged && doc.defaultView.ResizeObserver) continue;
   for (let rail = target.parentElement; rail && !visited.has(rail); rail = rail.parentElement) {
    visited.add(rail);
    if (rails.has(rail) && !changed.has(rail)) changed.set(rail, true);
   }
  }
  if (roots.size || changed.size || needsCleanup) drain();
 });
 observer.observe(doc.body, { childList: true, subtree: true });

 doc.addEventListener('shopify:section:load', ({ target }) => {
  unloaded.delete(target);
  scan(target);
 });
 doc.addEventListener('shopify:section:unload', ({ target }) => {
  unloaded.add(target);
  for (const [rail, mounted] of rails) {
   if (target.contains(rail)) dispose(rail, mounted);
  }
 });
 doc.addEventListener('lv:tab-change', ({ target }) => scan(target));

 return function register(feature) {
  features.push(feature);
  selector = features.map(feature => feature.selector).join(',');
  for (const media of feature.media || []) media.addEventListener('change', () => scan(doc));
  scan(doc);
 };
}

let registerRail;
export function registerRailEnhancement(feature) {
 if (typeof document === 'undefined' || !document.body) return;
 registerRail ||= createRailLifecycle(document);
 registerRail(feature);
}
