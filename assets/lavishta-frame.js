export function frameTask(callback, { request = globalThis.requestAnimationFrame?.bind(globalThis), cancel = globalThis.cancelAnimationFrame?.bind(globalThis) } = {}) {
 let frame = null;
 const schedule = () => {
  if (frame !== null) return;
  if (!request) return callback();
  frame = request(() => { frame = null; callback(); });
 };
 schedule.cancel = () => {
  if (frame !== null) cancel?.(frame);
  frame = null;
 };
 return schedule;
}
/** Share one observer and batch geometry reads before visual writes. */
export function createRailMonitor({ Resize = globalThis.ResizeObserver, frame = frameTask, deferInitial = false } = {}) {
 const states = new Map(), targets = new Map(), dirty = new Set();
 const drain = frame(() => {
  const batch = [...dirty].map(state => [state, geometry(state.rail)]);
  dirty.clear();
  for (const [state, values] of batch) for (const fn of state.callbacks.keys()) fn(values);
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
  if (children) for (const child of rail.children) observe(state, child);
  if (deferInitial) state.schedule();
  else callback(geometry(rail));
  const release = () => {
   if (!state.callbacks.delete(callback)) return;
   if (!state.callbacks.size) {
    rail.removeEventListener('scroll', state.schedule);
    dirty.delete(state);
    if (!dirty.size) drain.cancel();
    for (const target of state.targets) unobserve(state, target);
    states.delete(rail);
   } else if (![...state.callbacks.values()].some(Boolean)) {
    for (const target of state.targets) if (target !== rail) unobserve(state, target);
   }
  };
  release.refresh = () => { if (state.callbacks.has(callback)) state.schedule(); };
  return release;
 }
 return { subscribe };
}
let railMonitor;
export function subscribeRail(rail, callback, options) {
 railMonitor ||= createRailMonitor({ deferInitial: true });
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
  for (const node of roots) {
    let parent = node.parentElement;
    while (parent && !roots.has(parent)) parent = parent.parentElement;
    if (parent) roots.delete(node);
  }
  return roots;
}
