# Background jobs

Enqueue inside the business transaction and call `scheduleJobs()` after commit.
Next.js `after()` runs a small batch. The daily cron recovers expired leases,
runs due work and removes completed records after 30 days (90 for failures).

Delivery is **at least once**. SMTP fallback and web push can send twice if a
provider accepts a request before the worker times out. Resend email uses
`notification/<jobId>` as the same idempotency key across retries.
