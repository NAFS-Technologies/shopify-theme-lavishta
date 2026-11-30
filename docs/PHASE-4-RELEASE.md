# Phase 4 — release and verification

## Automated gate
The original theme validation job continues to run schema/JSON checks, jsdom component and commerce tests, Shopify Theme Check, and package integrity. The browser job installs pinned QA-only tools, renders labelled local Liquid fixtures, and uses real Chromium across mobile, tablet and desktop. It saves screenshots and a JSON report as a CI artifact. The report covers document overflow, unnamed visible buttons, uncaught script errors, hero navigation, footer, actual fixture quick view, FAQ, brands, recent searches and comparison. Axe WCAG 2.2 A/AA rule findings are reported for review, not a conformance certificate. No live endpoints or shopper accounts are used in fixture QA.

Local QA:
```sh
npm ci
npm install --no-save --package-lock=false --ignore-scripts playwright@1.58.2 axe-core@4.10.3
npx playwright install --with-deps chromium
npm run check:browser
```

## Real Shopify release gate (not replaced by fixture checks)
1. Confirm the exact connected theme and sync commit. Duplicate the theme to an unpublished QA copy if the main-connected theme is already published. Export/record current merchant settings and ensure the latest catalog and menu mappings.
2. Inspect actual homepage, listings/search, multi-variant and unavailable PDPs, cart and all supporting pages at 360/390/768/1440/1920px. Verify all navigation destinations, no unexpected page shifts, keyboard focus, reduced motion, 200%/400% zoom, screen reader names and color contrast. Review axe findings plus manual WCAG 2.2 AA checks.
3. Verify real Shopify search and filter result counts, sale variant price, add/remove/quantity, discount stacking and eligible shipping destinations; create controlled test orders only with merchant approval. Verify inventory, native checkout, payment, notifications, app-backed reviews/restock/loyalty/reorder and account wishlist when those providers are configured.
4. Run Lighthouse on the actual connected staging theme using representative catalog pages and mobile throttling. Track p75 field LCP <=2.5s, INP <=200ms and CLS <=0.1 after sufficient traffic. Fixture metrics cannot establish production field Web Vitals.
5. Audit public same-origin links and SEO redirects, canonical tags, product and breadcrumb structured data, metadata, product availability, policy pages, locale switching and all approved content. Confirm Bengali translations of merchant content and third-party app UI separately.
6. Do not publish until business acceptance. Preserve settings_data and configured JSON sections when moving to a separate production release branch; use approved changes to avoid two-way sync collisions.

## Rollback
Keep an unpublished known-good Shopify duplicate and the verified Git commit. If a regression occurs, restore the known-good published theme from Admin as authorized; for code rollback create a revert PR from current main, review conflicts with subsequent merchant sync commits, and validate before merge. Do not hard reset the connected branch or overwrite settings_data. Record the failing URL, viewport, test evidence and the exact release SHA. No release here installs third-party services or publishes a theme.
