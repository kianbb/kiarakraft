import * as jsonInput from '../lib/json-input';
import assert from 'node:assert/strict';
import * as fulfillment from '../lib/fulfillment';
import * as orderClaim from '../lib/offline-payment-order';
import * as orderStatus from '../lib/orderStatus';
import * as orderStock from '../lib/orderStock';
import * as digits from '../lib/digits';
import { z } from 'zod';
import { loadRoute } from './helpers/load-route';

const orderId = 'syntheticorder';
const paymentId = 'syntheticpayment';
const amount = 50_000;
const role = 'ADMIN';
const items = [{ productId: 'syntheticproduct', quantity: 1 }];
type Response = { status: number; data: unknown };
type Handler = (request: unknown, context?: unknown) => Promise<Response>;

function setup(
  options: {
    paymentStatus?: string;
    paymentGateway?: string;
    amount?: number;
    total?: number;
    orderStatus?: string;
    observedOrderStatus?: string;
    role?: string;
    createdAt?: Date;
    conflict?: boolean;
  } = {}
) {
  const events: string[] = [];
  let audit: unknown;
  const order = {
    id: orderId,
    status: options.orderStatus ?? 'PENDING',
    totalToman: options.total ?? amount,
  };
  const payment = {
    id: paymentId,
    orderId,
    gateway: options.paymentGateway ?? 'OFFLINE',
    status: options.paymentStatus ?? 'PENDING',
    amountToman: options.amount ?? amount,
    createdAt: options.createdAt ?? new Date(),
    order: { user: { email: 'buyer@example.invalid' }, items },
  };
  const tx = {
    $queryRaw: async (parts: TemplateStringsArray, value: string) => {
      if (parts.join('?').includes('FROM "Order"')) {
        assert.equal(value, orderId);
        return [order];
      }
      assert.match(parts.join('?'), /FROM "Payment" WHERE id = \? FOR UPDATE/);
      assert.equal(value, paymentId);
      events.push('lock');
    },
    payment: {
      findUnique: async () => payment,
      update: async ({ data }: { data: { status: string } }) => {
        events.push('payment');
        payment.status = data.status;
        audit = data;
      },
    },
    event: { create: async () => events.push('event') },
    orderShipping: { findUnique: async () => null },
    order: {
      update: async ({
        where,
        data,
      }: {
        where: { id: string; status: string };
        data: { status: string };
      }) => {
        assert.equal(where.id, orderId);
        assert.equal(where.status, options.observedOrderStatus ?? order.status);
        if (where.status !== order.status) throw { code: 'P2025' };
        events.push('transition');
        order.status = data.status;
        return order;
      },
      updateMany: async ({
        where,
        data,
      }: {
        where: { id: string; status: string; totalToman: number };
        data: { status: string };
      }) => {
        events.push('claim');
        assert.equal(where.id, orderId);
        assert.equal(where.status, 'PENDING');
        assert.equal(where.totalToman, payment.amountToman);
        if (
          where.status !== order.status ||
          where.totalToman !== order.totalToman
        )
          return { count: 0 };
        order.status = data.status;
        return { count: 1 };
      },
    },
    orderItem: { findMany: async () => items },
    product: {
      updateMany: async () => {
        events.push('stock');
        return { count: 1 };
      },
    },
  };
  const admin = {
    id: 'syntheticadmin',
    role: options.role ?? role,
    email: 'admin@example.invalid',
  };
  const dependencies = {
    '@/lib/json-input': jsonInput,
    'next/server': {
      NextResponse: {
        json: (data: unknown, init?: { status?: number }) => ({
          data,
          status: init?.status ?? 200,
        }),
      },
    },
    '@/lib/auth': { auth: async () => ({ user: admin }) },
    '@/lib/csrf': { withCSRF: (handler: Handler) => handler },
    '@/lib/rateLimit': {
      adminRateLimit: {},
      withRateLimit: (_: unknown, handler: Handler) => handler,
    },
    '@/lib/jobs/schedule': { scheduleDueJobs() {}, scheduleJobs() {} },
    '@/lib/jobs/notification-enqueue': {
      enqueueNotification: async (
        client: unknown,
        payload: { orderId: string; event: string },
        key: string
      ) => {
        assert.equal(client, tx);
        assert.equal(key, 'order_paid:' + orderId);
        assert.equal(payload.orderId, orderId);
        assert.equal(payload.event, 'order_paid');
        events.push('notification');
      },
      sendFulfillmentNotification: () =>
        assert.fail('Provider may not run in this test'),
    },
    '@sentry/nextjs': { captureException: () => {}, setUser: () => {} },
    '@/lib/offline-payment-order': orderClaim,
    '@/lib/fulfillment': fulfillment,
    '@/lib/orderStatus': orderStatus,
    '@/lib/orderStock': orderStock,
    '@/lib/digits': digits,
    zod: { z },
    '@/lib/prisma': {
      prisma: {
        user: { findUnique: async () => admin },
        payment: { findUnique: async () => payment },
        $transaction: async (
          callback: (client: typeof tx) => Promise<unknown>
        ) => {
          if (options.conflict) throw { code: 'P2034' };
          return callback(tx);
        },
      },
    },
  };
  const routes = {
    ...dependencies,
    '@/lib/operator': loadRoute('lib/operator.ts', {
      ...dependencies,
      'next/navigation': {},
    }),
  };
  const context = { params: Promise.resolve({ id: orderId }) };
  const { POST } = loadRoute<{ POST: Handler }>(
    'app/api/admin/payments/mark-paid/route.ts',
    routes
  );
  const { PATCH: orderPatch } = loadRoute<{ PATCH: Handler }>(
    'app/api/admin/orders/[id]/status/route.ts',
    routes
  );
  const request = (body: object) =>
    new Request('http://local.invalid', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body),
    });
  return {
    events,
    order,
    payment,
    audit: () =>
      audit as {
        refId: string;
        raw: {
          adminId: string;
          amountToman: number;
          reference: string;
          markedAt: string;
        };
      },
    mark: (
      amountToman: string | number = payment.amountToman,
      reference = '  رسید ۱  '
    ) => POST(request({ orderId, amountToman, reference })),
    cancel: () =>
      orderPatch(
        request({
          action: 'cancel',
          expectedStatus: options.observedOrderStatus ?? order.status,
          expectedShipping: null,
        }),
        context
      ),
  };
}

async function run() {
  for (const options of [
    { total: amount + 1 },
    { orderStatus: 'CANCELED' },
    { orderStatus: 'DELIVERED' },
  ]) {
    const fixture = setup(options);
    assert.equal((await fixture.mark()).status, 409);
    assert.deepEqual(fixture.events, ['lock', 'claim']);
    assert.equal(fixture.payment.status, 'PENDING');
    assert.equal(fixture.order.status, options.orderStatus ?? 'PENDING');
  }
  for (const value of [0, -1, '50,00', '۵۰٫۰۰۰', '5e4', '']) {
    const fixture = setup();
    assert.equal((await fixture.mark(value)).status, 400);
    assert.deepEqual(fixture.events, []);
  }
  const denied = setup({ role: 'SELLER' });
  assert.equal((await denied.mark()).status, 403);
  assert.deepEqual(denied.events, []);
  const conflict = setup({ conflict: true });
  assert.equal((await conflict.mark()).status, 409);
  assert.deepEqual(conflict.events, []);
  const first = setup();
  assert.equal((await first.mark(amount, '  ')).status, 400);
  assert.deepEqual(first.events, []);
  assert.equal((await first.mark('۵۰٬۰۰۰')).status, 200);
  assert.equal(first.order.status, 'PAID');
  assert.equal(first.payment.status, 'PAID');
  const audit = first.audit();
  assert.equal(audit.refId, 'رسید ۱');
  assert.equal(audit.raw.adminId, 'syntheticadmin');
  assert.equal(audit.raw.amountToman, amount);
  assert.equal(audit.raw.reference, audit.refId);
  assert.ok(Number.isFinite(Date.parse(audit.raw.markedAt)));
  assert.equal((await first.mark()).status, 409);
  assert.deepEqual(first.events, [
    'lock',
    'claim',
    'event',
    'payment',
    'stock',
    'notification',
    'lock',
  ]);
  for (const value of ['٥٠،٠٠٠', '50 000', '50,000'])
    assert.equal((await setup().mark(value)).status, 200);
  for (const options of [
    { createdAt: new Date(Date.now() - 31 * 24 * 60 * 60 * 1000) },
    { amount: 50_000_001, total: 50_000_001 },
  ]) {
    const fixture = setup(options);
    assert.equal((await fixture.mark()).status, 200);
    assert.deepEqual(fixture.events, first.events.slice(0, -1));
  }
  for (const options of [
    { paymentGateway: 'ZARINPAL' },
    { paymentStatus: 'PAID' },
    { paymentStatus: 'REFUNDED' },
  ]) {
    const fixture = setup(options);
    assert.equal((await fixture.mark()).status, 409);
    assert.deepEqual(fixture.events, ['lock']);
  }
  const wrong = setup();
  assert.equal((await wrong.mark(49999)).status, 400);
  assert.deepEqual(wrong.events, ['lock']);

  const staleCancel = setup({
    observedOrderStatus: 'PENDING',
    orderStatus: 'PAID',
  });
  assert.equal((await staleCancel.cancel()).status, 409);
  assert.equal(staleCancel.order.status, 'PAID');
  assert.deepEqual(staleCancel.events, []);
  const validCancel = setup();
  assert.equal((await validCancel.cancel()).status, 200);
  assert.equal(validCancel.order.status, 'CANCELED');
  assert.deepEqual(validCancel.events, ['transition']);
  console.log(
    '✓ Manual payment capture and admin order transition guards passed'
  );
}

run().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
