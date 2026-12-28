# Kiara Kraft status

Updated 29 December 2026 by Claude Code. Target: a presentable product with the main features working (see the plan's target).

**Current phase:** Phase 1 (Platform foundation)

**Done**

- Phase 0, except P0-8 (evaluation category), moved to Phase 3B.
- Phase 1A part 1: `proxy.ts`, React Compiler (0 lint warnings), Turbopack, next-intl 4 request config.
- `main` consolidated (#327); stale draft PRs and superseded Dependabot PRs closed; history secret scan passing.
- Workflow updated to plan version 3 (per-task Codex models, PRs straight into `main`, two-vendor review).

**In progress**

- Phase 1E: Playwright browser tests, accessibility checks and audit screenshots (Codex, resumed).
- Phase 1B: durable PostgreSQL job queue (Codex, resumed).

**Blocked:** nothing.

**Next**

- Dependency batch (Next.js 16.5, React 19.3, Tailwind 4.3, next-intl 4.17, Sentry); Prisma 8 and TypeScript 7 evaluated separately.
- Evaluation spike for Persian listing drafts (OpenAI API credit).
- Phase 1D (services), then Phase 2 design.
- Deferred: Better Auth, Cache Components, vector search, catalog import, buyer assistant.

## Services

| Service          | Plan                                                              | Use                                   |
| ---------------- | ----------------------------------------------------------------- | ------------------------------------- |
| Vercel           | Free                                                              | App hosting, `kiarakraft` and staging |
| Neon             | Free                                                              | PostgreSQL, production and staging    |
| Cloudinary       | Free                                                              | Product images                        |
| Sentry           | Free                                                              | Error monitoring                      |
| Resend           | Free                                                              | Email                                 |
| Azure Translator | Free                                                              | Translation (to be replaced, Phase 3) |
| OpenAI API       | Monthly credit with the owner's ChatGPT plan; not usable by Codex | Phase 3 evaluation and AI features    |
