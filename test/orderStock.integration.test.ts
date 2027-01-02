import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import type { Prisma } from '@prisma/client';
import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import '../scripts/dev/guard-test.mjs';
import * as jsonInput from '../lib/json-input';
import * as fulfillment from '../lib/fulfillment';
import { prisma } from '../lib/prisma';
import * as orderStock from '../lib/orderStock';
import * as orderClaim from '../lib/offline-payment-order';
import * as digits from '../lib/digits';
import { canPurchase, GALLERY_REVIEW_REASON } from '../lib/product-moderation';
import { reviseProductImages } from '../lib/jobs/product-enqueue';
import { collectPreflightIssues } from '../lib/orderPreflight';
import {
  lockOrderProducts,
  cancelOrderAndRestoreCart,
} from '../lib/paymentsPreflight';
import { loadRoute } from './helpers/load-route';

const { decrementOrderedStock } = orderStock;
const { claimOfflinePaymentOrder, OfflinePaymentOrderConflict } = orderClaim;

type ReturnHandler = (
  request: NextRequest,
  context: { params: Promise<{ id: string }> }
) => Promise<NextResponse>;
type ReturnTransaction = Pick<Prisma.TransactionClient, 'returnRequest'> & {
  notificationLog: Pick<Prisma.TransactionClient['notificationLog'], 'create'>;
};

async function checkGallerySettlement(
  userId: string,
  addressId: string,
  productId: string,
  sellerId: string
) {
  const admin = {
    id: 'operator',
    role: 'ADMIN',
    email: 'operator@example.invalid',
  };
  const dependencies = {
    'next/server': { NextResponse },
    '@/lib/json-input': jsonInput,
    '@/lib/fulfillment': fulfillment,
    '@/lib/auth': { auth: async () => ({ user: admin }) },
    '@/lib/prisma': {
      prisma: {
        user: { findUnique: async () => admin },
        payment: prisma.payment,
        $transaction: prisma.$transaction.bind(prisma),
      },
    },
    '@/lib/rateLimit': { withRateLimit: (_: unknown, fn: unknown) => fn },
    '@/lib/csrf': { withCSRF: (fn: unknown) => fn },
    '@/lib/jobs/schedule': { scheduleDueJobs() {}, scheduleJobs() {} },
    '@/lib/jobs/notification-enqueue': { enqueueNotification: async () => {} },
    '@/lib/cache': { revalidateProductPublication() {} },
    '@/lib/orderStock': orderStock,
    '@/lib/offline-payment-order': orderClaim,
    '@/lib/digits': digits,
    zod: { z },
    '@sentry/nextjs': {
      captureException(error: unknown) {
        throw error;
      },
    },
  };
  type Confirm = (request: NextRequest) => Promise<Response>;
  const { POST } = loadRoute<{ POST: Confirm }>(
    'app/api/admin/payments/mark-paid/route.ts',
    {
      ...dependencies,
      '@/lib/operator': loadRoute('lib/operator.ts', {
        ...dependencies,
        'next/navigation': {},
      }),
    }
  );
  await prisma.product.update({
    where: { id: productId },
    data: {
      stock: 1,
      eligibilityStatus: 'APPROVED',
      eligibilityReasons: null,
    },
  });
  const order = await prisma.order.create({
    data: {
      userId,
      addressId,
      totalToman: 1000,
      items: { create: { productId, quantity: 1, unitPriceToman: 1000 } },
      payment: {
        create: { amountToman: 1000, gateway: 'OFFLINE', status: 'PENDING' },
      },
    },
    include: { payment: true },
  });
  const orderId = order.id;
  try {
    await prisma.$transaction(async tx => {
      assert.deepEqual(
        collectPreflightIssues(await lockOrderProducts(tx, orderId)),
        []
      );
      await tx.sellerProfile.update({
        where: { id: sellerId },
        data: { verified: false },
      });
      const blocked = collectPreflightIssues(
        await lockOrderProducts(tx, orderId)
      );
      assert.deepEqual(blocked, [
        {
          productId,
          requested: 1,
          available: 0,
          title: '',
          reason: 'inactive',
        },
      ]);
      await reviseProductImages(tx, productId, sellerId);
      await tx.listingImage.create({
        data: { productId, url: '/synthetic-change.png' },
      });
    });
    const readProduct = () =>
      prisma.product.findUniqueOrThrow({ where: { id: productId } });
    assert.equal(canPurchase(await readProduct()), false);
    const retry = await prisma.$transaction(tx =>
      cancelOrderAndRestoreCart(tx, userId, orderId, [
        { productId, quantity: 1 },
      ])
    );
    assert.deepEqual(retry, { orderCanceled: false, cartRestored: false });
    const request = new NextRequest(
      'http://127.0.0.1/api/admin/payments/mark-paid',
      {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          orderId,
          amountToman: 1000,
          reference: 'Synthetic transfer',
        }),
      }
    );
    assert.equal((await POST(request)).status, 200);
    assert.equal(
      await prisma.event.count({
        where: { orderId, type: 'PAYMENT_CONFIRMED', actorId: admin.id },
      }),
      1
    );
    assert.equal(
      (await prisma.order.findUniqueOrThrow({ where: { id: orderId } })).status,
      'PAID'
    );
    assert.equal(
      (await prisma.payment.findUniqueOrThrow({ where: { orderId } })).status,
      'PAID'
    );
    const product = await readProduct();
    assert.equal(product.stock, 0);
    assert.equal(product.eligibilityStatus, 'REVIEW');
    assert.equal(product.eligibilityReasons, GALLERY_REVIEW_REASON);
  } finally {
    await prisma.sellerProfile.update({
      where: { id: sellerId },
      data: { verified: true },
    });
    await prisma.event.deleteMany({ where: { orderId } });
    await prisma.payment.deleteMany({ where: { orderId } });
    await prisma.orderItem.deleteMany({ where: { orderId } });
    await prisma.order.delete({ where: { id: orderId } });
  }
  console.log(
    '✓ Offline confirmation settles existing transfers after shop withdrawal and gallery review.'
  );
}

async function checkReturnTransitions(
  userId: string,
  orderId: string,
  productId: string
) {
  await prisma.order.update({
    where: { id: orderId },
    data: { status: 'DELIVERED' },
  });
  const payment = await prisma.payment.create({
    data: { orderId, amountToman: 1000, gateway: 'OFFLINE', status: 'PAID' },
  });
  const item = await prisma.orderItem.create({
    data: { orderId, productId, unitPriceToman: 1000, quantity: 1 },
  });
  const fixture = await prisma.returnRequest.create({
    data: { userId, orderId, orderItemId: item.id },
  });
  let role = 'ADMIN';
  let failNotification = false;
  let race: { arrivals: number; ready: PromiseWithResolvers<void> } | undefined;
  const { PATCH } = loadRoute<{ PATCH: ReturnHandler }>(
    'app/api/admin/returns/[id]/status/route.ts',
    {
      'next/server': { NextResponse },
      zod: { z },
      '@/lib/operator': {
        currentOperator: async () =>
          role === 'ADMIN' ? { id: userId, role } : null,
      },
      '@/lib/csrf': { withCSRF: (handler: ReturnHandler) => handler },
      '@/lib/json-input': jsonInput,
      '@/lib/fulfillment': fulfillment,
      '@/lib/prisma': {
        prisma: {
          returnRequest: prisma.returnRequest,
          notificationLog: prisma.notificationLog,
          payment: prisma.payment,
          product: prisma.product,
          $transaction: async <T>(
            operation: (tx: ReturnTransaction) => Promise<T>
          ) => {
            // The route only enters here after reading the observed state.
            // Force both requests to observe that state before either writes.
            if (race) {
              if (++race.arrivals === 2) race.ready.resolve();
              await race.ready.promise;
            }
            return prisma.$transaction(tx =>
              operation({
                returnRequest: tx.returnRequest,
                notificationLog: failNotification
                  ? {
                      create: () => {
                        throw new Error('Synthetic notification failure');
                      },
                    }
                  : tx.notificationLog,
              })
            );
          },
        },
      },
    },
    { env: { RESTOCK_ON_REFUND: 'true' } }
  );
  const getStatus = async () =>
    (
      await prisma.returnRequest.findUniqueOrThrow({
        where: { id: fixture.id },
      })
    ).status;
  const getNotifications = () =>
    prisma.notificationLog.findMany({
      where: { userId },
      orderBy: { type: 'asc' },
      select: { type: true, status: true, data: true },
    });
  let expectedUpdatedAt = fixture.updatedAt.toISOString();
  const patch = (
    status: string,
    expectedStatus = 'REQUESTED',
    id = fixture.id
  ) =>
    PATCH(
      new NextRequest('http://127.0.0.1/api/admin/returns/synthetic/status', {
        method: 'PATCH',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          status,
          expectedUpdatedAt,
          ...(expectedStatus ? { expectedStatus } : {}),
        }),
      }),
      { params: Promise.resolve({ id }) }
    );

  role = 'SELLER';
  assert.equal((await patch('APPROVED')).status, 401);
  role = 'ADMIN';
  assert.equal((await patch('OPEN')).status, 400);
  assert.equal((await patch('APPROVED', '')).status, 400);
  assert.equal(
    (await patch('APPROVED', 'REQUESTED', `missing-${fixture.id}`)).status,
    404
  );
  assert.equal((await patch('RECEIVED')).status, 400);
  assert.equal(await getStatus(), 'REQUESTED');
  assert.deepEqual(await getNotifications(), []);

  const edited = await prisma.returnRequest.update({
    where: { id: fixture.id },
    data: {
      reason: 'Changed reason',
      updatedAt: new Date(fixture.updatedAt.getTime() + 1),
    },
  });
  assert.equal((await patch('APPROVED')).status, 409);
  assert.equal(await getStatus(), 'REQUESTED');
  assert.deepEqual(await getNotifications(), []);
  expectedUpdatedAt = edited.updatedAt.toISOString();
  failNotification = true;
  assert.equal((await patch('APPROVED')).status, 500);
  failNotification = false;
  assert.equal(
    await getStatus(),
    'REQUESTED',
    'Notification failure rolls back the transition'
  );
  assert.deepEqual(await getNotifications(), []);

  const ready = Promise.withResolvers<void>();
  const deadline = setTimeout(
    () => ready.reject(new Error('Return race did not reach both writes')),
    5000
  );
  race = { arrivals: 0, ready };
  try {
    const results = await Promise.all([patch('APPROVED'), patch('APPROVED')]);
    assert.deepEqual(results.map(result => result.status).sort(), [200, 409]);
  } finally {
    clearTimeout(deadline);
    race = undefined;
  }
  assert.equal(await getStatus(), 'APPROVED');
  assert.deepEqual(
    (await getNotifications()).map(note => note.type),
    ['return_approved']
  );

  // Another admin's older intent cannot reject the newly approved return.
  assert.equal((await patch('REJECTED', 'REQUESTED')).status, 409);
  assert.equal(await getStatus(), 'APPROVED');
  assert.equal((await getNotifications()).length, 1);

  expectedUpdatedAt = (
    await prisma.returnRequest.findUniqueOrThrow({ where: { id: fixture.id } })
  ).updatedAt.toISOString();
  assert.equal((await patch('RECEIVED', 'APPROVED')).status, 200);
  assert.equal(await getStatus(), 'RECEIVED');
  const notifications = await getNotifications();
  assert.deepEqual(
    notifications.map(note => note.type),
    ['return_approved', 'return_received']
  );
  for (const note of notifications) {
    assert.equal(note.status, 'pending');
    assert.equal((note.data as Prisma.JsonObject).returnId, fixture.id);
  }

  const stock = async () =>
    (
      await prisma.product.findUniqueOrThrow({
        where: { id: productId },
        select: { stock: true },
      })
    ).stock;
  const stockBefore = await stock();
  assert.equal((await patch('REFUNDED', '')).status, 409);
  assert.equal(await getStatus(), 'RECEIVED');
  assert.deepEqual(await getNotifications(), notifications);
  assert.equal(await stock(), stockBefore);
  assert.deepEqual(
    await prisma.payment.findUniqueOrThrow({ where: { id: payment.id } }),
    payment
  );
}

async function run() {
  const suffix = randomUUID();
  let userId: string | undefined;
  let sellerId: string | undefined;
  let addressId: string | undefined;
  let orderId: string | undefined;
  try {
    const user = await prisma.user.create({
      data: {
        email: `stock-${suffix}@example.invalid`,
        password: 'synthetic-only',
        role: 'SELLER',
        sellerProfile: {
          create: {
            verified: true,
            shopName: 'Synthetic stock test',
            displayName: 'Synthetic seller',
            handle: `stock-${suffix}`,
          },
        },
      },
      include: { sellerProfile: true },
    });
    userId = user.id;
    sellerId = user.sellerProfile!.id;
    const product = await prisma.product.create({
      data: {
        sellerId,
        title: 'Synthetic stock test',
        slug: `stock-${suffix}`,
        description: 'Synthetic fixture. Not for sale.',
        priceToman: 1000,
        stock: 5,
        active: true,
        isTest: false,
        eligibilityStatus: 'APPROVED',
      },
    });
    const items = [{ productId: product.id, quantity: 1 }];
    const stock = () =>
      prisma.product.findUniqueOrThrow({
        where: { id: product.id },
        select: { stock: true },
      });
    const updateStock = (value: number) =>
      prisma.product.update({
        where: { id: product.id },
        data: { stock: value },
        select: { stock: true },
      });
    const [, committed] = await prisma.$transaction([updateStock(6), stock()]);
    assert.equal(committed.stock, 6);
    await assert.rejects(
      prisma.$transaction([
        updateStock(7),
        prisma.product.findUniqueOrThrow({
          where: { id: `missing-${suffix}` },
          select: { id: true },
        }),
      ]),
      { code: 'P2025' }
    );
    assert.equal((await stock()).stock, 6, 'A failed batch must roll back');
    assert.equal((await updateStock(5)).stock, 5);

    for (const changes of [{ active: false }, { isTest: true }]) {
      await prisma.product.update({
        where: { id: product.id },
        data: {
          active: true,
          isTest: false,
          eligibilityStatus: 'APPROVED',
          ...changes,
        },
      });
      await assert.rejects(
        prisma.$transaction(tx => decrementOrderedStock(tx, items)),
        /Product unavailable/
      );
      assert.equal(
        (await prisma.product.findUniqueOrThrow({ where: { id: product.id } }))
          .stock,
        5
      );
    }

    await prisma.product.update({
      where: { id: product.id },
      data: { active: true, isTest: false, eligibilityStatus: 'APPROVED' },
    });
    await prisma.sellerProfile.update({
      where: { id: sellerId },
      data: { verified: false },
    });
    assert.equal(
      await prisma.$transaction(tx =>
        orderStock.lockListingSnapshot(tx, product.id)
      ),
      null
    );
    await prisma.sellerProfile.update({
      where: { id: sellerId },
      data: { verified: true },
    });
    for (const eligibilityStatus of [
      'APPROVED',
      'REJECTED',
      'PENDING',
      'REVIEW',
    ]) {
      await prisma.product.update({
        where: { id: product.id },
        data: { stock: 6, active: true, isTest: false, eligibilityStatus },
      });
      const cartProduct = await prisma.$transaction(tx =>
        orderStock.lockListingSnapshot(tx, product.id)
      );
      assert.equal(
        Boolean(cartProduct),
        eligibilityStatus === 'APPROVED',
        eligibilityStatus
      );
      await prisma.$transaction(tx => decrementOrderedStock(tx, items));
      assert.equal((await stock()).stock, 5, eligibilityStatus);
    }
    // Keep the product in REVIEW for the rollback and contention checks.
    await assert.rejects(
      prisma.$transaction(tx =>
        decrementOrderedStock(tx, [
          ...items,
          { productId: `missing-${suffix}`, quantity: 1 },
        ])
      ),
      /Product unavailable/
    );
    assert.equal(
      (await prisma.product.findUniqueOrThrow({ where: { id: product.id } }))
        .stock,
      5,
      'A later unavailable item must roll back the earlier stock decrement'
    );

    await prisma.product.update({
      where: { id: product.id },
      data: { stock: 1 },
    });
    const results = await Promise.allSettled([
      prisma.$transaction(tx => decrementOrderedStock(tx, items)),
      prisma.$transaction(tx => decrementOrderedStock(tx, items)),
    ]);
    assert.equal(
      results.filter(result => result.status === 'fulfilled').length,
      1,
      'Only one capture may consume the last unit'
    );
    assert.equal(
      results.filter(result => result.status === 'rejected').length,
      1
    );
    assert.equal(
      (await prisma.product.findUniqueOrThrow({ where: { id: product.id } }))
        .stock,
      0
    );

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
    await checkGallerySettlement(userId, addressId, product.id, sellerId);
    const order = await prisma.order.create({
      data: { userId, addressId, totalToman: 1000, status: 'PENDING' },
    });
    orderId = order.id;
    const confirmation = { orderId, amountToman: order.totalToman };
    const getOrder = () =>
      prisma.order.findUniqueOrThrow({ where: { id: order.id } });
    const getProduct = () =>
      prisma.product.findUniqueOrThrow({ where: { id: product.id } });

    await assert.rejects(
      prisma.$transaction(tx =>
        claimOfflinePaymentOrder(
          tx,
          { ...confirmation, amountToman: 1001 },
          'kk_local_admin'
        )
      ),
      OfflinePaymentOrderConflict
    );
    await assert.rejects(
      prisma.$transaction(async tx => {
        await claimOfflinePaymentOrder(tx, confirmation, 'kk_local_admin');
        await decrementOrderedStock(tx, items);
      }),
      /Product unavailable/
    );
    assert.equal(
      (await getOrder()).status,
      'PENDING',
      'Stock failure must roll back the order claim'
    );
    assert.equal(await prisma.event.count({ where: { orderId } }), 0);
    await prisma.product.update({
      where: { id: product.id },
      data: { stock: 2 },
    });

    const capture = () =>
      prisma.$transaction(async tx => {
        await claimOfflinePaymentOrder(tx, confirmation, 'kk_local_admin');
        await decrementOrderedStock(tx, items);
      });
    const captures = await Promise.allSettled([capture(), capture()]);
    assert.equal(
      captures.filter(result => result.status === 'fulfilled').length,
      1
    );
    const confirmed = await prisma.event.findMany({ where: { orderId } });
    assert.deepEqual(
      confirmed.map(event => [event.type, event.actorId]),
      [['PAYMENT_CONFIRMED', 'kk_local_admin']]
    );
    const rejected = captures.find(result => result.status === 'rejected');
    assert.ok(rejected?.reason instanceof OfflinePaymentOrderConflict);
    assert.equal(
      (await getProduct()).stock,
      1,
      'Concurrent capture must decrement stock exactly once'
    );
    await assert.rejects(
      prisma.order.update({
        where: { id: orderId, status: 'PENDING' },
        data: { status: 'CANCELED' },
      }),
      { code: 'P2025' }
    );
    assert.equal(
      (await getOrder()).status,
      'PAID',
      'Stale cancellation must not overwrite capture'
    );

    // Keep the existing allowed PAID-to-CANCELED transition. Once canceled,
    // the order cannot be claimed by a later capture.
    await prisma.order.update({
      where: { id: orderId, status: 'PAID' },
      data: { status: 'CANCELED' },
    });
    await assert.rejects(capture(), OfflinePaymentOrderConflict);
    assert.equal(
      (await getProduct()).stock,
      1,
      'Late capture of a canceled order must leave stock intact'
    );
    console.log(
      '✓ PostgreSQL batch and interactive rollback, stock contention, and offline order claims passed'
    );
    await checkReturnTransitions(userId, orderId, product.id);
    console.log(
      '✓ PostgreSQL return transitions, replay conflict, rollback, and refund denial passed'
    );
  } finally {
    if (userId) await prisma.notificationLog.deleteMany({ where: { userId } });
    if (orderId) {
      await prisma.event.deleteMany({ where: { orderId } });
      await prisma.returnRequest.deleteMany({ where: { orderId } });
      await prisma.orderItem.deleteMany({ where: { orderId } });
      await prisma.payment.deleteMany({ where: { orderId } });
      await prisma.order.delete({ where: { id: orderId } });
    }
    if (addressId) await prisma.address.delete({ where: { id: addressId } });
    if (sellerId) {
      await prisma.event.deleteMany({ where: { sellerId } });
      await prisma.listingImage.deleteMany({
        where: { product: { sellerId } },
      });
      await prisma.product.deleteMany({ where: { sellerId } });
      await prisma.sellerProfile.delete({ where: { id: sellerId } });
    }
    if (userId) await prisma.user.delete({ where: { id: userId } });
    await prisma.$disconnect();
  }
}

run().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
