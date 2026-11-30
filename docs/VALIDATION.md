# Validation record

Validated on 2026-11-30 against the repository's original Horizon 4.5.0 baseline, `c531fd5bb8904e7f871c308b15c64a7cb0de8e20`.

## Automated verification

The final local run passed: **557 theme files, 157 Liquid schemas, 2,544 setting values and 24 component tests**. The distribution ZIP contains 552 production files (including the original license) and passed its integrity check.

- `npm run validate`: JSON/JSONC parsing, section and block schemas, template references and order, seeded setting values, original license presence, and custom JavaScript syntax.
- `npm test`: executes the actual custom components with jsdom and, where relevant, actual Liquid markup rendered through LiquidJS. Covers carousel accessibility/timing/cleanup, collection tabs, saved-list persistence and limits, redirected product handles, cart mutation handling, quantity rules, DOM updates, dialog focus/scroll ownership, and unique IDs in repeated product fragments.
- `npm run check:theme`: Shopify Theme Check with the recommended checks enabled. Development fixtures, scripts, tests and documentation are excluded from its theme scan.
- `npm run package`: creates a theme-only ZIP and verifies its integrity, required layout and excluded development directories.
- `git diff --check`: verifies patch whitespace.

Theme Check reports zero errors. Its seven warnings are identical in check, file and message to those produced by the unmodified baseline:

| Check | File | Warnings |
| --- | --- | ---: |
| ExcessiveSettingsCount | `sections/header.liquid` | 1 |
| UnusedDocParam | `snippets/divider.liquid` | 5 |
| LiquidComplexity | `snippets/product-media-gallery-content.liquid` | 1 |

These existing checks remain enabled. The GitHub workflow repeats validation, tests, Theme Check and packaging on pull requests and pushes to `main`.

## Local rendering fixtures

`npm run preview:fixtures` renders the actual custom sections/snippets with clearly labelled QA product data. It includes a populated homepage, empty-catalog page, product details fixture, supporting pages and a cart integration boundary page. It keeps generated output outside the distributed theme.

The local renderer completed successfully, with four hero slides, eight sample cards, zero cards in the empty-catalog case, one H1 per checked page, and no residual Liquid tags. Its Shopify adapters are explicitly limited: the native product purchase/gallery area is a visual shell, and Shopify accounts, native search results, cart mutations, checkout and Admin operations are not emulated.

The available browser could not connect to the workspace's local preview server. Browser screenshots and responsive visual verification were therefore **not completed**. Automated DOM checks do not establish visual correctness or native swipe behavior.

## Shopify verification still required

No Shopify store domain, authenticated theme preview or live theme ID was supplied for this build. No live cart, payment, checkout, newsletter subscription or publishing operation was performed.

Connect the code to an unpublished theme in the intended store, assign the actual catalog and merchant settings, and complete the focused storefront checks in [STORE-SETUP.md](STORE-SETUP.md) before publishing. This is the remaining platform verification boundary, not a substitute for the automated results above.

## Phase 4 browser verification
See [PHASE-4-RELEASE.md](PHASE-4-RELEASE.md) and the browser job's report for the current automated fixture checks. Earlier baseline figures above are historical. Real Shopify visual and checkout verification remain separate; no WCAG or Core Web Vitals compliance is asserted from CI alone.
