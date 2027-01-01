import '../scripts/dev/guard-test.mjs';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import type { PaymentStatus, Prisma } from '@prisma/client';
import { NextResponse } from 'next/server';
import { prisma } from '../lib/prisma';
import { loadRoute } from './helpers/load-route';

async function checkStats(tx: Prisma.TransactionClient) {
  const makeSeller = () =>
    tx.sellerProfile.create({
      data: {
        handle: `stats-${randomUUID()}`,
        shopName: 'Synthetic shop',
        displayName: 'Synthetic seller',
        user: {
          create: {
            email: `stats-${randomUUID()}@example.invalid`,
            password: 'synthetic-only',
            role: 'SELLER',
          },
        },
      },
      include: { user: { select: { email: true, role: true } } },
    });
  const seller = await makeSeller();
  const other = await makeSeller();
  const route = loadRoute<{ GET(): Promise<Response> }>(
    'app/api/seller/stats/route.ts',
    {
      'next/server': { NextResponse },
      '@/lib/auth': { auth: async () => ({ user: seller.user }) },
      '@/lib/prisma': { prisma: tx },
      '@/lib/jobs/schedule': { scheduleDueJobs() {} },
    }
  );
  async function readStats() {
    const response = await route.GET();
    assert.equal(response.status, 200);
    return response.json();
  }

  const makeProduct = (sellerId: string) =>
    tx.product.create({
      data: {
        sellerId,
        title: 'Synthetic product',
        description: 'Synthetic fixture',
        slug: `stats-${randomUUID()}`,
        priceToman: 9999,
      },
    });
  const first = await makeProduct(seller.id);
  const second = await makeProduct(seller.id);
  const foreign = await makeProduct(other.id);
  const makeBuyer = () =>
    tx.user.create({
      data: {
        email: `stats-${randomUUID()}@example.invalid`,
        password: 'synthetic-only',
      },
    });
  const buyer = await makeBuyer();
  const reviewer = await makeBuyer();
  const address = await tx.address.create({
    data: {
      userId: buyer.id,
      fullName: 'Synthetic buyer',
      phone: '0000000000',
      country: 'IR',
      province: 'Synthetic province',
      city: 'Synthetic city',
      line1: 'Synthetic address',
    },
  });
  const line = (
    productId: string,
    unitPriceToman: number,
    quantity: number
  ) => ({
    productId,
    unitPriceToman,
    quantity,
  });
  async function order(
    status: string,
    payment: PaymentStatus | null,
    items = [line(first.id, 10000, 2)]
  ) {
    const totalToman = items.reduce(
      (sum, item) => sum + item.unitPriceToman * item.quantity,
      0
    );
    await tx.order.create({
      data: {
        userId: buyer.id,
        addressId: address.id,
        status,
        totalToman,
        items: { create: items },
        payment: payment
          ? {
              create: {
                gateway: 'OFFLINE',
                status: payment,
                amountToman: totalToman,
              },
            }
          : undefined,
      },
    });
  }

  await order('PAID', 'PAID', [line(foreign.id, 5000, 3)]);
  await tx.review.createMany({
    data: [
      {
        productId: foreign.id,
        userId: buyer.id,
        rating: 1,
        status: 'APPROVED',
      },
      {
        productId: second.id,
        userId: reviewer.id,
        rating: 1,
        status: 'PENDING',
      },
    ],
  });
  assert.deepEqual(await readStats(), {
    totalProducts: 2,
    totalOrders: 0,
    totalRevenue: 0,
    averageRating: null,
    reviewCount: 0,
  });

  await order('CANCELED', 'PAID');
  await order('PENDING', 'INITIATED');
  await order('PAID', 'PENDING');
  await order('SHIPPED', null);
  await order('DELIVERED', 'REFUNDED');
  await order('PAID', 'PAID', [
    line(first.id, 1200, 2),
    line(second.id, 750, 3),
  ]);
  await order('SHIPPED', 'PAID', [
    line(second.id, 800, 4),
    line(foreign.id, 9000, 1),
  ]);
  await order('DELIVERED', 'PAID', [line(first.id, 1050, 1)]);
  await tx.review.createMany({
    data: [
      { productId: first.id, userId: buyer.id, rating: 5, status: 'APPROVED' },
      {
        productId: first.id,
        userId: reviewer.id,
        rating: 4,
        status: 'APPROVED',
      },
      { productId: second.id, userId: buyer.id, rating: 2, status: 'APPROVED' },
    ],
  });
  const stats = await readStats();
  assert.equal(stats.totalProducts, 2);
  assert.equal(stats.totalOrders, 8);
  assert.equal(stats.totalRevenue, 8900);
  assert.equal(stats.reviewCount, 3);
  assert.equal(typeof stats.averageRating, 'number');
  assert.ok(Math.abs(stats.averageRating - 11 / 3) < 1e-10);
}

async function run() {
  const rollback = new Error('Roll back synthetic seller statistics');
  await assert.rejects(
    prisma.$transaction(async tx => {
      await checkStats(tx);
      throw rollback;
    }),
    error => error === rollback
  );
  console.log('Seller order, revenue and approved review statistics passed');
}

run()
  .catch(error => {
    console.error(error);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
