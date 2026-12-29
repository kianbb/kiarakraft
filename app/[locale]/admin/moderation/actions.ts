'use server';

import { notFound, redirect } from 'next/navigation';
import { auth } from '@/lib/auth';
import { AuditAction, createAuditLog } from '@/lib/audit-log';
import { revalidateProductPublication } from '@/lib/cache';
import {
  decideProductReview,
  moderationPageNumber,
  reviewDecisionSchema,
} from '@/lib/product-moderation';
import { prisma } from '@/lib/prisma';

export async function reviewProduct(locale: string, formData: FormData) {
  const session = await auth();
  if (session?.user?.role !== 'ADMIN' || (locale !== 'fa' && locale !== 'en'))
    notFound();

  const page = moderationPageNumber(formData.get('page'));
  const queue = `/${locale}/admin/moderation?page=${page}`;
  const input = reviewDecisionSchema.safeParse({
    id: formData.get('productId'),
    revision: formData.get('revision'),
    decision: formData.get('decision'),
    reason: formData.get('reason') ?? '',
  });
  if (!input.success) redirect(queue + '&notice=invalid');

  const product = await decideProductReview(prisma, input.data, {
    actorId: session.user.id,
    locale,
  });
  if (!product) redirect(queue + '&notice=changed');

  const rejected = input.data.decision === 'reject';
  await createAuditLog({
    action: rejected
      ? AuditAction.ADMIN_PRODUCT_REJECT
      : AuditAction.ADMIN_PRODUCT_APPROVE,
    userId: session.user.id,
    userRole: session.user.role,
    targetId: product.id,
    targetType: 'product',
    metadata: {
      revision: input.data.revision,
      ...(rejected ? { reason: input.data.reason } : {}),
    },
    success: true,
  });
  await revalidateProductPublication(product);
  redirect(rejected ? queue + '&notice=rejected' : queue);
}
