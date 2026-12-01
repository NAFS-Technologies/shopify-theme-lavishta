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

## Round 3

The Round 2 route variants duplicated most shared rules under distinct URLs. Round 3 builds a cascade-ordered set of shared assets and a small number of exclusive segments from the same canonical styles. Editor/unknown routes load all segments; known routes omit only verified route-locked runs. The original reference bundle remains a build/test input, not a deployed CSS dependency. The package and CLI ignore list exclude build-only inputs and retain the password page's required styles. The build rejects stale generated files; packaging rejects references to excluded assets.

The CI source budget now includes homepage-to-product and homepage-to-collection-to-product journeys, using distinct asset names to measure cross-page reuse. A separate browser benchmark compares the pinned Round 2 fixture and candidate on the same runner, using cacheable compressed assets, cold/warm navigation, mobile/desktop, a throttled motion-enabled run, isolated timing, and CSS/JS coverage. See `preview/browser-report/journey-performance.json` in CI artifacts. Fixture coverage is diagnostic only: it is not proof that a rule is unused across merchant settings.

Inactive merchandising panels fetch only the products of the selected collection using Shopify Section Rendering endpoints, retaining merchant artwork, links, tab limits, available-first ordering and the editor/no-JS fallback. Optional native purchase-detail modules load on relevant markup; native shopping controls remain eager. Quick-shop snapshots are short-lived and bounded, and cart events invalidate them. Product image candidates and hero priorities are responsive; fullscreen media retains responsive candidates and loads the maximum-resolution image when zoomed.

No setting or template changes. Store access remains necessary to verify section rendering against the live catalog, installed apps, checkout, first-interaction latency on actual devices, production Lighthouse scores and field CWV. The 100–150 KB global CSS stretch goal is not claimed; unrestricted merchant components and cascade constraints require further evidence before more aggressive pruning.

Concurrent native section requests now share a read with independent consumer cancellation. Confirmed cart updates reuse bundled suggestion HTML before issuing any missing read-only section requests. No mutation is retried automatically.

## Round 4

Stabilization restores explicit valid product guards and separate generic,
product-specific and empty ingredient fixtures. Server-side active countdown
markup reserves the existing layout at first paint; the client verifies and
updates eligibility on variant insertion and visibility changes. Tab requests
use fixed smaller endpoint variants, cancel superseded work, and preserve
temporary rail space. The shared rail monitor tracks asynchronously inserted
children, and fragment caches have byte ceilings and invalidation. Quick-shop
cart handling shares a document listener. Comparison tables and cart suggestions
load only when used. Optional native components are discovered by markup while
purchase controls remain eager. Editorial carousel observers initialize near
viewport or on input. The ordered CSS generator removes only identical
declarations in identical selector and conditional contexts, preserving all
fallbacks and original stylesheets for reference. No design redesign or template
changes are included in this PR.

The isolated benchmark now records layout shift source categories and session
CLS, route DOM/JS budgets, local timing regression ceilings, and cross-page
cache reuse. Static import graphs include head dependencies and report dynamic
imports separately. See [Round 4 release verification](ROUND-4-RELEASE.md).
Aggressive CSS deletion and live app/device performance targets are not
certified by local fixtures.
