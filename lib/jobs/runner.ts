import { randomUUID } from 'node:crypto';
import { captureMessage } from '@sentry/nextjs';
import type { Job, Prisma } from '@prisma/client';
import { pendingAssessment, transitionListing } from '@/lib/product-moderation';
import { getBilingualProgress } from '@/lib/progress-messages';
import { prisma } from '@/lib/prisma';
import { handlers as defaultHandlers } from './handlers';
import {
  JOB_LEASE_SECONDS,
  JOB_TIMEOUT_MS,
  MAX_BATCH_SIZE,
  retryDelaySeconds,
} from './policy';
import {
  dispatch,
  payloadSchemas,
  InvalidJobPayload,
  JobProviderFailure,
  type JobHandlers,
  type JobResult,
} from './registry';

type Attempt = Pick<
  Job,
  | 'payload'
  | 'sourceRevision'
  | 'type'
  | 'id'
  | 'attempts'
  | 'maxAttempts'
  | 'lockedBy'
>;
class LeaseLost extends Error {}
class JobTimeout extends Error {}

async function failAttempt(
  job: Attempt,
  error: string,
  {
    recovering = false,
    permanent = false,
    tx,
  }: {
    recovering?: boolean;
    permanent?: boolean;
    tx?: Prisma.TransactionClient;
  } = {}
) {
  const failure = permanent || job.attempts >= job.maxAttempts;
  const delay = retryDelaySeconds(job.attempts);
  const record = (
    db: Pick<Prisma.TransactionClient, '$executeRaw'>
  ) => db.$executeRaw`
    UPDATE "Job"
    SET "status" = ${failure ? 'FAILED' : 'PENDING'}::"JobStatus",
      "lastError" = ${error}, "lockedAt" = NULL, "lockedBy" = NULL,
      "runAfter" = (CASE WHEN ${recovering}
        THEN "lockedAt" + make_interval(secs => ${JOB_LEASE_SECONDS}::integer)
        ELSE (statement_timestamp() AT TIME ZONE 'UTC') END)
        + make_interval(secs => ${delay}::integer),
      "completedAt" = CASE WHEN ${failure} THEN (statement_timestamp() AT TIME ZONE 'UTC') END,
      "updatedAt" = (statement_timestamp() AT TIME ZONE 'UTC')
    WHERE "id" = ${job.id} AND "status" = 'RUNNING' AND "lockedBy" = ${job.lockedBy}
      AND ("lockedAt" <= (statement_timestamp() AT TIME ZONE 'UTC') - make_interval(secs => ${JOB_LEASE_SECONDS}::integer)) = ${recovering}
  `;
  const assessment =
    failure && job.type === 'PRODUCT_ASSESSMENT'
      ? payloadSchemas.PRODUCT_ASSESSMENT.safeParse(job.payload)
      : null;
  if (assessment?.success && job.sourceRevision !== null) {
    const revision = job.sourceRevision;
    const finalize = async (client: Prisma.TransactionClient) => {
      // Product first, as in an edit. Roll back the fallback if this attempt
      // no longer owns the lease. Preserve decisions and newer progress.
      await client.product.updateMany({
        where: {
          id: assessment.data.productId,
          revision,
          ...pendingAssessment,
          OR: [
            { eligibilityReasons: null },
            {
              eligibilityReasons: {
                in: [
                  getBilingualProgress('step1'),
                  getBilingualProgress('step2'),
                  getBilingualProgress('step3'),
                ],
              },
            },
          ],
        },
        data: transitionListing(pendingAssessment, {
          type: 'assessmentUnavailable',
        }),
      });
      if (!(await record(client))) throw new LeaseLost();
    };
    if (tx) await finalize(tx);
    else {
      try {
        await prisma.$transaction(finalize);
      } catch (error) {
        if (error instanceof LeaseLost) return 'leaseLost';
        throw error;
      }
    }
  } else if (!(await record(tx ?? prisma))) return 'leaseLost';
  return failure ? 'failed' : 'retried';
}

// Each recovery is an independent conditional write. Concurrent sweepers
// cannot settle the same lease twice, even if a new worker has claimed it.
function expiredJobs(limit: number) {
  return prisma.$queryRaw<Attempt[]>`
    SELECT "id", "type", "payload", "sourceRevision", "attempts", "maxAttempts", "lockedBy" FROM "Job"
    WHERE "status" = 'RUNNING'
      AND "lockedAt" <= (statement_timestamp() AT TIME ZONE 'UTC') - make_interval(secs => ${JOB_LEASE_SECONDS}::integer)
    ORDER BY "lockedAt", "id" LIMIT ${limit}
  `;
}

export function deleteExpiredJobs() {
  return prisma.$executeRaw`
    DELETE FROM "Job"
    WHERE ("status" IN ('SUCCEEDED', 'CANCELLED')
      AND "completedAt" < (statement_timestamp() AT TIME ZONE 'UTC') - INTERVAL '30 days')
    OR ("status" = 'FAILED'
      AND "completedAt" < (statement_timestamp() AT TIME ZONE 'UTC') - INTERVAL '90 days')
  `;
}

function claimJobs(limit: number, workerId: string) {
  const lease = `${workerId}/${randomUUID()}`;
  return prisma.$queryRaw<Job[]>`
    WITH ready AS (
      SELECT "id" FROM "Job"
      WHERE "status" = 'PENDING' AND "runAfter" <= (statement_timestamp() AT TIME ZONE 'UTC')
      ORDER BY "runAfter", "id" LIMIT ${limit} FOR UPDATE SKIP LOCKED
    )
    UPDATE "Job" AS job SET
      "status" = 'RUNNING', "attempts" = job."attempts" + 1,
      "lockedAt" = (statement_timestamp() AT TIME ZONE 'UTC'), "lockedBy" = ${lease},
      "updatedAt" = (statement_timestamp() AT TIME ZONE 'UTC')
    FROM ready WHERE job."id" = ready."id"
    RETURNING job.*
  `;
}

async function finishJob(job: Job, result: JobResult) {
  return prisma.$transaction(async tx => {
    if (result.deferUntil) {
      // Character admission was denied before any provider request. Return
      // this attempt to the budget, even when it was the final allowed one.
      const updated = await tx.$executeRaw`
        UPDATE "Job" SET "status" = 'PENDING', "attempts" = "attempts" - 1,
          "lockedAt" = NULL, "lockedBy" = NULL,
          "runAfter" = ${result.deferUntil.toISOString()}::timestamptz AT TIME ZONE 'UTC',
          "updatedAt" = statement_timestamp() AT TIME ZONE 'UTC'
        WHERE "id" = ${job.id} AND "status" = 'RUNNING' AND "lockedBy" = ${job.lockedBy}
          AND "lockedAt" > (statement_timestamp() AT TIME ZONE 'UTC') - make_interval(secs => ${JOB_LEASE_SECONDS}::integer)
      `;
      if (!updated) throw new LeaseLost();
      return 'deferred';
    }
    // Product handlers lock the product before touching the job, matching
    // seller edits. A lost lease rolls back any result writes in this transaction.
    const note = (await result.commit?.(tx)) ?? result.note ?? null;
    if (result.failure && !note) {
      const outcome = await failAttempt(job, result.failure, { tx });
      if (outcome === 'leaseLost') throw new LeaseLost();
      return outcome;
    }
    const updated = await tx.$executeRaw`
      UPDATE "Job" SET "status" = 'SUCCEEDED', "note" = ${note},
        "lastError" = NULL, "lockedAt" = NULL, "lockedBy" = NULL,
        "completedAt" = (statement_timestamp() AT TIME ZONE 'UTC'), "updatedAt" = (statement_timestamp() AT TIME ZONE 'UTC')
      WHERE "id" = ${job.id} AND "status" = 'RUNNING' AND "lockedBy" = ${job.lockedBy}
        AND "lockedAt" > (statement_timestamp() AT TIME ZONE 'UTC') - make_interval(secs => ${JOB_LEASE_SECONDS}::integer)
    `;
    if (!updated) throw new LeaseLost();
    return 'succeeded';
  });
}

async function runAttempt(job: Job, handlers: JobHandlers, timeoutMs: number) {
  const controller = new AbortController();
  let timer: ReturnType<typeof setTimeout> | undefined;

  try {
    const deadline = new Promise<never>((_, reject) => {
      timer = setTimeout(() => {
        const error = new JobTimeout();
        controller.abort(error);
        reject(error);
      }, timeoutMs);
    });
    const result = await Promise.race([
      deadline,
      dispatch(handlers, job, controller.signal),
    ]);
    clearTimeout(timer);
    const outcome = await finishJob(job, result);
    // Cache invalidation is best-effort once the queue state and result commit.
    await result.afterCommit?.().catch(() => {});
    return outcome;
  } catch (error) {
    if (error instanceof LeaseLost) return 'leaseLost';
    const message =
      error instanceof JobTimeout || controller.signal.aborted
        ? 'handler timed out'
        : error instanceof InvalidJobPayload
          ? 'invalid job payload'
          : error instanceof JobProviderFailure
            ? `${error.source} failed`
            : 'handler failed';
    return failAttempt(job, message, {
      permanent: error instanceof InvalidJobPayload,
    });
  } finally {
    clearTimeout(timer);
  }
}

function reportFailure(job: Attempt) {
  const tags = { jobId: job.id, jobType: job.type };
  try {
    process.stderr.write(
      JSON.stringify({ event: 'job_failed', ...tags }) + '\n'
    );
    captureMessage('Background job failed', { level: 'error', tags });
  } catch {
    // Telemetry must never change a committed outcome.
  }
}

export async function runJobs(
  { limit, workerId }: { limit: number; workerId: string },
  { handlers = defaultHandlers, timeoutMs = JOB_TIMEOUT_MS } = {}
) {
  if (!Number.isInteger(limit) || limit < 1 || limit > MAX_BATCH_SIZE) {
    throw new RangeError('Invalid job batch size');
  }
  const counts = {
    recovered: 0,
    retried: 0,
    deferred: 0,
    failed: 0,
    claimed: 0,
    succeeded: 0,
    leaseLost: 0,
    unrecorded: 0,
  };

  async function settle<T extends Attempt>(
    jobs: T[],
    perform: (
      job: T
    ) => Promise<'succeeded' | 'failed' | 'retried' | 'leaseLost' | 'deferred'>,
    recovering: boolean
  ) {
    const outcomes = await Promise.allSettled(jobs.map(perform));
    for (const [index, outcome] of outcomes.entries()) {
      if (outcome.status === 'rejected') {
        // Leave this lease for recovery. No terminal state was confirmed.
        counts.unrecorded++;
        continue;
      }
      if (recovering && outcome.value !== 'leaseLost') counts.recovered++;
      counts[outcome.value]++;
      if (outcome.value === 'failed') reportFailure(jobs[index]);
    }
  }

  await settle(
    await expiredJobs(limit),
    job => failAttempt(job, 'lease expired', { recovering: true }),
    true
  );
  const jobs = await claimJobs(limit, workerId);
  counts.claimed = jobs.length;
  await settle(jobs, job => runAttempt(job, handlers, timeoutMs), false);
  return counts;
}
