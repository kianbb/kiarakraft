# Kiara Kraft status

Updated 2 January 2027 by Claude Code. Target: a presentable product with the main features working (see the plan's target). The live site has not changed yet.

**Current phase:** the redesign of buyer, seller and operator pages is done. Now: checks before the presentation and the trial.

## Done

- Phase 0, except P0-8 (evaluation category), moved to Phase 3B.
- 1A part 1: `proxy.ts`, React Compiler (0 lint warnings), Turbopack, next-intl 4 request config.
- 1B: durable PostgreSQL job queue for translation, assessment and notifications (#347).
- 1D part 1: Sentry wired and off until configured; scrubbing of personal data in logs and error reports; structured logs (#358).
- 1E: Playwright browser suite, 30 tests in Persian and English at 390 and 1280 px, axe checks and audit screenshots, running in CI (#348). Includes the operator review queue, listing state rules in `lib/product-moderation.ts`, and fixes for about a dozen real bugs the suite found.
- Evaluation spike: `gpt-6.2-sol` drafts faithful Persian listings at about USD 0.01 each (decision `docs/decisions/0001-listing-draft-model.md`, #351).
- 1D part 2: event table for the success measures (#364), one email adapter on Resend (#367).
- One publication rule for wishlist, search and order history (#368).
- Dependency batch: Next.js 16.5.3, React 19.3.1, Tailwind 4.3.5, Sentry 11 (#363).
- Design brief (#362).
- Security advisories fixed (#346); Dependabot config fixed (#350); workflow lessons recorded in the plan (#349).

- 3A: AI gateway with budget limits (#369).
- One photo pipeline: private originals, public copies without hidden metadata (#372).
- Approved look, Persian first: shared header, footer and components (#365), home page (#373), product page (#374), browse and search (#376).
- Early add-to-cart no longer sends signed-in buyers to login (#371). Real seller ratings and revenue (#375).
- Cart and checkout: the order must match exactly what the buyer reviewed (#378). Request limits per signed-in buyer (#379). One order page and a calm result page (#380).
- Shop page (#381). Seller dashboard, product list and order list (#382).
- One form for adding and editing a product: categories and tags are saved, phone photos are reduced before upload, and a price or stock change keeps an approved product on sale (#383).
- Selling, sign-up, sign-in and password recovery: every shop gets its own address, and a new account and its shop are created together (#384).
- One shop details page for makers, replacing the separate profile and settings pages (#385).
- Product facts: makers can state material, technique, place, size and care; they are reviewed before buyers see them (#386).
- AI drafts: a maker can ask for suggested Persian text and use it field by field. Off until the owner sets a spending limit (#387).
- After the purchase: returns, reviews and saved items in the finished look, with text stored exactly as the buyer wrote it (#388).
- Operator orders: one list and one page for payment and delivery, one way to confirm a transfer, and stock returned when a paid order is cancelled (#389).
- Operator work: a start page that lists what is waiting, and pages for makers, products, reviews and returns. Refused makers leave the waiting list until they change something (#390).
- Persian search: every word counts in any order and spelling, in both languages, with similar results for one wrong letter. No AI, no cost per search (#391).
- Photo adjustments: makers can turn, crop and brighten a photo before it is uploaded, with remarks for small and dark photos. The original is kept; no AI (#392).
- Small faults: one look for missing products and shops, dropdown arrows with space, a question before leaving a form with unsaved changes, no login page after a dropped connection, and a forgotten-password answer that takes equally long for every address (#393).
- Information pages: about, help, contact, the legal pages, unknown addresses, errors and the offline page share the finished look. The legal wording is unchanged and waits for the owner.
- Page weight: public pages send about 190 to 207 KB of JavaScript instead of 246 to 299, and half the HTML. A check keeps it that way (#395).
- One look for every dialog on phones (#396).
- Access review: a table of who may see and do what on every page, route and action, with a test that runs it. Only approved shops are public anywhere (#397).

## Next

1. Faults found in the rehearsal of the presentation (`docs/briefs/presentation-fixes.md`), then a short order number.
2. A short guide for the operator.
3. Meaning-based search and similar items, once AI spending is decided.

**Waiting on the owner:** whether sellers' phone numbers may be public; which payment ways to offer (the buyer's choice is shown but not stored today); confirmation of the 30-day return promise and the delivery prices; the real phone number and email address in the footer; a native reader for the Persian wording.

## Before any deployment (Tier 1)

Apply the new migrations and the reviewed runtime grants (`lib/jobs/README.md`), set `CRON_SECRET`, and optionally `SENTRY_DSN`.

## Services

| Service          | Plan                                                              | Use                                   |
| ---------------- | ----------------------------------------------------------------- | ------------------------------------- |
| Vercel           | Free                                                              | App hosting, `kiarakraft` and staging |
| Neon             | Free                                                              | PostgreSQL, production and staging    |
| Cloudinary       | Free                                                              | Product images                        |
| Sentry           | Free                                                              | Error monitoring (off until DSN set)  |
| Resend           | Free                                                              | Email                                 |
| Azure Translator | Free                                                              | Translation (to be replaced, Phase 3) |
| OpenAI API       | Monthly credit with the owner's ChatGPT plan; not usable by Codex | Evaluation and AI features            |
