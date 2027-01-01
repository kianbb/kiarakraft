# Brief: intermittent buyer sign-out in the two-tab cart step, and add-to-cart redirect locale

Coordinator: Claude Code. Implementer: Codex. One concern: the buyer's session in the journey step "Review two items and remove one in another tab before submitting".

Evidence: `.local/audit/e2e-flake.log` and `.local/audit/flake-error-context.md` (English, mobile; it failed the same way on two other runs, once on desktop). At `addToCart` (e2e/support.mts) no `POST /api/cart` is sent; the page snapshot shows the buyer signed out on the **Persian** login page (`/fa/...`) with one item in the cart badge.

1. Find why the buyer's session is lost during this step (second tab or context, session rotation, cookie scope, the journey's own sign-in helpers, rate limits on login, or an app bug). Fix the cause in the app if a real buyer opening a second tab could be signed out; otherwise fix the test.
2. Bug: when an unauthenticated buyer presses Add to cart, the redirect to login drops the locale (English buyers land on the Persian login page). Keep the current locale and a callback back to the product.
3. Make the helper fail fast with a clear message if the page navigates to login instead of sending the cart request.

Tests: a unit or HTTP test for the redirect locale; keep the Playwright journey passing. Run verify and build:local:test (delete `.next` first if Turbopack cannot bind a port). Do not start the app or run Playwright; Claude will, several times. Leave changes uncommitted. Write HANDOFF.md and print it.
