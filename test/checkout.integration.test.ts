import '../scripts/dev/guard-test.mjs';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { prisma } from '../lib/prisma';
import * as cart from '../lib/cart';
import * as jsonInput from '../lib/json-input';
import { log } from '../lib/log';
import * as orderStock from '../lib/orderStock';
import * as moderation from '../lib/product-moderation';
import * as shipping from '../lib/shipping';
import * as validation from '../lib/validation';
import * as preflight from '../lib/orderPreflight';
import * as payment from '../lib/paymentsPreflight';
import { OfflineAdapter } from '../lib/payments/adapters/offline';
import { loadRoute } from './helpers/load-route';

async function run() {
  const id = randomUUID();
  const email = id + '@example.invalid';
  const dependencies = {
    'next/server': { NextResponse },
    '@/lib/auth': { auth: async () => ({ user: { email } }) },
    '@/lib/prisma': { prisma },
    '@/lib/cart': cart,
    '@/lib/json-input': jsonInput,
    '@/lib/log': { log },
    '@/lib/orderStock': orderStock,
    '@/lib/product-moderation': moderation,
    '@/lib/shipping': shipping,
    '@/lib/validation': validation,
    '@/lib/orderPreflight': preflight,
    '@/lib/paymentsPreflight': payment,
    '@/lib/payment-monitor': {
      checkPaymentPatterns: async () => ({ suspicious: false }),
    },
    '@/lib/rateLimit': {
      withRateLimit: (_: unknown, handler: unknown) => handler,
    },
    '@/lib/csrf': {
      withCSRF: (handler: unknown) => handler,
      validateCSRF: () => true,
    },
    '@sentry/nextjs': {
      setUser() {},
      captureException(error: unknown) {
        throw error;
      },
    },
    zod: { z },
  };
  const { GET, POST: add } = loadRoute<typeof import('../app/api/cart/route')>(
    'app/api/cart/route.ts',
    dependencies
  );
  const { DELETE: remove } = loadRoute<
    typeof import('../app/api/cart/[id]/route')
  >('app/api/cart/[id]/route.ts', dependencies);
  const { POST: place } = loadRoute<typeof import('../app/api/orders/route')>(
    'app/api/orders/route.ts',
    dependencies
  );
  const post = (body: unknown) =>
    new NextRequest('http://127.0.0.1/api/synthetic', {
      method: 'POST',
      body: JSON.stringify(body),
    });
  const expectInvalidJson = async (
    handler: (request: NextRequest) => Promise<Response>
  ) => {
    const response = await handler(
      new NextRequest('http://127.0.0.1/api/synthetic', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: '{"productId": unquoted}',
      })
    );
    assert.equal(response.status, 400);
    assert.deepEqual(await response.json(), { error: 'INVALID_JSON' });
  };
  const read = async (): Promise<cart.CartLine[]> =>
    (await GET(new NextRequest('http://127.0.0.1/api/cart'))).json();
  const withdrawn = id + '-withdrawn';
  const sale = id + '-sale';
  const update = (productId: string, data: object) =>
    prisma.product.update({ where: { id: productId }, data });
  const orderFilter = { order: { userId: id } };
  try {
    await prisma.user.create({
      data: { id, email, password: 'synthetic-only', role: 'BUYER' },
    });
    await expectInvalidJson(add);
    await expectInvalidJson(place);
    assert.equal(await prisma.cart.count({ where: { userId: id } }), 0);
    await prisma.address.create({
      data: {
        id,
        userId: id,
        fullName: 'Synthetic',
        phone: '0000000000',
        country: 'IR',
        province: 'Test',
        city: 'Test',
        line1: 'Test',
      },
    });
    for (const productId of [withdrawn, sale]) {
      await prisma.product.create({
        data: {
          id: productId,
          slug: productId,
          sellerId: 'kk_local_shop',
          title: 'Original ' + productId,
          description: 'Synthetic pottery',
          priceToman: 1200,
          stock: 4,
          eligibilityStatus: 'APPROVED',
          images: { create: { url: '/original.png' } },
        },
      });
      assert.equal((await add(post({ productId, quantity: 2 }))).status, 200);
    }
    const line = (await read()).find(item => item.productId === withdrawn)!;
    assert.ok(line);
    await update(withdrawn, {
      title: 'PRIVATE',
      images: { create: { url: '/private.png', sortOrder: -1 } },
      priceToman: 9999,
    });
    for (const state of [
      { eligibilityStatus: 'REVIEW' },
      { eligibilityStatus: 'REJECTED' },
      { eligibilityStatus: 'APPROVED', active: false },
    ]) {
      await update(withdrawn, state);
      const rows = await read();
      assert.equal(rows.length, 2);
      assert.deepEqual(
        rows.find(item => item.id === line.id),
        {
          id: line.id,
          quantity: 2,
          unavailable: true,
          title: 'Original ' + withdrawn,
          imageUrl: '/original.png',
        }
      );
    }
    const checkout = () =>
      place(post({ addressId: id, shippingMethod: 'PICKUP' }));
    const order = await (await checkout()).json();
    assert.equal(order.totalToman, 2400);
    assert.deepEqual(
      (await prisma.orderItem.findMany({ where: orderFilter })).map(
        item => item.productId
      ),
      [sale]
    );
    assert.deepEqual(
      (await read()).map(item => item.id),
      [line.id]
    );
    await prisma.cartItem.update({
      where: { id: line.id },
      data: { snapshotTitle: null, snapshotImageUrl: null },
    });
    assert.deepEqual(await read(), [
      {
        id: line.id,
        quantity: 2,
        unavailable: true,
        title: null,
        imageUrl: null,
      },
    ]);
    const blocked = await checkout();
    assert.equal(blocked.status, 409);
    assert.doesNotMatch(await blocked.text(), /PRIVATE/);
    assert.equal(
      (
        await remove(
          new NextRequest('http://127.0.0.1/api/cart/item', {
            method: 'DELETE',
          }),
          { params: Promise.resolve({ id: line.id }) }
        )
      ).status,
      200
    );
    assert.deepEqual(await read(), []);
    console.log(
      '✓ Mixed checkout charges only available items and preserves private, removable snapshots'
    );

    // Pause the successful preflight at the adapter. A second HTTP request
    // sees a gallery withdrawal and commits cancellation before insertion.
    const entered = Promise.withResolvers<void>();
    const resume = Promise.withResolvers<void>();
    const adapter = {
      ...OfflineAdapter,
      create: async (...args: Parameters<typeof OfflineAdapter.create>) => {
        entered.resolve();
        await resume.promise;
        return OfflineAdapter.create(...args);
      },
    };
    const { POST: pay } = loadRoute<
      typeof import('../app/api/payments/create/route')
    >('app/api/payments/create/route.ts', {
      ...dependencies,
      '@/lib/payments': { getOfflinePaymentAdapter: () => adapter },
    });
    await expectInvalidJson(pay);
    const initiate = () => pay(post({ orderId: order.id }));
    const first = initiate();
    const timeout = setTimeout(
      () => entered.reject(new Error('Payment did not reach adapter')),
      5000
    );
    try {
      await entered.promise;
      await update(sale, { title: 'PRIVATE', eligibilityStatus: 'REVIEW' });
      const second = await initiate();
      assert.equal(second.status, 409);
      const body = await second.json();
      assert.equal(body.orderCanceled, true);
      assert.doesNotMatch(JSON.stringify(body), /PRIVATE/);
    } finally {
      clearTimeout(timeout);
      resume.resolve();
    }
    assert.equal((await first).status, 409);
    assert.equal(
      (await prisma.order.findUniqueOrThrow({ where: { id: order.id } }))
        .status,
      'CANCELED'
    );
    assert.equal(await prisma.payment.count({ where: orderFilter }), 0);
    const [restored] = await read();
    assert.ok(restored.unavailable);
    assert.equal(restored.title, 'Original ' + sale);
    assert.equal(restored.imageUrl, '/original.png');
    // Reverse the race. Hold the inserting transaction's row lock while
    // a second request reaches preflight cancellation.
    await update(sale, {
      title: 'Original ' + sale,
      eligibilityStatus: 'APPROVED',
    });
    const next = await (await checkout()).json();
    const locked = Promise.withResolvers<void>();
    const cancelling = Promise.withResolvers<void>();
    const { POST: compete } = loadRoute<
      typeof import('../app/api/payments/create/route')
    >('app/api/payments/create/route.ts', {
      ...dependencies,
      '@/lib/payments': { getOfflinePaymentAdapter: () => OfflineAdapter },
      '@/lib/paymentsPreflight': {
        async lockPendingOrder(
          ...args: Parameters<typeof payment.lockPendingOrder>
        ) {
          const order = await payment.lockPendingOrder(...args);
          locked.resolve();
          await cancelling.promise;
          return order;
        },
        cancelOrderAndRestoreCart(
          ...args: Parameters<typeof payment.cancelOrderAndRestoreCart>
        ) {
          cancelling.resolve();
          return payment.cancelOrderAndRestoreCart(...args);
        },
      },
    });
    const insert = compete(post({ orderId: next.id }));
    const deadline = setTimeout(() => {
      locked.reject(new Error('Order lock not acquired'));
      cancelling.resolve();
    }, 4000);
    try {
      await locked.promise;
      await update(sale, { eligibilityStatus: 'REVIEW' });
      const cancel = compete(post({ orderId: next.id }));
      const [created, retry] = await Promise.all([insert, cancel]);
      assert.equal(created.status, 200);
      assert.equal(retry.status, 409);
      assert.equal((await retry.json()).orderCanceled, false);
      assert.equal(
        (await prisma.order.findUniqueOrThrow({ where: { id: next.id } }))
          .status,
        'PENDING'
      );
      assert.equal(
        await prisma.payment.count({ where: { orderId: next.id } }),
        1
      );
      assert.deepEqual(await read(), []);
    } finally {
      clearTimeout(deadline);
      cancelling.resolve();
    }
    console.log(
      '✓ Overlapping payment requests serialize in both lock orders and restore only the original cart snapshot'
    );
  } finally {
    await prisma.payment.deleteMany({ where: orderFilter });
    await prisma.orderShipping.deleteMany({ where: orderFilter });
    await prisma.orderItem.deleteMany({ where: orderFilter });
    await prisma.order.deleteMany({ where: { userId: id } });
    await prisma.cartItem.deleteMany({ where: { cart: { userId: id } } });
    await prisma.cart.deleteMany({ where: { userId: id } });
    await prisma.address.deleteMany({ where: { userId: id } });
    await prisma.listingImage.deleteMany({
      where: { productId: { in: [sale, withdrawn] } },
    });
    await prisma.product.deleteMany({
      where: { id: { in: [sale, withdrawn] } },
    });
    await prisma.user.deleteMany({ where: { id } });
    await prisma.$disconnect();
  }
}
run().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
