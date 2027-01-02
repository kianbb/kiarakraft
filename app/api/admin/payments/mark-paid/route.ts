import { revalidateProductPublication } from '@/lib/cache';
import { isConcurrentChange } from '@/lib/fulfillment';
import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { currentOperator } from '@/lib/operator';
import { prisma } from '@/lib/prisma';
import { withCSRF } from '@/lib/csrf';
import { withRateLimit, adminRateLimit } from '@/lib/rateLimit';
import { JsonInputError, readJsonInput } from '@/lib/json-input';
import { latinDigits } from '@/lib/digits';
import { scheduleJobs } from '@/lib/jobs/schedule';
import { enqueueNotification } from '@/lib/jobs/notification-enqueue';
import {
  decrementOrderedStock,
  OrderedStockUnavailable,
} from '@/lib/orderStock';
import {
  claimOfflinePaymentOrder,
  OfflinePaymentOrderConflict,
} from '@/lib/offline-payment-order';

const confirmation = z.strictObject({
  orderId: z.string().regex(/^[a-zA-Z0-9_-]{1,128}$/),
  amountToman: z.union([
    z.int32().positive(),
    z
      .string()
      .trim()
      .max(32)
      .transform(latinDigits)
      .pipe(z.string().regex(/^(?:\d+|\d{1,3}(?:[,٬،\s]\d{3})+)$/))
      .transform(value => Number(value.replace(/[,٬،\s]/g, '')))
      .pipe(z.int32().positive()),
  ]),
  reference: z.string().trim().min(1).max(500),
});

export const POST = withRateLimit(
  adminRateLimit,
  withCSRF(async function (request: NextRequest) {
    try {
      const operator = await currentOperator();
      if (!operator)
        return NextResponse.json({ error: 'FORBIDDEN' }, { status: 403 });
      const { orderId, amountToman, reference } = await readJsonInput(
        request,
        confirmation,
        4096
      );
      const payment = await prisma.payment.findUnique({
        where: { orderId },
        select: { id: true },
      });
      if (!payment)
        return NextResponse.json({ error: 'CHANGED' }, { status: 409 });

      const result = await prisma.$transaction(
        async tx => {
          // Match payment creation and cancellation: Order, then Payment,
          // then products in product-id order. Recheck after waiting.
          await tx.$queryRaw`SELECT id FROM "Order" WHERE id = ${orderId} FOR UPDATE`;
          await tx.$queryRaw`SELECT id, status FROM "Payment" WHERE id = ${payment.id} FOR UPDATE`;
          const fresh = await tx.payment.findUnique({
            where: { id: payment.id },
          });
          if (
            !fresh ||
            fresh.orderId !== orderId ||
            fresh.gateway !== 'OFFLINE' ||
            !['INITIATED', 'PENDING', 'FAILED'].includes(fresh.status)
          ) {
            throw new OfflinePaymentOrderConflict();
          }
          if (amountToman !== fresh.amountToman) return 'AMOUNT_MISMATCH';
          await claimOfflinePaymentOrder(tx, fresh, operator.id);
          await tx.payment.update({
            where: { id: fresh.id },
            data: {
              status: 'PAID',
              refId: reference,
              raw: {
                manual: true,
                amountToman,
                reference,
                adminId: operator.id,
                markedAt: new Date().toISOString(),
              },
            },
          });
          const items = await tx.orderItem.findMany({
            where: { orderId },
            select: {
              productId: true,
              quantity: true,
              product: { select: { slug: true } },
            },
            orderBy: { productId: 'asc' },
          });
          await decrementOrderedStock(tx, items);
          await enqueueNotification(
            tx,
            { event: 'order_paid', orderId },
            `order_paid:${orderId}`
          );
          return items.map(item => item.product);
        },
        { isolationLevel: 'Serializable' }
      );
      if (result === 'AMOUNT_MISMATCH')
        return NextResponse.json({ error: result }, { status: 400 });
      await revalidateProductPublication(...result);
      scheduleJobs();
      return NextResponse.json({ ok: true });
    } catch (error) {
      if (error instanceof OrderedStockUnavailable) {
        return NextResponse.json(
          { error: 'STOCK_UNAVAILABLE' },
          { status: 409 }
        );
      }
      if (error instanceof JsonInputError) {
        return NextResponse.json(
          { error: 'INVALID' },
          { status: error.status }
        );
      }
      if (
        error instanceof OfflinePaymentOrderConflict ||
        isConcurrentChange(error)
      ) {
        return NextResponse.json({ error: 'CHANGED' }, { status: 409 });
      }
      console.error('Operator payment confirmation unavailable');
      return NextResponse.json({ error: 'UNAVAILABLE' }, { status: 500 });
    }
  })
);
