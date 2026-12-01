# Round 4 release and performance verification

The performance-only release must retain all current Shopify settings, templates,
merchant typography and storefront features.

## Required checks
- Run `npm run check`, `npm run package`, and the browser/isolated journey checks.
- Confirm the PR head and current main SHA, and merge only when both the validate
  and browser jobs succeed for that head. Do not merge a known red revision.
- A Shopify merchant-editor sync can legitimately omit enabled defaults. Test
  semantic equivalence, not JSON formatting. Reconcile incoming changes instead
  of reverting merchant edits.
- Ask the repository administrator to require the validate and browser status
  checks in a branch ruleset for engineering pushes. First verify the Shopify
  GitHub app's identity and authorized bypass/sync behavior in a development
  theme; do not block the merchant editor or add a blanket bypass. This repo
  change cannot itself enable an administrative ruleset.

## Live app audit
Use the manual Theme validation workflow dispatch or locally run
`npm run check:live-apps -- https://lavishta-com-j0ytmxdw.myshopify.com/`
after installing Playwright. The anonymous probe does not authenticate, perform
cart or checkout operations, collect user data, or issue POST requests. It
reports resource domains, reported transfer sizes, app presence and layout-shift
sources. Cross-origin Resource Timing can report zero bytes without TAO headers;
this is not proof that a request had no cost. Blocking writes may prevent
analytics or app initialization, so treat the report as a constrained baseline.

Compare an unpublished candidate theme and the published baseline with the same
catalog, geography, cache state, viewport, network and device. Verify Vizup
homepage (two sections) and PDP matching/unmatched products; verify Judge.me
widgets, network requests, long tasks, video thumbnails and first interaction.
Do not remove or delay app scripts using undocumented internals. Only reserve
app dimensions when a supported API or verified product metadata identifies
matching content; reserving a large blank placeholder for every unmatched PDP
would change the approved layout.

Physical-device gates: low-memory Android Chrome, iOS Safari, Facebook and
Instagram in-app browsers; shade change, first-tap zoom, quick-shop, cart drawer,
collection back navigation, slow/offline retry and keyboard focus. Production
LCP/INP/CLS p75 and Lighthouse require live store and real-device measurements.
