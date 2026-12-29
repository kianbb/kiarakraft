import { readJsonObject } from '@/lib/json-input';
import { NextRequest, NextResponse } from 'next/server';
import { auth } from '@/lib/auth';
import { prisma as realPrisma } from '@/lib/prisma';
import { getOfflinePaymentAdapter } from '@/lib/payments';
import type { PaymentAdapter } from '@/lib/payments/adapter';
import { withCSRF } from '@/lib/csrf';
import { withRateLimit, paymentRateLimit } from '@/lib/rateLimit';
import { collectPreflightIssues } from '@/lib/orderPreflight';
import {
  cancelOrderAndRestoreCart,
  lockPendingOrder,
} from '@/lib/paymentsPreflight';
import { parseOrderId } from '@/lib/validation';
import { checkPaymentPatterns } from '@/lib/payment-monitor';
import * as Sentry from '@sentry/nextjs';
import { log } from '@/lib/log';

// Test overrides (noop in production). Allows injecting fakes in tests.
type TestOverrides = {
  getSession?: typeof auth;
  prisma?: typeof realPrisma;
  adapter?: PaymentAdapter;
};
let __testOverrides: TestOverrides | undefined;
export function __setTestOverrides(overrides?: TestOverrides) {
  __testOverrides = overrides;
}

export const POST = withRateLimit(
  paymentRateLimit,
  withCSRF(async function (request: NextRequest) {
    try {
      const getSession = __testOverrides?.getSession ?? auth;
      const prisma = __testOverrides?.prisma ?? realPrisma;
      const session = await getSession();

      if (!session?.user?.email) {
        return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
      }
      const adapter = __testOverrides?.adapter ?? getOfflinePaymentAdapter();
      if (!adapter || adapter.gateway !== 'OFFLINE') {
        return NextResponse.json(
          { error: 'Configured payment gateway is unavailable' },
          { status: 503 }
        );
      }

      Sentry.setUser({ email: session.user.email });

      const user = await prisma.user.findUnique({
        where: { email: session.user.email },
      });

      if (!user) {
        return NextResponse.json({ error: 'User not found' }, { status: 404 });
      }

      const json = await readJsonObject(request);
      if (!json.ok) return json.response;
      const { orderId: rawOrderId } = json.data;
      const orderId = parseOrderId(rawOrderId);

      // Verify order belongs to user and is in PENDING status
      const order = await prisma.order.findFirst({
        where: {
          id: orderId,
          userId: user.id,
          status: 'PENDING',
        },
      });

      if (!order) {
        return NextResponse.json(
          { error: 'Order not found or not pending' },
          { status: 404 }
        );
      }

      // Preflight: re-check stock and product activity before initiating payment
      const items = await prisma.orderItem.findMany({
        where: { orderId },
        include: {
          product: {
            select: {
              id: true,
              title: true,
              stock: true,
              active: true,
              isTest: true,
              eligibilityStatus: true,
            },
          },
        },
      });

      const insufficient = collectPreflightIssues(
        items.map(it => ({
          productId: it.productId,
          snapshotTitle: it.snapshotTitle,
          quantity: it.quantity,
          product: {
            title: it.product?.title || 'Unknown',
            stock: it.product?.stock ?? 0,
            active: it.product?.active ?? false,
            isTest: it.product?.isTest ?? true,
            eligibilityStatus: it.product?.eligibilityStatus ?? 'PENDING',
          },
        }))
      );

      if (insufficient.length > 0) {
        // If preflight fails, auto-cancel the pending order and restore the user's cart
        const flags = await prisma.$transaction(async tx =>
          cancelOrderAndRestoreCart(
            tx,
            user.id,
            orderId,
            items.map(it => ({
              productId: it.productId,
              quantity: it.quantity,
              snapshotTitle: it.snapshotTitle,
              snapshotImageUrl: it.snapshotImageUrl,
            }))
          )
        );

        return NextResponse.json(
          {
            error: 'insufficient_stock',
            details: insufficient,
            ...flags,
          },
          { status: 409 }
        );
      }

      // Keep the buyer's offline callback on the origin holding their session.
      const callbackUrl = '/api/payments/callback';

      // Check for suspicious payment patterns
      const clientIP =
        request.headers.get('x-forwarded-for') ||
        request.headers.get('x-real-ip') ||
        undefined;

      const patternCheck = await checkPaymentPatterns({
        userId: user.id,
        orderId,
        amount: order.totalToman,
        timestamp: new Date(),
        ip: clientIP,
        userAgent: request.headers.get('user-agent') || undefined,
      });

      // Log but don't block suspicious payments (monitor mode)
      if (patternCheck.suspicious) {
        log.warn('suspicious_payment_pattern', {
          activities: patternCheck.activities.map(activity => activity.type),
        });
        Sentry.captureMessage('Suspicious payment pattern detected', {
          level: 'warning',
          extra: {
            userId: user.id,
            orderId,
            riskScore: patternCheck.riskScore,
            activities: patternCheck.activities,
          },
        });
      }

      // Create payment in adapter
      const result = await adapter.create({
        orderId,
        amountToman: order.totalToman,
        callbackUrl,
      });
      if (!result.redirectUrl.startsWith(callbackUrl + '?')) {
        return NextResponse.json(
          { error: 'Invalid redirect URL from payment gateway' },
          { status: 500 }
        );
      }

      const inserted = await prisma.$transaction(async tx => {
        const locked = await lockPendingOrder(tx, user.id, orderId);
        if (!locked || locked.totalToman !== order.totalToman) return false;
        if (
          await tx.payment.findUnique({
            where: { orderId },
            select: { id: true },
          })
        )
          return false;
        await tx.payment.create({
          data: {
            orderId,
            gateway: adapter.gateway,
            status: 'PENDING',
            amountToman: locked.totalToman,
            authority: result.authority || null,
          },
        });
        return true;
      });
      if (!inserted) {
        return NextResponse.json(
          { error: 'Order or payment changed' },
          { status: 409 }
        );
      }

      return NextResponse.json({ redirectUrl: result.redirectUrl });
    } catch {
      log.error('payment_create_failed');
      Sentry.captureException(new Error('Payment creation failed'));
      return NextResponse.json(
        { error: 'Failed to create payment' },
        { status: 500 }
      );
    }
  })
);
