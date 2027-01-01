import { scheduleJobs } from '@/lib/jobs/schedule';
import { NextRequest, NextResponse } from 'next/server';
import { currentOperator } from '@/lib/operator';
import { prisma } from '@/lib/prisma';
import { z } from 'zod';
import { enqueueFulfillmentNotification } from '@/lib/jobs/notification-enqueue';
import { withCSRF } from '@/lib/csrf';
import { JsonInputError, readJsonInput } from '@/lib/json-input';
import {
  legacyOrderStatusTime,
  FulfillmentConflict,
  lockFulfillmentOrder,
  transitionFulfillmentOrder,
  writeShipment,
} from '@/lib/fulfillment';
import {
  allowedShippingStatuses,
  nextStatusForAdmin,
  shippingStatuses,
  type OrderStatus,
} from '@/lib/orderStatus';

const updateShippingSchema = z.strictObject({
  status: z.enum(shippingStatuses),
  expectedUpdatedAt: z.iso.datetime(),
  trackingNo: z.string().trim().max(150).optional(),
  notes: z.string().trim().max(1000).optional(),
});

// PUT /api/admin/shipping/[id] - Update the shipment and its order together.
export const PUT = withCSRF(async function (
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const operator = await currentOperator();
    if (!operator)
      return NextResponse.json({ error: 'FORBIDDEN' }, { status: 403 });

    const { expectedUpdatedAt, ...change } = await readJsonInput(
      request,
      updateShippingSchema,
      8192
    );
    const { id } = await params;
    const record = await prisma.orderShipping.findUnique({
      where: { id },
      select: { orderId: true },
    });
    if (!record) {
      return NextResponse.json({ error: 'MISSING' }, { status: 404 });
    }

    const result = await prisma.$transaction(async tx => {
      const order = await lockFulfillmentOrder(tx, record.orderId);
      const shipping = await tx.orderShipping.findUnique({ where: { id } });
      if (
        !order ||
        !shipping ||
        shipping.orderId !== order.id ||
        shipping.updatedAt.toISOString() !== expectedUpdatedAt
      ) {
        throw new FulfillmentConflict('CHANGED');
      }
      if (
        !allowedShippingStatuses(order.status, shipping.status).includes(
          change.status
        )
      ) {
        throw new FulfillmentConflict('Unsupported shipping transition');
      }

      const action =
        change.status === 'SHIPPED'
          ? 'mark_shipped'
          : change.status === 'DELIVERED'
            ? 'mark_delivered'
            : undefined;
      const nextStatus =
        action && change.status !== shipping.status
          ? nextStatusForAdmin(order.status as OrderStatus, action)
          : undefined;
      const currentOrder = nextStatus
        ? await transitionFulfillmentOrder(tx, order, nextStatus, {
            actorRole: 'ADMIN',
            actorId: operator.id,
          })
        : order;
      // Catch-up uses a legacy order timestamp for the timeline only.
      // Tracking/notes edits preserve the original fulfillment events.
      let occurredAt: Date | undefined;
      if (action && change.status !== shipping.status) {
        occurredAt = nextStatus
          ? currentOrder.updatedAt
          : legacyOrderStatusTime(order);
      }
      await writeShipment(tx, shipping, {
        ...change,
        actor: 'ADMIN',
        occurredAt,
        legacyInferred: !!action && !nextStatus,
      });

      const notify = nextStatus === 'SHIPPED' || nextStatus === 'DELIVERED';
      if (notify) {
        await enqueueFulfillmentNotification(tx, order.id, nextStatus);
      }
      return { notify };
    });
    if (result.notify) scheduleJobs();

    return NextResponse.json({ ok: true });
  } catch (error) {
    if (error instanceof JsonInputError) {
      return NextResponse.json({ error: 'INVALID' }, { status: error.status });
    }
    if (error instanceof FulfillmentConflict) {
      return NextResponse.json({ error: 'CHANGED' }, { status: 409 });
    }
    if (
      error &&
      typeof error === 'object' &&
      'code' in error &&
      (error.code === 'P2025' || error.code === 'P2034')
    ) {
      return NextResponse.json({ error: 'CHANGED' }, { status: 409 });
    }
    console.error('Error updating shipping status');
    return NextResponse.json({ error: 'UNAVAILABLE' }, { status: 500 });
  }
});
