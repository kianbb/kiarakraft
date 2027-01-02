import type { Job, JobType, Prisma } from '@prisma/client';
import { z } from 'zod';

const id = z.string().regex(/^[a-zA-Z0-9_-]{1,200}$/);
const channel = z.enum(['email', 'push']);

export const payloadSchemas = {
  PRODUCT_TRANSLATION: z.strictObject({ productId: id }),
  PRODUCT_ENHANCEMENT: z.strictObject({ productId: id, useAI: z.boolean() }),
  PRODUCT_ASSESSMENT: z.strictObject({ productId: id }),
  NOTIFICATION: z.discriminatedUnion('event', [
    z.strictObject({
      event: z.enum(['order_paid', 'order_shipped', 'order_delivered']),
      orderId: id,
      channel,
    }),
    z.strictObject({
      event: z.literal('order_transfer'),
      orderId: id,
      channel: z.literal('email'),
      locale: z.enum(['fa', 'en']),
    }),
    z.strictObject({
      event: z.literal('review_approved'),
      reviewId: id,
      channel,
    }),
  ]),
} satisfies Record<JobType, z.ZodType>;

export type Payload<T extends JobType> = z.infer<(typeof payloadSchemas)[T]>;
export type JobNote =
  | 'superseded'
  | 'translation disabled'
  | 'enhancement disabled'
  | 'assessment disabled'
  | 'channel unavailable'
  | 'source removed';

export type JobResult = {
  deferUntil?: Date;
  note?: JobNote;
  failure?: 'assessment failed';
  commit?: (tx: Prisma.TransactionClient) => Promise<JobNote | void>;
  afterCommit?: () => Promise<void>;
};

type HandlerContext<T extends JobType> = {
  jobId: string;
  sourceRevision: T extends 'NOTIFICATION' ? null : number;
  signal: AbortSignal;
};
type Handler<T extends JobType> = (
  payload: Payload<T>,
  context: HandlerContext<T>
) => Promise<JobResult>;
export type JobHandlers = { [T in JobType]: Handler<T> };

export class InvalidJobPayload extends Error {}
export class JobProviderFailure extends Error {
  constructor(
    public readonly source:
      'translation' | 'enhancement' | 'assessment' | 'notification'
  ) {
    super(`${source} failed`);
  }
}

export function parsePayload<T extends JobType>(
  type: T,
  payload: unknown
): Payload<T> {
  if (!Object.hasOwn(payloadSchemas, type)) throw new InvalidJobPayload();
  const result = payloadSchemas[type].safeParse(payload);
  if (!result.success) throw new InvalidJobPayload();
  return result.data as Payload<T>;
}

export function validateSourceRevision(type: JobType, revision: number | null) {
  if (
    type === 'NOTIFICATION'
      ? revision !== null
      : revision === null ||
        !Number.isInteger(revision) ||
        revision < 0 ||
        revision > 2147483647
  ) {
    throw new InvalidJobPayload();
  }
}

export function dispatch<T extends JobType>(
  handlers: JobHandlers,
  job: Pick<Job, 'id' | 'payload' | 'sourceRevision'> & { type: T },
  signal: AbortSignal
) {
  const payload = parsePayload(job.type, job.payload);
  validateSourceRevision(job.type, job.sourceRevision);
  return handlers[job.type](payload, {
    jobId: job.id,
    sourceRevision: job.sourceRevision as HandlerContext<T>['sourceRevision'],
    signal,
  });
}
