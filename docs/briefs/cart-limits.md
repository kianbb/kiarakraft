# Fair request limits for shoppers

Found on 1 January 2027 while checking the new cart: after about ten page views and three cart additions in a minute, the cart stopped loading.

## Problem

- `cartRateLimit` allows 30 requests a minute per IP address, for reading and changing together.
- The header reads `/api/cart` on every page, on every focus and for visitors who are not signed in (they always get 401).
- People behind one address (office, campus, mobile carrier) share the allowance. The same holds for orders (10 in 5 minutes) and payment setup (5 in 15 minutes): the sixth buyer behind one address gets an order without payment setup.
- When the header's read fails, the badge shows 0, which is untrue.

## Scope

1. Signed-in requests to cart, order and payment-setup routes count per user with the existing `useUserRateLimit`. Requests without a session keep the current limits per address. Keep the number allowed per user for orders and payments as it is per address today.
2. Reading the cart and changing it have separate allowances: 120 reads and 30 changes a minute per user. `PUT` and `DELETE /api/cart/[id]` have no limit today: give them the same change allowance, but large enough for someone pressing "+" repeatedly (the cart page sends one request at a time), so 60 changes a minute per user in total.
3. The header does not request the cart without a signed-in user, and shows no badge then. On a failed read it keeps the last known number. It must not show one user's number to the next.
4. Limits for sign-in, registration, password reset, uploads, admin and sellers do not change. The order of checks (limit, CSRF, session) and the privacy of stored identifiers do not change.

## Tests

Unit or integration: two users behind one address do not use up each other's allowance; one user is still stopped at the limit, also when changing address; no session falls back to the address; reading does not use up changing. Browser: no `/api/cart` request when signed out; the badge stays after a failed read. Update the browser-suite cleanup for the new identifiers.

## Out of bounds

New dependencies, schema changes, other limiters, page design. About 10 files.

Run only typecheck, eslint, prettier and `npm test`, one at a time; no builds or servers. Claude runs the rest. Leave changes uncommitted. End with: what changed, checks and results, what was not checked, open questions.
