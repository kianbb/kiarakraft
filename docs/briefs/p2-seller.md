# Phase 2G: the seller's daily pages

Rebuild the seller dashboard (`app/[locale]/seller/page.tsx`, `seller-dashboard.tsx`), the product list (`seller/products/page.tsx`) and the order list (`seller/orders/page.tsx`), with `ProductStatusBadge`, in the approved look. There is no mock: follow the finished buyer order pages and the cart (tokens, `max-w-page`, `px-gutter`, type scale, `OrderMeta` parts, inline messages, the dialog). A seller is a busy maker, often on a phone, often not technical. Persian first.

Adding and editing a product, the shop profile, settings and onboarding come later and stay as they are.

## Known faults

- A failed request shows "no products" or "no orders", or a dash. The seller cannot tell an empty shop from a broken page.
- Both lists stop at 50 without saying so, and search looks only inside those 50.
- "Mark shipped" and "mark delivered" act at once, and a refusal shows nothing. In an order with items from several makers the button is shown, but the server always refuses it.
- Deleting uses the browser's `confirm` and `alert`, with English server text.
- Mixed digits (`formatPrice` without a locale, raw numbers), "#" codes, old blue, green and purple colours, a dollar icon, buttons inside links, icon buttons without names, `mr-`/`left-` spacing that is wrong in Persian.
- "View" opens the public product page even when the product is not public, which is a not-found page.

## What must always be true

- A seller sees only their own products, and only their own items of an order. The buyer's name and address appear only in the order states where the server sends them today (`toSellerOrder`). Nothing widens that.
- Order states change only through the existing status route and its rules. One press sends at most one change, and the page shows the saved state afterwards, never a hoped-for one.
- Every number is real, and "income" keeps its present definition.
- Nothing is deleted without a clear confirmation that names the product.

If a limit in this brief prevents one of these, stop and report it.

## Scope

1. **Render on the server** where that is simple, with the seller check on the server and the same redirects as now (signed out: login with a way back; not a seller: home). Small client parts for search, delete and order actions. Keep `scheduleDueJobs` running where these pages call it today.
2. **Dashboard, in this order:** what needs attention (paid orders waiting to be sent; products sent back or waiting for review), then four plain figures (products, orders, income, rating), then the latest orders and products, and a clear "add product" button. Leave out a section that has nothing to say. Keep the verification notice and its `identityCollectionEnabled` rule.
3. **Products:** compact rows or cards with picture, title, price, stock, state in words, and the actions edit, view and delete. "View" only when the page is public; otherwise say why it is not. Search and real page links that work over all products, done on the server.
4. **Review state** (`ProductStatusBadge`): keep the polling and the reasons, but show a plain sentence of what is happening and what to do next. Remove the made-up percentages and the "confidence" figure. The badge must be visible without JavaScript tricks such as rendering nothing first.
5. **Orders:** number, date, state, the seller's own items with saved titles and prices, their own subtotal (say that it is for their items), and the delivery address when the server allows it. Filter by state, search by order number or product, real page links.
6. **Sent / delivered:** a confirmation dialog saying what the buyer will see, one request at a time, a visible result, and a readable message on refusal (changed meanwhile, not allowed, connection). For an order with several makers, show one sentence that support records the delivery, instead of a button. The server must tell the page whether the action is allowed; the status route keeps its own checks.
7. **Delete:** the dialog; on refusal a translated reason.
8. All words in `locales/*.json`. Dates in Tehran time through `OrderDate`.

## Out of bounds

Status rules, `lib/fulfillment.ts`, payments, Prisma schema, moderation logic, new dependencies, charts, tracking numbers, bulk actions. API routes: only paging, search and the "allowed" flag, with today's answers unchanged for other callers. About 20 files; stop and report past 25.

## Acceptance

Persian and English at 360, 390 and 1280 px and with 32 px browser text: no overflow or overlap. WCAG 2.2 AA. Existing browser, HTTP and integration tests keep their meaning. New checks: another seller's products and orders never appear, also through search and page numbers (integration); a mixed order shows only own items and no button; a refused status change and a failed load show messages; double press sends one request; delete asks first; axe and widths in both languages.

Run only typecheck, eslint, prettier and `npm test`, one at a time; no builds or servers. Claude runs the rest. Leave changes uncommitted. End with: what changed, checks and results, what was not checked, open questions.
