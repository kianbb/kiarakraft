import * as events from '../lib/events';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import '../scripts/dev/guard-test.mjs';
import { withCSRF } from '../lib/csrf';
import { enqueueFulfillmentNotification } from '../lib/jobs/notification-enqueue';
import * as fulfillment from '../lib/fulfillment';
import * as jsonInput from '../lib/json-input';
import * as orderStatus from '../lib/orderStatus';
import { prisma } from '../lib/prisma';
import * as returnEligibility from '../lib/return-eligibility';
import { loadRoute } from './helpers/load-route';

type Handler = (
  request: NextRequest,
  context: { params: Promise<{ id: string }> }
) => Promise<Response>;

async function run() {
  const suffix = randomUUID();
  const orders: string[] = [];
  let otherBuyerId: string | undefined;
  let userId: string | undefined;
  let addressId: string | undefined;
  let sellerId: string | undefined;
  try {
    const user = await prisma.user.create({
      data: {
        email: `fulfillment-${suffix}@example.invalid`,
        password: 'synthetic-only',
        role: 'SELLER',
        sellerProfile: {
          create: {
            shopName: 'Synthetic fulfillment shop',
            displayName: 'Synthetic fulfillment seller',
            handle: `fulfillment-${suffix}`,
          },
        },
      },
      include: { sellerProfile: true },
    });
    assert.ok(user.sellerProfile);
    userId = user.id;
    sellerId = user.sellerProfile.id;
    const address = await prisma.address.create({
      data: {
        userId,
        fullName: 'Synthetic fixture',
        phone: '0000000000',
        country: 'IR',
        province: 'Synthetic province',
        city: 'Synthetic city',
        line1: 'Synthetic address',
      },
    });
    addressId = address.id;
    const product = await prisma.product.create({
      data: {
        sellerId,
        title: 'Synthetic fulfillment fixture',
        slug: `fulfillment-${suffix}`,
        description: 'Synthetic fixture',
        priceToman: 1000,
        stock: 1,
      },
    });
    const createOrder = async (
      status: 'PENDING' | 'PAID' | 'SHIPPED' | 'DELIVERED'
    ) => {
      const order = await prisma.order.create({
        data: {
          userId: user.id,
          addressId: address.id,
          totalToman: 1000,
          status,
          items: {
            create: {
              productId: product.id,
              unitPriceToman: 1000,
              quantity: 1,
            },
          },
          payment: {
            create: {
              gateway: 'OFFLINE',
              status: status === 'PENDING' ? 'INITIATED' : 'PAID',
              amountToman: 1000,
            },
          },
          shipping: { create: { method: 'PICKUP', priceToman: 0 } },
        },
        include: { items: true, payment: true, shipping: true },
      });
      orders.push(order.id);
      assert.ok(order.shipping);
      return { ...order, shipping: order.shipping };
    };
    const getOrder = (id: string) =>
      prisma.order.findUniqueOrThrow({
        where: { id },
        include: { shipping: true, payment: true },
      });
    const getShipping = (id: string) =>
      prisma.orderShipping.findUniqueOrThrow({ where: { id } });

    let role = 'ADMIN';
    let actorId = user.id;
    async function notifications() {
      const jobs = await prisma.job.findMany({
        where: {
          type: 'NOTIFICATION',
          OR: orders.map(id => ({
            payload: { path: ['orderId'], equals: id },
          })),
        },
        orderBy: { createdAt: 'asc' },
      });
      const events = jobs.map(
        job =>
          job.payload as { orderId: string; event: string; channel: string }
      );
      const emails = events.filter(e => e.channel === 'email');
      const pushes = events.filter(e => e.channel === 'push');
      assert.deepEqual(
        pushes.map(e => [e.orderId, e.event]),
        emails.map(e => [e.orderId, e.event])
      );
      return emails.map(e => [
        e.orderId,
        e.event === 'order_shipped' ? 'SHIPPED' : 'DELIVERED',
      ]);
    }
    const dependencies = {
      'next/server': { NextResponse },
      '@/lib/auth': {
        auth: async () => ({ user: { id: actorId, email: user.email, role } }),
      },
      '@/lib/events': events,
      '@/lib/prisma': { prisma },
      '@/lib/db': { prisma },
      '@/lib/return-eligibility': returnEligibility,
      '@/lib/csrf': { withCSRF },
      '@/lib/json-input': jsonInput,
      '@/lib/fulfillment': fulfillment,
      '@/lib/orderStatus': orderStatus,
      '@/lib/jobs/schedule': { scheduleDueJobs() {}, scheduleJobs() {} },
      '@/lib/jobs/notification-enqueue': { enqueueFulfillmentNotification },
      '@/lib/rateLimit': {
        adminRateLimit: {},
        sellerRateLimit: {},
        withRateLimit: (_config: unknown, handler: Handler) => handler,
      },
      '@prisma/client': {},
      '@sentry/nextjs': { setUser: () => {}, captureException: () => {} },
      zod: { z },
    };
    const shipping = loadRoute<{ PUT: Handler }>(
      'app/api/admin/shipping/[id]/route.ts',
      dependencies
    );
    const admin = loadRoute<{ PATCH: Handler }>(
      'app/api/admin/orders/[id]/status/route.ts',
      dependencies
    );
    const seller = loadRoute<{ PATCH: Handler }>(
      'app/api/seller/orders/[id]/status/route.ts',
      dependencies
    );
    const buyer = loadRoute<{ POST: Handler; GET: Handler }>(
      'app/api/returns/route.ts',
      dependencies
    );
    const review = loadRoute<{ POST: Handler }>(
      'app/api/reviews/route.ts',
      dependencies
    );
    const checkReviews = loadRoute<{ GET: Handler }>(
      'app/api/reviews/check/route.ts',
      dependencies
    );
    const request = (
      handler: Handler,
      id: string,
      method: string,
      body: object,
      origin = 'http://127.0.0.1'
    ) =>
      handler(
        new NextRequest('http://127.0.0.1/api/synthetic-fulfillment', {
          method,
          headers: {
            'content-type': 'application/json',
            host: '127.0.0.1',
            origin,
          },
          body: JSON.stringify(body),
        }),
        { params: Promise.resolve({ id }) }
      );
    const edit = (
      current: { id: string; updatedAt: Date },
      status: string,
      data: Record<string, string> = {}
    ) =>
      request(shipping.PUT, current.id, 'PUT', {
        status,
        expectedUpdatedAt: current.updatedAt.toISOString(),
        ...data,
      });

    const pending = await createOrder('PENDING');
    assert.equal((await edit(pending.shipping, 'SHIPPED')).status, 409);
    assert.equal((await edit(pending.shipping, 'DELIVERED')).status, 409);
    assert.equal(
      (
        await request(shipping.PUT, pending.shipping.id, 'PUT', {
          status: 'SHIPPED',
        })
      ).status,
      400
    );
    assert.equal(
      (
        await request(
          shipping.PUT,
          pending.shipping.id,
          'PUT',
          {},
          'https://other.example.invalid'
        )
      ).status,
      403
    );
    role = 'SELLER';
    assert.equal((await edit(pending.shipping, 'PROCESSING')).status, 401);
    role = 'ADMIN';
    assert.equal((await getOrder(pending.id)).status, 'PENDING');
    assert.equal((await notifications()).length, 0);

    const order = await createOrder('PAID');
    assert.equal((await edit(order.shipping, 'DELIVERED')).status, 409);
    const saves = await Promise.all([
      edit(order.shipping, 'PROCESSING', { trackingNo: 'SYNTHETIC-A' }),
      edit(order.shipping, 'PROCESSING', { trackingNo: 'SYNTHETIC-B' }),
    ]);
    assert.deepEqual(saves.map(result => result.status).sort(), [200, 409]);
    let shipment = await getShipping(order.shipping.id);
    const history = shipment.history as { events: { trackingNo?: string }[] };
    assert.equal(history.events.length, 1);
    assert.equal(history.events[0].trackingNo, shipment.trackingNo);
    assert.equal(
      (await getOrder(order.id)).updatedAt.getTime(),
      order.updatedAt.getTime()
    );
    assert.equal((await notifications()).length, 0);

    assert.equal((await edit(shipment, 'SHIPPED')).status, 200);
    shipment = await getShipping(shipment.id);
    assert.equal(shipment.status, 'SHIPPED');
    assert.equal((await getOrder(order.id)).status, 'SHIPPED');
    // The application clock can momentarily lag the timestamp returned by
    // Prisma. A fresh transition still uses its newly persisted event time.
    const readClock = Date.now;
    let delivery: Response;
    Date.now = () => readClock() - 1_000;
    try {
      delivery = await edit(shipment, 'DELIVERED');
    } finally {
      Date.now = readClock;
    }
    assert.equal(
      delivery.status,
      200,
      delivery.status === 409 ? (await delivery.json()).error : undefined
    );
    let delivered = await getOrder(order.id);
    assert.equal(delivered.status, 'DELIVERED');
    assert.equal(delivered.shipping?.status, 'DELIVERED');
    const deliveryHistory = delivered.shipping.history as {
      events: { status: string; timestamp: string; kind: string }[];
    };
    const deliveredAt = delivered.updatedAt.toISOString();
    const deliveryEvent = deliveryHistory.events.find(
      event => event.status === 'DELIVERED'
    );
    assert.equal(deliveryEvent?.timestamp, deliveredAt);
    assert.equal(deliveryEvent?.kind, 'transition');
    assert.deepEqual(delivered.payment, order.payment);
    assert.deepEqual(await notifications(), [
      [order.id, 'SHIPPED'],
      [order.id, 'DELIVERED'],
    ]);

    role = 'BUYER';
    const literal = `It's "blue" / <b>handmade</b> & glazed`;
    const returnItem = (target = order, fields: object = {}) =>
      request(buyer.POST, target.id, 'POST', {
        orderId: target.id,
        orderItemId: target.items[0].id,
        reason: `  ${literal}  `,
        ...fields,
      });
    const reviewItem = (target = order, fields: object = {}) =>
      request(review.POST, target.id, 'POST', {
        orderId: target.id,
        productId: product.id,
        rating: 4,
        title: ` ${literal} `,
        body: `  ${literal}  `,
        ...fields,
      });
    const readBack = (handler: Handler) =>
      handler(
        new NextRequest(
          `http://127.0.0.1/api/synthetic?orderId=${order.id}&orderItemId=${order.items[0].id}`
        ),
        { params: Promise.resolve({ id: order.id }) }
      );
    otherBuyerId = (
      await prisma.user.create({
        data: {
          email: `other-${suffix}@example.invalid`,
          password: 'synthetic-only',
          role: 'BUYER',
        },
      })
    ).id;
    actorId = otherBuyerId;
    assert.equal((await returnItem()).status, 404);
    assert.equal((await reviewItem()).status, 404);
    actorId = user.id;
    const notDelivered = await createOrder('SHIPPED');
    assert.equal((await returnItem(notDelivered)).status, 400);
    assert.equal((await reviewItem(notDelivered)).status, 404);
    const expired = await createOrder('DELIVERED');
    const past = Date.now() - 95 * 86400000;
    await prisma.order.update({
      where: { id: expired.id },
      data: {
        createdAt: new Date(past - 1000),
        updatedAt: new Date(),
        shipping: {
          update: {
            history: {
              events: [
                {
                  kind: 'transition',
                  status: 'DELIVERED',
                  timestamp: new Date(past).toISOString(),
                },
              ],
            },
          },
        },
      },
    });
    for (const response of [
      await returnItem(expired),
      await reviewItem(expired),
    ]) {
      assert.equal(response.status, 400);
      assert.equal((await response.json()).code, 'expired');
    }
    assert.equal(
      (await returnItem(order, { orderItemId: notDelivered.items[0].id }))
        .status,
      404
    );
    assert.equal(
      (await reviewItem(order, { productId: 'unknown' })).status,
      404
    );
    for (const rating of [0, 6, 4.5])
      assert.equal((await reviewItem(order, { rating })).status, 400);
    for (const reason of ['    short    ', 'a'.repeat(1001)])
      assert.equal((await returnItem(order, { reason })).status, 400);

    for (const [send, code] of [
      [returnItem, 'already_requested'],
      [reviewItem, 'already_reviewed'],
    ] as const) {
      const responses = await Promise.all([send(), send()]);
      assert.deepEqual(
        responses.map(r => r.status).sort(),
        [201, 409],
        'Admin delivery permits exactly one buyer submission'
      );
      const conflict = responses.find(r => r.status === 409)!;
      assert.equal((await conflict.json()).code, code);
      const repeat = await send(order, {
        reason: 'Another synthetic return request',
        title: 'Another review',
      });
      assert.equal(repeat.status, 409);
      assert.equal((await repeat.json()).code, code);
    }
    assert.deepEqual(
      await prisma.returnRequest.findMany({
        where: { orderId: order.id },
        select: { reason: true },
      }),
      [{ reason: literal }]
    );
    assert.deepEqual(
      await prisma.review.findMany({
        where: { productId: product.id },
        select: { rating: true, title: true, body: true, status: true },
      }),
      [{ rating: 4, title: literal, body: literal, status: 'PENDING' }]
    );
    assert.equal(
      (await (await readBack(buyer.GET)).json()).returns[0].reason,
      literal
    );
    assert.equal(
      (await (await readBack(checkReviews.GET)).json()).reviews[0].body,
      literal
    );
    actorId = otherBuyerId;
    assert.deepEqual((await (await readBack(buyer.GET)).json()).returns, []);
    assert.equal((await readBack(checkReviews.GET)).status, 404);
    actorId = user.id;
    role = 'ADMIN';
    assert.ok(delivered.shipping);
    assert.equal(
      (
        await edit(delivered.shipping, 'DELIVERED', {
          trackingNo: 'SYNTHETIC-NEW',
        })
      ).status,
      200
    );
    assert.equal(
      (
        await edit(delivered.shipping, 'DELIVERED', {
          trackingNo: 'SYNTHETIC-OLD',
        })
      ).status,
      409
    );
    assert.equal(
      (
        await edit(await getShipping(delivered.shipping.id), 'DELIVERED', {
          trackingNo: 'SYNTHETIC-NEW',
        })
      ).status,
      200
    );
    const afterTracking = await getOrder(order.id);
    assert.equal(
      afterTracking.updatedAt.getTime(),
      delivered.updatedAt.getTime()
    );
    assert.equal(afterTracking.shipping?.trackingNo, 'SYNTHETIC-NEW');
    const afterTrackingHistory = afterTracking.shipping.history as {
      events: { status: string; timestamp: string; kind?: string }[];
    };
    assert.deepEqual(
      afterTrackingHistory.events.slice(0, -1),
      deliveryHistory.events
    );
    assert.equal(afterTrackingHistory.events.at(-1)?.kind, 'metadata');
    assert.ok(afterTracking.shipping);
    assert.equal((await edit(afterTracking.shipping, 'SHIPPED')).status, 409);
    assert.equal((await edit(afterTracking.shipping, 'RETURNED')).status, 200);
    delivered = await getOrder(order.id);
    assert.equal(delivered.shipping?.status, 'RETURNED');
    assert.equal(delivered.status, 'DELIVERED');
    assert.equal(
      delivered.updatedAt.getTime(),
      afterTracking.updatedAt.getTime()
    );
    assert.deepEqual(delivered.payment, order.payment);
    assert.equal((await notifications()).length, 2);
    const productEvents = await prisma.event.findMany({
      where: { orderId: order.id },
      select: { type: true, properties: true },
    });
    assert.deepEqual(productEvents.map(event => event.type).sort(), [
      'ORDER_DELIVERED',
      'ORDER_SHIPPED',
      'RETURN_REQUESTED',
    ]);
    assert.ok(
      productEvents.every(event => JSON.stringify(event.properties) === '{}')
    );

    const crossRoute = await createOrder('PAID');
    const race = await Promise.all([
      request(admin.PATCH, crossRoute.id, 'PATCH', { action: 'mark_shipped' }),
      edit(crossRoute.shipping, 'SHIPPED'),
    ]);
    assert.equal(race.filter(result => result.status === 200).length, 1);
    assert.ok(race.every(result => [200, 409, 400].includes(result.status)));
    const shipped = await getOrder(crossRoute.id);
    assert.equal(shipped.status, 'SHIPPED');
    assert.equal(shipped.shipping?.status, 'SHIPPED');
    assert.equal(
      (await notifications()).filter(([id]) => id === crossRoute.id).length,
      1
    );
    role = 'SELLER';
    assert.equal(
      (
        await request(seller.PATCH, crossRoute.id, 'PATCH', {
          action: 'mark_delivered',
        })
      ).status,
      200
    );
    const sellerDelivered = await getOrder(crossRoute.id);
    assert.equal(sellerDelivered.status, 'DELIVERED');
    assert.equal(sellerDelivered.shipping?.status, 'DELIVERED');
    assert.deepEqual(
      (await notifications())
        .filter(([id]) => id === crossRoute.id)
        .map(([, status]) => status),
      ['SHIPPED', 'DELIVERED']
    );
    assert.equal(
      (
        await request(seller.PATCH, crossRoute.id, 'PATCH', {
          action: 'mark_delivered',
        })
      ).status,
      400
    );
    assert.equal(
      (await notifications()).filter(([id]) => id === crossRoute.id).length,
      2
    );
    const shippedEvents = await prisma.event.findMany({
      where: { orderId: crossRoute.id, type: 'ORDER_SHIPPED' },
    });
    assert.equal(shippedEvents.length, 1);
    role = 'ADMIN';

    const legacyDelivered = await createOrder('DELIVERED');
    const knownDeliveryDate = new Date(Date.now() - 2 * 86_400_000);
    await prisma.order.update({
      where: { id: legacyDelivered.id },
      data: {
        createdAt: new Date(knownDeliveryDate.getTime() - 1000),
        updatedAt: knownDeliveryDate,
      },
    });
    const historicalReturn = () =>
      request(buyer.POST, legacyDelivered.id, 'POST', {
        orderId: legacyDelivered.id,
        orderItemId: legacyDelivered.items[0].id,
        reason: 'Synthetic request for an order without recorded delivery',
      });
    const assertDeliveryNeedsSupport = async () => {
      role = 'BUYER';
      const response = await historicalReturn();
      assert.equal(response.status, 400);
      assert.equal((await response.json()).code, 'delivery_unconfirmed');
      role = 'ADMIN';
    };
    await assertDeliveryNeedsSupport();
    assert.equal(
      (await edit(legacyDelivered.shipping, 'DELIVERED')).status,
      200
    );
    const caughtUp = await getOrder(legacyDelivered.id);
    assert.equal(caughtUp.shipping?.status, 'DELIVERED');
    assert.equal(caughtUp.updatedAt.getTime(), knownDeliveryDate.getTime());
    assert.ok(caughtUp.shipping.updatedAt > knownDeliveryDate);
    assert.deepEqual(caughtUp.shipping.history, {
      events: [
        {
          status: 'DELIVERED',
          timestamp: knownDeliveryDate.toISOString(),
          kind: 'legacy-inferred',
          updatedBy: 'ADMIN',
        },
      ],
    });
    assert.equal(
      (await notifications()).filter(([id]) => id === legacyDelivered.id)
        .length,
      0
    );
    await assertDeliveryNeedsSupport();

    const impossible = await createOrder('DELIVERED');
    await prisma.order.update({
      where: { id: impossible.id },
      data: { updatedAt: knownDeliveryDate },
    });
    assert.equal((await edit(impossible.shipping, 'DELIVERED')).status, 409);
    assert.deepEqual(
      await getShipping(impossible.shipping.id),
      impossible.shipping
    );

    const ahead = await createOrder('SHIPPED');
    await prisma.orderShipping.update({
      where: { id: ahead.shipping.id },
      data: { status: 'DELIVERED' },
    });
    assert.equal(
      (
        await request(admin.PATCH, ahead.id, 'PATCH', {
          action: 'mark_delivered',
        })
      ).status,
      409
    );
    const stillAhead = await getOrder(ahead.id);
    assert.equal(stillAhead.updatedAt.getTime(), ahead.updatedAt.getTime());
    assert.equal(stillAhead.status, 'SHIPPED');
    assert.equal(stillAhead.shipping?.status, 'DELIVERED');

    const legacyHistory = await createOrder('PAID');
    const unknown = await prisma.orderShipping.update({
      where: { id: legacyHistory.shipping.id },
      data: { history: { events: 'legacy value' } },
    });
    assert.equal((await edit(unknown, 'SHIPPED')).status, 409);
    assert.equal(
      (await getOrder(legacyHistory.id)).status,
      'PAID',
      'Failed shipment write rolls back the order'
    );
    assert.deepEqual(await getShipping(unknown.id), unknown);
    assert.equal(
      (await notifications()).filter(([id]) => id === legacyHistory.id).length,
      0
    );

    assert.equal(
      (await request(admin.PATCH, pending.id, 'PATCH', { action: 'cancel' }))
        .status,
      200
    );
    assert.equal((await edit(pending.shipping, 'SHIPPED')).status, 409);
    assert.equal((await getOrder(pending.id)).status, 'CANCELED');
    assert.equal((await getShipping(pending.shipping.id)).status, 'PROCESSING');
    console.log(
      '✓ PostgreSQL fulfillment, tracking, authorization, rollback and buyer-return regressions passed'
    );
  } finally {
    await prisma.job.deleteMany({
      where: {
        type: 'NOTIFICATION',
        OR: orders.map(id => ({ payload: { path: ['orderId'], equals: id } })),
      },
    });
    const where = { orderId: { in: orders } };
    await prisma.event.deleteMany({ where });
    await prisma.returnRequest.deleteMany({ where });
    await prisma.orderShipping.deleteMany({ where });
    await prisma.orderItem.deleteMany({ where });
    await prisma.payment.deleteMany({ where });
    await prisma.order.deleteMany({ where: { id: { in: orders } } });
    if (addressId) await prisma.address.delete({ where: { id: addressId } });
    if (sellerId) {
      await prisma.review.deleteMany({ where: { product: { sellerId } } });
      await prisma.product.deleteMany({ where: { sellerId } });
      await prisma.sellerProfile.delete({ where: { id: sellerId } });
    }
    if (otherBuyerId) await prisma.user.delete({ where: { id: otherBuyerId } });
    if (userId) await prisma.user.delete({ where: { id: userId } });
    await prisma.$disconnect();
  }
}

run().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
