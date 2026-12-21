// Normalize common catalog terms without changing a brand name or shade number.
const aliases = new Map([
  ['সানস্ক্রিন','sunscreen'], ['সানস্ক্রীন','sunscreen'], ['সানস্কিন','sunscreen'],
  ['লিপস্টিক','lipstick'], ['লিপষ্টিক','lipstick'], ['ফাউন্ডেশন','foundation'],
  ['ময়েশ্চারাইজার','moisturizer'], ['সিরাম','serum'], ['টোনার','toner'],
  ['কনসিলার','concealer'], ['কাজল','kajal'], ['মাসকারা','mascara'],
  ['ফেসওয়াশ','face wash'], ['শ্যাম্পু','shampoo'], ['ক্লিনজার','cleanser'],
  ['লিপবাম','lip balm'], ['আইলাইনার','eyeliner'], ['ব্লাশ','blush'],
].map(([term, name]) => [term.normalize('NFC'), name]));

export function shoppingQuery(raw) {
  const original = raw.trim();
  if (!original || /[:"]/.test(original)) return { q: original };
  const words = original.normalize('NFC').replace(/[০-৯]/g, digit => String(digit.charCodeAt(0) - 0x9e6))
    .replace(/\bsun\s+screen\b|সান\s+স্ক্র[িী]ন/gi, 'sunscreen')
    .replace(/ফেস\s+ওয়াশ/g, 'face wash');
  const prices = /(?:^|\s)(?:(under|below|less than|up to|within|max)\s*(?:৳|tk\.?|bdt)?\s*(\d{1,3}(?:,\d{3})+|\d+)(?:\s*(?:tk|bdt|টাকা))?|৳?(\d+)\s*(?:টাকা(?:র)?\s*)?(নিচে|কমে|মধ্যে))(?=\s|$)/i;
  const match = words.match(prices);
  const term = match ? words.replace(prices, ' ').trim() : words;
  const q = term.split(/\s+/).map(word => aliases.get(word) || word).join(' ');
  if (!match || !q) return { q: q || original };
  const value = Number((match[2] || match[3]).replaceAll(',', ''));
  if (value < 1 || value > 10000000) return { q: original };
  const strict = /^(under|below|less than|নিচে|কমে)$/i.test(match[1] || match[4]);
  return { q, maximum: strict ? (value - 0.01).toFixed(2) : String(value) };
}

export function shoppingURL(url, value) {
  const { q, maximum } = shoppingQuery(value);
  if (!q || (q === value.trim() && !maximum)) return;
  const next = new URL(url);
  next.searchParams.set('q', q);
  if (maximum) {
    next.searchParams.set('type', 'product');
    next.searchParams.set('filter.v.price.lte', maximum);
  }
  next.searchParams.delete('page');
  return next;
}
