# Small faults before the presentation

Six known faults from `docs/backlog.md`, each small. No new feature, no migration, no new dependency. Keep each fix as small as it can be and reuse what exists.

## What must be true afterwards

1. **Product not found.** The page a buyer sees for a missing, hidden or refused product looks and behaves like `app/[locale]/shop/[handle]/not-found.tsx`: page language from next-intl, a clear title, one sentence, a button to browse and one to the home page. The hidden test markers and the header guess go. The HTTP status stays 404 and the page stays out of search engines. If one component can serve both pages, use one.
2. **Dropdowns.** The arrow of every native `<select>` keeps the same distance from the field's edge as the text on the other side, in Persian (arrow left) and English (arrow right), also when focused, disabled, at 360 px and with 32 px text. Long option texts never run under the arrow. One shared style, native elements stay native.
3. **Leaving a form with unsaved changes.** The product form and the shop form already warn on closing or reloading the tab. They must also ask when a link inside the site is followed, including the header, the logo and the search form. "Stay" keeps every field, waiting photo and adjustment, and puts focus back on the link. "Leave" goes to the chosen address once, without a second question. Use the existing dialog, not `confirm()`.
   - No question without changes, after a successful save, for a link that opens a new tab or downloads, for a modified click (Ctrl, Cmd, Shift, middle button), or for an anchor on the same page.
   - One hook for both forms, which also holds the existing `beforeunload` warning.
   - The browser's own Back button is out of scope: the App Router offers no safe way to stop it. Do not add history entries to imitate it.
   - The language switcher counts as leaving.
4. **A dropped connection is not a sign-out.** Cart and checkout (`components/checkout/PurchasePage.tsx`) send a signed-in buyer to the login page when the session request merely fails. Confirm first, as `components/SameUser.tsx` does, and share that logic instead of copying it. While it is unknown, keep what the buyer typed and offer a retry; never show another person's data. A confirmed sign-out still goes to login and comes back to the same page afterwards.
   - `components/wishlist/WishlistButton.tsx` sends people to `/auth/login` without their language or a way back. Use the same login address helper as the other pages. Check that it does not mistake a failed request for a sign-out either.
5. **Forgotten password.** The answer takes longer when an account exists, because it waits for the lookup, the token and the email. Answer first and do all account-dependent work afterwards with `after()` from `next/server`. The body, status and headers are the same for an existing, a missing and an ambiguous account. Rate limits, CSRF and validation stay before the answer. `requestStartedAt` keeps its meaning: a request overtaken by a completed password change must not issue a link. A failure afterwards is logged without the address or the token. Do not use the job queue: a reset email must not wait for a schedule.
6. **Unused code.** Remove `lib/actions/upload.ts`. The tests that load it check real promises about ownership and deletion: point them at the code that is used today. If a promise is no longer tested anywhere else, say so and test it there. Do not simply delete assertions.

Delete the finished lines from `docs/backlog.md`. Also delete "The email templates spell the brand کیارا کرافت": that was already corrected. Add a line for the Back button (point 3).

## Out of bounds

Any other redesign, new texts beyond what these points need, account roles, payment methods, delivery prices, return rules. About 15 files of product code; stop and report past 18.

## Acceptance

Every point needs a test that fails on today's code:

- Browser, both languages: a missing product (status 404, language, both links); leaving each form by link with stay and leave, and no question after saving or without changes; a failed session request on the cart and on checkout keeps the page and the typed address, and a real sign-out goes to login and back; the save button of a signed-out visitor goes to login in the page's language and returns to the product.
- Browser: the dropdown's inner space on both sides, in both directions.
- Unit or integration: with an email sender that never finishes, the forgotten-password answer still arrives; the three kinds of account get identical answers; the email is sent for an existing account only; an overtaken request issues nothing.
- Keyboard and screen reader: the question has a name, holds focus, and Escape means stay. WCAG 2.2 AA. No overflow at 360, 390 and 1280 px and with 32 px text.
- Keep the meaning of existing tests.

Run only typecheck, eslint, prettier and `npm test`, one at a time; no builds or servers. You may run `npx prisma generate`. Claude runs the rest. Leave changes uncommitted. End with: what changed, checks and results, what was not checked, open questions.
