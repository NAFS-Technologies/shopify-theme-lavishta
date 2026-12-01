# Performance-only release

Baseline: `6f4ff9811d84837b95312b3025a5ef3d64e781a5`. No design, palette, typography, template order, merchant settings, animation duration, or feature removal is intended.

- Ten always-loaded custom CSS files are combined in cascade order. Route-specific styles, motion, password and gift-card layouts keep their prior ordering. Originals remain editable; run `npm run build:styles` after an edit. CI rejects stale generated CSS and reports source/gzip/Brotli budgets.
- Browser QA compares browser-parsed rules and representative mobile/desktop computed layout against original CSS, and saves paired screenshots. Native storefront QA and live Core Web Vitals remain separate.
- Saved lists share in-flight product fragment requests, cancel when the last reader leaves, and use a bounded one-minute document cache. Quick view always fetches fresh; server-side cart state remains authoritative.
- Predictive search uses a 15-second, 12-entry document-only cache keyed by full request URL. Aborted queries, failed responses, and invalid markup are not cached. Each surface scopes its own DOM clone.
- The side-menu vendor list is inert until first opening Brands; existing search, keyboard and menu behavior remain unchanged.
- Rail bookkeeping is frame-coalesced, viewport writes and saved-list control updates are idempotent, and below-fold card image decoding is asynchronous.
- Avoid unused collection product lookups in configured hero campaigns; batch read-only cart suggestion sections with Shopify's section rendering API.

## QA / boundaries

Run `npm run check`, `npm run package`, and `npm run check:browser`. The automated previews use fixtures, not live Shopify. Evaluate before/after on the same unpublished Shopify theme, catalog, app set and device/network profile; measure transferred assets, LCP, INP and CLS. Verify real variant updates, search, cart discounts and checkout. No admin setup is required for these code changes. No numerical real-store speedup or Lighthouse score is asserted. More aggressive route-level CSS removal, font changes or markup deferral require store-specific coverage to preserve the approved design.


## Round 2

- Route-specific CSS variants preserve rule order, remove only positive route-locked selectors and keep the full bundle in the editor. Ordinary declaration whitespace is compacted; custom-property tokens are preserved. This intentionally does not purge merchant-configurable or ambiguous rules from fixture coverage alone.
- CSS/JS source ceilings are now absolute, per route where applicable. The browser report includes local-fixture DOM counts, asset waterfalls, paint and long-task observations, and a motion-enabled throttled mobile interaction run. Axe violations fail CI. These are synthetic, not real-store performance certifications.
- Native section caching is LRU-bounded (32 entries / 2 MiB conservative HTML estimate, 30 seconds), explicit fresh requests bypass it, and confirmed cart changes invalidate it. Campaign eligibility updates at actual start/end boundaries instead of polling every second.
- Saved cards, comparison and quick view use separate Section Rendering endpoints. Quick-view variants keep responsive sources; native full-resolution viewers, inactive merchandising tabs, search discovery and below-fold recents initialize only as needed. Inactive tabs retain direct collection-link fallbacks.
- Optional discovery, bundle, video-background and RTE modules load when their component exists. Critical native shopping controls remain eager. The body font is preloaded without changing the typefaces. Rail controls share geometry and observation work.

The existing full visual design, merchant settings, native shopping features and timing are retained by intent. Real Shopify CDN, installed-app profiling, physical devices, and broad unused-CSS pruning remain dependent on unpublished store access and coverage; no live Lighthouse or CWV target is claimed.
