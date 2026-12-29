import type { Prisma } from '@prisma/client';
import { enqueue } from './enqueue';
import type { Payload } from './registry';

type NotificationEvent =
  | Omit<Extract<Payload<'NOTIFICATION'>, { orderId: string }>, 'channel'>
  | Omit<Extract<Payload<'NOTIFICATION'>, { reviewId: string }>, 'channel'>;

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
