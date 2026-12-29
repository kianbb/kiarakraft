import { randomUUID } from 'node:crypto';
import { prisma } from '@/lib/prisma';
import { JOB_LEASE_SECONDS } from './policy';

export const JOB_TICK_IDENTIFIER = 'jobs:opportunistic';

// One atomic statement across all workers. Idle requests consume no window.
// A competing insert/update rechecks resetTime under the unique row lock.
export async function reserveDueBatch() {
  const reserved = await prisma.$executeRaw`
    WITH clock AS (SELECT statement_timestamp() AT TIME ZONE 'UTC' AS utc)
    INSERT INTO "RateLimit" ("id", "identifier", "count", "resetTime", "createdAt", "updatedAt")
    SELECT ${randomUUID()}, ${JOB_TICK_IDENTIFIER}, 1, utc + INTERVAL '1 minute', utc, utc
    FROM clock
    WHERE EXISTS (SELECT 1 FROM "Job" WHERE "status" = 'PENDING' AND "runAfter" <= utc)
       OR EXISTS (SELECT 1 FROM "Job" WHERE "status" = 'RUNNING'
                  AND "lockedAt" <= utc - make_interval(secs => ${JOB_LEASE_SECONDS}::integer))
    ON CONFLICT ("identifier") DO UPDATE
      SET "resetTime" = EXCLUDED."resetTime", "updatedAt" = EXCLUDED."updatedAt"
      WHERE "RateLimit"."resetTime" <= EXCLUDED."updatedAt"
  `;
  return reserved === 1;
}
