# Lavishta V6 — dedicated page experiences
The Lavishta draft uses the existing Shopify catalog, imagery, menus and commerce controls across the homepage, collection, product and support experiences.

## Purevea beauty preset comparison

The review covered the linked product and collection layouts, storefront pages and the trial's theme editor. The comparison build lives in the unpublished Lavishta theme.

| Surface | Lavishta behavior |
| --- | --- |
| Homepage | Full-width merchant campaign, thumbnail selection, touch scrolling and real collection tabs. The first image receives high fetch priority. Lower sections support optional fade or fade-and-lift on entry. |
| Header and menu | A desktop panel with grouped links and store-owned collection artwork. Nested disclosure, hover, click, keyboard and mobile drawer behavior use existing Lavishta navigation. |
| Collection | Collection artwork, an optional category rail, top or left filters, an optional desktop filter drawer, grid and list views, real result counts, sort and compare. Defaults remain grid and top filters. |
| Product | Equal columns, a large lead image, split layout, or a horizontal or vertical thumbnail carousel through the gallery settings. Uses actual variant imagery, native zoom, available shades, sold-out disclosure and sticky add to cart. |
| Overlay and cards | Existing predictive search, quick view, cart drawer, hover image, comparison and collection transitions handle Shopify data and focus. Reduced-motion preferences apply to transitions. |
| Editorial and utility | The theme already has About, Contact, FAQ and store templates, plus campaign and shoppable media sections that can use merchant content. |

The Lookbook uses the campaign page's alternate `lookbook` template and is linked from Shop. It supports chapter links, featured-product quick view, product shelves, and merchant video. Open `/pages/campaigns?view=lookbook` through the Lavishta draft to test the populated page.

Standard, Framed, Editorial, Centered, Tonal, Quick buy, and Compact cards are available in **Theme settings → Lavishta storefront → Product card layout**. Collection cards can override the theme default in the Product card block. The Lookbook demonstrates the six alternative layouts using its own scene settings.

Product media has two zoom options. **Detail** enables inline inspection on desktop while preserving fullscreen gallery zoom. Test them on the default product template with a mouse, keyboard, or touch.

## Shopify admin / content setup
- Preview the Git-connected theme as an unpublished duplicate first. Confirm the actual collection, product, search, cart, wishlist, compare, brand, ingredient, routine, help, contact, about, store, offers and journal routes.
- Upload appropriate collection/brand imagery and complete product metafields. Collection shortcut links are generated only from available native Shopify product-type or concern filters; enable the relevant filters in Search & Discovery if not already configured.
- Check menu collection links and images in the theme editor. The existing menu tree and native collection destinations remain authoritative.
- Contact uses Shopify's contact form; confirm notification recipient and delivery. The prior contact sections are preserved but disabled in the new template.
- Optional: create a page with the handle of your choice and assign the new **page.account-hub** template. Link it from the appropriate navigation menu if desired. The hub links to existing Shopify customer accounts and existing published wishlist/compare/contact pages. It does not replace hosted authentication, profile or order history.
- Retain all existing app blocks and merchant content. Check review widgets, local currency, discount application, cart update/error states, shipping settings and native checkout in a connected development theme.

## QA boundaries
Automated previews render actual custom Liquid and the native product-information layout wrapper using labeled fixture data. Native product media, checkout, variants, filters, account sessions, shipping rates, contact submission and server-side predictive search require a live Shopify theme preview. Fixture screenshots and device emulation are not proof of live visual approval. No fake product or marketing data are shipped in theme assets.
