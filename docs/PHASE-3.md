# Lavishta Phase 3: connected-store development

Baseline: the Shopify-synchronized main commit 0bee93f1bbe1aac76cbae8464c88518c04ca6be4. The storefront browser tab exposed genuine native search results and filter values. No screenshot or cross-device visual confirmation was possible from the read-only browser tab. The catalog currently has multiple vendor spellings and size values in the shade/color filter; fix the source product data instead of merging or relabeling those values in presentation.

This release preserves settings_data, existing section/block IDs and configured merchant resources. New settings provide optional controls rather than rewriting merchant data. Native product forms, gallery, variant selectors, Shopify discounts, search/facets, cart and checkout remain authoritative.

## Features
- Shared header, drawer, search, card, product, cart, footer and dialog refinements; accessible target sizes, reduced-motion behavior and optional breadcrumbs with JSON-LD.
- Native facet search for text lists with more than 12 values; no filtering of product results until the shopper selects an actual native facet. Long lists stay usable without manually expanding each.
- Configurable search discovery menu; default links to existing resources and actual catalog sort order.
- Card brand/rating presentation and optional merchant-provided promotional text. Ratings come from existing review metafields and are not fabricated. Optional promo label requires a product single-line text metafield `lavishta.promo_label`; enable only with verified terms and remove expired labels.
- Cart drawer recommendations use the configured collection, exclude products already in the cart and sold-out products, and never auto-add items. Savings use Shopify cart.total_discount (not compare-at estimates).
- Optional campaign popup split layout and desktop-only dismissible shortcut to an approved destination. No fake offer or discount enforcement.

## Release boundary
Confirm whether the connected theme is published before applying the update. No Shopify Admin write operations or publishing actions are performed here. Actual browser checks across desktop/mobile, checkout, accessibility and field performance remain required. Shopify native product schema is retained; breadcrumbs are additional structured data.

## Admin configuration
All new toggles are under Lavishta browsing and Lavishta campaign shortcuts. Select an optional search shortcut menu. Floating shortcut is disabled by default. Product labels are disabled by default; do not add claims or activate campaigns without merchant-approved terms. Native Search & Discovery values and the actual catalog remain the source of truth.
