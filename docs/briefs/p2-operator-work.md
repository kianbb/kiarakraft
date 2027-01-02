# Phase 2M: operator work: start page, makers, products, reviews and returns

Rebuild the remaining operator pages (`admin`, `admin/sellers`, `admin/moderation`, `admin/reviews`, `admin/returns`) in the finished look, on the pattern of the operator order pages from phase 2L: one server reading module, the shared operator check, tabs with counts, state in the address, 20 per page, inline messages. Persian first. No mock.

This is the second of two operator briefs and builds on `task/p2-operator-orders`.

## Known faults

1. Rejecting a review that was already approved leaves the product's rating and number of reviews as they were.
2. The makers page reads the newest 50 makers and searches, filters and counts only those.
3. Rejecting a maker without a note does nothing and says nothing. A note written for one maker stays in the field when another is opened. Approving without a note stores a made-up one.
4. Two operators can decide about the same maker or review without noticing each other; the last one wins. A maker can change the shop between the operator's reading and the decision.
5. The makers', receipt and password emails (`api/admin/sellers/verify`, `lib/email-templates`) spell the brand "کیارا کرافت". The correct spelling is "کیارا کرفت".
6. The start page shows seven equal coloured tiles and four numbers below them; the numbers do not lead to the work, and products and reviews waiting are not counted.
7. A failed read is shown as an empty list. `alert`, English sentences and "N/A" on Persian pages, Latin digits and dates, gray, blue and yellow colours, a home-made dialog without focus handling, `left`/`mr-` spacing, login redirects without the language.

## What must always be true

- Only an operator reads or changes anything here, checked on the server with the shared check from 2L.
- A decision applies to what the operator saw. If the maker's profile, the review, the return or the product changed since, nothing is stored and the page shows the new state and says so. Products and returns already work like this; keep their rules and their revision and status checks.
- The public rating of a product always equals its approved reviews, after every decision and with two decisions at once.
- Identity documents stay private: the same routes, headers, checks and loader (`lib/seller-document-review.ts`). Nothing about them in an address, a log or a cached page. One maker's documents are never shown under another's name, also when switching quickly.
- Approving a maker still makes the same products visible as today and records the same events.
- The site cannot transfer money. A received return says that the money must be returned outside the site; "refunded" is never set here.
- A maker is told the reason in the words the operator wrote. Before sending, the page says who will read the note.
- Nothing typed is lost when a request fails, a double press never decides twice, and after a lost answer the page reads the real state.

- Two decisions at the same moment: one wins, the other gets a conflict (`isConcurrentChange` in `lib/fulfillment.ts`), never a server error.
- Requests have a time limit, and fields stay locked while the result is unknown.

If a limit in this brief prevents one of these, stop and report it.

## Scope

1. **Start page.** A list of the work that is waiting, in order of urgency, each with its real number and the age of the oldest item, linking to the right tab: transfers to confirm, orders to send, returns to answer, products to check, makers to check, reviews to check. Work with nothing waiting is shown quietly. If one number cannot be read, say so for that line only.
2. **Operator navigation.** One small menu on every operator page, with the current page marked, usable at 360 px and with 32 px text.
3. **Makers.** List with tabs (waiting, approved, all) and a server search by shop, name and email. One page per maker, `/admin/sellers/[id]`, instead of the dialog: shop and contact details, documents, earlier note, products waiting, then approve (note optional and not invented) or refuse (note required, at least 5 characters). No new action for makers who are already approved.
4. **Products.** Keep `reviewProduct` and its rules. New look, number waiting, maker's name, price, stock, and a quiet "nothing waiting" state.
5. **Reviews.** Tabs (waiting, published, not published); product with picture, stars with words, title and text exactly as written, publish or do not publish, and changing an earlier decision.
6. **Returns.** Tabs by status; item with picture, buyer, reason as written, order link to `/admin/orders/[id]`, and the allowed next steps from the route.
7. Remove dead wording, components and the operator routes that nothing uses any more, after checking tests and scripts.

## Out of bounds

Suspending an approved maker, editing makers' or buyers' content, refunds, return rules, document storage, emails' look (the spelling is in scope), operator orders, schema changes, new dependencies. About 16 files of product code, removed files not counted; stop and report past 22.

## Acceptance

Persian and English at 360, 390 and 1280 px and with 32 px text: no overflow. WCAG 2.2 AA; keyboard only. Keep the meaning of existing tests. New checks:

- Integration: approve, then reject a review and the rating follows; two decisions on two reviews of one product at once; a decision on a changed maker, review or return is refused and stores nothing; the 51st maker is found by search; a refusal without a note is refused; a buyer, a maker and a former operator are refused everywhere.
- Browser: from a number on the start page to the decision and back with a smaller number, for each kind of work; switch quickly between two makers with documents; a lost answer that had been stored; text with `<b>` and an apostrophe shown literally; a failed read is not "empty"; axe and widths in both languages.

Run only typecheck, eslint, prettier and `npm test`, one at a time; no builds or servers. You may run `npx prisma generate`. Claude runs the rest. Leave changes uncommitted. End with: what changed, checks and results, what was not checked, open questions.
