import { isPublicProduct } from '@/lib/public-product';
import { prisma } from '@/lib/prisma';
import type { NotificationData } from '@/lib/notifications';
import { assessProduct, enhanceProduct, translateProduct } from './products';
import { JobProviderFailure, type JobHandlers } from './registry';

export const handlers: JobHandlers = {
  PRODUCT_TRANSLATION: translateProduct,
  PRODUCT_ENHANCEMENT: enhanceProduct,
  PRODUCT_ASSESSMENT: assessProduct,
  async NOTIFICATION(payload, { signal, jobId }) {
    if (payload.event === 'order_transfer') {
      const { sendTransferReceipt } = await import('./transfer-receipt');
      return sendTransferReceipt(payload, jobId, signal);
    }
    let notification: NotificationData;

    if (payload.event === 'review_approved') {
      const review = await prisma.review.findUnique({
        where: { id: payload.reviewId },
        select: {
          userId: true,
          title: true,
          status: true,
          product: {
            select: {
              title: true,
              active: true,
              isTest: true,
              eligibilityStatus: true,
              seller: { select: { verified: true } },
            },
          },
        },
      });
      if (!review) return { note: 'source removed' };
      if (review.status !== 'APPROVED') return { note: 'superseded' };
      notification = {
        userId: review.userId,
        type: payload.event,
        data: {
          ...(isPublicProduct(review.product) && {
            productTitle: review.product.title,
          }),
          ...(review.title && { reviewTitle: review.title }),
          locale: 'fa',
        },
      };
    } else {
      const order = await prisma.order.findUnique({
        where: { id: payload.orderId },
        select: {
          userId: true,
          status: true,
          payment: { select: { status: true } },
          shipping: { select: { status: true, trackingNo: true } },
        },
      });
      if (!order) return { note: 'source removed' };
      // A later milestone still confirms an earlier one.
      const validStatuses = {
        order_paid: ['PAID', 'SHIPPED', 'DELIVERED'],
        order_shipped: ['SHIPPED', 'DELIVERED'],
        order_delivered: ['DELIVERED'],
      }[payload.event];
      if (
        order.payment?.status !== 'PAID' ||
        !validStatuses.includes(order.status) ||
        order.shipping?.status === 'RETURNED' ||
        (payload.event !== 'order_paid' &&
          order.shipping &&
          !validStatuses.includes(order.shipping.status))
      )
        return { note: 'superseded' };
      notification = {
        userId: order.userId,
        type: payload.event,
        data: {
          orderId: payload.orderId,
          trackingNumber:
            payload.event !== 'order_paid'
              ? (order.shipping?.trackingNo ?? undefined)
              : undefined,
          locale: 'fa',
        },
      };
    }

    const { sendNotification } = await import('@/lib/notifications');
    const [result] = await sendNotification(notification, [payload.channel], {
      signal,
      idempotencyKey: `notification/${jobId}`,
    });
    if (result.skipped) return { note: 'channel unavailable' };
    if (!result.success) throw new JobProviderFailure('notification');
    return {};
  },
};
