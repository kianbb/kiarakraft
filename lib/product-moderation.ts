import type { Prisma } from '@prisma/client';
import { z } from 'zod';

export const MODERATION_PAGE_SIZE = 12;

export const reviewQueue = {
  eligibilityStatus: 'REVIEW',
  active: true,
  isTest: false,
  seller: { verified: true },
} satisfies Prisma.ProductWhereInput;

const reviewPageSchema = z
  .string()
  .regex(/^[1-9]\d{0,5}$/)
  .transform(Number);
export const moderationPageNumber = (value: unknown) =>
  reviewPageSchema.safeParse(value).data ?? 1;

export function reviewPageQuery(page: number) {
  return {
    where: reviewQueue,
    orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
    skip: (page - 1) * MODERATION_PAGE_SIZE,
    take: MODERATION_PAGE_SIZE + 1,
    select: {
      id: true,
      revision: true,
      eligibilityReasons: true,
      title: true,
      description: true,
      images: {
        orderBy: [{ sortOrder: 'asc' }, { id: 'asc' }],
        select: { id: true, url: true, alt: true },
      },
    },
  } satisfies Prisma.ProductFindManyArgs;
}

export const reviewDecisionSchema = z
  .object({
    id: z.cuid(),
    revision: z
      .string()
      .regex(/^\d+$/)
      .transform(Number)
      .pipe(z.int().min(0).max(2147483647)),
    decision: z.enum(['approve', 'reject']),
    reason: z.string().trim().max(1000),
  })
  .refine(input => input.decision === 'approve' || input.reason.length > 0);

export async function decideProductReview(
  db: Pick<Prisma.TransactionClient, 'product'>,
  input: z.output<typeof reviewDecisionSchema>
) {
  const [product] = await db.product.updateManyAndReturn({
    where: { ...reviewQueue, id: input.id, revision: input.revision },
    data: {
      eligibilityStatus: input.decision === 'approve' ? 'APPROVED' : 'REJECTED',
      eligibilityConfidence: null,
      eligibilityReasons: input.decision === 'reject' ? input.reason : null,
    },
    select: { id: true, slug: true },
  });
  return product;
}
