/** Pure helpers shared by the catalog enhancement components. */
export function normalizeFacetText(value) {
  return String(value ?? '').normalize('NFKD').replace(/\p{M}/gu, '').toLocaleLowerCase().replace(/\s+/g, ' ').trim();
}
export function facetMatches(label, query) {
  const text = normalizeFacetText(label);
  return normalizeFacetText(query).split(' ').every((token) => text.includes(token));
}
export function buildDiscoveryURL(path, entries, origin) {
  const url = new URL(path, origin);
  if (url.origin !== new URL(origin).origin || !url.pathname.includes('/collections/')) throw new Error('Invalid collection destination');
  for (const key of [...url.searchParams.keys()]) {
    if (key.startsWith('filter.') || key === 'page' || key === 'section_id') url.searchParams.delete(key);
  }
  for (const [name, value] of entries) {
    if (!/^filter\.(?:p|v)\.[a-zA-Z0-9_.-]+$/.test(name) || value === '') continue;
    url.searchParams.append(name, String(value));
  }
  return url.pathname + url.search;
}
