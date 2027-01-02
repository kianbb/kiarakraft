import { readJsonObject } from '@/lib/json-input';
import { auth } from '@/lib/auth';
import { prisma } from '@/lib/db';
import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { withCSRF } from '@/lib/csrf';

import { reviewWindow } from '@/lib/return-eligibility';

const reviewFields = {
  id: true,
  productId: true,
  userId: true,
  rating: true,
  title: true,
  body: true,
  status: true,
  createdAt: true,
  updatedAt: true,
} as const;

function failure(code: string, status: number) {
  return NextResponse.json({ error: code, code }, { status });
}

const createReviewSchema = z.object({
  productId: z.string().min(1).max(50),
  orderId: z.string().min(1).max(50),
  rating: z.number().int().min(1).max(5),
  title: z.string().trim().max(100).optional(),
  body: z.string().trim().max(1000).optional(),
});

export const POST = withCSRF(async function (request: NextRequest) {
  try {
    const userId = (await auth())?.user?.id;
    if (!userId) return failure('unauthorized', 401);
    const json = await readJsonObject(request);
    if (!json.ok) return failure('INVALID_JSON', 400);
    const validation = createReviewSchema.safeParse(json.data);
    if (!validation.success) return failure('invalid', 400);

    const { productId, orderId, rating, title, body } = validation.data;
    const order = await prisma.order.findFirst({
      where: { id: orderId, userId, items: { some: { productId } } },
      select: {
        status: true,
        createdAt: true,
        updatedAt: true,
        shipping: { select: { history: true } },
      },
    });
    if (!order) return failure('not_found', 404);
    const { state } = reviewWindow(order);
    if (state === 'undelivered') return failure('not_found', 404);
    if (state === 'expired') return failure(state, 400);

    const [review] = await prisma.review.createManyAndReturn({
      data: [
        {
          productId,
          userId,
          rating,
          title: title || null,
          body: body || null,
          status: 'PENDING',
        },
      ],
      select: reviewFields,
      skipDuplicates: true,
    });
    if (!review) return failure('already_reviewed', 409);
    return NextResponse.json(review, { status: 201 });
  } catch {
    return failure('write_failed', 500);
  }
});

// Get reviews for admin moderation
export async function GET(request: NextRequest) {
  try {
    const session = await auth();
    if (!session?.user?.id || session.user.role !== 'ADMIN') {
      return failure('unauthorized', 401);
    }

    const { searchParams } = new URL(request.url);
    const status = searchParams.get('status') || 'PENDING';
    const page = parseInt(searchParams.get('page') || '1');
    const limit = Math.min(parseInt(searchParams.get('limit') || '20'), 100);
    const skip = (page - 1) * limit;

    const reviews = await prisma.review.findMany({
      where: { status },
      select: {
        ...reviewFields,
        user: {
          select: { name: true, email: true },
        },
        product: {
          select: { title: true, slug: true },
        },
      },
      orderBy: { createdAt: 'desc' },
      skip,
      take: limit + 1, // Get one extra to check if there are more pages
    });

    const hasNext = reviews.length > limit;
    const reviewsToReturn = hasNext ? reviews.slice(0, limit) : reviews;

    const totalCount = await prisma.review.count({
      where: { status },
    });

    return NextResponse.json({
      reviews: reviewsToReturn,
      pagination: {
        page,
        limit,
        hasNext,
        total: totalCount,
      },
    });
  } catch (error) {
    console.error('Error fetching reviews:', error);
    return failure('read_failed', 500);
  }
}
