# Lavishta beauty catalog contract

The theme reads structured beauty data from product metafields. It does not infer suitability, ingredients, product benefits, ingredient compatibility, or authenticity from a product title. Fill these values from verified product packaging or brand information during migration. Empty fields disappear from the storefront.

## Product definitions

Create the following definitions under **Settings → Custom data → Products**. Use the exact namespace and keys below. Enable storefront access when a definition offers that setting.

| Namespace and key | Shopify type | Where it appears |
| --- | --- | --- |
| `lavishta.skin_types` | `list.single_line_text_field` | Product summary; suitable for a Search & Discovery filter |
| `lavishta.concerns` | `list.single_line_text_field` | Product summary; suitable for a Search & Discovery filter |
| `lavishta.key_ingredients` | `list.single_line_text_field` | Product summary and ingredient tags; suitable for a Search & Discovery filter |
| `lavishta.benefits` | `list.single_line_text_field` | “What it does” accordion |
| `lavishta.how_to_use` | `rich_text_field` | “How to use” accordion, preserving approved links and formatting |
| `lavishta.ingredients` | `multi_line_text_field` | Escaped full ingredient list with line breaks preserved |
| `lavishta.routine_step` | `single_line_text_field` | Product specifications |
| `lavishta.texture` | `single_line_text_field` | Product summary and specifications |
| `lavishta.origin` | `single_line_text_field` | Product specifications; use the product’s manufacturing origin |
| `lavishta.volume` | `single_line_text_field` | Product summary and specifications; for example `50 ml` |
| `lavishta.related_products` | `list.product_reference` | Merchant-selected “Pairs well with” rail; current product excluded |

The theme reads list metafields through `.value` and renders rich text with `metafield_tag`. Text fields are escaped. Prefer a consistent vocabulary for filters: `Oily` and `oily skin` otherwise become different values. Do not fill every field for every item; makeup, hair care, accessories, and skincare require different information.

Use Shopify’s native product **Vendor** for the brand and native variants for size, shade, and other purchasable options. Assign variant imagery and native color swatches when available. `lavishta.volume` is a product-level statement; leave it blank when sizes vary, because the selected variant remains the source of truth.

Review stars use Horizon’s existing `reviews.rating` and `reviews.rating_count` metafields. No customer ratings or reviews are fabricated. A compatible review integration must populate them for ratings to appear.

## Product template

The default product template includes:

- Native Horizon two-column gallery, optional desktop carousel with left thumbnails, mobile pagination, zoom, variant image selection, and sticky purchase bar.
- Linked product brand, native title and prices, real review data when present, and the beauty summary.
- Native variant swatches, quantity selector, product form, accelerated checkout, and selling plan behavior.
- Overview and populated beauty data in accessible disclosure panels within the purchase column.
- Optional merchant-curated product pairings and native Shopify product recommendations.

The long product description appears in “Overview” in the Details and support block. That block also shows curated pairings when the product has related products, links to published Shopify policies, and offers Shopify’s native product question form. Select a published Contact page in the block settings if you want it as the no-JavaScript fallback. Additional detail blocks and compatible app blocks can still be inserted into the beauty-details section below the gallery.

## Product editorial sections

Use the product editor for scheduled offers and the theme editor for editorial content. Use substantiated product or campaign information.

- A timed offer uses `lavishta.flash_sale_label` (single-line text), `lavishta.flash_sale_starts_at` (optional date and time), and `lavishta.flash_sale_ends_at` (date and time). Set the corresponding sale in Shopify before publishing the label or dates. Choose the same product under **Lavishta announcements → Timed offer product** to share that schedule with the header ribbon. Update the product dates if the Shopify discount changes.
- **Product highlights** can use the product’s existing benefits with catalog images or product-specific cards with approved images and descriptions.
- **Ingredient carousel** allows product-specific ingredient cards. Choose the exact product, use approved ingredient images, and describe the ingredient based on verified packaging or brand materials.
- **Consumer study results** requires product-specific results, a source, and study details. Only enter published or approved results. Include the sample, duration, and measurement behind each percentage.
- Product metafields can also hold reusable editorial entries. The theme reads `lavishta.editorial_benefits` and `lavishta.ingredient_profiles` as lists with `title`, `image`, and `description` fields. It reads `lavishta.consumer_study` as a reference with `title`, `image`, `source`, `source_url`, `methodology`, and a `results` list with `percent` and `statement` fields. The theme editor can supply these sections on individual products using a product selector and blocks.
- **Reviews spotlight** looks up `lavishta.spotlight_review` (product JSON) when a selected product’s block has no manual quote. Store `quote`, `reviewer`, and the original `source` URL. **Trusted by customers** can read quote blocks by key from `lavishta.customer_stories` (shop JSON, with the same three fields per entry) and pair them with Shopify-hosted editorial videos.
- **Gift wrapping** uses the unlisted `LV-GIFT-WRAP` variant from **Theme settings → Gift wrapping product**. The order contains a wrapping line and, when provided, the `Gift message` order attribute. Fulfil the wrapping with the associated merchandise.

## Storefront discovery pages

These theme templates are supplied. A theme upload does **not** create Shopify page records; create the pages in **Online Store → Pages**, select the named template, then add the page links to navigation.

| Suggested page handle | Template | Behavior |
| --- | --- | --- |
| `brands` | `page.brands` | Real `shop.vendors` directory with progressive search and A–Z filtering. Native vendor collection URLs work without creating individual brand collections. |
| `ingredients` | `page.ingredients` | Six editable ingredient entries, each linking to a selected real collection or a product search. No ingredient compatibility or treatment claims. |
| `ingredient-niacinamide` | `page.ingredient-detail` | Create one guide page per ingredient and select it in the directory entry. The guide shows the page’s written content and links to the published `ingredients` page when available. A page collection reference at `lavishta.ingredient_collection` supplies the shopping link and product rail. |
| `store` | `page.store` | Experience Zone and additional editable locations. Add verified street address, hours, contacts, photographs, and directions link before publishing. |
| `faq` | `page.faq` | Accessible, editable questions and answers, plus links to configured Shopify policy pages. Operational policies must be entered by the merchant. |
| `about` | `page.about` | Editable Lavishta introduction, story, image, and discovery links. |

The brand directory works as ordinary vendor links without JavaScript. JavaScript adds combined text and initial-letter filtering, unavailable-letter disabling, live result counts, reset, and proper theme-editor reconnect cleanup. `#` groups names beginning with digits or non-Latin characters. Accents are normalised for discovery, without changing displayed vendor names.

Ingredient fallback search searches catalog text; it is not a strict metafield query. Connect each ingredient entry to a curated or automated Shopify collection when precise filtering by `lavishta.key_ingredients` is required.

## Shipping, support, and claims

Only Gulshan, Dhaka is seeded for the Experience Zone. The theme intentionally contains no invented street address, opening hours, delivery commitments, return window, contact number, or medical claim. Store buttons appear only after their real destinations are configured. FAQ policy links appear only for policies created in Shopify. Merchant-configured rich text remains the responsibility of the content owner.

## References

- [Shopify Liquid metafield object](https://shopify.dev/docs/api/liquid/objects/metafield)
- [Shopify native vendor collection URL filter](https://shopify.dev/docs/api/liquid/filters/url_for_vendor)
- [Shopify theme architecture](https://shopify.dev/docs/storefronts/themes/architecture)

## Mobile product layout

The default product template uses the mobile-first layout. It presents the brand, title and short summary before the gallery on phones, with variants, availability, delivery and native purchase controls grouped below. Simple level-three description headings become expandable rows. Rich descriptions with layout wrappers stay intact.

Use published descriptions or existing beauty metafields for product-specific directions, ingredients, benefits and other details. The Details row shows the Shopify product type and populated Shopify category fields for format, skin type and material. Additional verified data can use optional `lavishta` product metafields. Use single-line text for `finish`, `coverage`, `undertone`, `spf`, `concentration`, `scent_family` and `material`. Use a list of single-line text for `scent_notes` and `hair_types`. Empty values stay hidden. Shade and size availability continue to come from native variants. Gift cards use the same layout with their dedicated recipient form.

### Category buying facts

Use the Shopify taxonomy category as the product's primary classification. The default and pilot templates share the same buying-facts block. Makeup uses finish, coverage and undertone beside the native shade picker. Skincare uses skin suitability, concerns, texture, SPF and size. Fragrance uses scent family, notes and concentration. Tools use compatibility and included parts. Empty fields stay hidden, and size is left to the native option picker when the product has a Size variant.

For tools, use a plain **Key Specs** heading on existing descriptions or verified `lavishta` metafields for wattage, voltage, plug type, compatibility and included parts. The theme groups imported specification headings into one disclosure. Check electrical values against the label or manual supplied with the SKU. Imported description rows are retained when they supply information absent from structured fields.
