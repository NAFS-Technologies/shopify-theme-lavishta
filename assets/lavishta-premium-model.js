/** Pure, testable UI helpers. */
export function compactHeaderState(previous, scrollTop, topThreshold = 140, movement = 14) {
  const position = Math.max(0, Number(scrollTop) || 0);
  if (position <= topThreshold) return { direction: 'none', anchor: position };
  const anchor = Number.isFinite(previous?.anchor) ? previous.anchor : position;
  const direction = previous?.direction || 'none';
  const delta = position - anchor;
  if (delta >= movement) return { direction: 'down', anchor: position };
  if (delta <= -movement) return { direction: 'up', anchor: position };
  return { direction, anchor };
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
