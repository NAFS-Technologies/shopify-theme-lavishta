const legacyCollections = {
  '/shop/accessories/body-mist-accessories': '/collections/body-mist-accessories',
  '/shop/cerave': '/collections/brand-cerave',
  '/shop/eyes/brow': '/collections/brow',
  '/shop/eyes/eyeliner': '/collections/eyeliner',
  '/shop/eyes/eyeshadow': '/collections/eyeshadow',
  '/shop/face/blush': '/collections/blush',
  '/shop/face/concealer': '/collections/concealer',
  '/shop/face/face-primer': '/collections/face-primer',
  '/shop/face/foundation': '/collections/foundation',
  '/shop/face/highlighter': '/collections/highlighter',
  '/shop/face/setting-spray': '/collections/setting-spray',
  '/shop/hair/hair-care': '/collections/lavishta-haircare',
  '/shop/k-beauty': '/collections/k-beauty',
  '/shop/lips/lip-gloss': '/collections/lip-gloss',
  '/shop/lips/lip-liner': '/collections/lip-liner',
  '/shop/lips/lipstick': '/collections/lipstick',
  '/shop/skin-care': '/collections/skincare',
  '/shop/skin-care/ampoule': '/collections/ampoule',
  '/shop/skin-care/body': '/collections/lavishta-bath-body',
  '/shop/skin-care/cleanser': '/collections/lavishta-cleansers',
  '/shop/skin-care/essence': '/collections/essence',
  '/shop/skin-care/eye-care': '/collections/lavishta-eye-care',
  '/shop/skin-care/face-serum': '/collections/lavishta-face-serums',
  '/shop/skin-care/face-toner': '/collections/face-toner',
  '/shop/skin-care/moisturizer': '/collections/moisturizer',
  '/shop/skin-care/sunscreen': '/collections/sunscreen',
  '/shop/tool': '/collections/lavishta-beauty-tools',
  '/shop/tool/brush': '/collections/brush',
  '/shop/tool/hair-tool': '/collections/hair-tool',
  '/shop/tool/sponges-applicators': '/collections/sponges-applicators',
};

const { location } = window;
const path = location.pathname.replace(/\/+$/, '');

if (Object.hasOwn(legacyCollections, path)) {
  const destination = new URL(legacyCollections[path], location.origin);
  destination.search = location.search;
  destination.hash = location.hash;
  location.replace(destination.href);
}
