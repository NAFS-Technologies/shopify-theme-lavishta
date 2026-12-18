# Lavishta Shopify Theme

A custom, product-led beauty storefront for **Lavishta**, built by NAFS Technologies on the repository's existing **Shopify Horizon 4.5.0** foundation.

This is a native Shopify Liquid theme. Shopify hosts the storefront, catalog, cart and checkout. Theme functionality does not require a separate application server.

## Storefront

- Lavishta pink, white and dark text, consistent typography, spacing, controls and responsive layouts.
- Four-slide hero with merchant image pickers, mobile imagery, native swipe scrolling, keyboard navigation, pause, reduced motion and an original campaign image.
- Eight-category discovery rail, collection tabs, actual vendor brands, concerns/ingredients, campaign and service sections.
- Native Horizon predictive search, filtering, sorting, variants, zoom, cart drawer, notes, discount entry and checkout.
- Custom desktop mega menu and immersive responsive side menu: three-level navigation, Shop / Brands / Concerns discovery, real vendor search, native predictive search and optional campaign imagery. See [SIDE-MENU.md](docs/SIDE-MENU.md).
- Mobile bottom navigation and sticky product purchase controls with reserved space to prevent overlap.
- Native newsletter signup, real policy links and enabled payment icons.

## Shopping features

| Feature | Behavior |
| --- | --- |
| Wishlist | Up to 40 products stored on this browser; global dialog and optional page. |
| Comparison | Up to four real products, including prices, availability and populated beauty data. |
| Recently viewed | Up to 12 stored product handles; configurable visible count; excludes the current product. |
| Quick add | Single/default-variant products add through Shopify; products with choices open their detail page. Horizon quick shop remains enabled on native cards. |
| Curated sets | Merchant products or `lavishta.related_products`, explicit variants/quantities, combined cart addition. |
| Routine builder | Configurable steps, up to three product choices per step, skip controls and combined cart addition. Unconfigured steps use category searches. |
| Cart suggestions | Available products excluding items already in the bag, separated from cart contents. |
| Shipping progress | Currency-specific discounted merchandise value excluding gift cards. Initially disabled pending the actual shipping rule. |
| Campaign popup | Optional, once per browser session, with optional real expiry/countdown. Initially disabled. |

Saved lists degrade to session-only behavior when browser storage is blocked. Product fragments and prices are rendered by Shopify in the active storefront context. Add requests are not automatically retried after an ambiguous or successful mutation.

## Beauty product pages

The product template preserves Horizon's native gallery, product form, variants, pricing and recommendations, adding left desktop thumbnails, mobile controls, linked vendor, concise beauty facts, save/compare, accessible product disclosures, curated pairings and recently viewed products.

See [BEAUTY-DATA.md](docs/BEAUTY-DATA.md) for the exact metafield keys/types. Empty fields stay hidden. The theme does not infer skin suitability, ingredient compatibility, authenticity, ratings or inventory claims.

## Installation

1. For a new store, connect a development branch to an **unpublished** Shopify theme or upload the ZIP produced by `npm run package`.
2. In **Lavishta storefront** settings, add the final logo, choose navigation and select real offers/brands/store resources.
3. Choose collections for product tabs, categories, campaigns and cart suggestions; choose products for routines and curated sets. Default sections are already placed.
4. Create optional Shopify pages and assign the supplied templates. Templates cannot create Admin resources themselves.
5. Configure metafields and Search & Discovery, populate the real catalog, then complete [STORE-SETUP.md](docs/STORE-SETUP.md).
6. Preview real products and place a test order before publishing.

Optional templates: `page.brands`, `page.routine`, `page.ingredients`, `page.store`, `page.faq`, `page.about`, `page.wishlist`, `page.compare`. Native contact, collection, search, cart, blog, article, gift-card and password templates remain available.

No store domain, credentials or live theme ID are embedded. Repository implementation alone does **not** establish that a Shopify theme is connected, uploaded or published.

## Releasing Lavishta

Treat `main` as production. Shopify syncs that branch to the existing live theme. Work on a short-lived branch and check for Shopify editor changes before merging. Keep merchant settings, app blocks and templates in sync with live. Commit the source styles, manifest and generated assets together. Packaging checks that the compiled CSS is current.

Run the checks below, then test the complete release on an unpublished duplicate of live. Check mobile and desktop navigation, search, filters, product options, the cart, rewards and analytics. Save a rollback copy, recheck the remote branch, then fast-forward `main`. Confirm the live theme ID and repeat the storefront checks. A ZIP is a distribution artifact and omits development sources.

Edit the drawer search artwork and hair/body feature product through the theme settings. Keep shared price formatting and purchase actions in `lv-card-price-amounts` and `lv-card-purchase`. Use the shared dialog and rail helpers for focus, scroll locking and section lifecycle.

## Development

Use Node.js 24 (minimum 22.12), npm and Python 3 for ZIP packaging.

```sh
npm ci
npm run build:styles
npm run check
npm install --no-save --package-lock=false playwright@1.58.2 axe-core@4.10.3
npx playwright install chromium webkit
npm run check:browser
npm run dev -- --store your-store.myshopify.com
npm run package
```

Checks validate JSON, section/block references, seeded setting values, custom JS syntax, meaningful component behavior and Shopify Theme Check. The GitHub workflow runs the same checks without publishing a theme.

See [VALIDATION.md](docs/VALIDATION.md) for the verification record, inherited Horizon warnings and the remaining Shopify/browser verification boundary.

Packaging produces `dist/Lavishta-1.0.0.zip`, containing theme files and the retained Horizon license. Dependencies, tests, docs, preview fixtures and secrets are excluded.

`npm run preview:fixtures` creates ignored local visual fixtures. Serve the repository root (for example, `python3 -m http.server 8765`) and open `/preview/index.html`. They use actual Lavishta sections where possible but are **not** Shopify rendering, live catalog data, checkout or a Shopify theme preview. Use `shopify theme dev` against the intended store for platform verification.

## Architecture

- `assets/lavishta.css` and `.js`: shared presentation, navigation and campaigns.
- `assets/lavishta-home.*`: homepage merchandising, carousel and collection tabs.
- `assets/lavishta-commerce*`: saved products, comparison, recents, sets and cart integration.
- `assets/lavishta-beauty.*`: beauty details, brand discovery and supporting pages.
- `sections/lv-*`, `snippets/lv-*`, `blocks/lv-*`: merchant components and supporting partials.
- JSON templates and settings: visible default page composition.

Horizon owns native product forms, filters, galleries, predictive search and the main cart. Custom features integrate with its standard cart events and scroll ownership. Review upstream updates as ordinary changes; do not reset customized settings/templates to upstream defaults.

### Localization

Horizon’s existing native translations are retained. New Lavishta navigation, footer and campaign labels are available in English and Bengali, with English fallback labels in other runtime locales. Merchant section copy remains editable in the theme editor. Storefront labels live in the lavishta locale namespace. Preserve interpolation names and plural forms. Brands and rewards also have localized copy across the other storefront locales. Review translations in each market before enabling a new language.

## Platform and app boundaries

Checkout, customer accounts, payment methods, shipping rates and discounts remain Shopify-managed. Back-in-stock messages, verified reviews, loyalty, cross-device wishlists and pre-order deposits require an appropriate app/integration. Product app blocks remain available; actual rating metafields can be shown without manufacturing reviews.

Volume discounts, gifts with purchase and automatic bundle discounts must be configured/enforced by Shopify or an appropriate app. Curated sets group additions; they do not create a Shopify bundle product or grant a discount.

WooCommerce migration remains a separate operation. This repository contains no imported customer or order data.

## Foundation and assets

Baseline: `c531fd5` (repository main before customization), Horizon 4.5.0. The original [license](LICENSE.md) is retained. This derivative is for Lavishta's own Shopify store under a merchant services engagement, not a marketplace theme product.

See [ASSETS.md](docs/ASSETS.md) for the bundled original decorative image and generation prompt. Product photography comes from the merchant's catalog.

### Styles and page loading

Edit the source CSS listed in `scripts/build-style-bundle.mjs`. Run `npm run build:styles` to update the shared chunks, product and interaction bundles, style manifest, Liquid loader and build exclusions. The common bundle is a local comparison file. The password and gift card layouts still need their standalone styles.

`layout/theme.liquid` loads shared styles through `snippets/lv-shared-styles.liquid`. Add page styles to `snippets/lv-route-styles.liquid`, which also supplies the local preview and performance checks. Keep native facet overrides after Shopify's `content_for_header`. The editor loads every route for section previews.

Mobile panels use the visible height and top offset from `assets/lavishta-mobile.js`. Use the shared panel properties in `assets/lavishta-editorial.css` so keyboards and viewport changes affect drawers consistently. Keep horizontal positioning and desktop anchors specific to the panel.

When adding optional components, keep the Liquid fallback usable before upgrade. The loader and saved-product controls use `insertedRoots` from `assets/lavishta-frame.js` to process each inserted subtree once per mutation batch. Cart changes use Shopify's returned section markup for both filled and empty states.

### Verification

- `npm run check` checks generated styles, performance budgets, theme structure, unit tests and Shopify Theme Check. Static reference tests cover literal Liquid renders, asset links, relative module imports and unused custom snippets. Check computed paths separately.
- `npm install --no-save --package-lock=false playwright@1.58.2 axe-core@4.10.3
npx playwright install chromium webkit
npm run check:browser` regenerates the fixtures and exercises different viewport sizes, keyboard and touch navigation, drawers and purchase controls. Use an environment with Playwright and its Chromium and WebKit browsers installed.
- `npm run check:performance` reports full head styles and the historical source budgets. Use `npm run check:journeys -- /path/to/rendered-baseline` to compare fixture journeys. Measure the actual storefront separately with third-party integrations enabled.
- `npm run package` creates the distributable ZIP. Test a duplicate of the current live theme first. Confirm the theme ID, compare rendered content and exercise filtering, navigation, search, product selection, cart removal and tracking before release.
