const legacyCollections = {
  '/shop/accessories/bag': '/collections/bag',
  '/shop/accessories/body-mist-accessories': '/collections/body-mist-accessories',
  '/shop/accessories/perfume-accessories': '/collections/perfume',
  '/shop/eyes/brow': '/collections/brow',
  '/shop/eyes/eye-pencil': '/collections/eye-pencils',
  '/shop/eyes/eyeliner': '/collections/eyeliner',
  '/shop/eyes/eyeshadow': '/collections/eyeshadow',
  '/shop/eyes/glitter-eyeshadow': '/collections/glitter-eyeshadow',
  '/shop/eyes/mascara': '/collections/mascara',
  '/shop/face': '/collections/face',
  '/shop/face/bb-cc-creams': '/collections/bb-and-cc-creams',
  '/shop/face/blush': '/collections/blush',
  '/shop/face/bronzer': '/collections/makeup-bronzers',
  '/shop/face/color-correcting': '/collections/color-correcting',
  '/shop/face/concealer': '/collections/concealer',
  '/shop/face/contour': '/collections/contour-makeup',
  '/shop/face/face-palette': '/collections/face-makeup-palettes',
  '/shop/face/face-powder': '/collections/face-powder',
  '/shop/face/face-primer': '/collections/face-primer',
  '/shop/face/foundation': '/collections/foundation',
  '/shop/face/highlighter': '/collections/highlighter',
  '/shop/face/setting-spray': '/collections/setting-spray',
  '/shop/flash-sale': '/collections/flash-sale',
  '/shop/hair': '/collections/lavishta-hair',
  '/shop/hair/hair-care': '/collections/lavishta-haircare',
  '/shop/hair/hair-tool-hair': '/collections/hair-tool-hair',
  '/shop/j-beauty': '/collections/japanese-beauty',
  '/shop/k-beauty': '/collections/k-beauty',
  '/shop/k-beauty/eye-care-k-beauty': '/collections/eye-care-k-beauty',
  '/shop/lips': '/collections/lips',
  '/shop/lips/lip-care-lips': '/collections/lip-care-lips',
  '/shop/lips/lip-gloss': '/collections/lip-gloss',
  '/shop/lips/lip-liner': '/collections/lip-liner',
  '/shop/lips/lip-oil': '/collections/lip-oil',
  '/shop/lips/lip-plumpers': '/collections/lip-plumpers',
  '/shop/lips/lip-stain': '/collections/lip-stains',
  '/shop/lips/lip-tints-balms': '/collections/lip-tints-stains-balms',
  '/shop/lips/lipstick': '/collections/lipstick',
  '/shop/makeup-set': '/collections/makeup-sets',
  '/shop/makeup-set/bundle-makeup-set': '/collections/bundle-makeup-set',
  '/shop/skin-care': '/collections/skincare',
  '/shop/skin-care/body': '/collections/lavishta-bath-body',
  '/shop/skin-care/cleanser': '/collections/lavishta-cleansers',
  '/shop/skin-care/essence': '/collections/essence',
  '/shop/skin-care/eye-care': '/collections/lavishta-eye-care',
  '/shop/skin-care/face-care': '/collections/facial-skincare',
  '/shop/skin-care/face-serum': '/collections/lavishta-face-serums',
  '/shop/skin-care/face-toner': '/collections/face-toner',
  '/shop/skin-care/facewash': '/collections/facial-washes',
  '/shop/skin-care/lip-care': '/collections/skincare-lip-care',
  '/shop/skin-care/moisturizer': '/collections/moisturizer',
  '/shop/skin-care/sunscreen': '/collections/sunscreen',
  '/shop/skin-care/supplement': '/collections/supplement',
  '/shop/tool/brush-sets': '/collections/makeup-brush-sets',
  '/shop/tool/hair-tool': '/collections/hair-tool',
  '/shop/tool/sponges-applicators': '/collections/sponges-applicators',
};

const { location } = window;
const path = location.pathname.replace(/\/+$/, '');

async function recoverCollection(destination) {
  try {
    // Unpublished collections should keep the original not-found page.
    const response = await fetch(destination.href, { method: 'HEAD', redirect: 'error' });
    if (!response.ok) return;
  } catch {
    return;
  }

  destination.search = location.search;
  destination.hash = location.hash;
  location.replace(destination.href);
}

if (Object.hasOwn(legacyCollections, path)) {
  recoverCollection(new URL(legacyCollections[path], location.origin));
}
