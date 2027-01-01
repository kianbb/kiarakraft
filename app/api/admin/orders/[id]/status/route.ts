import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { currentOperator } from '@/lib/operator';
import { prisma } from '@/lib/prisma';
import { withCSRF } from '@/lib/csrf';
import { withRateLimit, adminRateLimit } from '@/lib/rateLimit';
import { JsonInputError, readJsonInput } from '@/lib/json-input';
import { nextStatusForAdmin } from '@/lib/orderStatus';
import {
  FulfillmentConflict,
  recordLegacyShipment,
  updateOrderFulfillment,
} from '@/lib/fulfillment';

const method = z.enum(['STANDARD', 'EXPRESS', 'PICKUP']);
const change = z.discriminatedUnion('action', [
  z.strictObject({
    action: z.literal('record_shipment'),
    expectedStatus: z.enum(['SHIPPED', 'DELIVERED']),
    method,
  }),
  z.strictObject({
    action: z.enum(['mark_shipped', 'mark_delivered', 'cancel']),
    expectedStatus: z.enum(['PENDING', 'PAID', 'SHIPPED']),
    expectedShipping: z.iso.datetime().nullable(),
    method: method.optional(),
    trackingNo: z.string().trim().max(150).optional(),
    notes: z.string().trim().max(1000).optional(),
  }),
]);

export const PATCH = withRateLimit(
  adminRateLimit,
  withCSRF(async function (
    request: NextRequest,
    { params }: { params: Promise<{ id: string }> }
  ) {
    try {
      const operator = await currentOperator();
      if (!operator)
        return NextResponse.json({ error: 'FORBIDDEN' }, { status: 403 });
      const { id } = await params;
      const input = await readJsonInput(request, change, 8192);
      if (input.action === 'record_shipment') {
        await prisma.$transaction(tx =>
          recordLegacyShipment(tx, id, input.expectedStatus, input.method)
        );
        return NextResponse.json({ ok: true });
      }
      const { action, expectedStatus, ...options } = input;
      if (action !== 'cancel' && !options.expectedShipping && !options.method)
        return NextResponse.json({ error: 'INVALID' }, { status: 400 });
      const status = nextStatusForAdmin(expectedStatus, action);
      if (!status)
        return NextResponse.json({ error: 'INVALID' }, { status: 400 });
      await updateOrderFulfillment(
        prisma,
        { id, status: expectedStatus },
        status,
        {
          actorRole: 'ADMIN',
          actorId: operator.id,
        },
        options
      );
      return NextResponse.json({ ok: true });
    } catch (error) {
      if (error instanceof JsonInputError) {
        return NextResponse.json(
          { error: 'INVALID' },
          { status: error.status }
        );
      }
      if (
        error instanceof FulfillmentConflict ||
        (error &&
          typeof error === 'object' &&
          'code' in error &&
          (error.code === 'P2025' || error.code === 'P2034'))
      ) {
        return NextResponse.json({ error: 'CHANGED' }, { status: 409 });
      }
      console.error('Operator order update unavailable');
      return NextResponse.json({ error: 'UNAVAILABLE' }, { status: 500 });
    }
  })
);
