# Brief: Phase 1D part 2a, first-party event table

Coordinator: Claude Code. Implementer: Codex. Plan: `docs/redesign-plan.md`, Phase 1D ("Analytics: add a server-side `Event` table for the success measures"). Target size: 10 to 15 files. One concern: recording product events.

## Why

The plan's success measures (section 1) need data: time from draft to published listing, accepted AI fields, orders, deliveries. Today nothing records them. Third-party analytics (`components/Analytics.tsx`, `components/SecureAnalytics.tsx`, `lib/analytics.ts`, Plausible in the CSP) are out of scope for this task; list what they do in the handoff so Claude can decide later whether to remove them.

## Do

1. Forward migration adding `Event`: id, `type` (enum), `occurredAt` (UTC), `actorRole` (BUYER, SELLER, ADMIN, SYSTEM), `actorId` (nullable, the user id; never email or name), `productId`, `orderId`, `sellerId` (nullable), `properties` (JSON, small, no personal data), `locale` (nullable). Indexes on (type, occurredAt) and productId.
2. Event types for now: `LISTING_CREATED`, `LISTING_SUBMITTED`, `LISTING_APPROVED`, `LISTING_REJECTED`, `LISTING_PUBLISHED`, `PRODUCT_VIEWED`, `ORDER_PLACED`, `PAYMENT_CONFIRMED`, `ORDER_SHIPPED`, `ORDER_DELIVERED`, `RETURN_REQUESTED`.
3. `lib/events.ts`: `recordEvent(tx, event)` that writes inside the caller's transaction (so the event commits with the change), validated with Zod; properties are rejected if they contain keys that look personal (email, phone, address, name). Wire it into the existing transactions for listing create and submit, operator approve and reject (in `lib/product-moderation.ts` or its callers), order creation, payment confirmation, and fulfilment status changes (`lib/fulfillment.ts`).
4. `PRODUCT_VIEWED`: record from the product page without slowing it (after the response, with Next.js `after()`), at most one per product per anonymous session per hour, no IP or user agent stored. Skip bots by a simple user-agent check.
5. Retention: add deletion of `PRODUCT_VIEWED` events older than 180 days to the existing daily job sweep; keep other events.
6. `GET /api/admin/metrics`: admin-only, returns aggregate counts per type for a date range and the median time from `LISTING_CREATED` to `LISTING_PUBLISHED`. No per-user data. No UI yet.

## Tests

Unit tests for validation and the personal-key rejection; PostgreSQL integration tests that events commit and roll back with their transactions, the view de-duplication, retention, and the metrics aggregates.

## Do not

Touch `package.json` or the lockfile (another task is updating dependencies), add third-party services, or store personal data in events.

## Checks

`npm run verify`, `npm run test:integration` (the worktree's database is running), `npm run build:local` (delete `.next` first if Turbopack cannot bind a port). Do not start the app. Leave changes uncommitted. Write `HANDOFF.md`: schema, call sites, privacy notes, the existing third-party analytics inventory, and check output.
