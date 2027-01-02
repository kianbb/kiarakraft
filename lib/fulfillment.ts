import { scheduleJobs } from '@/lib/jobs/schedule';
import { latinDigits } from './digits';
import type {
  Order,
  PaymentStatus,
  OrderShipping,
  Prisma,
  PrismaClient,
} from '@prisma/client';
import type { OrderStatus, ShippingStatus } from './orderStatus';
import { enqueueFulfillmentNotification } from './jobs/notification-enqueue';
import { recordEvent } from './events';

type OrderState = Pick<Order, 'id' | 'status' | 'createdAt' | 'updatedAt'>;
type FulfillmentActor = {
  actorRole: ShippingChange['actor'];
  actorId: string;
  sellerId?: string;
};
type ShippingChange = {
  status: ShippingStatus;
  actor: 'ADMIN' | 'SELLER';
  trackingNo?: string;
  notes?: string;
  occurredAt?: Date;
  legacyInferred?: boolean;
};

export class FulfillmentConflict extends Error {}

export function isConcurrentChange(
  error: unknown,
  { conditionalWrite = false } = {}
): boolean {
  if (!error || typeof error !== 'object' || !('code' in error)) return false;
  if (error.code === 'P2034') return true;
  // A conditional update can miss when another writer changed the status.
  if (error.code === 'P2025') return conditionalWrite;
  if (error.code !== 'P2010' || !('meta' in error)) return false;

  // Prisma 7's pg adapter nests the SQLSTATE for raw queries (FOR UPDATE).
  const meta = error.meta as {
    driverAdapterError?: { cause?: { originalCode?: unknown } };
  } | null;
  const state = meta?.driverAdapterError?.cause?.originalCode;
  return state === '40001' || state === '40P01';
}

export async function lockFulfillmentOrder(
  tx: Prisma.TransactionClient,
  orderId: string
) {
  // Keep the Order lock through the shipment/history write. Every fulfillment
  // entry point locks in this order, including tracking-only edits.
  const [order] = await tx.$queryRaw<OrderState[]>`
    SELECT "id", "status", "createdAt", "updatedAt" FROM "Order"
    WHERE "id" = ${orderId} FOR UPDATE
  `;
  return order;
}

export function legacyOrderStatusTime(
  order: Pick<Order, 'createdAt' | 'updatedAt'>
) {
  const timestamp = order.updatedAt.getTime();
  if (!(timestamp >= order.createdAt.getTime() && timestamp <= Date.now())) {
    throw new FulfillmentConflict('Order status timestamp needs review');
  }
  return order.updatedAt;
}

// An unreadable history needs support to reconcile it before the next change.
export function readableHistory(
  history: Prisma.JsonValue
): history is Prisma.JsonObject & { events?: Prisma.JsonArray } {
  return (
    typeof history === 'object' &&
    history !== null &&
    !Array.isArray(history) &&
    (history.events === undefined || Array.isArray(history.events))
  );
}

export async function writeShipment(
  tx: Prisma.TransactionClient,
  shipping: OrderShipping,
  change: ShippingChange
) {
  const supplied = change.trackingNo && latinDigits(change.trackingNo);
  if (
    change.status === shipping.status &&
    (!supplied || supplied === shipping.trackingNo) &&
    !change.notes
  ) {
    return shipping;
  }

  const history = shipping.history ?? {};
  if (!readableHistory(history)) {
    throw new FulfillmentConflict('Shipping history needs review');
  }
  const updatedAt = new Date(
    Math.max(
      Date.now(),
      shipping.updatedAt.getTime() + 1,
      change.occurredAt?.getTime() ?? 0
    )
  );
  const kind =
    change.status === shipping.status
      ? 'metadata'
      : change.legacyInferred
        ? 'legacy-inferred'
        : 'transition';
  return tx.orderShipping.update({
    where: { id: shipping.id },
    data: {
      status: change.status,
      ...(supplied && { trackingNo: supplied }),
      updatedAt,
      history: {
        ...history,
        events: [
          ...(history.events ?? []),
          {
            status: change.status,
            timestamp: (change.occurredAt ?? updatedAt).toISOString(),
            kind,
            updatedBy: change.actor,
            ...(supplied && { trackingNo: supplied }),
            ...(change.notes && { notes: change.notes }),
          },
        ],
      },
    },
  });
}

// No charge was recorded separately on orders that predate shipments.
// Keep the original total and never infer a new charge from today's rates.
async function createShipment(
  tx: Prisma.TransactionClient,
  orderId: string,
  method: OrderShipping['method']
) {
  return tx.orderShipping.create({ data: { orderId, method, priceToman: 0 } });
}

export async function recordLegacyShipment(
  tx: Prisma.TransactionClient,
  id: string,
  status: 'SHIPPED' | 'DELIVERED',
  method: OrderShipping['method']
) {
  const order = await lockFulfillmentOrder(tx, id);
  if (
    !order ||
    order.status !== status ||
    (await tx.orderShipping.findUnique({ where: { orderId: id } }))
  ) {
    throw new FulfillmentConflict('Order or shipment changed');
  }
  const occurredAt = legacyOrderStatusTime(order);
  const shipping = await createShipment(tx, id, method);
  // Like a catch-up on an existing record, this is not a new delivery.
  await writeShipment(tx, shipping, {
    status,
    actor: 'ADMIN',
    occurredAt,
    legacyInferred: true,
  });
}

export function shouldNotifyFulfillment(
  status: 'SHIPPED' | 'DELIVERED',
  method?: OrderShipping['method']
) {
  return status !== 'SHIPPED' || method !== 'PICKUP';
}

export async function updateOrderFulfillment(
  db: Pick<PrismaClient, '$transaction'>,
  observed: Pick<Order, 'id' | 'status'>,
  status: OrderStatus,
  actor: FulfillmentActor,
  options?: {
    expectedShipping: string | null;
    expectedPayment?: PaymentStatus | null;
    method?: OrderShipping['method'];
    trackingNo?: string;
    notes?: string;
  }
) {
  const result = await db.$transaction(async tx => {
    const order = await lockFulfillmentOrder(tx, observed.id);
    if (!order || order.status !== observed.status) {
      throw new FulfillmentConflict('Order status changed; refresh and retry');
    }

    if (status === 'CANCELED') {
      // Separate statement after the order lock so a concurrent payment
      // creation that committed while we waited is visible here.
      const payment = await tx.payment.findUnique({
        where: { orderId: order.id },
        select: { status: true },
      });
      if ((payment?.status ?? null) !== options?.expectedPayment) {
        throw new FulfillmentConflict('Payment changed');
      }
    }
    let shipping = await tx.orderShipping.findUnique({
      where: { orderId: order.id },
    });
    if (
      options &&
      options.expectedShipping !== (shipping?.updatedAt.toISOString() ?? null)
    ) {
      throw new FulfillmentConflict('Shipping record changed');
    }
    const fulfillmentStatus = status === 'SHIPPED' || status === 'DELIVERED';
    if (
      shipping &&
      shipping.status !== 'PROCESSING' &&
      (status === 'CANCELED' || shipping.status !== 'SHIPPED')
    ) {
      // A recorded shipment can rule out cancellation. Legacy delivery ahead
      // of the order needs reconciliation that retains its actual delivery date.
      throw new FulfillmentConflict('Shipping status needs review');
    }

    if (actor.actorRole === 'ADMIN' && status === 'DELIVERED' && !shipping) {
      throw new FulfillmentConflict('Record the existing shipment first');
    }
    if (status === 'SHIPPED' && !shipping && options?.method) {
      shipping = await createShipment(tx, order.id, options.method);
    }
    const updated = await transitionFulfillmentOrder(tx, order, status, actor);
    const restocked: { slug: string }[] = [];
    if (status === 'CANCELED' && order.status === 'PAID') {
      // The locked PAID -> CANCELED transition owns the stock reversal.
      // Visibility and review state must never prevent or change it.
      const items = await tx.orderItem.findMany({
        where: { orderId: order.id },
        select: { productId: true, quantity: true },
        orderBy: { productId: 'asc' },
      });
      for (const item of items) {
        const product = await tx.product.update({
          where: { id: item.productId },
          data: { stock: { increment: item.quantity } },
          select: { slug: true },
        });
        restocked.push(product);
      }
    }
    const shipment =
      fulfillmentStatus && shipping
        ? await writeShipment(tx, shipping, {
            status,
            actor: actor.actorRole,
            occurredAt: updated.updatedAt,
            trackingNo: options?.trackingNo,
            notes: options?.notes,
          })
        : shipping;
    const notify =
      fulfillmentStatus &&
      shipping?.status !== status &&
      shouldNotifyFulfillment(status, shipping?.method);
    if (notify) {
      await enqueueFulfillmentNotification(tx, updated.id, status);
    }
    return { order: updated, shipment, notify, restocked };
  });
  if (result.notify) scheduleJobs();
  return {
    order: result.order,
    shipment: result.shipment,
    restocked: result.restocked,
  };
}

export async function transitionFulfillmentOrder(
  tx: Prisma.TransactionClient,
  order: Pick<Order, 'id' | 'status'>,
  status: OrderStatus,
  actor: FulfillmentActor
) {
  const updated = await tx.order.update({
    where: { id: order.id, status: order.status },
    data: { status },
  });
  if (
    status !== order.status &&
    (status === 'SHIPPED' || status === 'DELIVERED')
  ) {
    await recordEvent(tx, {
      ...actor,
      type: status === 'SHIPPED' ? 'ORDER_SHIPPED' : 'ORDER_DELIVERED',
      orderId: order.id,
      occurredAt: updated.updatedAt,
    });
  }
  return updated;
}
