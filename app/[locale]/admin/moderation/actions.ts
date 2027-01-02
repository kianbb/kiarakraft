'use server';

import { currentOperator } from '@/lib/operator';
import { isConcurrentChange } from '@/lib/fulfillment';
import { AuditAction, createAuditLog } from '@/lib/audit-log';
import { revalidateProductPublication } from '@/lib/cache';
import {
  decideProductReview,
  reviewDecisionSchema,
} from '@/lib/product-moderation';
import { prisma } from '@/lib/prisma';

export async function reviewProduct(
  locale: string,
  submission: FormData | Request
) {
  const operator = await currentOperator();
  if (!operator || (locale !== 'fa' && locale !== 'en')) return 'denied';
  // The HTTP adapter defers reading the form until authorization succeeds.
  const formData =
    'formData' in submission
      ? await submission.formData().catch(() => null)
      : submission;
  if (!formData) return 'invalid';
  const input = reviewDecisionSchema.safeParse({
    id: formData.get('productId'),
    revision: formData.get('revision'),
    decision: formData.get('decision'),
    reason: formData.get('reason') ?? '',
  });
  if (!input.success) return 'invalid';

  const product = await decideProductReview(prisma, input.data, {
    actorId: operator.id,
    locale,
  }).catch(error => {
    if (isConcurrentChange(error, { conditionalWrite: true })) return undefined;
    throw error;
  });
  if (!product) return 'changed';

  const rejected = input.data.decision === 'reject';
  await createAuditLog({
    action: rejected
      ? AuditAction.ADMIN_PRODUCT_REJECT
      : AuditAction.ADMIN_PRODUCT_APPROVE,
    userId: operator.id,
    userRole: operator.role,
    targetId: product.id,
    targetType: 'product',
    metadata: {
      revision: input.data.revision,
      ...(rejected ? { reason: input.data.reason } : {}),
    },
    success: true,
  });
  await revalidateProductPublication(product);
  return rejected ? 'rejected' : 'approved';
}
