# Phase 2D: cart and checkout

Rebuild `app/[locale]/cart/page.tsx`, `app/[locale]/checkout/page.tsx` and `components/checkout/*` in the approved look. There is no mock: follow the finished home and product pages (tokens, `max-w-page`, `px-gutter`, type scale, `rounded-panel/control`, `min-h-control`). Persian first. It should feel calm, clear and trustworthy.

**This is about presentation and honest feedback. How orders, prices, stock and payment work does not change.**

## Cart

1. Lines as a clean list: picture, title link, maker, unit price when quantity is above one, quantity control, line total, remove. On phones nothing overlaps or is squeezed, including long titles and large prices. Show stock only when it is low or limits the choice, using the same wording as the product page.
2. Reuse the product page's quantity control. Its digits follow the page language and it accepts Persian, Arabic and Latin digits. Buttons have accessible names that include the product.
3. Summary: subtotal, "delivery: calculated at checkout", and no "total" that pretends delivery is included. Beside the list and sticky on desktop (below the sticky header), after the list on phones.
4. Failures are visible. Today a failed load looks like an empty cart, and a failed quantity change or removal says nothing. Show a retry for loading, and a `sonner` toast for changes, keeping the last confirmed quantity. Overlapping quick changes must not leave a wrong quantity or total on screen, and checkout must not start while a change is being saved.
5. Keep unavailable lines and their removal. After removal, move keyboard focus somewhere sensible and announce the change.
6. Friendly empty state.

## Checkout

1. Keep the three steps: address, delivery, payment and review. Show progress as an ordered list with `aria-current="step"`, without overflow at 360 px. Finished steps can be reopened. Moving between steps puts focus on the new step's heading.
2. Addresses and delivery methods are real radio groups (today they are clickable `div`s that cannot be used from a keyboard). The whole card is clickable. Edit and delete are separate buttons, not nested in the label, and name the address.
3. Payment: the same two choices and the same default, as a radio group. Do not add, remove or reword any payment promise.
4. Address form: labels, suitable `autocomplete` and `inputmode`, `dir="ltr"` for phone and postal code, show server and network errors in the form, block double submission, keep what was typed after an error. Someone with no address sees the form directly. Convert Persian and Arabic digits in phone and postal code to Latin before sending; do not invent other phone rules.
5. Deleting: replace `confirm()` with the existing dialog component. If the deleted address was the selected one, select the remaining default or first, or none. Today checkout can keep a deleted address selected. After editing, the selected address shows its new text. Show an error when loading or deleting fails.
6. Replace every `alert()` with an inline message that gets focus (`role="alert"`) or a toast where the page changes. Never show raw English server text on the Persian page.
7. Review: address, delivery and payment choice, each with "change", then items and totals. Before a delivery method is chosen, delivery says "not chosen yet", never "free", and the sum is called subtotal, not total.
8. One main button per step. `next` and `previous` arrows follow the page direction.
9. Keep the revised-cart flow exactly: 409, the named changed items, the focus move, explicit confirmation of the revised order, and never adding an item the buyer did not review.
10. The fallback `router.push('/order/…')` lacks the locale. Fix it.
11. Prevent double submission of an order, also while the browser is leaving for the redirect. If the order was created but payment setup failed, never offer a button that would create a second order: go to that order.

## Both

Loading skeletons in the page's shapes, without layout shift. No old grey or blue classes. No Latin digits on the Persian page except in phone, postal code and codes. Both pages keep requiring sign-in. Redirect only once the session is known, and do not flash an empty page.

## Out of bounds

`app/api/**`, `lib/shipping.ts`, `lib/payments/**`, Prisma schema, delivery prices, payment methods, the `order/*` pages (next task), new dependencies. If a server change seems necessary, stop and explain. About 15 files; stop and report past 25.

## Acceptance

Persian and English at 360, 390 and 1280 px and with 32 px browser text: no overflow or overlap. WCAG 2.2 AA; the whole purchase works by keyboard. Existing browser tests keep their meaning; update selectors only where a control changed type (payment choice was a combobox). Add browser tests for: a failed quantity change, deleting the selected address, choosing address and delivery by keyboard, and payment setup failing after the order was created (exactly one order request). Unit tests for any new pure function.

Run only typecheck, eslint, prettier and `npm test`, one at a time; no builds or servers. Claude runs the rest. Leave changes uncommitted. End with: what changed, checks and results, what was not checked, open questions.
