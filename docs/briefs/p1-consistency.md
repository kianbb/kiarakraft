# Brief: checkout and review consistency

Coordinator: Claude Code. Implementer: Codex. Source: the "Checkout and review consistency" section of `docs/backlog.md`. One concern: every read of a listing or its gallery follows the shared publication rule in `lib/product-moderation.ts`.

1. Wishlist reads (`getUserWishlist` and its API) must not show the live gallery or edits of listings that are in review, rejected or inactive. Show such items as unavailable, the same way the cart does, using only what the buyer saw before (no unpublished edits).
2. Search (`lib/search.ts`): read publication state and images in one consistent query or snapshot so a gallery edit made between two queries cannot attach unreviewed photos to a result.
3. Order history (`GET /api/orders/[id]` and the order page): for listings that are no longer public, show the order's stored snapshot (title, English title, image) instead of the live gallery; older orders without a snapshot show a neutral placeholder.
4. `POST /api/orders` without `itemIds` (checkout pages opened before the last deploy) must reject the whole order with 409 when any item is unavailable, as before, instead of dropping items.

Remove those four lines from `docs/backlog.md`. Add tests for each (integration where database state matters) and keep the Playwright journeys passing; add a browser assertion for the wishlist if cheap. Run verify, test:integration and build:local:test (delete `.next` first if Turbopack cannot bind a port). Do not start the app. Leave changes uncommitted. Write HANDOFF.md and print it.
