# Lavishta V6 — native Shopify storefront

This implements the approved V6 prototype's campaign and retail composition, not its demonstration catalog. All Shopify product, variant, image, price, rating, collection and cart data remain authoritative.

## What changed
- New campaign area: 2:1 desktop composition, single swipeable campaign on mobile, optional secondary offers tile. Merchant-managed art and destinations.
- Photographic category rails, compact product cards with labelled circular actions, offer rail, three editorial campaign tiles, department tabs, brand grid, sunscreen feature, additional collection rails and discovery.
- Mobile search field with compact header state; default bottom navigation, timed promotional popup and floating campaign shortcut disabled, not removed.
- Shared V6 style system replaces the V4 presentation file. Horizon's native commerce and Lavishta's existing interactive feature library are retained. New progressive rail motion supports desktop drag, keyboard navigation and touch scrolling; reduced motion respected.
- Native collection/search, PDP, cart and drawers, footer, account entry, comparison, wishlist, guided tools, support, stores, journal, gift card and password templates receive coordinated presentation.

## Shopify Admin / theme editor
Preview the GitHub-connected theme or a duplicate before publishing. Theme editor settings may differ from the repository's defaults.
1. Home > Lavishta hero carousel: set split layout, 3 visible slides, secondary campaign enabled, confirm artwork and collection destination for each. The first slide is configured as finished artwork so the existing banner is not cropped. Add mobile artwork where appropriate. The side campaign uses the configured offers collection; it hides on mobile.
2. Home > Categories: set photographs; upload approved category photography or allow collection packshots. Verify eight category destinations.
3. Check Beauty offers, Explore beauty edits, Explore skincare and makeup, brand directory, sunscreen campaign, makeup, new arrivals and Discover beauty. Confirm collections have available products and that the theme editor points to the intended collections; empty merch rails hide rather than fabricate inventory. Upload brand logos and campaign artwork.
4. Theme settings: enable section motion, wishlist and real review ratings if populated; disable permanent bottom navigation and floating campaign shortcut / popup for V6 defaults. Check mobile header, menu links, native accounts and footer menus. Optional features remain available.
5. Verify 320–430px real Android and iOS browsers and desktop; check zoom, option selection, add-to-cart, discounts, stock, filters, predictive search, review app, cart updates, accessibility and checkout with actual Shopify data. Hosted checkout/new customer accounts are Shopify surfaces and not controlled by theme code.

## Validation boundaries
CI validates Liquid/schema/settings, unit tests and packaging. Browser fixtures use real custom Liquid with sample imagery and simulated commerce. They cannot prove live Shopify publication, actual photography, native checkout, app embeds, or physical-device performance.
