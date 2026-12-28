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
      const body = await request.json().catch(() => ({}));
      const { status } = body;

      if (!status || !['APPROVED', 'REJECTED'].includes(status)) {
        return NextResponse.json({ error: 'Invalid status' }, { status: 400 });
      }

      const result = await prisma.$transaction(async tx => {
        const [review] = await tx.$queryRaw<
          { productId: string; status: string }[]
        >`
          SELECT "productId", "status" FROM "Review" WHERE "id" = ${id} FOR UPDATE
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
          // Serialize aggregate updates across different reviews of this product.
          await tx.$queryRaw`SELECT "id" FROM "Product" WHERE "id" = ${review.productId} FOR UPDATE`;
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
