# Background jobs

Enqueue inside the business transaction and call `scheduleJobs()` after commit.
Next.js `after()` runs a small batch. The daily cron recovers expired leases,
runs due work, removes completed records after 30 days (90 for failures), and
removes daily product view totals older than two calendar years in UTC.
The sweep also clears expired hourly view keys. The view writer reclaims
expired keys on admission and skips new views at 8,192 live keys. The
per-instance bucket allows a burst of 12 and refills at two requests per
second before the shared limit of 120 requests per minute.

Admin metrics keep the `PRODUCT_VIEWED` count by summing daily totals.
Use UTC midnight boundaries for full days. For timestamp ranges a day's
entire count belongs to its UTC midnight, with the end excluded.

Delivery is **at least once**. SMTP fallback and web push can send twice if a
provider accepts a request before the worker times out. Resend email uses
`notification/<jobId>` as the same idempotency key across retries.

Authenticated seller and admin API requests also check for due jobs and
expired leases after the response. A shared PostgreSQL `RateLimit` row admits
at most one opportunistic batch per minute. Recovery counts backoff from the
lease expiry, so an overdue retry can run in the same sweep.

## Optional free scheduler for deployment

`.github/workflows/jobs-tick.yml` is manual-only by default. At deployment set
the repository secret `JOBS_RUN_URL` to the full HTTPS endpoint ending in
`/api/jobs/run` and `CRON_SECRET` to the matching deployment secret. Test the
workflow with **Run workflow**, then uncomment both schedule lines on the
default branch to POST every 15 minutes. This uses GitHub Actions runner
minutes. Check the repository's free allowance before enabling it.

## Release steps

1. Apply the reviewed forward migrations `20261122000000_durable_jobs` and `20261229000300_product_events` with the migration role. The event migration creates `Event` and `ProductViewDaily` directly.
2. Generate the incremental grants with `node scripts/staging/runtime-grants.mjs RUNTIME_ROLE` using the actual restricted role name. Review the SQL and apply it with the authorized provisioning role. `Job`, `ProductEnhancementSuggestion`, `ProductViewDaily`, and `ProductAttribute` need `SELECT`, `INSERT`, `UPDATE`, and `DELETE`. `ListingDraft` needs `SELECT`, `INSERT`, and `UPDATE`. `Event` needs `SELECT` for metrics and account exports and `INSERT` for transactional writes. `JobType`, `JobStatus`, `EventType`, `EventActorRole`, and `ProductAttributeKey` need `USAGE`.
3. Verify with the runtime login before releasing writers. The guarded build preflight (`node scripts/staging/build.mjs --preflight-only`) checks identity and each required job and event privilege in staging and production.
4. Set `CRON_SECRET` in production. Keep staging and Preview unscheduled.
5. For the approved production release only, generate the config **before deployment** with `KK_DEPLOYMENT_MODE=production VERCEL_ENV=production node scripts/staging/vercel-config.mjs > .local/vercel.production.json`. Supply that file using the [Vercel CLI local config option](https://vercel.com/docs/cli/global-options#local-config) `--local-config .local/vercel.production.json`. This registers `GET /api/jobs/cron` daily at 03:00 UTC. The shared `vercel.json` has no cron.
