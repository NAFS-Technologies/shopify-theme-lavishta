# Lavishta retail V4

This rebuild introduces a new image-led retail layout and reduces the default
homepage to one campaign, a category rail, two product rails, a brand rail and
the store visit. The optional feature library remains available in the editor.
No product, customer, order, app, payment, shipping or navigation data is removed.

The new retail stylesheet is used by the theme layout and local fixtures. Native
Horizon remains responsible for product variants, media, catalog results,
filtering, cart mutations, checkout and Shopify accounts. Existing custom
element contracts remain loaded for optional wishlist, comparison, bundle,
finder, promotion and other sections.

## Merchant review
- Check that the new arrivals collection is populated, and choose the desired
  collection for the Shop beauty rail. All products is the non-ranked default.
- Review the campaign artwork at mobile and desktop sizes. Existing artwork is
  retained; the banner is not cropped to invent a new composition.
- The announcement and Watch & shop sections remain configured but are disabled
  in the committed default composition. Shopify editor settings on an existing
  published theme can differ from the source templates. Review those settings
  before publishing.
- Confirm the brand directory, help links, and shipping/refund policy links.
- Preview every template on a duplicate theme with actual catalog images and
  merchant content. Verify variant selection, add to bag, discount, checkout,
  cart updates, filters, search and screen reader behavior.
- Shopify-hosted checkout and new customer accounts are platform surfaces, not
  theme templates. Their customization is a separate admin task.

## Validation
The local fixture suite exercises custom Liquid and simulated interactions. It
does not certify the real Shopify backend, real devices, app embeds or checkout.
