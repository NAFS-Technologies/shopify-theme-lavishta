/** Pure mobile commerce and catalog helpers. */
export function catalogURLKey(input) {
  const url = new URL(input);
  url.searchParams.delete('page');
  url.searchParams.delete('section_id');
  url.searchParams.sort();
  return url.origin + url.pathname + (url.searchParams.size ? '?' + url.searchParams.toString() : '');
}
export function catalogReturn(input, productId, page, offset) {
  const url = new URL(input);
  if (!/^\d+$/.test(String(productId)) || !Number.isSafeInteger(page) || page < 1 || !Number.isFinite(offset)) return null;
  if (page === 1) url.searchParams.delete('page');
  else url.searchParams.set('page', String(page));
  return {url: url.href, anchor: {key:catalogURLKey(url), productId:String(productId), page, offset:Math.round(offset)}};
}
export function canRestoreAnchor(anchor, input) {
  return !!anchor && anchor.key === catalogURLKey(input) && /^\d+$/.test(anchor.productId) && Number.isSafeInteger(anchor.page) && anchor.page > 0 && Number.isFinite(anchor.offset);
}
export function undoLine(row, nested = false) {
  const id = row?.dataset?.lvUndoVariant;
  const quantity = Number(row?.dataset?.lvUndoQuantity);
  if (nested || !id || !/^\d+$/.test(id) || !Number.isSafeInteger(quantity) || quantity < 1) return null;
  return {id, quantity};
}
export function sameMediaOrder(first, second) {
  return first.length > 0 && first.length === second.length && first.every((id,i)=>id===second[i]);
}
export function pointFromCenter(x, y, rect) {
  return {x:x-rect.left-rect.width/2, y:y-rect.top-rect.height/2};
}
