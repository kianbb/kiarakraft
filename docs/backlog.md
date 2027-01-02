# Backlog

Findings that did not block a merge under the review stopping rule (see `docs/redesign-plan.md`, section 4), and visual issues seen in audit screenshots. Each line names its source. Claude schedules these as ordinary tasks.

## Design phase (Phase 2)

- Home: the featured category image is broken and shows its alt text. Source: audit screenshots, PR #348.
- Desktop navigation: no gap between the logo and "Home". Source: audit screenshots, PR #348.
- Persian pages show the footer address ("Tehran, Iran") in English. Source: audit screenshots, PR #348.

## Moderation

- Flag listing images that cannot be previewed and require a reviewable image before approval. The seller API accepts HTTPS image URLs the production optimizer may omit. Source: serious-only Codex review of PR #348 (P2).

## Background jobs (from Codex review of PR #347)

- Phase 3C listing drafts replace the disabled `PRODUCT_ENHANCEMENT` job. Retire its handler, job type and `ProductEnhancementSuggestion` table after reviewing hosted jobs and retained suggestions.
- Record field outcomes for drafts replaced by a newer draft before the maker saves. Source: Phase 3C listing draft review.
- Production job tick: the GitHub Actions `jobs-tick` workflow needs approved machine access through Vercel deployment protection, and should require a 2xx response. Schedule with the production deployment.
- Review approval notifications: approve, reject and re-approve before the worker runs sends two approval notices. Add an approval version to the payload or cancel superseded jobs.
- Translation allowance: a listing longer than a whole day's character allowance is deferred every day. Treat it as a terminal outcome or split it.
- Staging: payment, fulfilment and review notifications are enqueued but never drained there. Skip enqueueing in staging or record them as simulated.
- Legacy English copy: translations written by the 2025 backfill have no `sourceHash`, so they are preserved and can go stale after a seller edits the Persian text. Mark them stale on source edits without deleting possible seller originals; handle with the Phase 4 catalog migration. Source: serious-only Codex review of PR #347 (classed P2).

## Evaluation harness (from Codex review of PR #351)

- Dimension scoring ignores units: "145 x 228 inches" passes against a centimetre reference. Compare measurements with units and flag conflicts.
- Negation matching crosses sentences: "Made in Shiraz. Unknown dimensions." passes. Keep negation within the claim's sentence.
- Preflight failures (token-count endpoint rejecting a model or key) are reported as invalid drafts. Report them separately and stop the run.
- Treat "uncertain" attributes and self-reported uncertainty as passes in the faithfulness score (see decision 0001).

## Dependencies (from the December dependency batch)

- `pg` warns about concurrent queries on one client in checkout and fulfilment integration tests; `pg` 9 removes that behaviour. Serialize those queries or give each its own client before upgrading.
- `npm audit` (development only) reports a moderate `semver` advisory (GHSA-rfgr-cjwv-66j6) through older tooling; production audit is clean.
- Deferred majors: Prisma 8, TypeScript 7, the next ESLint major. Each is its own task with an isolated rehearsal.

## Events (from the audit of the event table)

- The Playwright suite cannot exercise product-view recording because the bot filter ignores HeadlessChrome; add an HTTP or integration test that posts a view with a normal user agent and `Sec-Fetch-Site: same-origin`, checks de-duplication and the absence of an actor ID. (Claude verified this manually on 29 December.)
- Decide whether to keep Plausible and Vercel Analytics now that first-party events exist (inventory in the PR description of the event-table change).
- The product-view endpoint has one shared budget (120 requests per minute) so no per-visitor data is stored; a flood can stop view counting until the window resets. Revisit with a privacy-preserving per-client limit if traffic grows.

## Snapshots (from Codex review of PR #368)

- `extractPublicIdFromUrl` strips only one transformation segment. Snapshots store the original `ListingImage.url`, so exact matching protects them today; use a canonical Cloudinary asset id if transformed URLs are ever stored.
- The browser fixture uses one URL for both gallery uploads, so the order-history assertion cannot tell the snapshot from the live image. Give uploads distinct URLs and assert the snapshot URL.

## CI

- The browser job's Chromium install (`npx playwright install --with-deps chromium`) took 14 minutes on one run because of slow package mirrors. Cache the Playwright browsers keyed on the Playwright version, or use the official Playwright container image.

## Photo uploads (from Codex review of PR #372)

- Use the existing job queue for one photo cleanup job that handles originals from uploads never attached to a listing, private copies left behind when deletion failed after the listing row was removed, and uploads that finish at the provider after the request times out.

## Browse and search

- Search reads the filtered catalog on every request and matches words in the app. Measured on 2 January 2027 on a laptop: with 1,000 products, comparing takes about 0.1 s for the first search and 4 ms afterwards, because prepared texts are kept in memory. With 5,000 products they no longer fit and a search takes about 0.5 s. Move matching into the database before the catalog passes 1,000 products, or earlier if data transfer on the free plan becomes noticeable.

## Rate limits (from the cart limits audit)

- Verify the host overwrites forwarding headers before relying on them for anonymous limits in a new deployment.
- Reuse one verified session for rate limiting and authorization so the two checks cannot disagree.
- A blocked request can be told to wait for the next window if another request renews the counter at that moment. Return the deadline from the same statement.

## Forms (from the seller pages walk-through)

- The arrow in every native dropdown touches the edge of the field. Style all of them together (language, sort, status, registration).

## Not-found pages

- The product not-found page is old: hidden test markers, plain look, and the locale is read from a header. Rebuild it like the shop one.

## Product form

- `lib/actions/upload.ts` is no longer used by any page. Remove it together with the test that loads it.
- Checkout and cart send a signed-in buyer to the login page when the session check fails because the connection dropped. Confirm first, as `SameUser` does.

## Seller forms

- The product and shop forms warn about unsaved changes when the page is closed or reloaded, but not when a link inside the site is followed. Solve it once for both.
- Before launch: check the hosted data for seller accounts without a shop. Registration no longer creates them, and the seller pages cannot load for them.
- Changing a shop's address breaks links that were shared before. Consider keeping old addresses as redirects.
- A verified shop can change its name, text and pictures without a review. Show recent changes in the operator pages.

## Accounts

- Before launch: the forgotten-password answer waits for the email to be sent, so it is slower when an account exists. Send the email from the job queue and answer at once.
- Before launch: check the hosted data for accounts whose addresses differ only in letter case. They share one sign-in limit, and a successful sign-in to one clears the count of the other.
- After a lost answer, a reload or language change forgets that a password reset or a registration may have worked, and shows the ordinary message.
- A buyer cannot turn their account into a shop; they need a second account with another email. Owner to decide whether that should change.
- The email templates spell the brand کیارا کرافت; the site spells it کیارا کرفت.
