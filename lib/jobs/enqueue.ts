import { randomUUID } from 'node:crypto';
import type { Job, JobType, Prisma } from '@prisma/client';
import { prisma } from '@/lib/prisma';
import { PRODUCT_ENHANCEMENT_ENABLED } from './policy';
import { parsePayload, validateSourceRevision, type Payload } from './registry';

type EnqueueOptions = {
  tx?: Prisma.TransactionClient;
  dedupeKey?: string;
  sourceRevision?: number;
  maxAttempts?: number;
  runAfter?: Date;
};

export async function enqueue<T extends JobType>(
  type: T,
  payload: Payload<T>,
  options: EnqueueOptions = {}
): Promise<void> {
  if (type === 'PRODUCT_ENHANCEMENT' && !PRODUCT_ENHANCEMENT_ENABLED) return;
  const value = parsePayload(type, payload);
  const revision = options.sourceRevision ?? null;
  validateSourceRevision(type, revision);

  const key = options.dedupeKey ?? null;
  const maxAttempts = options.maxAttempts ?? 4;

  const insert = (
    db: Pick<Prisma.TransactionClient, '$executeRaw'>
  ) => db.$executeRaw`
    INSERT INTO "Job" (
      "id", "type", "payload", "dedupeKey", "sourceRevision",
      "maxAttempts", "runAfter", "createdAt", "updatedAt"
    )
    VALUES (
      ${randomUUID()}, ${type}::"JobType", ${JSON.stringify(value)}::jsonb,
      ${key}, ${revision}::integer, ${maxAttempts},
      COALESCE(${options.runAfter?.toISOString() ?? null}::timestamptz, statement_timestamp()) AT TIME ZONE 'UTC',
      statement_timestamp() AT TIME ZONE 'UTC', statement_timestamp() AT TIME ZONE 'UTC' 
    )
    ON CONFLICT ("dedupeKey") DO NOTHING
  `;

  if (revision === null || key === null) {
    await insert(options.tx ?? prisma);
    return;
  }

  const replace = async (tx: Prisma.TransactionClient) => {
    while (!(await insert(tx))) {
      const [existing] = await tx.$queryRaw<
        Pick<Job, 'id' | 'type' | 'status' | 'attempts' | 'sourceRevision'>[]
      >`
        SELECT "id", "type", "status", "attempts", "sourceRevision" FROM "Job"
        WHERE "dedupeKey" = ${key} FOR UPDATE
      `;
      // A concurrent transaction can transfer the key after our INSERT sees it.
      if (!existing) continue;
      if (
        existing.type !== type ||
        existing.sourceRevision === null ||
        existing.sourceRevision >= revision
      )
        return;

      if (existing.status === 'PENDING' && existing.attempts === 0) {
        await tx.job.update({
          where: { id: existing.id },
          data: {
            payload: value,
            sourceRevision: revision,
            maxAttempts,
            runAfter: options.runAfter ?? new Date(),
          },
        });
        return;
      }

      // Keep history once a worker has started. Running handlers can record a
      // superseded result, while a scheduled retry no longer needs to run.
      await tx.job.update({
        where: { id: existing.id },
        data: {
          dedupeKey: null,
          ...(existing.status === 'PENDING'
            ? {
                status: 'CANCELLED',
                note: 'superseded',
                completedAt: new Date(),
              }
            : {}),
        },
      });
      // The lock on the previous row and its unique key is held until commit.
      await insert(tx);
      return;
    }
  };

  if (options.tx) await replace(options.tx);
  else await prisma.$transaction(replace);
}
