import { readJsonObject } from '@/lib/json-input';
import { scheduleDueJobs, scheduleJobs } from '@/lib/jobs/schedule';
import { NextRequest, NextResponse } from 'next/server';
import { auth } from '@/lib/auth';
import { prisma } from '@/lib/prisma';
import { withCSRF } from '@/lib/csrf';
import { withRateLimit, adminRateLimit } from '@/lib/rateLimit';
import { enqueueNotification } from '@/lib/jobs/notification-enqueue';
import * as Sentry from '@sentry/nextjs';

export const PATCH = withRateLimit(
  adminRateLimit,
  withCSRF(async function (
    request: NextRequest,
    { params: routeParams }: { params: Promise<{ id: string }> }
  ) {
    const params = await routeParams;
    try {
      const session = await auth();
      if (session?.user?.role === 'ADMIN') scheduleDueJobs();
      if (!session?.user?.email || session.user.role !== 'ADMIN') {
        return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
      }

      const { id } = params;
      const json = await readJsonObject(request);
      if (!json.ok) return json.response;
      const body = json.data;
      const { status } = body;

      if (status !== 'APPROVED' && status !== 'REJECTED') {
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
        if (review.status === status) return { kind: 'unchanged' as const };

        const updated = await tx.review.update({
          where: { id },
          data: { status },
          include: {
            user: { select: { id: true, email: true } },
            product: { select: { id: true, title: true } },
          },
        });

        if (status === 'APPROVED') {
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
      if (result.kind === 'unchanged') {
        return NextResponse.json({ message: 'Status already set' });
      }
      if (status === 'APPROVED') scheduleJobs();
      return NextResponse.json(result.updated);
    } catch (error) {
      console.error('Error updating review status (admin):', error);
      Sentry.captureException(error);
      return NextResponse.json(
        { error: 'Failed to update review status' },
        { status: 500 }
      );
    }
  })
);
