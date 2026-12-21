/** Pure rules shared by the drawer and its tests. */
const normalizedNames = new Map();
const normalize = value => String(value).normalize('NFKD').replace(/\p{M}/gu, '').toLocaleLowerCase().trim();
let lastQuery, queryKey;
export function brandMatches(name, query = '', letter = 'all') {
  if (!query && letter === 'all') return true;
  if (query !== lastQuery) {
    queryKey = normalize(query);
    lastQuery = query;
  }
  let normalized = normalizedNames.get(name);
  if (normalized === undefined) {
    normalized = normalize(name);
    if (normalizedNames.size >= 1024) normalizedNames.clear();
    normalizedNames.set(name, normalized);
  }
  const first = normalized.charAt(0);
  const selected = String(letter).toLowerCase();
  return normalized.includes(queryKey) && (selected === 'all' || (selected === '#' ? !/^[a-z]$/.test(first) : first === selected));
}
export function edgeGesture(start, end, width, nested, rtl = false) {
  if (!start || !end || width <= 0 || end.time - start.time > 750) return null;
  const x = rtl ? width - start.x : start.x;
  const dx = (end.x - start.x) * (rtl ? -1 : 1);
  const dy = Math.abs(end.y - start.y);
  if (Math.abs(dx) < 64 || Math.abs(dx) < dy * 1.8) return null;
  if (nested && x <= 32 && dx > 0) return 'back';
  if (x >= width - 32 && dx < 0) return 'close';
  return null;
}
export function nextTab(index, count, key, rtl = false) {
  if (count < 1) return -1;
  if (key === 'Home') return 0;
  if (key === 'End') return count - 1;
  const offset = key === 'ArrowRight' ? 1 : key === 'ArrowLeft' ? -1 : 0;
  return (index + offset * (rtl ? -1 : 1) + count) % count;
}
