# Mobile-first refinement — release verification

Mobile accounts for approximately 99% of Lavishta shoppers. Preserve the existing theme branding, section layouts, real catalog data and merchant settings. The first batch improves existing components, not a new visual design.

## Implemented in this batch

- Retains the already-merged immersive three-level side menu (PR #12) as the sole navigation implementation. Adds mobile back via the native dialog cancel event and safe-area/keyboard treatment. Its existing merchant settings and real catalogue links remain intact.
- Localized, server-seeded mobile bag count, confirmed Shopify cart event synchronization, and history-cache reconciliation; no extra normal cart requests.
- Context-aware navigation visibility during open dialogs, keyboards and the native sticky purchase dock; stable page padding, safe-area spacing and reduced-motion support.
- Expanded local Chromium regression coverage at 360px and 430px, cart count and menu state; fixture tests do not emulate native Shopify checkout or real-device behavior.
- Existing sticky-header compact setting applies to the optional second row on mobile; search and cart remain native Shopify features.
- Mobile quick-view sheet, larger touch targets, responsive rails that preserve merchant-selected card counts, duplicate quick-view removal for variant cards, narrow-screen safeguards, and a readable label on the existing native sticky purchase CTA.
- Touch-only devices skip secondary hover image downloads in custom product cards. Brand directory JavaScript loads on the directory section (globally only in the theme editor).
- Promotional dialog does not interrupt text entry. Modified link clicks retain native behavior.

## Shopify Admin

No new mandatory setting. Preserve current settings_data.json, templates, collections, navigation, payment and shipping configuration. Optional: configure the existing side-menu merchandising options as documented in SIDE-MENU.md. Enable the existing mobile navigation and compact header settings only if wanted; the theme honors current merchant choices.

## Release gates

Use an unpublished Shopify theme first. At 320, 360, 375, 390, 412, 430 and 480 CSS pixels, verify: no page overflow; all menu levels, back/close, real collection links, language switching and keyboard behavior; search and filtered listing history; two-column grids and rails; gallery gestures and variant price/availability; quick view success/failure; mobile bag count (including quantity updates, cart removal and back/forward); sticky buy bar does not stack with navigation; cart discounts, recommendations, checkout and empty states; promotional dialog; wishlist, compare, brand/ingredient directories, routine and shade finder, support/footer. Verify 750px and desktop breakpoints for regressions. Test iOS Safari, Android Chrome, Samsung Internet, Facebook and Instagram in-app browsers; reduced motion and 200% zoom; contrast and accessibility. Test slow mobile network, LCP <=2.5s, INP <=200ms and CLS <=0.1 (field p75 targets, not results).

## Remaining work / limitations

This batch is not a complete rendered visual audit, device test or all eleven phases. Live storefront data, app integrations, Shopify checkout, PDP media gestures, filter history, sold-out ordering, quantity undo and full performance measurements require separate evidence. Do not change checkout behavior or merchant settings without verifying the published/unpublished theme boundary. Existing navigation and purchase features remain intact. Run npm run check and npm run package; browser-based QA remains required before declaring the mobile release complete.


## Completion batch — mobile shopping journeys

- Catalog: mobile infinite pagination no longer inserts a history entry per appended page. The product click saves the actual result page, filter/sort URL and relative card offset, restored on a fresh history return; same-document filter history reloads the server results instead of leaving stale filters. Desktop pagination is unchanged.
- PDP: only the current successful variant response updates the URL; failures expose retry and prevent stale purchases. Gallery keeps unchanged media in place, ignores superseded responses, exposes an explicit zoom control, loads non-primary media lazily, and improves full-image zoom, double tap, pinch midpoint and touch cancellation. Native variants, inventory, quantities and Shopify forms remain the source of truth.
- Cart: removal stays visible until the native cart mutation confirms success; changes address real line keys. Eligible simple lines can be restored once using native add-to-cart. Properties, subscriptions, gift cards and nested/bundle lines are excluded. Never automatically retry an ambiguous mutation. Prices/discounts are recalculated by Shopify.
- Existing mobile page designs receive targeted spacing, touch, wrapping and short-screen improvements; existing merchant imagery, settings and section order are preserved. Hero/tab JS is section-scoped, disabled side-menu assets are omitted, and desktop-only carousel buttons are not built on mobile. PDP non-primary images are lazy; this is a source-level optimization, not a measured Core Web Vitals pass.
- Local fixture tests cover catalog anchor, cart undo, mobile quick view and added viewports. Native Shopify Section Rendering, product/cart/checkout responses and physical-device behavior still require a populated unpublished Shopify preview. Test iOS Safari, Android Chrome/Samsung Internet, Facebook/Instagram webviews, real touch gestures, payment options, discounts, app integrations, 200% zoom, screen readers, and field p75 Web Vitals. No new mandatory Admin settings.

- Browser QA includes touch-enabled Android Chrome and iOS Safari-engine emulation (Playwright Chromium/Pixel 7 and Linux WebKit/iPhone 13), not physical devices. The suite requires actual touch delivery and records the emulated browser's reported pointer capabilities; these capability flags may differ from a physical iPhone. The catalog test navigates a fixture product and uses browser Back with preserved filter/sort state. Actual iOS/Android, Samsung Internet, Facebook and Instagram in-app browser verification remains a live-preview release gate.
