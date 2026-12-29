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
- Security advisories fixed (#346); Dependabot config fixed (#350); workflow lessons recorded in the plan (#349).

## Next

1. Dependency batch: Dependabot PRs #352 to #357 (Next.js 16.5.3, React 19.3, Tailwind 4.3, the production and development groups, GitHub Actions) as one reviewed task.
2. 1D part 2: one email adapter, one image upload pipeline, the `Event` table for the success measures.
3. Checkout and review consistency task from `docs/backlog.md`.
4. Phase 2: design brief, direction and design system.

**Blocked:** nothing.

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
