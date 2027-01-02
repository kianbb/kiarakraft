import '../scripts/dev/guard-test.mjs';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import type { PaymentStatus, Prisma } from '@prisma/client';
import { NextResponse } from 'next/server';
import { prisma } from '../lib/prisma';
import { readDashboard, readOrders, readProducts } from '../lib/seller-read';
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
  const miss = () =>
    readProducts(tx, seller.id, { q: 'unmatched', status: '', page: 1 });
  assert.equal((await miss()).emptyShop, true);
  const first = await makeProduct(seller.id);
  assert.equal((await miss()).emptyShop, false);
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
    return tx.order.create({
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

  const foreignOrder = await order('PAID', 'PAID', [line(foreign.id, 5000, 3)]);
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
  const mixed = await order('SHIPPED', 'PAID', [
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

  const dashboard = await readDashboard(tx, seller.id);
  assert.equal(dashboard.totalProducts, stats.totalProducts);
  assert.equal(dashboard.totalOrders, stats.totalOrders);
  assert.equal(dashboard.income, stats.totalRevenue);
  assert.equal(dashboard.paid, 2);
  assert.equal(dashboard.rating, stats.averageRating);
  assert.equal(dashboard.reviewCount, stats.reviewCount);
  assert.ok(dashboard.orders.every(o => o.id !== foreignOrder.id));
  assert.ok(dashboard.products.every(p => p.id !== foreign.id));

  await tx.product.update({
    where: { id: foreign.id },
    data: { title: 'Private scarf' },
  });
  await tx.orderItem.updateMany({
    where: { productId: foreign.id },
    data: { snapshotTitle: 'Private receipt' },
  });
  await tx.orderItem.updateMany({
    where: { orderId: mixed.id, productId: second.id },
    data: { snapshotTitle: 'کاسه 12', snapshotTitleEn: 'Original bowl' },
  });

  const orders = (q = '', page = 1, status = '', locale = 'en') =>
    readOrders(tx, seller.id, { q, page, status }, locale);
  const products = (q = '', page = 1) =>
    readProducts(tx, seller.id, { q, page, status: '' });
  const [shared] = (await orders('Original bowl')).orders;
  assert.equal(shared.id, mixed.id);
  assert.equal(shared.mixed, true);
  assert.equal(shared.action, undefined);
  assert.equal(shared.items.length, 1);
  assert.equal(shared.items[0].title, 'Original bowl');
  assert.equal(shared.subtotal, 3200);
  assert.equal(
    (await orders('کاسه ۱۲', 1, 'SHIPPED', 'fa')).orders[0].items[0].title,
    'کاسه 12'
  );
  assert.equal((await orders('Original bowl', 1, 'PAID')).orders.length, 0);
  for (const o of (await orders()).orders) {
    if (o.status === 'PAID') assert.equal(o.action, 'mark_shipped');
    if (o.status === 'SHIPPED' && !o.mixed)
      assert.equal(o.action, 'mark_delivered');
    if (['CANCELED', 'PENDING'].includes(o.status))
      assert.equal(o.address, null);
    else assert.equal(o.address?.fullName, address.fullName);
  }

  // A return is recorded on the shipment, not on the order.
  const ship = (orderId: string, data: object) =>
    tx.orderShipping.create({
      data: { orderId, method: 'STANDARD', priceToman: 0, ...data },
    });
  const back = await order('DELIVERED', 'PAID');
  await ship(back.id, { status: 'RETURNED' });
  const find = async (id: string, status = '') =>
    (await orders(id, 1, status)).orders[0];
  assert.equal((await find(back.id, 'RETURNED')).status, 'RETURNED');
  assert.equal(await find(back.id, 'DELIVERED'), undefined);
  assert.equal(
    (await readDashboard(tx, seller.id)).orders.find(o => o.id === back.id)
      ?.shipping?.status,
    'RETURNED'
  );

  // Never offer a change that the status route must refuse.
  const legacy = await order('PAID', 'PAID');
  await ship(legacy.id, { history: { events: 'legacy value' } });
  assert.equal((await find(legacy.id)).action, undefined);
  const pickup = await order('PAID', 'PAID');
  await ship(pickup.id, { method: 'PICKUP' });
  assert.equal((await find(pickup.id, 'PAID')).action, 'mark_shipped');
  assert.equal((await find(pickup.id)).method, 'PICKUP');

  // Older than the first fifty, with ties in createdAt across all pages.
  const range = Array.from({ length: 53 }, (_, i) => ({
    id: `${seller.id}-page-${String(i).padStart(2, '0')}`,
    createdAt: new Date('2020-01-01'),
  }));
  await tx.product.createMany({
    data: range.map(row => ({
      ...row,
      sellerId: seller.id,
      title: `Page item ${row.id}`,
      slug: row.id,
      priceToman: 1,
      description: 'Archive',
    })),
  });
  await tx.order.createMany({
    data: range.map(row => ({
      ...row,
      userId: buyer.id,
      addressId: address.id,
      totalToman: 1,
      status: 'PAID',
    })),
  });
  await tx.orderItem.createMany({
    data: range.map(({ id }) => ({
      orderId: id,
      productId: id,
      quantity: 1,
      unitPriceToman: 1,
    })),
  });
  const expected = range.map(row => row.id).reverse();
  const productIds: string[] = [];
  const orderIds: string[] = [];
  for (let page = 1; page <= 5; page++) {
    const p = await products('page item', page);
    const o = await orders('page item', page);
    assert.equal(p.last, 5);
    assert.equal(o.last, 5);
    productIds.push(...p.products.map(row => row.id));
    orderIds.push(...o.orders.map(row => row.id));
  }
  assert.deepEqual(productIds, expected);
  assert.deepEqual(orderIds, expected);
  for (const page of [1, 2, 999999]) {
    assert.deepEqual((await products('Private', page)).products, []);
    for (const term of ['Private scarf', 'Private receipt', foreignOrder.id]) {
      assert.deepEqual((await orders(term, page)).orders, []);
    }
    assert.ok(
      (await products('', page)).products.every(row => row.id !== foreign.id)
    );
    assert.ok(
      (await orders('', page)).orders.every(row => row.id !== foreignOrder.id)
    );
    assert.equal(
      (await products(range[0].id, page)).products[0].id,
      range[0].id
    );
    assert.equal((await orders(range[0].id, page)).orders[0].id, range[0].id);
  }
}

async function run() {
  const rollback = new Error('Roll back synthetic seller statistics');
  await assert.rejects(
    prisma.$transaction(
      async tx => {
        await checkStats(tx);
        throw rollback;
      },
      { timeout: 15000 }
    ),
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
