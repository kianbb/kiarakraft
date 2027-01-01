# Phase 2L: operator orders, one place for payment and delivery

Replace three operator pages (`admin/orders`, `admin/payments`, `admin/shipping`) with one order list and one order page in the finished look. Follow the finished buyer and maker order pages: server-read, tokens, `Notice`, `Thumbnail`, the type scale, inline messages. Persian first. No mock.

This is the first of two operator briefs. The second covers the operator home, makers, products, reviews and returns.

## Known faults

1. Two ways to confirm a bank transfer behave differently. `POST api/admin/payments/mark-paid` tells the buyer but asks for no reason. `PATCH api/admin/payments` asks for a reason and refuses old or large payments, but never tells the buyer. The refusal says "additional verification", which does not exist.
2. Cancelling a paid order does not return the stock that the payment took, and nothing shows that the buyer's money is still held.
3. The order list reads every order in the database at once. The payments filter keeps the old page number, so a filtered list can look empty.
4. Links to an order only work through a search on the shipping page. An order without a shipment has no page at all.
5. Pressing "search" on the shipping page asks the server on every key and again on Enter; an older answer can replace a newer one.
6. A failed read is shown as an empty list. English words and raw codes on the Persian pages (`PENDING`, `OFFLINE:INITIATED`, "Customer", "Created"), Latin digits, `alert`, `prompt` and `confirm`, gray, blue and yellow colours, login redirects without the language.

## What must always be true

- Only an operator reads or changes anything here. Every page and every route checks it on the server.
- A payment is confirmed at most once. Stock is taken exactly once per confirmed order, in the same transaction. Keep the locks, the amount check (`claimOfflinePaymentOrder`), the events and the `order_paid` message with its de-duplication key.
- There is one way to confirm a transfer. The operator enters the amount that arrived and a bank reference or note. The server compares the amount with the payment and refuses a difference; nothing is confirmed then. Amount and reference are kept in the payment's record together with who and when. Persian and Arabic digits and separators are accepted.
- Cancelling a paid order puts exactly the ordered quantities back, once, in the same transaction as the status change. Cancelling an unpaid order changes no stock. A product that has since been hidden or is waiting for review gets its stock back too, and stays hidden.
- The site cannot transfer money. A cancelled order whose payment was received says so plainly ("money received, return it outside the site"), on the list too. Never show or set "refunded", and never tell the buyer that money was sent.
- Order and shipment change together through `lib/fulfillment.ts`. Its rules for allowed steps stay as they are.
- A double press, a second operator, or a lost answer never repeats an action and never shows a false failure: a conflict shows the current state and says that it changed; after a lost answer, read the real state again.
- Nothing typed is lost when a request fails.
- Reading a page never changes an order.

If a limit in this brief prevents one of these, stop and report it.

## Scope

1. **List, `/admin/orders`.** Read on the server, 20 per page, state in the address (`status`, `q`, `page`) so that Back works. Tabs in the order of the work, each with a real count: waiting for payment, to send, on the way, delivered, cancelled, all. Opens on "waiting for payment". Search by order number (also its last 8 characters), buyer's name or email, and tracking number, through a normal GET form. Each row: short number, date, buyer, city, items as a short text, total, and the one thing to do next in words. A filter change returns to page 1; a page past the end goes to the last page.
2. **Order, `/admin/orders/[id]`.** Items with picture, maker and price; buyer and delivery address with phone; payment with amount, way, state, reference; shipment with method, tracking number and its history including notes; and a clear next step at the top:
   - waiting for payment: confirm the transfer (amount, reference), or cancel;
   - paid: mark as sent with an optional tracking number and note, or cancel;
   - sent: mark as delivered, change the tracking number, or record a return to the sender;
   - delivered, cancelled: nothing to press except what the rules still allow.

   Steps that cannot be undone ask once on the page itself, naming the order and the amount, with focus moved there and back. Mark the buyer's messages that will be sent ("the buyer gets an email") only where the code really queues one.

3. **Old addresses.** `/admin/payments` and `/admin/shipping` lead to the matching tab; `/admin/shipping?order=ID` leads to that order. Update the operator home so that it links to orders once and its count matches the tabs. Leave the rest of the home page for the next brief.
4. **Server.** One reading module for the list and the page. One confirm route. Remove the other one and every unused operator route for payments and shipping after checking who uses it, including tests and scripts. Codes instead of English sentences for the page to translate. Use one shared operator check that reads the role from the database, as `api/admin/payments` does today.
5. Remove dead wording and components.

## Out of bounds

Refunds and real transfers, payment providers, prices, maker and buyer pages, makers' own shipping actions, other operator pages, schema changes, new dependencies. About 16 files of product code, removed files not counted; stop and report past 22.

## Acceptance

Persian and English at 360, 390 and 1280 px and with 32 px text: no overflow. WCAG 2.2 AA; keyboard only. Keep the meaning of existing tests; where a test covered the removed route, move its question to the one that stays. New checks:

- Integration: confirm twice at the same time gives one payment, one stock change and one message; a different amount is refused and changes nothing; confirm against cancel at the same time has one winner with matching stock; cancelling a paid order returns the stock once, also for a hidden product and with two cancels at once; cancelling an unpaid order changes no stock; a buyer, a maker and a former operator are refused by every route and page.
- Browser: find an order by the end of its number, confirm with Persian digits, send with a tracking number, deliver, and see it in the right tab each time; a wrong amount keeps what was typed; a lost answer that had been stored; cancel a paid order and see that the money must be returned; a failed read is not "empty"; the old addresses; axe and widths in both languages.

Run only typecheck, eslint, prettier and `npm test`, one at a time; no builds or servers. You may run `npx prisma generate`. Claude runs the rest. Leave changes uncommitted. End with: what changed, checks and results, what was not checked, open questions.
