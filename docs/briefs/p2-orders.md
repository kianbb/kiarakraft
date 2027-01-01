# Phase 2E: after the order

Rebuild the buyer's order pages in the approved look: `order/failed`, `order/success`, `order/[id]`, `account/orders`, `account/orders/[id]`. Follow the finished cart and checkout pages. Persian first.

## Known faults

- There are two order detail pages. `/order/[id]` shows delivery as 0 while the total includes it, always says "cash on delivery", takes the payment status from the order status, always says "order placed successfully" (also for a cancelled order), and uses links without a locale and dates in the browser's format. `/account/orders/[id]` has the right figures.
- `order/success` uses translation keys that do not exist, and nothing redirects to it.
- The page shown after every normal order is `order/failed?reason=manual`, drawn as an error with a red cross.
- The pickup box prints the words "store address" as if they were an address.

## What must always be true

- The order page shows exactly what was charged: each saved unit price and quantity, the saved delivery price, and subtotal + delivery = total.
- The payment status shown is the saved payment status, never a guess from the order status or the URL.
- A buyer sees only their own orders. Nothing on these pages creates or changes an order.

If a limit in this brief prevents one of these, stop and report it.

## Scope

1. **One order page:** `/account/orders/[id]`, rendered on the server. `/[locale]/order/[id]` becomes a redirect to it, with the locale, so old links and emails still work. Remove the code that is then unused, including `OrderTracking` if nothing else uses it.
2. **Order page content:** order number with copy button, date, order status, one timeline, items, address, delivery method and its real price, subtotal, delivery, total, the real payment status. Do not name a payment method: the buyer's choice is not stored yet, so any name could be wrong. Keep returns, reviews and "contact support" as they are.
3. **Result page** (`order/failed`, keep URL and `reason` values): `manual` is a good outcome: "order placed, payment waiting for confirmation", a calm positive look, what happens next using the existing wording, order number, "view order", "continue shopping". The real failures keep a clear error look, and never offer a retry that could place a second order: go to the existing order when there is one, otherwise the cart. Do not trust `orderId` or `reason` from the URL for anything except choosing text and a link.
4. `order/success`: redirect to the order, or to the order list without an id. Remove its page code.
5. **Order list:** cards with date, number, status, pictures, total and one link; page links if the list is long; friendly empty state; no `alert()`.
6. Pickup: show no address while none exists. Say that the maker will share the pickup details only if the existing wording already promises it; otherwise nothing.
7. Statuses use words, not colour alone. Dates and digits follow the page language; order and tracking codes stay Latin and `dir="ltr"`.

## Out of bounds

`app/api/**`, payment code, Prisma schema, admin and seller pages (except repairing a link to a removed page), return and review forms, return-window wording, new dependencies. About 15 files; stop and report past 25.

## Acceptance

Persian and English at 360, 390 and 1280 px and with 32 px browser text: no overflow or overlap. WCAG 2.2 AA. Another buyer's order stays "not found". Existing browser and HTTP tests keep their meaning. New browser checks: delivery price on the order page equals the chosen method and subtotal + delivery = total; `/order/[id]` redirects; the result page for `manual` and for one failure.

Run only typecheck, eslint, prettier and `npm test`, one at a time; no builds or servers. Claude runs the rest. Leave changes uncommitted. End with: what changed, checks and results, what was not checked, open questions.
