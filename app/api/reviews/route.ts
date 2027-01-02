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
