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
