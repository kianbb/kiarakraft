# Brief: Phase 1D part 2b, one email adapter

Coordinator: Claude Code. Implementer: Codex. Plan: `docs/redesign-plan.md` Phase 1D ("Email: keep one provider behind one adapter. Remove the other."). Target 10 to 15 files. One concern.

Today `lib/email.ts` uses Resend with an SMTP fallback (`smtp-mailer`, an alias for nodemailer). Keep Resend (free tier, already used, supports idempotency keys used by the job queue) as the only provider behind a small adapter interface (`lib/email/` with `sendEmail({ to, subject, html, text, idempotencyKey })`), plus a development provider that writes messages to `.local/mail/` as `.eml` files and a test provider that records them in memory. Choose the provider from configuration; with no Resend key the app must never try to send.

Remove the SMTP path and the `smtp-mailer` dependency (update `package.json` and the lockfile with `npm uninstall --legacy-peer-deps --ignore-scripts smtp-mailer`), its environment variables from `.env.example`, and the parts of `app/api/diag/email/route.ts` that only exist for SMTP (keep the route admin-only, or remove it if nothing needs it and say why). Keep all existing templates and their Persian and English text. The job queue's email handler must use the adapter and keep the idempotency key. The local launcher's environment sanitising must keep stripping Resend keys; add the new variables to its isolation tests.

Tests: the adapter contract, provider selection (no key means no network), idempotency key passthrough, and the development provider writing a file.

Run verify, test:integration and build:local (delete `.next` first if Turbopack cannot bind a port). Do not start the app. Leave changes uncommitted. Write HANDOFF.md and print it.
