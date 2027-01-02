# Phase 2K: after the purchase: returns, reviews and saved items

Rebuild three buyer pages in the finished look: `account/orders/[id]/return`, `account/orders/[id]/review` and `account/wishlist`. Follow the finished order page (`account/orders/[id]/page.tsx`): server-read, tokens, `purchasePage`, `Notice`, `Thumbnail`, the type scale, inline messages. Persian first. No mock.

This branch is stacked on `task/p3-product-facts`.

## Known faults

1. Reviews and return reasons are stored with HTML entities, and React escapes again: "it's" is shown as `it&#39;s`, and "/" as `&#x2F;`.
2. The return page accepts a short reason, the server needs 10 characters; the buyer sees only "error".
3. Rating 4.5 passes validation and then fails in the database with a 500. Two simultaneous return requests or reviews: the second gets a 500.
4. The review period counts from `order.updatedAt`, so any later change moves it, and the buyer learns that it ended only after writing the review.
5. Wishlist: a failed read is shown as an empty list; "Account" links to `/account`, which does not exist; links and the login redirect drop the language; the count and the "first 20" note may not match what is shown.
6. `alert()` pop-ups, English server errors shown to Persian readers, stars without names for screen readers and below 44 px, gray and blue colours, `left`/`ml-` spacing, Latin digits, content that appears only after several requests.

## What must always be true

- A buyer reads and acts only on their own orders, reviews and list. Existing ownership checks stay; the page and the server use the same rule for who may return or review what.
- Return eligibility, its period and its texts stay exactly as they are (`lib/return-eligibility.ts`). The page promises nothing the server would refuse, and no new promise about refunds, costs or times.
- One return per order item and one review per product and buyer. A double press or a repeat after a lost answer never creates a second one and never shows a false failure: after a lost answer, read the real state and say what was stored, or say that it is unknown.
- Reviews appear publicly only after approval, as today; say so before sending.
- Text is stored as the buyer wrote it (trimmed) and escaped once, when shown. Check every place that shows a review or a return reason, including operator pages and emails, for unescaped HTML output before removing the encoding. Do not rewrite stored rows.
- Nothing typed is lost when a request fails.

If a limit in this brief prevents one of these, stop and report it.

## Scope

1. **Return page.** Read on the server. Items as radio cards with picture, name, quantity and price; one returnable item is preselected. Reason with a visible minimum and maximum. States: nothing to return, already requested (with its status), period over, delivery not confirmed (link to contact). After sending: a confirmation on the order page or this page, not a pop-up.
2. **Review page.** Read on the server. One clear section per product still to review; products already reviewed are listed with their status (waiting, published, not published). Stars as a native radio group with words ("۴ از ۵، خوب"), at least 44 px, working with arrow keys. Title and text optional. Say when the period ended instead of showing a form. Count 90 days from the delivery time used for returns; if that time is not known, keep today's rule, and use one shared function for page and server.
3. **Order page.** Show the "review" and "return" links only where the target page would offer something, using the same functions.
4. **Wishlist.** Finished look with the shared product card, a real count in the page's digits, unavailable items with a remove button that reports failure, an empty state with one action, and `LoadError` when reading fails. If not everything is shown, page through it; do not hide items.
5. **Server routes** `api/returns` and `api/reviews`: integer rating, conflicts as 409 with a code, codes instead of English sentences for the page to translate. Keep status codes and fields that other callers use.
6. Remove dead wording from `locales/`.

## Out of bounds

Return rules and money, operator pages (except fixing unsafe output if you find any), photos in reviews, editing or deleting a review, emails' look, schema changes, new dependencies. About 16 files of product code; stop and report past 22.

## Acceptance

Persian and English at 360, 390 and 1280 px and with 32 px text: no overflow. WCAG 2.2 AA; keyboard only. Keep the meaning of existing tests. New checks:

- Integration: another buyer's order, an undelivered order, an expired period and an unknown item are refused; double return and double review give 409 and one row; rating 0, 6 and 4.5 are refused with 400; text with quotes, slash, `<b>` and an ampersand is stored as typed.
- Browser: a return from the order page to its confirmation; a short reason; a lost answer that had been stored; a review by keyboard, then shown as waiting; text with an apostrophe and `<b>` shown literally; a failed wishlist read is not "empty"; remove an unavailable item; axe and widths in both languages.

Run only typecheck, eslint, prettier and `npm test`, one at a time; no builds or servers. You may run `npx prisma generate`. Claude runs the rest. Leave changes uncommitted. End with: what changed, checks and results, what was not checked, open questions.
