# Storefront refinement — development workstream A

This release extends the existing Horizon-based implementation without replacing merchant settings, payment rules, templates already configured by the merchant, or the Shopify storefront platform. It does not publish a theme.

## New sections and templates
- Product rail: featured, bestsellers, new, restocked, trending, sale and brand presets. The selected collection determines membership and ordering; numbers are positions, not inferred sales rankings. Responsive card density is configurable.
- Promotion grid: split campaigns, offer campaigns, gift and volume offer presentations. These are merchant display sections; Shopify or an appropriate integration must enforce eligibility and discounts.
- Discovery links: category, skin type, ingredient, country and concern presets with actual selected links.
- Shoppable video: Shopify-hosted video, product link, no autoplay, captions URL and transcript. Provide captions and visual descriptions as required; test caption hosting and content accessibility.
- Flash sale: explicit timezone expiry, hidden before valid configuration and after expiration. Does not grant or remove discounts.
- Shoppable campaign image with numbered product links and matching product list; native blog-powered guides, standalone newsletter, and merchant-approved offer terms presets for gifts, volume offers, preorders and authenticity.
- Brand spotlight and optional collection.brand template. Offers page template uses the real sale collection; create the page record in Admin and assign template during controlled launch.
- Quick view: actual server-rendered product, price and eligible variants, quantity constraints, Horizon-compatible cart addition. Complex products (selling plans, gift cards, high-variant products) go to full product pages. Saved lists remain browser-local.
- Configurable mega-menu campaign image/link; optional offers page link; no default fake campaign.
- Shared CSS refinement across card density, footer, header/search, responsive rails and dialogs. Optional section motion respects reduced motion and never hides the hero or content while loading. Adjustable section spacing and tab density, plus separate morning and evening routine presets.
- Campaign popup start/end schedule, session or 24-hour frequency cap and optional merchant artwork. A future campaign becomes eligible on navigation after its start time, not while a shopper is in the middle of a page visit.

## Admin dependencies
In the unpublished theme, choose the actual collections and images for each new section. Select the optional offers page and menu campaign under Lavishta storefront settings. Quick view is available under Lavishta boosters. Do not add unapproved offers or install paid services. The optional offer rail, timed campaign, ingredient discovery links, shoppable image/video and beauty guides are pre-positioned on the homepage without replacing existing sections or settings. They stay hidden on the storefront until real resources are configured. Other presets can be added as needed. Theme settings_data remains untouched. Disable the footer's newsletter if you add the standalone newsletter to avoid duplication. Product offer terms are display only; the merchant must configure the actual fulfillment, discount or deposit rules.

## Verification boundary
The automated workflow validates Liquid schemas, JavaScript syntax, component tests and package integrity. This is not a substitute for browser or authenticated Shopify preview checks. Test quick view (including invalid quantities, stale stock, closed dialog, keyboard focus, links, sold-out and multi-variant products), campaign expiry, mobile rails, captions and theme-editor reloading. Confirm real discounts and shipping rules at checkout.

## Remaining workstream A scope
- Actual staging-based visual and accessibility audit across homepage, collection, search, PDP, cart, supporting and error pages; field Core Web Vitals cannot be certified from source alone.
- Complete localization of all existing and new custom copy.
- True bundle/volume/gift enforcement, pre-order deposits, back-in-stock notifications, verified reviews, loyalty and cross-device wishlists depend on selected Shopify integrations or apps.
- Cross-catalog restock and sales ranking data must come from real catalog/merchant automation. Do not sort only the current collection page and claim globally sold-out-last ordering.
- Customer accounts and checkout remain on Shopify-controlled surfaces.
- The repository currently has public visibility; review the retained Horizon license and restrict visibility as appropriate for the merchant-only theme. No visibility changes are made here.
