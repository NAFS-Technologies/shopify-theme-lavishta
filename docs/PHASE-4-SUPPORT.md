# Phase 4 — supporting pages, campaign builder and localization

Refines existing brand, ingredient, store, FAQ, about, footer and contact designs while preserving configured content. FAQ search operates locally on the merchant's actual questions/answers; native details remain available without JavaScript. Contact template retains Shopify's native contact form and adds actual account/policy/store/FAQ links only when available. Campaign page template combines editable promotion grid, selected product rail, approved terms, optional mix-and-match and app blocks. Configure real links, art and promotions before sharing the page.

English/Bengali interface translations expanded across shopping feedback, saved pages, brand directory, FAQ, store and about. Merchant-authored page headings, menu text, product descriptions, offer terms and external app messages require their own translations. Remaining low-frequency theme copy should be verified in the localization audit.

## Integration slots (no third-party service is enabled)
- Add an approved installed review app block in the new PDP app integration section, or the native product details app-block area. The review provider handles genuine reviews, photo reviews and filters.
- Add a real back-in-stock app block; choose always visibility when variant availability differs. Provider must register consent, variant IDs and actual stock events and send notifications. No mock notification form.
- Configure approved loyalty, reorder and account wishlist URLs under Lavishta integrations. Native Shopify account links remain. The provider must authenticate and authorize each customer's data; the theme never exposes order data or claims to sync the local wishlist.
- For personalized recommendations use the Shopify native recommendation system or an approved app block. No invented personalization, customer data processing or tracking integration is introduced.
- The new app integration section has no blocks by default and renders nothing on the storefront until configured. No app installation, paid subscription, data transfer or Admin write is performed by this release.
