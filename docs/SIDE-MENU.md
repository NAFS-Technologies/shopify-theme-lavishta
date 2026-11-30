# Immersive side menu

## Theme editor setup

Open **Online Store → Themes → Customize → Theme settings → Lavishta side menu**. Keep **Lavishta storefront → Use Lavishta mega menu** enabled.

1. Optional: create a dedicated three-level menu under Content → Menus and select it under Side menu categories. Otherwise existing Main navigation is preserved; an unconfigured theme uses product-search destinations.
2. Select up to four quick shopping links; defaults are real New arrivals and Bestsellers sorts.
3. Select featured-brand links and a concern menu. The Brands tab uses Shopify's actual vendor names, with live client-side A–Z search; unconfigured concerns use search terms, not invented collections. Add a real brand-directory page in existing storefront settings for a full directory.
4. Enable collection thumbnails if desired; only real collection images appear.
5. Add campaign artwork, title and URL. Existing mega-menu campaign settings are the fallback. No dead campaign link is rendered.
6. Select the actual routine builder page URL, if available. The shortcut is hidden until configured.
7. Choose motion, edge gestures and recently viewed settings. The drawer respects reduced-motion preferences. Existing wishlist, account, store, rewards and reorder settings control corresponding actions. The existing language switcher is retained when multiple store languages are published.

## Behavior and verification

- Mobile header and bottom Shop navigation share one full-width drawer; desktop adds a compact trigger and retains the mega menu.
- Tab switching and three-level panels preserve parent scroll position and focus. Search and wishlist open existing native/storefront dialogs above the side menu.
- No inventory or medical claims are manufactured. No external services or app dependencies.
- Test at 320, 390, 768 and 1440 CSS px, including short viewports and landscape. Check all links on a populated store, long and Bengali labels, vendor filtering, keyboard focus/escape/back, edge swipes, reduced motion, 200% zoom, native search, wishlist and scrolling after close. Run Theme Check and the repository tests before publishing.
- Full accessibility conformance and visual fidelity require a real Shopify storefront and manual assistive technology testing; this is not a certification.
