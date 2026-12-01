/** Coalesce visual bookkeeping; initial rendering remains synchronous. */
export function frameTask(callback, { request = globalThis.requestAnimationFrame?.bind(globalThis), cancel = globalThis.cancelAnimationFrame?.bind(globalThis) } = {}) {
  let frame = null;
  const schedule = () => {
    if (frame !== null) return;
    if (!request) { callback(); return; }
    frame = request(() => { frame = null; callback(); });
  };
  schedule.cancel = () => {
    if (frame !== null) cancel?.(frame);
    frame = null;
  };
  return schedule;
}

/** One resize observer and one frame-coalesced geometry read per rail, shared
 * by both the meter/drag enhancement and the desktop arrow controls.
 */
export function createRailMonitor({ Resize = globalThis.ResizeObserver, Mutate = globalThis.MutationObserver, frame = frameTask } = {}) {
  const states = new Map(), targets = new Map();
  const observer = Resize ? new Resize(entries => {
    const affected = new Set();
    for (const entry of entries) for (const state of targets.get(entry.target) || []) affected.add(state);
    for (const state of affected) state.schedule();
  }) : null;
  const geometry = rail => {
    const clientWidth = rail.clientWidth, scrollWidth = rail.scrollWidth, scrollLeft = rail.scrollLeft;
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
  function syncChildren(rail,state) {
    const children=new Set(rail.children);
    for(const target of [...state.targets])if(target!==rail&&!children.has(target))unobserve(state,target);
    for(const child of children)observe(state,child);
    state.schedule();
  }
  function subscribe(rail, callback, { children = false } = {}) {
    let state = states.get(rail);
    if (!state) {
      state = { callbacks: new Map(), targets: new Set() };
      const current = state;
      state.schedule = frame(() => {
        const values = geometry(rail);
        for (const fn of current.callbacks.keys()) fn(values);
      });
      states.set(rail, state);
      rail.addEventListener('scroll', state.schedule, { passive: true });
      observe(state, rail);
    }
    state.callbacks.set(callback, children);
    if (children) {
      for(const child of rail.children)observe(state,child);
      if(Mutate&&!state.childrenObserver){
        state.childrenObserver=new Mutate(()=>syncChildren(rail,state));
        state.childrenObserver.observe(rail,{childList:true});
      }
    }
    callback(geometry(rail));
    return () => {
      if (!state.callbacks.delete(callback)) return;
      if (!state.callbacks.size) {
        rail.removeEventListener('scroll', state.schedule);
        state.schedule.cancel();
        state.childrenObserver?.disconnect();
        for (const target of state.targets) unobserve(state, target);
        states.delete(rail);
      } else if (![...state.callbacks.values()].some(Boolean)) {
        state.childrenObserver?.disconnect();
        state.childrenObserver=null;
        for (const target of state.targets) if (target !== rail) unobserve(state, target);
      }
    };
  }
  return { subscribe };
}
let railMonitor;
export function subscribeRail(rail, callback, options) {
  railMonitor ||= createRailMonitor();
  return railMonitor.subscribe(rail, callback, options);
}
