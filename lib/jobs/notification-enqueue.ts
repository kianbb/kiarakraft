import type { Prisma } from '@prisma/client';
import { enqueue } from './enqueue';
import type { Payload } from './registry';

type Broadcast = Exclude<Payload<'NOTIFICATION'>, { event: 'order_transfer' }>;
type NotificationEvent =
  | Omit<Extract<Broadcast, { orderId: string }>, 'channel'>
  | Omit<Extract<Broadcast, { reviewId: string }>, 'channel'>;

export async function enqueueNotification(
  tx: Prisma.TransactionClient,
  event: NotificationEvent,
  dedupeKey?: string
) {
  for (const channel of ['email', 'push'] as const) {
    await enqueue(
      'NOTIFICATION',
      { ...event, channel },
      {
        tx,
        dedupeKey: dedupeKey && `${dedupeKey}:${channel}`,
      }
    );
  }
}

export function enqueueFulfillmentNotification(
  tx: Prisma.TransactionClient,
  orderId: string,
  status: 'SHIPPED' | 'DELIVERED'
) {
  const event = status === 'SHIPPED' ? 'order_shipped' : 'order_delivered';
  return enqueueNotification(tx, { orderId, event }, `${event}:${orderId}`);
}
