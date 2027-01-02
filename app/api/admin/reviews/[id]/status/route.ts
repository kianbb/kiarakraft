import { readJsonObject } from '@/lib/json-input';
import { scheduleJobs } from '@/lib/jobs/schedule';
import { NextRequest, NextResponse } from 'next/server';
import { currentOperator } from '@/lib/operator';
import { isConcurrentChange } from '@/lib/fulfillment';
import { prisma } from '@/lib/prisma';
import { withCSRF } from '@/lib/csrf';
import { withRateLimit, adminRateLimit } from '@/lib/rateLimit';
import { enqueueNotification } from '@/lib/jobs/notification-enqueue';
import { revalidateProduct, revalidateReviews } from '@/lib/cache';

export const PATCH = withRateLimit(
  adminRateLimit,
  withCSRF(async function (
    request: NextRequest,
    { params: routeParams }: { params: Promise<{ id: string }> }
  ) {
    const params = await routeParams;
    try {
      if (!(await currentOperator())) {
        return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
      }

      const { id } = params;
      const json = await readJsonObject(request);
      if (!json.ok) return json.response;
      const body = json.data;
      const { status, expectedStatus, expectedUpdatedAt } = body;

      if (
        (status !== 'APPROVED' && status !== 'REJECTED') ||
        typeof expectedUpdatedAt !== 'string' ||
        !Number.isFinite(Date.parse(expectedUpdatedAt)) ||
        typeof expectedStatus !== 'string' ||
        !['PENDING', 'APPROVED', 'REJECTED'].includes(expectedStatus)
      ) {
        return NextResponse.json({ error: 'Invalid status' }, { status: 400 });
      }

      const result = await prisma.$transaction(async tx => {
        // Lock only the parent first, matching seller deletion. The review
        // can disappear while that lock is pending, so read it again below.
        const [product] = await tx.$queryRaw<{ id: string }[]>`
          SELECT p."id" FROM "Product" p JOIN "Review" r ON r."productId" = p."id"
          WHERE r."id" = ${id} FOR UPDATE OF p
        `;
        if (!product) return { kind: 'missing' as const };
        const [review] = await tx.$queryRaw<
          { productId: string; status: string }[]
        >`
          SELECT "productId", "status" FROM "Review" WHERE "id" = ${id} AND "productId" = ${product.id} FOR UPDATE
        `;
        if (!review) return { kind: 'missing' as const };
        if (review.status !== expectedStatus || review.status === status)
          return { kind: 'changed' as const };

        const updated = await tx.review.update({
          where: {
            id,
            status: expectedStatus,
            updatedAt: new Date(expectedUpdatedAt),
          },
          data: {
            status,
            updatedAt: new Date(
              Math.max(Date.now(), Date.parse(expectedUpdatedAt) + 1)
            ),
          },
          select: { id: true, status: true, productId: true },
        });

        const aggregate = await tx.review.aggregate({
          where: { productId: review.productId, status: 'APPROVED' },
          _avg: { rating: true },
          _count: true,
        });
        await tx.product.update({
          where: { id: review.productId },
          data: {
            ratingAvg: aggregate._avg.rating ?? 0,
            ratingCount: aggregate._count,
          },
        });
        if (status === 'APPROVED') {
          await enqueueNotification(tx, {
            event: 'review_approved',
            reviewId: id,
          });
        }

        return { kind: 'updated' as const, updated };
      });

      if (result.kind === 'missing') {
        return NextResponse.json(
          { error: 'Review not found' },
          { status: 404 }
        );
      }
      if (result.kind === 'changed')
        return NextResponse.json({ error: 'CHANGED' }, { status: 409 });
      if (status === 'APPROVED') scheduleJobs();
      await revalidateProduct(result.updated.productId);
      await revalidateReviews(result.updated.productId);
      return NextResponse.json({
        id: result.updated.id,
        status: result.updated.status,
      });
    } catch (error) {
      if (isConcurrentChange(error, { conditionalWrite: true }))
        return NextResponse.json({ error: 'CHANGED' }, { status: 409 });
      return NextResponse.json(
        { error: 'Failed to update review status' },
        { status: 500 }
      );
    }
  })
);
