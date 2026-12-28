# Background jobs

Enqueue inside the business transaction and call `scheduleJobs()` after commit.
Next.js `after()` runs a small batch. The daily cron recovers expired leases,
runs due work and removes completed records after 30 days (90 for failures).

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
