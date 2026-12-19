# Store setup and launch verification

## Already configured

The homepage contains four hero slides, a service strip, eight categories, collection merchandising, brand discovery, concerns, a campaign feature, routine steps and recently viewed products. Header, footer, cart drawer, quick add, wishlist and comparison defaults are enabled. The product template includes the native gallery/purchase form, beauty facts, disclosures, recommendations, curated sets and recently viewed. The cart has a separate suggestion section.

Real catalog data always wins. Empty catalog sections show an honest empty state or hide; data-dependent features do not fabricate products, discounts, reviews or stock counts.

## Connect the intended store

Connect `NAFS-Technologies/shopify-theme-lavishta` in Online Store → Themes → Add theme → Connect from GitHub. Select `main` and keep the new theme unpublished until verification is complete. Alternatively upload `dist/Lavishta-1.0.0.zip`, produced by `npm run package`.

The repository workflow validates code only. Shopify's GitHub integration is a separate connection; merging code does not establish that a storefront has been published.

## Search and AI discovery

- Keep Shopify’s generated [sitemap](https://lavishta.com/sitemap.xml), [crawl rules](https://lavishta.com/robots.txt), and [agent discovery file](https://lavishta.com/agents.md) in place. Shopify also serves the compatibility URLs `/llms.txt` and `/llms-full.txt` and advertises UCP discovery.
- Keep the primary domain, Shopify brand images, About and Contact pages, and the store location blocks current. Homepage structured data identifies Lavishta as the store and site publisher. Location markup uses the public address, phone, and directions entered in the Store template. Shopify’s native product and article markup uses catalog and blog data.
- In Google Search Console, verify the domain, submit `/sitemap.xml`, and check reported crawl status and indexed canonicals for the homepage, a collection page, and representative in-stock, sold-out, and multi-variant products. Look for recurring 429s in the crawl report if automated requests are rate-limited.
- In Shopify’s Google & YouTube channel and Google Merchant Center, check eligible markets, product feed and free-listing status, GTINs, and shipping and return settings. Review eligibility separately for the channels under Shopify’s agentic storefront settings. Public discovery URLs do not establish feed approval or channel eligibility.
- Internal search results, the cart, Wishlist, and Compare send `noindex`. Setting the page metafield `seo.hidden` to `1` on the Wishlist and Compare pages also removes them from the sitemap and Shopify’s storefront search.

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

Assign the `campaign` template to `/pages/campaigns` and the `offers` template to `/pages/offers`. Create and publish Pages with handles and matching template suffixes `winter-skincare-edit`, `daily-spf-edit`, `blush-edit` and `beauty-gift-sets`. The Campaigns hub uses the artwork on the Dry Skin Skincare, Sunscreen, Blush and Gift Sets collections. Each preview has up to three selected products and opens its matching landing page. If a landing page is unavailable, its preview links to the collection. Each landing page has a collection artwork cover, a comparison guide linking to shoppable chapters, and a full-collection link. Edit the hub previews or the landing-page chapters, artwork, products and answers in the theme editor. The Lookbook link uses the published Lookbook page when available, with the Campaigns alternate view as a fallback.

In **Theme settings**, keep **Offers collection** connected to **Lavishta Current Offers**. Keep that collection limited to current markdowns so the full collection matches the page. The Offers grid shows up to 12 available products with a consistent compare-at markdown across variants by default. Keep Price and Availability filters enabled in Shopify Search & Discovery for the full collection link and the BDT price shortcuts. If no products qualify, the page links back to the catalog. The header uses the collection's assigned artwork.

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

The homepage previews up to eight products from each of three ranked Online Store collections. Shopify uses Manual sort for these collections because the ranking job supplies their product order. New arrivals continues to use its own collection.

The worker uses Shopify Analytics net units and distinct orders per product, includes imported orders, excludes canceled orders, and uses completed days in Asia/Dhaka. Eligible products are active, published to the Online Store, purchasable online and excluded from gift cards. Each list is capped at 48 and takes turns selecting the next eligible product from each department in rank order.

- **Best sellers** (`best-sellers`) ranks positive net units over the last 30 completed days, with at least one order. Ties use order count descending and numeric product ID ascending.
- **Trending now** (`trending-now`) requires at least seven net units and four orders over either seven or fourteen completed days. The fourteen-day signal also requires at least two net units in each week and at least one order in the latest week. Normalize the signal and its preceding 28-day baseline to weekly net units. Lift is (signal weekly units + 4) divided by (nonnegative baseline weekly units + 4). Require lift of at least 1.5 and rank by the strongest qualifying score, calculated as the natural log of lift times the square root of signal weekly units. Ties use signal weekly units descending and numeric product ID ascending.
- **Selling fast** (`selling-fast`) requires at least three net units and three orders in the last seven completed days. Every variant must be tracked and deny overselling. The product must have one to five sellable online units, with estimated days of stock (7 × sellable units / recent net units) at most seven. Rank by estimated days ascending, then recent units descending and numeric product ID ascending. The storefront hides this shelf if fewer than three products qualify or if any saved pick fails the live stock check.

### Store-owned refresh

The [Lavishta homepage rankings workflow](https://github.com/NAFS-Technologies/shopify-theme-lavishta/actions/workflows/lavishta-rankings.yml) runs from the organization's default branch at 6:15 a.m. Dhaka time after activation. It uses the Lavishta Rankings app in the store’s Shopify Dev Dashboard and obtains a fresh Admin token for each run. Shopify requires `read_reports` and Level 2 protected-data access for ShopifyQL. The worker selects aggregate product totals only. It also needs `read_inventory`, `read_publications`, and `write_products` to inspect availability and update collection membership and order.

Use the GitHub Actions environment `lavishta-rankings`, with deployments restricted to the `main` branch. Store the app credentials as environment secrets named `SHOPIFY_RANKINGS_CLIENT_ID` and `SHOPIFY_RANKINGS_CLIENT_SECRET`. Run the workflow with **Apply** unchecked to compare the proposals with the existing collections. Run once with **Apply** checked and confirm the resulting order in Shopify. For cutover, pause the Codex refresh and set the repository variable `LAVISHTA_RANKINGS_ACTIVE` to `true`. Keep only one scheduled writer active. To switch back, disable the repository variable before resuming the Codex refresh.

Use the **Backtest** input to compare both rules across five snapshots in a 30-day period without writing collections. The current snapshot uses live sellable online inventory. Earlier snapshots use historical on-hand counts across locations and indicate whether demand continued in the following week.

Incomplete Shopify Analytics or live inventory results should fail a refresh. Review the run log and rerun after addressing the issue. The log reports aggregated counts and status.
