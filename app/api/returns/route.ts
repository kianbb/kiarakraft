import { readJsonObject } from '@/lib/json-input';
import { NextRequest, NextResponse } from 'next/server';
import { auth } from '@/lib/auth';
import { prisma } from '@/lib/prisma';
import { recordEvent } from '@/lib/events';
import type { Prisma } from '@prisma/client';
import { z } from 'zod';
import { withCSRF } from '@/lib/csrf';
import { returnIneligibility } from '@/lib/return-eligibility';

const returnFields = {
  id: true,
  orderId: true,
  orderItemId: true,
  userId: true,
  reason: true,
  status: true,
  createdAt: true,
  updatedAt: true,
} satisfies Prisma.ReturnRequestSelect;

function failure(code: string, status: number) {
  return NextResponse.json({ error: code, code }, { status });
}

const createReturnSchema = z.object({
  orderId: z.string().min(1).max(50),
  orderItemId: z.string().min(1).max(50),
  reason: z.string().trim().min(10).max(1000),
});

export async function GET(request: NextRequest) {
  try {
    const session = await auth();
    if (!session?.user?.id) {
      return failure('unauthorized', 401);
    }

    const { searchParams } = new URL(request.url);
    const orderId = searchParams.get('orderId');
    const orderItemId = searchParams.get('orderItemId');
    if (orderItemId && orderId) {
      // An acknowledgement may be lost. Only the buyer can read back this request.
      const returns = await prisma.returnRequest.findMany({
        where: {
          orderItemId,
          orderId,
          userId: session.user.id,
          order: { userId: session.user.id },
        },
        select: { orderItemId: true, status: true, reason: true },
      });
      return NextResponse.json(
        { returns },
        { headers: { 'Cache-Control': 'private, no-store' } }
      );
    }
    const status = searchParams.get('status');
    const page = Math.max(1, parseInt(searchParams.get('page') || '1'));
    const limit = Math.min(
      Math.max(1, parseInt(searchParams.get('limit') || '10')),
      50
    );
    const skip = (page - 1) * limit;

    const where: Prisma.ReturnRequestWhereInput = {};

    // For regular users, only show their own returns
    if (session.user.role !== 'ADMIN') {
      where.userId = session.user.id;
    }

    if (
      status &&
      ['REQUESTED', 'APPROVED', 'REJECTED', 'RECEIVED', 'REFUNDED'].includes(
        status
      )
    ) {
      where.status = status as Prisma.EnumReturnStatusFilter;
    }

    if (orderId) {
      where.orderId = orderId;
    }

    const [returns, total] = await Promise.all([
      prisma.returnRequest.findMany({
        where,
        select: {
          ...returnFields,
          order: {
            select: {
              id: true,
              status: true,
              totalToman: true,
            },
          },
          orderItem: {
            select: {
              id: true,
              productId: true,
              orderId: true,
              quantity: true,
              unitPriceToman: true,
              snapshotTitle: true,
              snapshotTitleEn: true,
              snapshotImageUrl: true,
              product: {
                select: {
                  id: true,
                  title: true,
                  images: {
                    take: 1,
                    select: {
                      id: true,
                      productId: true,
                      url: true,
                      alt: true,
                      sortOrder: true,
                    },
                    orderBy: { sortOrder: 'asc' },
                  },
                },
              },
            },
          },
          user: {
            select: {
              id: true,
              name: true,
              email: true,
            },
          },
        },
        orderBy: { createdAt: 'desc' },
        skip,
        take: limit + 1,
      }),
      prisma.returnRequest.count({ where }),
    ]);

    const hasNext = returns.length > limit;
    const data = hasNext ? returns.slice(0, limit) : returns;

    return NextResponse.json({
      returns: data,
      pagination: {
        page,
        limit,
        hasNext,
        total,
      },
    });
  } catch (error) {
    console.error('Error fetching returns:', error);
    return failure('read_failed', 500);
  }
}

export const POST = withCSRF(async function (request: NextRequest) {
  try {
    const session = await auth();
    if (!session?.user?.id) {
      return failure('unauthorized', 401);
    }

    const json = await readJsonObject(request);
    if (!json.ok) return failure('INVALID_JSON', 400);
    const { orderId, orderItemId, reason } = createReturnSchema.parse(
      json.data
    );
    const userId = session.user.id;
    const order = await prisma.order.findFirst({
      where: { id: orderId, userId },
      select: {
        createdAt: true,
        status: true,
        items: { where: { id: orderItemId }, select: { productId: true } },
        payment: { select: { status: true } },
        shipping: { select: { history: true } },
      },
    });
    if (!order) return failure('not_found', 404);
    const block = returnIneligibility(order);
    if (block) return failure(block, 400);
    const item = order.items[0];
    if (!item) return failure('not_found', 404);

    // Let the unique constraint decide the race. Only the winning insert
    // records an event, in the same transaction.
    const result = await prisma.$transaction(async tx => {
      const [created] = await tx.returnRequest.createManyAndReturn({
        data: [{ orderId, orderItemId, userId, reason, status: 'REQUESTED' }],
        select: returnFields,
        skipDuplicates: true,
      });
      if (!created) return null;
      await recordEvent(tx, {
        type: 'RETURN_REQUESTED',
        actorRole: 'BUYER',
        actorId: userId,
        orderId,
        productId: item.productId,
      });
      return created;
    });
    if (!result) return failure('already_requested', 409);
    return NextResponse.json(result, { status: 201 });
  } catch (error) {
    if (error instanceof z.ZodError) {
      return NextResponse.json(
        { error: 'invalid', code: 'invalid', details: error.issues },
        { status: 400 }
      );
    }
    return failure('write_failed', 500);
  }
});
