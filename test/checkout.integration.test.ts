import '../scripts/dev/guard-test.mjs';
import * as events from '../lib/events';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { prisma } from '../lib/prisma';
import * as listingTitle from '../lib/listing-title';
import * as orderRead from '../lib/order-read';
import * as publicProduct from '../lib/public-product';
import * as wishlist from '../lib/wishlist';
import * as sellerProfileRead from '../lib/seller-profile-read';
import * as returnEligibility from '../lib/return-eligibility';
import * as cart from '../lib/cart';
import * as jsonInput from '../lib/json-input';
import * as fulfillment from '../lib/fulfillment';
import { log } from '../lib/log';
import * as orderStock from '../lib/orderStock';
import * as moderation from '../lib/product-moderation';
import * as shipping from '../lib/shipping';
import * as validation from '../lib/validation';
import * as preflight from '../lib/orderPreflight';
import * as payment from '../lib/paymentsPreflight';
import * as productJobs from '../lib/jobs/product-enqueue';
import * as photoId from '../lib/product-image-id';
import { enqueue } from '../lib/jobs/enqueue';
import * as methods from '../lib/payments/methods';
import { OfflineAdapter } from '../lib/payments/adapters/offline';
import { loadRoute } from './helpers/load-route';

async function run() {
  const id = randomUUID();
  const email = id + '@example.invalid';
  const dependencies = {
    'next/server': { NextResponse },
    '@/lib/auth': { auth: async () => ({ user: { id, email } }) },
    '@/lib/db': { db: prisma, prisma },
    '@/lib/events': events,
    '@/lib/prisma': { prisma },
    '@/lib/cart': cart,
    '@/lib/listing-title': listingTitle,
    '@/lib/order-read': orderRead,
    '@/lib/public-product': publicProduct,
    '@/lib/return-eligibility': returnEligibility,
    '@/lib/json-input': jsonInput,
    '@/lib/fulfillment': fulfillment,
    '@/lib/log': { log },
    '@/lib/orderStock': orderStock,
    '@/lib/product-moderation': moderation,
    '@/lib/shipping': shipping,
    '@/lib/jobs/schedule': { scheduleJobs() {} },
    '@/lib/jobs/enqueue': { enqueue },
    '@/lib/payments/methods': methods,
    '@/lib/validation': validation,
    '@/lib/orderPreflight': preflight,
    '@/lib/wishlist': wishlist,
    '@/lib/seller-profile-read': sellerProfileRead,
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
  const { GET: receipt } = loadRoute<
    typeof import('../app/api/orders/[id]/route')
  >('app/api/orders/[id]/route.ts', dependencies);
  const revalidated: [string, string | undefined][] = [];
  const {
    getUserWishlist: loadWishlist,
    toggleWishlistAction,
    removeFromWishlistAction,
  } = loadRoute<typeof import('../lib/actions/wishlist')>(
    'lib/actions/wishlist.ts',
    {
      ...dependencies,
      'next/cache': {
        revalidatePath(path: string, type?: string) {
          revalidated.push([path, type]);
        },
      },
      'next/navigation': { redirect: assert.fail },
    }
  );
  async function getUserWishlist(locale?: string) {
    const result = await loadWishlist(locale);
    assert.equal(result.userId, id);
    assert.ok(result.items);
    return result.items;
  }
  const { GET: exportData } = loadRoute<
    typeof import('../app/api/account/data/export/route')
  >('app/api/account/data/export/route.ts', dependencies);
  const post = (body: unknown, locale = 'fa') =>
    new NextRequest(`http://127.0.0.1/api/synthetic?locale=${locale}`, {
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
  const read = async (locale = 'fa'): Promise<cart.CartLine[]> =>
    (
      await GET(new NextRequest(`http://127.0.0.1/api/cart?locale=${locale}`))
    ).json();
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
    const destination = {
      id,
      fullName: 'Synthetic',
      phone: '0000000000',
      country: 'IR',
      province: 'Test',
      city: 'Test',
      line1: 'Test',
      line2: null,
      postal: null,
    };
    await prisma.address.create({ data: { ...destination, userId: id } });
    const { PUT } = loadRoute<typeof import('../app/api/addresses/[id]/route')>(
      'app/api/addresses/[id]/route.ts',
      dependencies
    );
    const edit = (body: object) =>
      PUT(
        new NextRequest('http://127.0.0.1/api/addresses/' + id, {
          method: 'PUT',
          body: JSON.stringify(body),
        }),
        { params: Promise.resolve({ id }) }
      );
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
          translations: {
            create: {
              locale: 'en',
              title: 'English ' + productId,
              description: 'Test',
            },
          },
        },
      });
      // The very first two additions arrive together, before a cart exists.
      const added = await Promise.all([
        add(post({ productId, quantity: 1 })),
        add(post({ productId, quantity: 1 })),
      ]);
      assert.deepEqual(
        added.map(response => response.status),
        [200, 200]
      );
    }
    assert.equal((await toggleWishlistAction(withdrawn)).isInWishlist, true);
    assert.deepEqual(revalidated.splice(0), [
      ['/[locale]/account/wishlist', 'page'],
    ]);
    const legacySave = await prisma.wishlistItem.create({
      data: { userId: id, productId: sale },
    });
    const saved = (await getUserWishlist('en')).find(
      item => item.productId === withdrawn
    );
    assert.ok(saved && !saved.unavailable);
    assert.equal(saved.product.title, 'English ' + withdrawn);
    assert.equal(saved.product.images[0].url, '/original.png');
    const checkout = (itemIds?: string[], locale = 'fa') =>
      place(post({ addressId: id, shippingMethod: 'PICKUP', itemIds }, locale));
    const englishLines = await read('en');
    assert.ok(
      englishLines.every(
        item =>
          !item.unavailable &&
          item.product.title === 'English ' + item.productId
      )
    );
    const selected = await read();
    const itemIds = selected.map(item => item.id);
    const line = selected.find(item => item.productId === withdrawn)!;
    const other = selected.find(item => item.productId === sale)!;
    assert.ok(line && other);
    const purchaseState = () =>
      prisma.$transaction([
        prisma.address.findMany({
          where: { userId: id },
          orderBy: { id: 'asc' },
        }),
        prisma.cart.findUnique({ where: { userId: id } }),
        prisma.cartItem.findMany({
          where: { cart: { userId: id } },
          orderBy: { id: 'asc' },
        }),
        prisma.product.findMany({
          where: { id: { in: [sale, withdrawn] } },
          select: { id: true, stock: true, priceToman: true, updatedAt: true },
          orderBy: { id: 'asc' },
        }),
        prisma.order.count({ where: { userId: id } }),
        prisma.orderItem.count({ where: orderFilter }),
        prisma.orderShipping.count({ where: orderFilter }),
        prisma.payment.count({ where: orderFilter }),
        prisma.event.count({ where: { actorId: id, type: 'ORDER_PLACED' } }),
      ]);
    const expectNoWrites = async (
      request: () => Promise<Response>,
      status: number
    ) => {
      const before = await purchaseState();
      const result = await request();
      assert.equal(result.status, status);
      assert.deepEqual(await purchaseState(), before);
      return result.json();
    };
    const expectConflict = async (
      submitted: string[] | undefined,
      affected: string[]
    ) => {
      const body = await expectNoWrites(() => checkout(submitted), 409);
      assert.deepEqual(body.itemIds, affected);
      assert.doesNotMatch(JSON.stringify(body), /PRIVATE/);
      assert.equal(await prisma.order.count({ where: { userId: id } }), 0);
      assert.deepEqual(
        (await read()).map(item => item.id).sort(),
        [...itemIds].sort()
      );
    };
    const reviewed = selected.map(item => {
      assert.ok(!item.unavailable);
      return {
        id: item.id,
        quantity: item.quantity,
        unitPriceToman: item.product.priceToman,
      };
    });
    const review = {
      lines: reviewed,
      address: destination,
      shippingMethod: 'PICKUP',
      shippingPriceToman: 0,
    };
    const submitReview = (lines: typeof reviewed) =>
      place(post({ reviewed: { ...review, lines } }));
    const expectRevision = async (affected: string[]) => {
      const body = await expectNoWrites(() => submitReview(reviewed), 409);
      assert.deepEqual(body.itemIds, affected);
      assert.deepEqual(body.revisedCart.sort(byId), (await read()).sort(byId));
    };
    const byId = (a: cart.CartLine, b: cart.CartLine) =>
      a.id.localeCompare(b.id);

    const oldSchema = z.object({
      addressId: z.string().max(50),
      shippingMethod: z.enum(shipping.SHIPPING_METHODS),
      itemIds: z.array(z.string().max(100)).min(1).max(50).optional(),
    });
    const legacyBody = { addressId: id, shippingMethod: 'PICKUP', itemIds };
    assert.ok(oldSchema.safeParse(legacyBody).success);
    assert.ok(!oldSchema.safeParse({ reviewed: review }).success);
    await expectNoWrites(
      () => place(post({ ...legacyBody, reviewed: review })),
      400
    );

    const changedAddress = { ...destination, line1: 'New destination' };
    assert.equal((await edit(changedAddress)).status, 200);
    const moved = await expectNoWrites(() => submitReview(reviewed), 409);
    assert.deepEqual(moved.revisedAddress, changedAddress);
    assert.deepEqual(moved.itemIds, []);
    assert.deepEqual(moved.revisedCart.sort(byId), (await read()).sort(byId));
    assert.equal((await edit(destination)).status, 200);
    for (const addressId of [randomUUID(), 'kk_local_address']) {
      const missing = await expectNoWrites(
        () =>
          place(
            post({
              reviewed: {
                ...review,
                address: { ...destination, id: addressId },
              },
            })
          ),
        409
      );
      assert.equal(missing.revisedAddress, null);
    }
    const fee = await expectNoWrites(
      () => place(post({ reviewed: { ...review, shippingPriceToman: 1 } })),
      409
    );
    assert.equal(fee.shippingPriceToman, 0);
    assert.deepEqual(fee.itemIds, []);
    assert.deepEqual(fee.revisedCart.sort(byId), (await read()).sort(byId));

    await expectNoWrites(() => submitReview([reviewed[0], reviewed[0]]), 400);
    await prisma.cartItem.update({
      where: { id: other.id },
      data: { quantity: 3 },
    });
    await expectRevision([other.id]);
    await update(withdrawn, { priceToman: 1300 });
    await expectRevision(itemIds);
    await prisma.cartItem.update({
      where: { id: other.id },
      data: { quantity: 2 },
    });
    await expectRevision([line.id]);
    await update(withdrawn, { priceToman: 1100 });
    await expectRevision([line.id]);
    await update(withdrawn, { priceToman: 1200 });
    console.log(
      '✓ Reviewed quantity and price changes return every affected line without writes'
    );
    await expectConflict([other.id, 'missing'], ['missing']);
    await expectConflict(['missing'], ['missing']);
    for (const stock of [0, 1]) {
      await update(withdrawn, { stock });
      await expectConflict(itemIds, [line.id]);
      await expectConflict(undefined, [line.id]);
    }
    await update(withdrawn, { stock: 4 });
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
      await expectConflict(itemIds, [line.id]);
      await expectConflict(undefined, [line.id]);
      const savedRows = await getUserWishlist('en');
      assert.equal(savedRows.length, 2);
      const unavailable = savedRows.find(item => item.productId === withdrawn);
      assert.ok(unavailable?.unavailable);
      assert.equal(unavailable.title, 'English ' + withdrawn);
      assert.equal(unavailable.imageUrl, '/original.png');
      assert.doesNotMatch(JSON.stringify(unavailable), /private/i);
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
    await prisma.productTranslation.update({
      where: { productId_locale: { productId: withdrawn, locale: 'en' } },
      data: { title: 'PRIVATE translation' },
    });
    await update(sale, { eligibilityStatus: 'REVIEW' });
    const legacyItem = (await getUserWishlist()).find(
      item => item.id === legacySave.id
    );
    assert.ok(legacyItem?.unavailable);
    assert.equal(legacyItem.title, null);
    assert.equal(legacyItem.imageUrl, null);
    const exported = await exportData();
    assert.equal(exported.status, 200);
    const exportedWishlist = (await exported.json()).wishlist;
    assert.equal(exportedWishlist.totalItems, 2);
    assert.ok(
      exportedWishlist.items.every(
        (item: { unavailable: boolean }) => item.unavailable
      )
    );
    assert.equal(
      exportedWishlist.items.find(
        (item: { id: string }) => item.id === saved.id
      ).imageUrl,
      '/original.png'
    );
    assert.doesNotMatch(JSON.stringify(exportedWishlist), /private/i);
    assert.equal((await removeFromWishlistAction([withdrawn])).success, true);
    assert.equal((await toggleWishlistAction(withdrawn)).success, false);
    assert.equal((await getUserWishlist()).length, 1);
    await update(sale, { eligibilityStatus: 'APPROVED' });
    console.log(
      '✓ Wishlist reads and export keep buyer snapshots and legacy placeholders'
    );
    const localizedBody = await expectNoWrites(
      () => checkout(itemIds, 'en'),
      409
    );
    assert.deepEqual(localizedBody.itemIds, [line.id]);
    assert.deepEqual(
      localizedBody.details.map((issue: { title: string }) => issue.title),
      ['English ' + withdrawn]
    );
    assert.deepEqual(
      localizedBody.revisedCart.sort(byId),
      (await read('en')).sort(byId)
    );
    assert.doesNotMatch(JSON.stringify(localizedBody), /PRIVATE/);
    await update(sale, { stock: 0 });
    await expectConflict(itemIds, itemIds);
    await update(sale, { stock: 4 });
    console.log(
      '✓ Explicit selections and legacy full-cart checkout reject unavailable lines without creating an order'
    );
    const original = await prisma.cartItem.findUniqueOrThrow({
      where: { id: other.id },
    });
    const untouched = await prisma.cartItem.findUniqueOrThrow({
      where: { id: line.id },
    });
    const assertMixed = async (accepted: Response) => {
      assert.equal(accepted.status, 200);
      const order = await accepted.json();
      assert.equal(await prisma.order.count({ where: { userId: id } }), 1);
      assert.deepEqual(
        await prisma.orderItem.findMany({
          where: orderFilter,
          select: { quantity: true, unitPriceToman: true },
        }),
        [{ quantity: 2, unitPriceToman: 1200 }]
      );
      assert.equal(order.totalToman, 2400);
      assert.equal(order.addressId, id);
      assert.deepEqual(
        await prisma.orderShipping.findUnique({
          where: { orderId: order.id },
          select: { method: true, priceToman: true },
        }),
        { method: 'PICKUP', priceToman: 0 }
      );
      const placed = await prisma.event.findFirstOrThrow({
        where: { type: 'ORDER_PLACED', orderId: order.id },
      });
      assert.equal(placed.actorId, id);
      assert.deepEqual(placed.properties, {});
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
      assert.deepEqual(
        await prisma.cartItem.findUnique({ where: { id: line.id } }),
        untouched
      );
      return order;
    };
    const legacy = await assertMixed(await checkout([other.id]));
    await prisma.$transaction([
      prisma.event.deleteMany({ where: { actorId: id, orderId: legacy.id } }),
      prisma.orderItem.deleteMany({ where: { orderId: legacy.id } }),
      prisma.orderShipping.deleteMany({ where: { orderId: legacy.id } }),
      prisma.order.delete({ where: { id: legacy.id } }),
      prisma.cartItem.create({ data: original }),
    ]);

    // Start the competing PUT after the address check but before the order row
    // exists, where only checkout's own address lock can hold it back.
    let pendingEdit: Promise<Response> | undefined;
    const racingPrisma = prisma.$extends({
      query: {
        order: {
          async create({ args, query }) {
            let settled = false;
            pendingEdit = edit({ ...changedAddress, isDefault: true }).finally(
              () => {
                settled = true;
              }
            );
            const deadline = Date.now() + 3000;
            let waiting = false;
            while (!waiting && !settled && Date.now() < deadline) {
              const [row] = await prisma.$queryRaw<{ waiting: boolean }[]>`
                SELECT EXISTS (
                  SELECT 1 FROM pg_stat_activity
                  WHERE datname = current_database() AND wait_event_type = 'Lock'
                ) AS waiting
              `;
              waiting = row.waiting;
              if (!waiting)
                await new Promise(resolve => setTimeout(resolve, 10));
            }
            assert.ok(waiting, 'Address PUT did not wait for the order');
            return query(args);
          },
        },
      },
    });
    const { POST: racePlace } = loadRoute<
      typeof import('../app/api/orders/route')
    >('app/api/orders/route.ts', {
      ...dependencies,
      '@/lib/prisma': { prisma: racingPrisma },
    });
    const accepted = await racePlace(
      post({
        reviewed: {
          ...review,
          lines: reviewed.filter(item => item.id === other.id),
        },
      })
    );
    assert.equal((await pendingEdit)?.status, 409);
    const order = await assertMixed(accepted);
    const previous = await prisma.address.create({
      data: { ...destination, id: randomUUID(), userId: id, isDefault: true },
    });
    const refused = await expectNoWrites(
      () => edit({ ...changedAddress, isDefault: true }),
      409
    );
    assert.equal(typeof refused.error, 'string');
    assert.equal((await edit({ isDefault: true })).status, 200);
    const savedAddress = await prisma.address.findUniqueOrThrow({
      where: { id },
    });
    assert.equal(savedAddress.isDefault, true);
    assert.equal(savedAddress.line1, destination.line1);
    assert.equal(
      (await prisma.address.findUniqueOrThrow({ where: { id: previous.id } }))
        .isDefault,
      false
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
    const blocked = await expectNoWrites(() => checkout(), 409);
    assert.doesNotMatch(JSON.stringify(blocked), /PRIVATE/);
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
      await update(sale, {
        title: 'PRIVATE',
        description: 'PRIVATE description',
        eligibilityStatus: 'REVIEW',
        images: { create: { url: '/private-order.png', sortOrder: -1 } },
      });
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
    const [restoredEnglish] = await read('en');
    assert.ok(restoredEnglish.unavailable);
    assert.equal(restoredEnglish.title, 'English ' + sale);
    await prisma.productTranslation.update({
      where: { productId_locale: { productId: sale, locale: 'en' } },
      data: { title: 'PRIVATE translation' },
    });
    const readReceipt = async (locale: string) => {
      const response = await receipt(
        new NextRequest(
          `http://127.0.0.1/api/orders/${order.id}?locale=${locale}`
        ),
        { params: Promise.resolve({ id: order.id }) }
      );
      assert.equal(response.status, 200);
      return response.json();
    };
    for (const [locale, expected] of [
      ['en', 'English ' + sale],
      ['fa', 'Original ' + sale],
    ]) {
      const body = await readReceipt(locale);
      assert.deepEqual(body.items[0].product, {
        id: sale,
        title: expected,
        images: [{ url: '/original.png', alt: null }],
        unavailable: true,
      });
      assert.doesNotMatch(JSON.stringify(body), /private/i);
    }
    await prisma.orderItem.updateMany({
      where: { orderId: order.id },
      data: {
        snapshotTitle: null,
        snapshotTitleEn: null,
        snapshotImageUrl: null,
      },
    });
    assert.deepEqual((await readReceipt('en')).items[0].product, {
      id: sale,
      title: '—',
      images: [],
      unavailable: true,
    });
    console.log(
      '✓ Withdrawn order items use only their recorded titles and cover'
    );
    assert.equal(restored.imageUrl, '/original.png');
    // No second request is needed to prevent a stale preflight from
    // starting a payment. Change the listing just before the insert.
    const restoreSale = () =>
      update(sale, {
        title: 'Original ' + sale,
        stock: 4,
        active: true,
        eligibilityStatus: 'APPROVED',
      });
    await update(withdrawn, { active: true, title: 'Second public product' });
    assert.equal(
      (await add(post({ productId: withdrawn, quantity: 1 }))).status,
      200
    );
    for (const change of [
      { title: 'PRIVATE', eligibilityStatus: 'REVIEW' },
      { title: 'PRIVATE', eligibilityStatus: 'REJECTED' },
      { title: 'PRIVATE', active: false },
      { stock: 1 },
      { stock: 0 },
    ]) {
      await restoreSale();
      const pending = await (await checkout()).json();
      const { POST: start } = loadRoute<
        typeof import('../app/api/payments/create/route')
      >('app/api/payments/create/route.ts', {
        ...dependencies,
        '@/lib/payments': {
          getOfflinePaymentAdapter: () => ({
            ...OfflineAdapter,
            create: async (
              ...args: Parameters<typeof OfflineAdapter.create>
            ) => {
              await update(sale, change);
              return OfflineAdapter.create(...args);
            },
          }),
        },
      });
      const conflict = await start(post({ orderId: pending.id }));
      assert.equal(conflict.status, 409);
      const body = await conflict.json();
      assert.equal(body.redirectUrl, undefined);
      assert.equal(body.cartRestored, true);
      assert.equal(body.orderCanceled, true);
      assert.doesNotMatch(JSON.stringify(body), /PRIVATE/);
      assert.equal(await prisma.payment.count({ where: orderFilter }), 0);
      assert.deepEqual(
        (await read()).map(item => item.quantity).sort(),
        [1, 2]
      );
    }
    console.log(
      '✓ Withdrawal and stock loss after preflight cancel the unpaid order without transfer instructions'
    );

    // Reverse the race. Cancellation sees a withdrawal while the inserting
    // request owns the order lock. Approval is restored before it checks
    // the product, so the transfer wins and cancellation must leave it alone.
    await restoreSale();
    const next = await (await checkout()).json();
    const locked = Promise.withResolvers<void>();
    const cancelling = Promise.withResolvers<void>();
    const { POST: compete } = loadRoute<
      typeof import('../app/api/payments/create/route')
    >('app/api/payments/create/route.ts', {
      ...dependencies,
      '@/lib/payments': { getOfflinePaymentAdapter: () => OfflineAdapter },
      '@/lib/paymentsPreflight': {
        ...payment,
        async lockOrderProducts(
          ...args: Parameters<typeof payment.lockOrderProducts>
        ) {
          const rows = await payment.lockOrderProducts(...args);
          // A separate writer cannot take either product until commit.
          assert.equal(rows.length, 2);
          const unlocked = await prisma.$queryRaw`
            SELECT id FROM "Product" WHERE id IN (${sale}, ${withdrawn}) FOR UPDATE SKIP LOCKED
          `;
          assert.deepEqual(unlocked, []);
          return rows;
        },
        async lockPendingOrder(
          ...args: Parameters<typeof payment.lockPendingOrder>
        ) {
          const order = await payment.lockPendingOrder(...args);
          locked.resolve();
          await cancelling.promise;
          return order;
        },
        async cancelOrderAndRestoreCart(
          ...args: Parameters<typeof payment.cancelOrderAndRestoreCart>
        ) {
          await restoreSale();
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
      const queued = await prisma.job.findUniqueOrThrow({
        where: { dedupeKey: 'order_transfer:' + next.id + ':email' },
      });
      assert.deepEqual(queued.payload, {
        channel: 'email',
        event: 'order_transfer',
        orderId: next.id,
        locale: 'fa',
      });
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

    const deletedAssets: string[] = [];
    const assets = new Set<string>();
    const { userId: sellerUserId } =
      await prisma.sellerProfile.findUniqueOrThrow({
        where: { id: 'kk_local_shop' },
        select: { userId: true },
      });
    const cloudinary = loadRoute<typeof import('../lib/cloudinary')>(
      'lib/cloudinary.ts',
      {
        './deployment-policy': {
          isStagingDeployment: () => false,
          assertProviderAllowed() {},
        },
        cloudinary: {
          v2: {
            config() {},
            uploader: {
              async destroy(publicId: string, { type }: { type: string }) {
                const key = type + ':' + publicId;
                deletedAssets.push(key);
                return { result: assets.delete(key) ? 'ok' : 'not found' };
              },
            },
          },
        },
      }
    );
    const imageDelete = loadRoute<typeof import('../lib/product-image-delete')>(
      'lib/product-image-delete.ts',
      {
        './jobs/product-enqueue': productJobs,
        './cloudinary': cloudinary,
        './log': { log },
        './product-image-id': photoId,
      }
    );
    const sellerDependencies = {
      ...dependencies,
      '@/lib/auth': {
        auth: async () => ({
          user: { email: 'seller@kiarakraft.invalid', role: 'SELLER' },
        }),
      },
      '@/lib/deployment-policy': {},
      '@/lib/jobs/product-enqueue': productJobs,
      '@/lib/jobs/schedule': { scheduleDueJobs() {} },
      '@/lib/product-image-delete': imageDelete,
      '@/lib/product-image-input': {},
      '@/lib/product-fields': await import('../lib/product-fields'),
      '@/lib/product-image-publish': {},
    };
    const { DELETE: deleteViaApi } = loadRoute<
      typeof import('../app/api/seller/products/[id]/images/[imageId]/route')
    >(
      'app/api/seller/products/[id]/images/[imageId]/route.ts',
      sellerDependencies
    );
    const deleteGalleryCover = (id: string, imageId: string) =>
      deleteViaApi(
        new NextRequest('http://127.0.0.1/api/synthetic', { method: 'DELETE' }),
        { params: Promise.resolve({ id, imageId }) }
      );

    for (const snapshot of [
      'wishlist',
      'cart',
      'order',
      'shared',
      'foreign-owner',
      'none',
      'missing-original',
      'legacy',
    ] as const) {
      const publicId =
        snapshot === 'legacy'
          ? `kiarakraft/products/${withdrawn}/legacy-photo`
          : photoId.productPhotoOwnerPrefix(
              snapshot === 'foreign-owner' ? 'other-seller-user' : sellerUserId
            ) + randomUUID();
      const url = `https://res.cloudinary.com/synthetic/image/upload/v2/${publicId}.png`;
      const snapshotUrl =
        snapshot === 'order'
          ? url.replace('/upload/', '/upload/s--test_-id--/c_limit,w_400/')
          : url;
      const publicCopy = 'upload:' + publicId;
      const originalCopy = 'authenticated:' + publicId;
      const hasOriginal =
        snapshot !== 'legacy' && snapshot !== 'missing-original';
      assets.add(publicCopy);
      if (hasOriginal) assets.add(originalCopy);
      await update(withdrawn, { eligibilityStatus: 'APPROVED', stock: 4 });
      const cover = await prisma.listingImage.create({
        data: { productId: withdrawn, url: snapshotUrl, sortOrder: -100 },
      });
      if (snapshot === 'wishlist') {
        assert.equal(
          (await toggleWishlistAction(withdrawn)).isInWishlist,
          true
        );
        // The delivery version can change while the asset ID stays the same.
        await prisma.listingImage.update({
          where: { id: cover.id },
          data: { url: url.replace('/v2/', '/v3/') },
        });
      }
      if (snapshot === 'cart' || snapshot === 'order') {
        assert.equal(
          (await add(post({ productId: withdrawn, quantity: 1 }))).status,
          200
        );
      }
      const shared =
        snapshot === 'shared'
          ? await prisma.listingImage.create({
              data: {
                productId: sale,
                url: url.replace('/v2/', '/v3/'),
                sortOrder: 100,
              },
            })
          : undefined;
      let savedOrderId: string | undefined;
      if (snapshot === 'order') {
        const [legacyLine] = await read();
        const result = await checkout([legacyLine.id]);
        assert.equal(result.status, 200);
        const legacyOrder = await result.json();
        assert.equal(legacyOrder.totalToman, 9999);
        savedOrderId = legacyOrder.id;
        await prisma.listingImage.update({
          where: { id: cover.id },
          data: { url },
        });
      }
      if (snapshot === 'wishlist') {
        // Even two listings owned by this seller cannot exchange image IDs.
        assert.equal((await deleteGalleryCover(sale, cover.id)).status, 404);
        assert.deepEqual(deletedAssets, []);
      }
      const response = await deleteGalleryCover(withdrawn, cover.id);
      assert.equal(response.status, 200);
      const result = await response.json();
      assert.equal(result.success, true);
      const shouldDelete =
        snapshot === 'none' ||
        snapshot === 'missing-original' ||
        snapshot === 'legacy';
      assert.equal(result.cloudDeleted, shouldDelete);
      assert.deepEqual(
        deletedAssets.splice(0),
        shouldDelete
          ? snapshot === 'legacy'
            ? [publicCopy]
            : [publicCopy, originalCopy]
          : []
      );
      assert.equal(assets.has(publicCopy), !shouldDelete);
      assert.equal(assets.has(originalCopy), hasOriginal && !shouldDelete);
      assert.equal(
        await prisma.listingImage.count({ where: { id: cover.id } }),
        0
      );
      if (shared)
        await prisma.listingImage.delete({ where: { id: shared.id } });

      if (snapshot === 'wishlist') {
        const entry = (await getUserWishlist()).find(
          item => item.productId === withdrawn
        );
        assert.ok(entry?.unavailable);
        assert.equal(entry.imageUrl, url);
        revalidated.length = 0;
        assert.equal(
          (await toggleWishlistAction(withdrawn)).isInWishlist,
          false
        );
        assert.deepEqual(revalidated.splice(0), [
          ['/[locale]/account/wishlist', 'page'],
        ]);
      }
      if (snapshot === 'cart') {
        const [entry] = await read();
        assert.ok(entry.unavailable);
        assert.equal(entry.imageUrl, url);
        assert.equal(
          (
            await remove(new NextRequest('http://127.0.0.1/api/cart/item'), {
              params: Promise.resolve({ id: entry.id }),
            })
          ).status,
          200
        );
      }
      if (savedOrderId) {
        const response = await receipt(
          new NextRequest('http://127.0.0.1/api/synthetic'),
          {
            params: Promise.resolve({ id: savedOrderId }),
          }
        );
        assert.equal(response.status, 200);
        assert.equal(
          (await response.json()).items[0].product.images[0].url,
          snapshotUrl
        );
      }
    }
    console.log(
      '✓ Gallery deletion removes owned photo pairs and preserves foreign photos, shared covers, and signed order snapshots'
    );
  } finally {
    const owned = await prisma.order.findMany({
      where: { userId: id },
      select: { id: true },
    });
    await prisma.job.deleteMany({
      where: {
        dedupeKey: {
          in: owned.map(({ id }) => 'order_transfer:' + id + ':email'),
        },
      },
    });
    await prisma.event.deleteMany({ where: { actorId: id } });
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
    await prisma.productTranslation.deleteMany({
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
