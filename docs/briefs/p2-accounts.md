# Phase 2I: opening a shop, signing up and signing in

Rebuild the pages through which every buyer and maker enters: `sell`, `auth/register`, `auth/login`, `forgot-password`, `reset-password`. Follow the finished pages (tokens, `max-w-page`, `px-gutter`, type scale, `Notice`, inline messages). Persian first, for people who are often on a phone and not technical. No mock.

## Known faults

1. **Only one maker with a Persian shop name can ever register.** `api/auth/register` turns every Persian name into the shop address `-`. The second one breaks the unique rule and gets "Internal server error". Two shops with the same Latin name clash too. Addresses can also come out with a trailing `-`, and do not meet the rule the profile route uses (`/^[a-z0-9-]{3,30}$/`).
2. **The sell page is a dead end.** "Get started" leads to "form coming soon", although registration as a seller works.
3. The sell page claims "thousands of artisans", "lower fees, real buyers, global reach". None of this is true today.
4. The API accepts role SELLER without a shop name, which creates an account whose seller pages cannot load.
5. Server errors reach the visitor in English. Missing shop name or public name shows no message at all. Login says "wrong email or password" for every failure, including a lost connection or too many attempts where the code can tell the difference.
6. `reset-password` and `forgot-password` contain English messages, gray and blue colours, `right-`/`mr-` spacing, and show results only as passing toasts. The show-password buttons have no name for screen readers.
7. The password rules in the browser and on the server differ (`/(..)\1{2,}/` against `/(.)\1{3,}/`, and the 72 byte limit).
8. `auth/debug` is a public leftover.
9. Registration ends at the login form, so people type the same details twice.

## What must always be true

- Passwords never appear in a URL, a log, an error report or browser storage. Forms use `method="post"` and do nothing before JavaScript is ready (`lib/use-hydrated.ts` exists on a parallel branch: if it is missing here, keep the submit button disabled until mounted with the smallest local equivalent and say so in your report).
- Login, forgotten password and reset answer the same way whether or not an account exists, as today. Registration already says when an email is taken; keep that. All limits, CSRF checks, the human check, lockout and the reset-token rules keep their present strength. Do not weaken or reorder them.
- After signing in, a visitor is only ever sent to an address on this site. Keep the present protection and move it to one tested function used by login and registration. Cover `//host`, `/\host`, `javascript:`, encoded variants and another origin.
- A seller account always has a shop. Account and shop are created together or not at all.
- No message claims that something happened when it is not known (a lost answer on registration: say the account may already exist and offer login; "email sent": say a link is on its way if an account exists).
- No claim about numbers of makers, fees, reach, speed or verification time that we cannot support.

## Scope

1. **Shop address.** One small tested function: a usable Latin name gives a clean slug (no leading, trailing or doubled `-`, 3 to 30 characters); anything else gives `shop-` plus 8 random lowercase letters or digits. If the address is taken, try again with a random suffix, a few times at most, including when two people register at the same moment (react to the unique error on the handle, and only on the handle; a duplicate email stays "already registered", also in a race). Do not change existing shops.
2. **API registration:** SELLER needs a non-empty shop name and public name (trimmed, at most 100 each; bio at most 500, region at most 100, name at most 100, all trimmed). Return stable error codes the page can translate, and keep the present English `error` text for other callers. Do not return the stored profile beyond what is returned now.
3. **Sell page.** A short honest page: what it is, three plain steps (open an account and a shop; add photos, a description and a price; we check the listing and the shop, then it is shown to buyers), what to have ready, one clear button. Visitor: to `auth/register?role=seller`. Signed-in seller: to the dashboard. Signed-in buyer: say that a shop needs its own account with another email for now. Redirect `sell/apply` to `sell`. Do not promise fees, payouts or timing. Use the present page's images or none.
4. **Register.** Choice between buying and opening a shop as two large native radio buttons, preselected by `?role=seller`. Seller fields appear below with help text: what is public (shop name, public name, region, bio) and what is not (name, email). Keep the existing labels' meaning; the address in `role` is only a preselection. Errors next to fields, focus to the first error, page language. One list of password rules shared by browser, server, and the reset page. Show/hide password with a proper name and state, one toggle. Keep everything typed after a failure.
   After success sign in with the details just typed and go to the safe `callbackUrl`, else sellers to `/seller`, buyers home. If that sign-in fails, go to login with a message that the account is ready. Link to login carries `callbackUrl` and back.
5. **Login.** Same look. Distinguish only what the server already tells apart safely. A seller without `callbackUrl` goes to `/seller`.
6. **Forgotten and reset password.** Same look, same rules, results stay on the page, translated. The token must not be sent to other sites or kept in links.
7. Delete `auth/debug`, `sell/apply` contents, dead wording, and dependencies between pages and old colours.

## Out of bounds

Prisma schema, session and cookie settings, lockout and rate limits, email templates, identity documents, the seller profile, settings and onboarding pages (next task), changing a buyer into a seller, other sign-in methods, new dependencies, `main`'s CI. About 15 files of product code; stop and report past 20.

## Acceptance

Persian and English at 360, 390 and 1280 px and with 32 px text: no overflow or overlap. WCAG 2.2 AA. Keep the meaning of the existing browser, HTTP and integration tests; `onboardSeller` in `e2e/support.mts` may change to match the new form. New checks, each of which would fail on the present code:

- Unit: shop address function; safe return address; shared password rules give the same answer in the browser and on the server.
- Integration: two makers with Persian names both get accounts and valid, different addresses; the same Latin name twice; two at the same moment; a duplicate email in a race is "already registered" and leaves no half account; a seller without a shop name is refused and nothing is stored; stored fields are read back.
- Browser: visitor from the sell page to the seller dashboard in Persian with a Persian shop name; a buyer registers from a page with `callbackUrl` and returns there; a wrong password keeps the email; a lost registration answer shows the careful message; axe and widths in both languages for all five pages.

Run only typecheck, eslint, prettier and `npm test`, one at a time; no builds, browsers, PostgreSQL or servers. Claude runs the rest. Leave changes uncommitted. End with: what changed, checks and results, what was not checked, open questions.
