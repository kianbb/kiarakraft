import { readJsonObject } from '@/lib/json-input';
import { scheduleDueJobs } from '@/lib/jobs/schedule';
import { NextRequest, NextResponse } from 'next/server';
import { auth } from '@/lib/auth';
import { prisma } from '@/lib/prisma';
import { withCSRF } from '@/lib/csrf';
import { withRateLimit, sellerRateLimit } from '@/lib/rateLimit';
import {
  nextStatusForSeller,
  type OrderStatus,
  type SellerAction,
} from '@/lib/orderStatus';
import * as Sentry from '@sentry/nextjs';
import { FulfillmentConflict, updateOrderFulfillment } from '@/lib/fulfillment';

// Allowed transitions for sellers (whole-order level only when the order is single-seller)
// - PAID -> SHIPPED
// - SHIPPED -> DELIVERED
export const PATCH = withRateLimit(
  sellerRateLimit,
  withCSRF(async function (
    request: NextRequest,
    { params: routeParams }: { params: Promise<{ id: string }> }
  ) {
    const params = await routeParams;
    try {
      const session = await auth();
      if (session?.user?.role === 'SELLER') scheduleDueJobs();

      if (!session?.user?.email || session.user.role !== 'SELLER') {
        return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
      }
      Sentry.setUser({ email: session.user.email });

      const user = await prisma.user.findUnique({
        where: { email: session.user.email },
        select: { id: true, sellerProfile: { select: { id: true } } },
      });
      if (!user) {
        return NextResponse.json({ error: 'User not found' }, { status: 404 });
      }
      if (!user.sellerProfile) {
        return NextResponse.json(
          { error: 'Seller profile required' },
          { status: 403 }
        );
      }

      const { id } = params;
      const json = await readJsonObject(request);
      if (!json.ok) return json.response;
      const body = json.data;
      const action =
        typeof body?.action === 'string' ? body.action.toLowerCase() : null;

      if (!action || !['mark_shipped', 'mark_delivered'].includes(action)) {
        return NextResponse.json({ error: 'Invalid action' }, { status: 400 });
      }

      // Load order with items and products to verify seller ownership and current status
      const order = await prisma.order.findUnique({
        where: { id },
        include: {
          items: {
            include: { product: { select: { sellerId: true } } },
          },
        },
      });

      if (!order) {
        return NextResponse.json({ error: 'Order not found' }, { status: 404 });
      }

      // Determine if this is a single-seller order and that seller is the current user
      const sellerIds = new Set(order.items.map(it => it.product.sellerId));

      if (sellerIds.size !== 1 || !sellerIds.has(user.sellerProfile.id)) {
        return NextResponse.json(
          {
            error:
              'Multi-seller order or not your order; only admin can change overall status',
          },
          { status: 403 }
        );
      }

      const nextStatus = nextStatusForSeller(
        order.status as OrderStatus,
        action as SellerAction,
        true
      );
      if (!nextStatus) {
        return NextResponse.json(
          { error: 'Unsupported transition' },
          { status: 400 }
        );
      }

      const updated = await updateOrderFulfillment(prisma, order, nextStatus, {
        actorRole: 'SELLER',
        actorId: user.id,
        sellerId: user.sellerProfile.id,
      });
      const {
        id: orderId,
        status,
        totalToman,
        createdAt,
        updatedAt,
      } = updated.order;
      return NextResponse.json({
        id: orderId,
        status,
        totalToman,
        createdAt,
        updatedAt,
      });
    } catch (error) {
      if (error instanceof FulfillmentConflict) {
        return NextResponse.json({ error: error.message }, { status: 409 });
      }
      if (
        error &&
        typeof error === 'object' &&
        'code' in error &&
        (error.code === 'P2025' || error.code === 'P2034')
      ) {
        return NextResponse.json(
          { error: 'Order status changed; refresh and retry' },
          { status: 409 }
        );
      }
      console.error('Error updating order status (seller):', error);
      Sentry.captureException(error);
      return NextResponse.json(
        { error: 'Failed to update order status' },
        { status: 500 }
      );
    }
  })
);
