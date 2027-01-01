# Honest seller numbers, arrow direction, open code-scanning alerts

Three small fixes, no redesign.

1. **Seller statistics.** `app/api/seller/stats/route.ts` returns a made-up `averageRating: '4.8'`, and revenue adds unit prices without quantity. Return the real average and count of `APPROVED` reviews of the seller's products, and `null` when there are none. Revenue is unit price × quantity, in integer Toman, for orders that count as sold; work out from the existing order and payment rules which those are, and explain the choice in one comment. Cancelled and unpaid orders are not revenue. Orders counts distinct orders, not order lines. Calculate in the database, not by loading every row. `seller-dashboard.tsx` shows the values in the page language's digits, and "no reviews yet" (translated) instead of `0.0`.
2. **Arrows.** Back and next icons (`ArrowLeft`, `ArrowRight`, `ChevronLeft`, `ChevronRight`) must follow the reading direction: back points right in Persian, next points left. Keep one icon per meaning and add `rtl:rotate-180`; use logical spacing (`me-*`, `ms-*`) instead of `mr-*`, `ml-*` and `isRTL` branches. `ExplorePagination` swaps icons by locale: simplify it the same way. Never flip twice.
3. **Code-scanning alerts 75, 76 and 77,** all in tests: `test/application.http.test.mjs` around lines 56-57 (HTML tags filtered with a regular expression) and `test/admin.verifySeller.test.ts` around line 214 (URL checked by substring). Fix the cause, for example by parsing the URL and comparing its host. Do not weaken what the tests check and do not suppress the alerts.

Tests: the statistics with several quantities, a cancelled order, an unpaid order, two lines in one order, pending reviews and no reviews, and another seller's data staying out. Put database behaviour in an integration test registered like the existing ones.

Out of bounds: colours, other layout, other APIs, dependencies, database schema. About 20 files, most of them one-line icon changes; stop and report past 30.

Run only typecheck, eslint, prettier and `npm test`, one at a time; no builds or servers. Claude runs the rest. Leave changes uncommitted. End with: what changed, checks and results, what was not checked, open questions.
