/** Per-document bounded cache. Concurrent readers share one request, but
 * closing one dialog must not cancel another reader's request. Fresh purchase
 * previews always bypass both cached values and shared pending work.
 */
export function createFragmentCache({ ttlMs = 60_000, maxEntries = 64, maxBytes = 2*1024*1024, now = Date.now, aliases = () => [], sizeOf = value => typeof value==='string'?value.length*2:(value?.outerHTML?.length||0)*2 } = {}) {
  const values = new Map(), pending = new Map();
  let bytes=0;
  function remove(key){
    const entry=values.get(key);
    if(entry)bytes-=entry.bytes;
    values.delete(key);
  }
  const abortReason = signal => signal?.reason ?? new DOMException('Aborted', 'AbortError');
  function peek(key) {
    const entry = values.get(key);
    if (!entry) return undefined;
    if(entry.expires<=now()){remove(key);return undefined}
    values.delete(key);
    values.set(key, entry); // LRU touch, not a TTL extension.
    return entry.value;
  }
  function remember(key, value) {
    if(!maxEntries)return;
    const size=Math.max(0,Number(sizeOf(value))||0);
    if(size>maxBytes)return;
    const entry = { value, expires: now() + ttlMs, bytes:size };
    for (const alias of new Set([key, ...aliases(value)])) {
      if (!alias) continue;
      remove(alias);
      values.set(alias, entry);
      bytes+=size; // conservative: count each alias, even when it shares a node.
    }
    while(values.size>maxEntries||bytes>maxBytes)remove(values.keys().next().value);
  }
  function invalidate(key) {
    const entry = values.get(key);
    remove(key);
    pending.delete(key); // a previous read may finish but must not recache stale data
    if (entry) for (const [alias, candidate] of values) if (candidate === entry) {remove(alias);pending.delete(alias)}
  }
  async function read(key, load, { signal, fresh = false } = {}) {
    if (signal?.aborted) throw abortReason(signal);
    if (fresh) {
      invalidate(key);
      const value = await load(signal);
      if (signal?.aborted) throw abortReason(signal);
      return value; // Purchase previews always use a new request.
    }
    const cached = peek(key);
    if (cached !== undefined) return cached;
    let entry = pending.get(key);
    if (!entry) {
      const controller = new AbortController();
      entry = { controller, readers: 0, settled: false };
      pending.set(key, entry);
      const current = entry;
      let loading;
      try { loading = load(controller.signal); }
      catch (error) { pending.delete(key); throw error; }
      entry.promise = Promise.resolve(loading).then(value => {
        if (!controller.signal.aborted && pending.get(key) === current) remember(key, value);
        return value;
      }).finally(() => {
        current.settled = true;
        if (pending.get(key) === current) pending.delete(key);
      });
    }
    const current = entry;
    current.readers++;
    return new Promise((resolve, reject) => {
      let finished = false;
      const release = () => {
        if (finished) return false;
        finished = true;
        signal?.removeEventListener('abort', cancel);
        current.readers--;
        if (!current.settled && !current.readers) {
          if (pending.get(key) === current) pending.delete(key);
          current.controller.abort();
        }
        return true;
      };
      const cancel = () => { if (release()) reject(abortReason(signal)); };
      signal?.addEventListener('abort', cancel, { once: true });
      current.promise.then(value => { if (release()) resolve(value); }, error => { if (release()) reject(error); });
      if (signal?.aborted) cancel();
    });
  }
  function clear(){values.clear();bytes=0;pending.clear()}
  return { peek, read, invalidate, clear };
}

/** Bounded short-lived in-document snapshot cache for optional native previews. */
export function createPreviewCache({ ttlMs=15_000, maxEntries=24, now=Date.now }={}) {
  const values=new Map();
  function get(key){
    const entry=values.get(key);
    if(!entry)return;
    values.delete(key);
    if(entry.expires<=now())return;
    values.set(key,entry);
    return entry.value;
  }
  function set(key,value){
    values.delete(key);
    values.set(key,{value,expires:now()+ttlMs});
    while(values.size>maxEntries)values.delete(values.keys().next().value);
  }
  return {get,set,clear:()=>values.clear()};
}
