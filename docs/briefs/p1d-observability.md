# Brief: Phase 1D part 1, error monitoring and structured logs

Coordinator: Claude Code. Implementer: Codex. Plan: `docs/redesign-plan.md`, Phase 1D ("Monitoring: wire Sentry correctly (OBS-01) on the free tier") and audit finding OBS-01: Sentry configs exist but are never applied, instrumentation does not load the server or edge config, the production compiler removes console output, and some diagnostics log too much.

Target size: about 10 to 15 files. One concern: observability.

## Do

1. Wire `@sentry/nextjs` (installed version, 11.x) the way its current Next.js 16 documentation describes: the `instrumentation.ts` `register()` hook loading server and edge config, `instrumentation-client.ts` (or the documented client entry) replacing `sentry.client.config.ts` if the docs say so, `onRequestError`, and `withSentryConfig` in `next.config.mjs` if still required. Read the installed package's docs or README for the exact version; record which you followed.
2. Sentry only initialises when `SENTRY_DSN` (or the documented public DSN variable) is set. No DSN locally, in CI or staging: no network calls, no errors. Keep the local launcher's environment sanitising intact and add the variable to its isolation tests if it handles provider keys.
3. Privacy: `sendDefaultPii: false`; a `beforeSend` that removes cookies, authorization headers, request bodies and query strings, and redacts email addresses and phone numbers in messages and breadcrumbs. Low sample rates for traces (for example 0.1) and no session replay on the free tier. Unit-test the scrubbing function.
4. Replace `compiler.removeConsole` (which hides every server log in production) with a small structured logger in `lib/log.ts`: `log.info|warn|error(event, fields)` writing one JSON line with a timestamp, level, event name and fields, applying the same redaction as `beforeSend`. In production, `info` can be dropped by level but `warn` and `error` must reach the platform logs. Use it in the job runner's final-failure path and the two or three highest-value error paths you find (payments, auth, uploads); do not convert the whole codebase.
5. Remove any log line that prints key prefixes, tokens or full emails (the audit mentions email and AI diagnostics).
6. `lib/jobs/` already calls Sentry on final failure; route it through the new wiring and keep payloads out.

## Do not

Change behaviour outside observability, add a paid plan or a new service, enable Sentry anywhere by default, or touch `e2e/` and the seller and admin product pages (another task is editing them).

## Checks

`npm run verify`, `npm run test:integration` (the worktree's database is running), `npm run build:local` (delete `.next` first if Turbopack fails to bind a port). Do not start the app; Claude runs HTTP checks. Leave changes uncommitted. Write `HANDOFF.md` at the worktree root: docs followed, files changed, what is sent to Sentry and what is scrubbed, what a deployer must set, check output, and anything skipped.
