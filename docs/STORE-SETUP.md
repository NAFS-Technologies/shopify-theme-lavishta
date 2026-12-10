# Store setup and launch verification

## Already configured

The homepage contains four hero slides, a service strip, eight categories, collection merchandising, brand discovery, concerns, a campaign feature, routine steps and recently viewed products. Header, footer, cart drawer, quick add, wishlist and comparison defaults are enabled. The product template includes the native gallery/purchase form, beauty facts, disclosures, recommendations, curated sets and recently viewed. The cart has a separate suggestion section.

Real catalog data always wins. Empty catalog sections show an honest empty state or hide; data-dependent features do not fabricate products, discounts, reviews or stock counts.

## Connect the intended store

Connect `NAFS-Technologies/shopify-theme-lavishta` in Online Store → Themes → Add theme → Connect from GitHub. Select `main` and keep the new theme unpublished until verification is complete. Alternatively upload `dist/Lavishta-1.0.0.zip`, produced by `npm run package`.

The repository workflow validates code only. Shopify's GitHub integration is a separate connection; merging code does not establish that a storefront has been published.

## Catalog and metafields

Import products, variants, media, vendors and inventory through the approved migration process. Verify prices, compare-at prices, currency, variant SKU/barcode values and stock policies. Collection-wide ordering should use actual collection sorting/merchandising, not JavaScript that reorders only the current page.

Create the product metafields in [BEAUTY-DATA.md](BEAUTY-DATA.md). Start with representative products: a single-variant serum, a product with sizes, a makeup product with shade imagery, a sold-out item, a discounted item and a product with curated companions.

Configure Search & Discovery using appropriate catalog fields: availability, price, vendor, product type, skin type, concerns and ingredients. Verify the resulting filters in actual collections and search. The theme cannot bypass Shopify's platform limits.

## Navigation and pages

In **Theme settings → Lavishta storefront**, select a nested Shopify menu. Until one is selected, the theme provides usable product searches and native vendor links. Use actual resource selections for categories and promotions.

Create optional pages in Online Store → Pages and assign these templates:

| Page | Template | Required setup |
| --- | --- | --- |
| Brands | `brands` | Uses real vendors; optional featured branding. |
| Build a routine | `routine` | Select up to three real products per step and review the combination. |
| Ingredients | `ingredients` | Supply ingredient/category entries and their collection destinations. |
| Visit Lavishta | `store` | Verify exact address, opening hours, contact details and map URL. Only Gulshan, Dhaka is seeded. |
| Help / FAQ | `faq` | Enter approved delivery, returns, payment and product-care answers. |
| About Lavishta | `about` | Add approved brand content and photography. |
| Wishlist | `wishlist` | Optional; global dialogs already work without a page. |
| Compare | `compare` | Optional; global dialogs already work without a page. |

Select Brands and Store pages in theme settings after creating them. Add the other pages to the merchant menus. A template does not create a Shopify Page or its URL. Footer policy links appear only when the corresponding policies exist.

## Images and merchandising

Upload the final logo and campaign photography. The first hero ships with an original, unbranded decorative still life; it does not depict a specific SKU for sale. Merchant-selected campaign imagery takes priority.

Connect collections for the product tabs, category tiles, campaigns and cart suggestions. Additional unconfigured tabs stay hidden on the storefront and remain available in the editor. Routine steps are usable category links before products are selected; selecting products enables explicit variant/quantity pickers. The theme does not certify ingredient compatibility.

## Shipping, promotions and payments

**Shipping progress starts disabled.** Configure the matching Shopify shipping rule, destination and eligibility requirements before enabling the display. It uses discounted merchandise value excluding gift cards; verify this matches the actual rule. Enter the threshold in major currency units and the ISO currency. A currency mismatch hides the display.

**The popup starts disabled.** Supply a real destination and approved copy. An optional expiry must use ISO 8601 with an explicit timezone, e.g. `2027-01-31T23:59:00+06:00`. Invalid/expired dates suppress automatic display. The countdown does not reset or create a discount.

Configure payment gateways, manual/COD instructions, delivery rates, markets, taxes, policies and notifications in Shopify. Theme code cannot enable bKash, COD, SSLCommerz or a courier service by itself. Curated sets group cart additions; automatic bundle discounts, gifts with purchase and volume discounts require Shopify/app configuration.

## Verify before publishing

Use an unpublished theme with real catalog data:

- At 360, 390, 768 and 1440 pixels: no horizontal page overflow, clipped menus or overlapping sticky controls.
- Keyboard: menu, search, wishlist, comparison, variants, carousel and cart; Escape closes dialogs, focus returns to the trigger and modal background scrolling is locked.
- Search/filter: counts, sorting, empty states and browser back navigation.
- Product media: thumbnails, swatches, variant-specific image, zoom, sold-out and required purchase-plan behavior.
- Cart: quick add, native multi-variant selection, curated multi-add, quantity rules, inventory rejection, remove, discount codes, notes and updated totals.
- Saved products: save/remove, reload, limits, deleted products, blocked storage and second-tab synchronization.
- Newsletter: actual Shopify success/error and subscription behavior.
- Checkout: configured payment/shipping/tax totals and a Shopify test order through the intended Bangladesh payment and delivery flow.
- Migration: product/customer/order/review reconciliation, redirects and canonical URLs in the separate migration project.

Automated checks verify code/schema and component behavior. This initial repository implementation has no authenticated Shopify store context; store rendering, live inventory, payment gateways and checkout still require this verification.


## Editorial and shopping settings

- In **Theme settings → Lavishta boosters**, select a centered dialog or side drawer for desktop Quick View. Mobile uses the compact sheet. Select a dedicated paid gift-wrap product only after confirming the price and fulfillment process. The product must be active on the Online Store with one purchasable paid variant. The cart records the gift message on the order.
- In **Theme settings → Product cards**, select how the alternate image enters and whether eligible products show scheduled sale ribbons. See [product editorial data](BEAUTY-DATA.md#product-editorial-sections) for campaign fields.
- Select **Editorial** in the collection’s theme template menu to use the three-image masthead. The alternate also previews at `/collections/all?view=editorial`. Adjust the imagery in **Collection heading**.
- **Spotlight Picks** lives in the footer group. Product picks pull actual prices. Add a code only after creating and verifying the matching discount. **Lavishta announcements** supports a continuous ticker when two or more announcements are active.
- **Shoppable looks**, **Expandable gallery**, **Social gallery**, and the home editorial sections are managed in the theme editor. Choose real collections, products, links, and licensed images.
- **Reviews Spotlight**, **Trusted by customers**, and **Press quotes** render only with approved names, statements, products, videos, or press attribution. Add them in the theme editor when those materials are available.

## Homepage rankings

The homepage displays separate compact shelves from three Online Store collections. The Codex refresh runs automatically at 6:15 a.m. Dhaka time and writes the membership and ranked order into the collections. Shopify labels this sort order Manual because an external process supplies it. Each shelf previews up to four products. New arrivals uses its existing collection in a separate section below Brands. Home previews use alternate packshots when configured in the theme and fall back to the product’s featured image.

- **Best sellers** (`lavishta-best-sellers`) uses the top 20 eligible products by net units sold in the last 30 completed store days.
- **Trending now** (`lavishta-trending-now`) compares the last seven completed days with the preceding 28 days. The starting rule is at least seven units across four orders, with smoothed lift of at least 1.5. Divide recent units plus four by the prior weekly average plus four. Rank by the natural log of that lift multiplied by the square root of recent units.
- **Selling fast** (`lavishta-selling-fast`) uses at least three units across three recent orders, one to five tracked sellable units across the product, and no more than five estimated days of stock at the recent pace. The homepage hides the shelf if fewer than three products qualify or if any saved pick fails the storefront stock check.

Use Shopify Analytics net units, exclude canceled orders, and verify that ranked products are active, published, purchasable online, and excluded from gift card merchandising. Refresh the collection memberships and order together. Check the Shopify reports for imports or adjustments that can distort comparisons.
