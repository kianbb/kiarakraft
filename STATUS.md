# Kiara Kraft status

Updated 29 December 2026 by Claude Code. Target: a presentable product with the main features working (see the plan's target).

**Current phase:** Phase 1 (Platform foundation), nearly complete.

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

## In progress

- 3A: AI gateway with budget limits (#369), fixing review findings.
- Add-to-cart sends a signed-in buyer to login when clicked before the session loads; fix under test.
- Phase 2 design system (#365, draft): being reworked closer to the previous look, Persian first.

## Next

1. Rework the design system to the owner's choice, then rebuild the product page first.
2. One image upload pipeline (last part of 1D).
3. 3C: assisted listing for sellers.

**Waiting on the owner:** the design direction.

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
