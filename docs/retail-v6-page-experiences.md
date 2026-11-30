# Lavishta V6 — dedicated page experiences
The approved V6 homepage merchandising template and hero remain unchanged. Shared footer and navigation now follow the rebuilt page experience.

## Shopify admin / content setup
- Preview the Git-connected theme as an unpublished duplicate first. Confirm the actual collection, product, search, cart, wishlist, compare, brand, ingredient, routine, help, contact, about, store, offers and journal routes.
- Upload appropriate collection/brand imagery and complete product metafields. Collection shortcut links are generated only from available native Shopify product-type or concern filters; enable the relevant filters in Search & Discovery if not already configured.
- Check menu collection links and images in the theme editor. The existing menu tree and native collection destinations remain authoritative.
- Contact uses Shopify's contact form; confirm notification recipient and delivery. The prior contact sections are preserved but disabled in the new template.
- Optional: create a page with the handle of your choice and assign the new **page.account-hub** template. Link it from the appropriate navigation menu if desired. The hub links to existing Shopify customer accounts and existing published wishlist/compare/contact pages. It does not replace hosted authentication, profile or order history.
- Retain all existing app blocks and merchant content. Check review widgets, local currency, discount application, cart update/error states, shipping settings and native checkout in a connected development theme.

## QA boundaries
Automated previews render actual custom Liquid and the native product-information layout wrapper using labeled fixture data. Native product media, checkout, variants, filters, account sessions, shipping rates, contact submission and server-side predictive search require a live Shopify theme preview. Fixture screenshots and device emulation are not proof of live visual approval. No fake product or marketing data are shipped in theme assets.
