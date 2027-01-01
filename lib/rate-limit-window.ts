import { randomUUID } from 'node:crypto';
import type { Prisma } from '@prisma/client';

// Callers decide whether to fall back or fail closed on database errors.
export async function consumeRateLimit(
  prisma: Pick<Prisma.TransactionClient, '$queryRaw' | 'rateLimit'>,
  identifier: string,
  windowMs: number,
  maxRequests: number
) {
  // Recheck the available budget under the unique row lock, including
  // concurrent requests creating the bucket or entering a new window.
  const [entry] = await prisma.$queryRaw<{ count: number; resetTime: Date }[]>`
    WITH clock AS (SELECT statement_timestamp() AT TIME ZONE 'UTC' AS utc)
    INSERT INTO "RateLimit" ("id", "identifier", "count", "resetTime", "createdAt", "updatedAt")
    SELECT ${randomUUID()}, ${identifier}, 1,
      utc + ${windowMs}::integer * INTERVAL '1 millisecond', utc, utc
    FROM clock
    ON CONFLICT ("identifier") DO UPDATE
      SET "count" = CASE WHEN "RateLimit"."resetTime" <= EXCLUDED."updatedAt"
        THEN 1 ELSE "RateLimit"."count" + 1 END,
        "resetTime" = CASE WHEN "RateLimit"."resetTime" <= EXCLUDED."updatedAt"
        THEN EXCLUDED."resetTime" ELSE "RateLimit"."resetTime" END,
        "updatedAt" = EXCLUDED."updatedAt"
      WHERE "RateLimit"."resetTime" <= EXCLUDED."updatedAt"
        OR "RateLimit"."count" < ${maxRequests}
    RETURNING "count", "resetTime"
  `;
  if (entry) {
    return {
      allowed: true,
      remainingRequests: maxRequests - entry.count,
      resetTime: entry.resetTime.getTime(),
    };
  }

  // The request is already refused; a failed lookup only loses the reset time.
  const blocked = await prisma.rateLimit
    .findUnique({ where: { identifier }, select: { resetTime: true } })
    .catch(() => null);
  return {
    allowed: false,
    remainingRequests: 0,
    resetTime: blocked?.resetTime.getTime() ?? Date.now(),
  };
}
