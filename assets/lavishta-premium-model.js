/** Pure, testable UI helpers. */
export function compactHeaderState(previous, scrollTop, lead = 0, locked = false) {
  const position = Math.max(0, Number(scrollTop) || 0);
  const distance = Math.max(0, position - lead - 8);
  const density = Math.min(1, distance / 112);
  if (!previous || (!locked && distance === 0)) {
    return { direction: distance ? 'down' : 'none', anchor: position, density, reveal: 1 - density };
  }
  if (locked) return { ...previous, anchor: position };

  const { anchor, direction } = previous;
  const delta = position - anchor;
  const reversing = direction === 'up' ? delta > 0 : delta < 0;
  const threshold = direction === 'up' ? 18 : 16;
  if (reversing && Math.abs(delta) < threshold) return previous;

  const travel = Math.max(0, Math.abs(delta) - (reversing ? threshold : 0));
  const nextDirection = delta === 0 ? direction : delta > 0 ? 'down' : 'up';
  const reveal = previous.reveal + (nextDirection === 'up' ? travel / 48 : -travel / 64);
  return {
    direction: nextDirection,
    anchor: position,
    density,
    reveal: Math.max(1 - density, Math.min(1, reveal)),
  };
}
export function cleanSearch(value) {
  if (typeof value !== 'string') return '';
  const text = value.normalize('NFKC').replace(/[\u0000-\u001f\u007f]/g,' ').replace(/\s+/g,' ').trim();
  return text && text.length <= 120 ? text : '';
}
export function recentSearches(raw, query, limit = 6) {
  let existing;
  try { existing = typeof raw === 'string' ? JSON.parse(raw) : raw; } catch { existing = []; }
  const result = [];
  const seen = new Set();
  for (const item of [query, ...(Array.isArray(existing) ? existing : [])]) {
    const value = cleanSearch(item);
    const key = value.toLowerCase();
    if (!value || seen.has(key)) continue;
    seen.add(key);
    result.push(value);
    if (result.length >= limit) break;
  }
  return result;
}
export function hasComparisonDifference(values) {
  if (!Array.isArray(values) || values.length < 2) return true;
  return new Set(values.map(value => String(value ?? '').normalize('NFKC').replace(/\s+/g,' ').trim().toLowerCase())).size > 1;
}
export function selectedSubtotal(lines) {
  let total = 0;
  for (const line of lines) {
    const price = Number(line.price), quantity = Number(line.quantity);
    if (line.price === '' || line.price == null || !Number.isSafeInteger(price) || price < 0 || !Number.isSafeInteger(quantity) || quantity < 1) return null;
    total += price * quantity;
    if (!Number.isSafeInteger(total)) return null;
  }
  return total;
}
