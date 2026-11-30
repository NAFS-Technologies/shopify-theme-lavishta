/** Small, browser-independent rules for Lavishta's saved lists and cart selections. */
export const LIST_LIMITS = Object.freeze({ wishlist: 40, compare: 4, recent: 12 });
export const STORAGE_PREFIX = 'lavishta:v1:';

export function validHandle(value) {
  return typeof value === 'string' && /^[\p{L}\p{N}][\p{L}\p{M}\p{N}._-]{0,254}$/u.test(value);
}

export function parseHandles(value, limit = 40) {
  try {
    const parsed = typeof value === 'string' ? JSON.parse(value) : value;
    return Array.isArray(parsed) ? [...new Set(parsed.filter(validHandle))].slice(0, limit) : [];
  } catch {
    return [];
  }
}

/** Storage failures retain useful session-only behavior instead of breaking shopping. */
export function createSavedLists(storage) {
  const memory = new Map();
  let persistent = Boolean(storage);
  const read = (kind) => {
    const limit = LIST_LIMITS[kind];
    if (!limit) return [];
    if (persistent) {
      try {
        const handles = parseHandles(storage.getItem(STORAGE_PREFIX + kind), limit);
        memory.set(kind, handles);
        return [...handles];
      } catch {
        persistent = false;
      }
    }
    return [...(memory.get(kind) || [])];
  };
  const write = (kind, handles) => {
    const next = parseHandles(handles, LIST_LIMITS[kind]);
    memory.set(kind, next);
    if (persistent) {
      try { storage.setItem(STORAGE_PREFIX + kind, JSON.stringify(next)); }
      catch { persistent = false; }
    }
    return [...next];
  };
  return {
    read,
    write,
    get persistent() { return persistent; },
    toggle(kind, handle) {
      if (!validHandle(handle) || !LIST_LIMITS[kind]) return { changed: false, reason: 'invalid' };
      const current = read(kind);
      if (current.includes(handle)) {
        return { changed: true, added: false, handles: write(kind, current.filter((item) => item !== handle)) };
      }
      if (current.length >= LIST_LIMITS[kind]) return { changed: false, reason: 'limit' };
      return { changed: true, added: true, handles: write(kind, [handle, ...current]) };
    },
    record(handle) {
      if (!validHandle(handle)) return read('recent');
      return write('recent', [handle, ...read('recent').filter((item) => item !== handle)]);
    },
  };
}

/** Consolidate duplicate variants before checking rules against the current cart. */
export function prepareCartLines(selections, cartItems = []) {
  const merged = new Map();
  for (const item of selections) {
    const id = String(item.id ?? '');
    const quantity = Number(item.quantity);
    if (!/^\d+$/.test(id) || !Number.isSafeInteger(quantity) || quantity < 1) {
      throw new Error('Choose a valid quantity for each selected product.');
    }
    if (item.available === false) throw new Error('One of your selected products is sold out.');
    const current = merged.get(id);
    merged.set(id, { ...item, id, quantity: quantity + (current?.quantity || 0) });
  }
  if (!merged.size) throw new Error('Select at least one product to add to your bag.');
  return [...merged.values()].map((item) => {
    const existing = cartItems.reduce((count, line) => count + (String(line.variant_id ?? line.id) === item.id ? Number(line.quantity) || 0 : 0), 0);
    const total = existing + item.quantity;
    const min = Math.max(1, Number(item.min) || 1);
    const increment = Math.max(1, Number(item.increment) || 1);
    const max = item.max === undefined || item.max === null || item.max === '' ? Infinity : Number(item.max);
    if (total < min || total % increment !== 0 || total > max) {
      throw new Error(`Please check the quantity for ${item.title || 'this product'}. Your bag must contain at least ${min}, in multiples of ${increment}${Number.isFinite(max) ? `, up to ${max}` : ''}.`);
    }
    return { id: item.id, quantity: item.quantity };
  });
}
