import * as methods from '../lib/payments/methods';
import * as listingTitle from '../lib/listing-title';
import { isPublicProduct } from '../lib/public-product';
import * as jsonInput from '../lib/json-input';
import assert from 'node:assert/strict';
import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { loadRoute } from './helpers/load-route';
import { publicProductSelect } from '../lib/public-product';
import * as orderRead from '../lib/order-read';
import * as returnEligibility from '../lib/return-eligibility';
import * as sellerProfileRead from '../lib/seller-profile-read';

type Handler = (
  request: NextRequest,
  context: { params: Promise<{ id: string }> }
) => Promise<Response>;

async function run() {
  const buyer = { id: 'buyer', email: 'buyer@example.invalid', role: 'BUYER' };
  let signedIn = true;
  let role = buyer.role;
  const auth = async () => (signedIn ? { user: { ...buyer, role } } : null);
  const createdAt = new Date('2026-05-01T12:00:00Z');
  const updatedAt = new Date('2026-05-02T12:00:00Z');
  const operator = 'private-operator@example.invalid';
  const shipping = {
    id: 'private-shipment-id',
    orderId: 'owned-order',
    method: 'STANDARD',
    status: 'SHIPPED',
    priceToman: 10_000,
    trackingNo: 'TRACK-123',
    createdAt,
    updatedAt,
    history: {
      notes: 'private-outer-note',
      events: [
        null,
        {
          status: 'PROCESSING',
          timestamp: createdAt.toISOString(),
          updatedBy: operator,
        },
        { status: 'DELIVERED', timestamp: 'private-unparseable-time' },
        { status: operator, timestamp: updatedAt.toISOString() },
        {
          status: 'SHIPPED',
          timestamp: '2026-05-02T16:00:00+04:00',
          trackingNo: 'TRACK-123',
          updatedBy: operator,
          notes: 'private-warehouse-note',
          arbitrary: { email: operator },
        },
        {
          kind: 'metadata',
          status: 'SHIPPED',
          timestamp: '2026-05-03T12:00:00.000Z',
          trackingNo: 'TRACK-METADATA-ONLY',
          notes: 'private-later-tracking-edit',
        },
      ],
    },
  };
  const expectedShipping = {
    method: 'STANDARD',
    status: 'SHIPPED',
    priceToman: 10_000,
    trackingNo: 'TRACK-123',
    createdAt: createdAt.toISOString(),
    updatedAt: updatedAt.toISOString(),
    history: {
      events: [
        { status: 'PROCESSING', timestamp: createdAt.toISOString() },
        {
          status: 'SHIPPED',
          timestamp: updatedAt.toISOString(),
          trackingNo: 'TRACK-123',
        },
      ],
    },
  } satisfies orderRead.BuyerShipping;
  const address = {
    id: 'owned-address',
    userId: buyer.id,
    fullName: 'Synthetic recipient',
    phone: '000',
    line1: 'Synthetic delivery address',
    line2: null,
    city: 'Synthetic city',
    province: 'Synthetic province',
    postal: '00000',
    country: 'IR',
  };
  const item = {
    id: 'owned-item',
    quantity: 2,
    unitPriceToman: 250_000,
    product: {
      id: 'synthetic-product',
      title: 'Ceramic bowl',
      eligibilityStatus: 'APPROVED',
      active: true,
      isTest: false,
      translations: [],
      seller: { verified: true },
      slug: 'ceramic-bowl',
    },
  };
  const receipt = {
    id: 'owned-order',
    status: 'SHIPPED',
    totalToman: 510_000,
    items: [item],
    shipping,
  };
  const laterOrderTime = '2026-05-04T12:00:00.000Z';
  assert.deepEqual(
    orderRead.buyerShippingTimeline(expectedShipping, {
      status: 'SHIPPED',
      updatedAt: laterOrderTime,
    }),
    expectedShipping.history.events,
    'An existing fact takes precedence over mutable delivery metadata'
  );
  const legacyShipment = {
    ...expectedShipping,
    status: 'DELIVERED',
    history: null,
    updatedAt: '2026-05-05T12:00:00.000Z',
  };
  const prepared = {
    status: 'PROCESSING',
    timestamp: expectedShipping.createdAt,
  };
  assert.deepEqual(
    orderRead.buyerShippingTimeline(legacyShipment, {
      status: 'DELIVERED',
      updatedAt: laterOrderTime,
    }),
    [
      prepared,
      {
        status: 'DELIVERED',
        timestamp: laterOrderTime,
        trackingNo: 'TRACK-123',
      },
    ]
  );
  assert.deepEqual(
    orderRead.buyerShippingTimeline(legacyShipment, {
      status: 'PAID',
      updatedAt: laterOrderTime,
    }),
    [prepared],
    'Disagreeing legacy rows cannot establish a dated phase'
  );
  assert.deepEqual(
    orderRead.buyerShippingTimeline(
      { ...legacyShipment, createdAt: legacyShipment.updatedAt },
      { status: 'DELIVERED', updatedAt: laterOrderTime }
    ),
    [
      {
        status: 'DELIVERED',
        timestamp: laterOrderTime,
        trackingNo: 'TRACK-123',
      },
    ],
    'A catch-up shipment must not appear to prepare an already delivered order'
  );
  const now = Date.now();
  const day = 24 * 60 * 60 * 1000;
  const paidReceipt = {
    ...receipt,
    createdAt: new Date(now - 40 * day),
    updatedAt,
    payment: {
      status: 'PAID',
      providerReference: 'private-provider-reference',
    },
  };
  const delivered = { ...paidReceipt, status: 'DELIVERED' };

  // Delivery at 23:55 on January 2 in Tehran. Day 31 begins at the
  // following UTC instant, not 30 or 31 elapsed 24-hour periods.
  const deliveryTime = '2026-01-02T20:25:00Z';
  const day31 = Date.parse('2026-02-01T20:30:00Z');
  const transition = { status: 'DELIVERED', kind: 'transition' };
  const recorded = {
    ...delivered,
    createdAt: new Date('2026-01-01T10:00:00Z'),
    updatedAt: new Date(day31),
    shipping: {
      history: {
        events: [
          { ...transition, timestamp: '2026-01-20T12:00:00Z' },
          { ...transition, timestamp: deliveryTime },
          {
            ...transition,
            kind: 'metadata',
            timestamp: '2026-01-01T12:00:00Z',
          },
        ],
      },
    },
  };
  assert.equal(
    returnEligibility.returnIneligibility(recorded, day31 - 1),
    null
  );
  assert.equal(
    returnEligibility.returnIneligibility(recorded, day31),
    'expired',
    'Later tracking, delivery entries and order updates never restart the clock'
  );
  assert.equal(
    returnEligibility.returnIneligibility(
      recorded,
      Date.parse(deliveryTime) - 1
    ),
    'delivery_unconfirmed'
  );
  assert.equal(
    returnEligibility.returnIneligibility(recorded, Date.parse(deliveryTime)),
    null
  );
  const reviewEnd = Date.parse(deliveryTime) + 90 * 86_400_000;
  assert.equal(
    returnEligibility.reviewWindow(recorded, reviewEnd - 1).state,
    'open'
  );
  assert.deepEqual(returnEligibility.reviewWindow(recorded, reviewEnd), {
    state: 'expired',
    end: new Date(reviewEnd),
  });
  const legacyEnd = delivered.updatedAt.getTime() + 91 * 86_400_000;
  assert.equal(
    returnEligibility.reviewWindow(delivered, legacyEnd - 1).state,
    'open'
  );
  assert.equal(
    returnEligibility.reviewWindow(delivered, legacyEnd).state,
    'expired'
  );
  const legacySeller = {
    ...recorded,
    shipping: {
      history: {
        events: [
          {
            status: 'DELIVERED',
            updatedBy: 'SELLER',
            timestamp: '2026-01-02T23:55:00+03:30',
          },
        ],
      },
    },
  };
  assert.equal(
    returnEligibility.returnIneligibility(legacySeller, day31 - 1),
    null
  );
  assert.equal(
    returnEligibility.returnIneligibility(legacySeller, day31),
    'expired'
  );

  const unconfirmed = {
    ...recorded,
    shipping: {
      history: {
        events: [
          null,
          [],
          { status: 'DELIVERED', updatedBy: 'ADMIN', timestamp: deliveryTime },
          { status: 'DELIVERED', timestamp: deliveryTime },
          { ...transition, kind: 'legacy-inferred', timestamp: deliveryTime },
          { ...transition, kind: 'metadata', timestamp: deliveryTime },
          { ...transition, timestamp: '2026-01-02T20:25:00' },
          { ...transition, timestamp: '2026-01-02T24:00:00Z' },
          { ...transition, timestamp: '2025-12-31T12:00:00Z' },
          { ...transition, timestamp: '2026-02-30T12:00:00Z' },
          { ...transition, timestamp: '2027-01-03T12:00:00Z' },
        ],
      },
    },
  };
  assert.equal(
    returnEligibility.returnIneligibility(
      unconfirmed,
      Date.parse('2026-03-05T10:00:00Z')
    ),
    'delivery_unconfirmed'
  );
  assert.equal(
    returnEligibility.returnIneligibility(
      { ...recorded, shipping: null },
      day31
    ),
    'delivery_unconfirmed'
  );
  assert.equal(
    returnEligibility.returnIneligibility({ ...delivered, payment: null }),
    'unpaid'
  );
  assert.equal(
    returnEligibility.returnIneligibility(paidReceipt),
    'undelivered'
  );

  const requestedItem = {
    ...item,
    id: 'requested-item',
    returnRequest: { id: 'private-return-id', notes: 'private-review-notes' },
  };
  let lookupCount = 0;
  const orderRoute = loadRoute<{ GET: Handler }>(
    'app/api/orders/[id]/route.ts',
    {
      '@/lib/payments/methods': methods,
      'next/server': { NextResponse },
      '@/lib/auth': { auth },
      '@/lib/public-product': { publicProductSelect, isPublicProduct },
      '@/lib/listing-title': listingTitle,
      '@/lib/order-read': orderRead,
      '@/lib/return-eligibility': returnEligibility,
      '@/lib/prisma': {
        prisma: {
          user: { findUnique: async () => ({ id: 'buyer' }) },
          async $transaction(
            read: (tx: unknown) => Promise<unknown>,
            options: { isolationLevel: string }
          ) {
            assert.equal(options.isolationLevel, 'RepeatableRead');
            return read(this);
          },
          order: {
            findFirst: async (query: {
              where: { id: string; userId: string };
              select: {
                shipping: { select: unknown };
                payment: { select: unknown };
                items: {
                  include: {
                    product: { select: unknown };
                    returnRequest: { select: unknown };
                  };
                };
              };
            }) => {
              lookupCount++;
              assert.equal(query.where.userId, 'buyer');
              assert.deepEqual(
                { ...(query.select.payment.select as object) },
                {
                  status: true,
                }
              );
              assert.deepEqual(
                {
                  ...(query.select.items.include.returnRequest
                    .select as object),
                },
                { id: true }
              );
              assert.equal(
                query.select.shipping.select,
                orderRead.buyerShippingSelect
              );
              assert.equal(
                query.select.items.include.product.select,
                publicProductSelect
              );
              assert.equal(
                'nationalIdHash' in publicProductSelect.seller.select,
                false
              );
              assert.ok(
                query.where.id,
                'A promised route ID must not be silently omitted'
              );
              if (query.where.id === 'owned-order')
                return { ...paidReceipt, address };
              if (query.where.id === 'legacy-order') {
                return {
                  ...paidReceipt,
                  id: 'legacy-order',
                  address,
                  shipping: { ...shipping, history: { events: [null, []] } },
                };
              }
              if (query.where.id === 'unshipped-order') {
                return {
                  ...paidReceipt,
                  id: 'unshipped-order',
                  address,
                  shipping: null,
                };
              }
              if (
                query.where.id === 'eligible-order' ||
                query.where.id === 'expired-order'
              ) {
                const eligible = query.where.id === 'eligible-order';
                return {
                  ...delivered,
                  id: query.where.id,
                  address,
                  updatedAt: new Date(now),
                  shipping: {
                    ...shipping,
                    history: {
                      events: [
                        {
                          ...transition,
                          timestamp: new Date(
                            now - (eligible ? day : 32 * day)
                          ).toISOString(),
                        },
                      ],
                    },
                  },
                  ...(eligible && { items: [item, requestedItem] }),
                };
              }
              if (query.where.id === 'unconfirmed-delivery')
                return {
                  ...delivered,
                  id: query.where.id,
                  address,
                  updatedAt: new Date(now),
                  shipping: {
                    ...shipping,
                    history: {
                      events: [
                        {
                          status: 'DELIVERED',
                          updatedBy: 'ADMIN',
                          timestamp: new Date(now - day).toISOString(),
                        },
                      ],
                    },
                  },
                  items: [requestedItem],
                };
              return null;
            },
          },
        },
      },
    }
  );
  for (const [id, status] of [
    ['owned-order', 200],
    ['legacy-order', 200],
    ['unshipped-order', 200],
    ['eligible-order', 200],
    ['expired-order', 200],
    ['unconfirmed-delivery', 200],
    ['other-order', 404],
  ] as const) {
    const response = await orderRoute.GET(
      new NextRequest('http://127.0.0.1/api/orders/' + id),
      { params: Promise.resolve({ id }) }
    );
    assert.equal(response.status, status);
    if (status !== 200) continue;
    assert.match(
      response.headers.get('cache-control') || '',
      /private, no-store/
    );
    const payload = await response.json();
    assert.deepEqual(payload.address, address);
    const returnEligible = id === 'eligible-order';
    assert.equal(payload.returnEligible, returnEligible);
    assert.equal(payload.returnNeedsSupport, id === 'unconfirmed-delivery');
    assert.equal('payment' in payload, false);
    assert.deepEqual(
      payload.items,
      returnEligible
        ? [
            { ...item, returnEligible: true },
            { ...item, id: requestedItem.id, returnEligible: false },
          ]
        : [
            {
              ...item,
              ...(id === 'unconfirmed-delivery' && { id: requestedItem.id }),
              returnEligible: false,
            },
          ]
    );
    assert.equal(payload.totalToman, receipt.totalToman);
    if (id === 'owned-order')
      assert.deepEqual(payload.shipping, expectedShipping);
    if (id === 'legacy-order')
      assert.deepEqual(payload.shipping, {
        ...expectedShipping,
        history: null,
      });
    if (id === 'unshipped-order') assert.equal(payload.shipping, null);
  }
  signedIn = false;
  assert.equal(
    (
      await orderRoute.GET(
        new NextRequest('http://127.0.0.1/api/orders/owned-order'),
        { params: Promise.resolve({ id: 'owned-order' }) }
      )
    ).status,
    401
  );
  assert.equal(lookupCount, 7);
  signedIn = true;

  const hidden = {
    ...item.product,
    title: 'Hidden live title',
    slug: 'hidden-live-slug',
    seller: { verified: false },
  };
  const savedItem = { id: 'past-item', snapshotTitle: 'Recorded bowl' };
  const review = { id: 'own-review', body: 'Buyer-authored review' };
  const wishlistItem = {
    id: 'own-wishlist',
    unavailable: false,
    product: { title: item.product.title, slug: item.product.slug },
  };
  const returnRequest = {
    id: 'own-return',
    reason: 'Buyer-authored return reason',
  };
  const sellerProduct = {
    id: 'owned-product',
    attributes: [{ key: 'MATERIAL', value: 'Clay' }],
    title: 'Handmade bowl',
    slug: 'handmade-bowl',
    priceToman: 250_000,
    stock: 2,
    active: true,
    createdAt: createdAt.toISOString(),
  };
  // Makers get their own listings in full before publication too.
  const unpublished = {
    ...sellerProduct,
    id: 'not-public',
    title: 'Own unpublished bowl',
    active: false,
  };
  const sellerProfile = {
    id: 'owned-profile',
    userId: buyer.id,
    shopName: 'Synthetic shop',
    phone: '000',
    verified: true,
    verifiedAt: updatedAt.toISOString(),
  };
  const storedProfile = {
    ...sellerProfile,
    docsFolder: 'private-seller-document-folder',
    nationalIdHash: 'private-identity-fingerprint',
    verificationNotes: 'private-review-notes',
    refusedAt: 'private-refusal-time',
    verifiedBy: operator,
  };
  let sellerProfileLookups = 0;
  const sellerDraft = {
    id: 'own-draft',
    productId: null,
    name: 'Bowl',
    description: 'Blue glaze',
    photos: [],
    content: { titleEn: 'Blue bowl' },
    model: 'synthetic',
    promptVersion: 'v1',
    createdAt: createdAt.toISOString(),
    savedAt: null,
    outcomes: null,
  };
  const ownRows =
    <T>(rows: T[]) =>
    async ({ where }: { where: { userId: string } }) => {
      assert.equal(where.userId, buyer.id);
      return rows;
    };
  const accountEvent = {
    type: 'ORDER_PLACED',
    occurredAt: createdAt.toISOString(),
    locale: 'fa',
    productId: null,
    orderId: receipt.id,
  };
  const exportRoute = loadRoute<{ GET: () => Promise<Response> }>(
    'app/api/account/data/export/route.ts',
    {
      'next/server': { NextResponse },
      '@/lib/auth': { auth },
      '@/lib/order-read': orderRead,
      '@/lib/seller-profile-read': sellerProfileRead,
      '@/lib/public-product': { isPublicProduct },
      '@/lib/wishlist': {
        readWishlist: async (_db: unknown, userId: string) => {
          assert.equal(userId, buyer.id);
          return [wishlistItem];
        },
      },
      '@/lib/db': {
        db: {
          user: {
            findUnique: async ({ where }: { where: { id: string } }) => {
              assert.equal(where.id, buyer.id);
              return { ...buyer, role };
            },
          },
          event: {
            findMany: async ({
              where,
              select,
            }: {
              where: { actorId: string };
              select: Record<string, boolean>;
            }) => {
              assert.deepEqual(Object.entries(where), [['actorId', buyer.id]]);
              assert.deepEqual(
                Object.entries(select).sort(),
                Object.keys(accountEvent)
                  .sort()
                  .map(key => [key, true])
              );
              return [accountEvent];
            },
          },
          address: { findMany: ownRows([address]) },
          order: {
            findMany: async (
              query: Parameters<ReturnType<typeof ownRows>>[0] & {
                select: { shipping: { select: unknown } };
              }
            ) => {
              assert.equal(
                query.select.shipping.select,
                orderRead.buyerShippingSelect
              );
              return ownRows([
                {
                  ...receipt,
                  items: [item, { ...savedItem, product: hidden }],
                },
              ])(query);
            },
          },
          review: { findMany: ownRows([{ ...review, product: hidden }]) },
          returnRequest: {
            findMany: ownRows([
              {
                ...returnRequest,
                orderItem: { ...savedItem, product: hidden },
              },
            ]),
          },
          sellerProfile: {
            findUnique: async ({
              where,
              select: { products, listingDrafts, ...profileSelect },
            }: {
              where: { userId: string };
              select: Record<
                string,
                boolean | { select: Record<string, unknown> }
              > & {
                products: { select: Record<string, unknown> };
                listingDrafts: { select: Record<string, unknown> };
              };
            }) => {
              sellerProfileLookups++;
              assert.equal(where.userId, buyer.id);
              assert.deepEqual(
                Object.entries(listingDrafts.select).sort(),
                Object.keys(sellerDraft)
                  .sort()
                  .map(key => [key, true])
              );
              assert.deepEqual(
                Object.entries(profileSelect).sort(),
                Object.entries(sellerProfileRead.sellerSelfProfileSelect).sort()
              );
              assert.deepEqual(
                Object.entries(structuredClone(products.select)).sort(),
                Object.keys(sellerProduct)
                  .sort()
                  .map(key => [
                    key,
                    key === 'attributes'
                      ? { select: { key: true, value: true } }
                      : true,
                  ])
              );
              return {
                ...Object.fromEntries(
                  Object.entries(storedProfile).filter(
                    ([key]) => profileSelect[key]
                  )
                ),
                products: [sellerProduct, unpublished],
                listingDrafts: [sellerDraft],
              };
            },
          },
        },
      },
    }
  );
  const response = await exportRoute.GET();
  assert.equal(response.status, 200);
  assert.match(
    response.headers.get('content-disposition') || '',
    /^attachment; filename="kiarakraft-data-export-\d+\.json"$/
  );
  assert.match(response.headers.get('cache-control') || '', /no-store/);
  const download = await response.json();
  assert.doesNotMatch(
    JSON.stringify(download),
    /Hidden live title|hidden-live-slug/
  );
  assert.deepEqual(download.personalInfo, buyer);
  assert.deepEqual(download.events, [accountEvent]);
  assert.match(download.exportInfo.dataScope, /events/i);
  assert.doesNotMatch(download.exportInfo.dataScope, /complete/i);
  assert.deepEqual(download.addresses, [address]);
  assert.deepEqual(download.orderHistory, {
    orders: [
      {
        ...receipt,
        items: [{ ...item, product: wishlistItem.product }, savedItem],
        shipping: expectedShipping,
      },
    ],
    totalOrders: 1,
    totalSpent: receipt.totalToman,
  });
  assert.deepEqual(download.reviews.reviews, [review]);
  assert.deepEqual(download.wishlist.items, [wishlistItem]);
  assert.deepEqual(download.returns.requests, [
    { ...returnRequest, orderItem: savedItem },
  ]);
  assert.equal(Object.hasOwn(download, 'sellerData'), false);
  assert.equal(sellerProfileLookups, 0);
  role = 'SELLER';
  const sellerExport = await exportRoute.GET();
  assert.equal(sellerExport.status, 200);
  const sellerDownload = await sellerExport.json();
  assert.deepEqual(sellerDownload.sellerData, {
    profile: {
      ...sellerProfile,
      products: [sellerProduct, unpublished],
      listingDrafts: [sellerDraft],
    },
    totalProducts: 2,
  });
  assert.equal(sellerProfileLookups, 1);
  role = buyer.role;
  signedIn = false;
  assert.equal((await exportRoute.GET()).status, 401);
  signedIn = true;

  let mutations = 0;
  let orderCount = 0;
  let resets = 0;
  const locked = Promise.withResolvers<void>();
  const committed = Promise.withResolvers<void>();
  let waitForOrder = false;
  const addressRoute = loadRoute<{ PUT: Handler; DELETE: Handler }>(
    'app/api/addresses/[id]/route.ts',
    {
      '@/lib/json-input': jsonInput,
      'next/server': { NextResponse },
      '@/lib/auth': { auth },
      '@/lib/csrf': { withCSRF: (handler: Handler) => handler },
      zod: { z },
      '@/lib/db': {
        prisma: {
          async $transaction(run: (tx: unknown) => Promise<unknown>) {
            return run(this);
          },
          async $queryRaw(sql: TemplateStringsArray, ...values: string[]) {
            if (sql.join('').includes('FROM "User"')) {
              assert.match(sql.join(''), /FOR NO KEY UPDATE/);
              assert.deepEqual(values, ['buyer']);
              return [{ id: buyer.id }];
            }
            assert.match(
              sql.join(''),
              /FROM "Address".*"userId".*\s+FOR UPDATE/
            );
            assert.equal(values[1], buyer.id);
            assert.ok(
              values[0],
              'Ownership checks must retain the promised route ID'
            );
            if (waitForOrder) {
              locked.resolve();
              await committed.promise;
            }
            return values[0] === address.id ? [address] : [];
          },
          address: {
            findFirst: async ({
              where,
            }: {
              where: { id: string; userId: string };
            }) => {
              assert.equal(where.userId, 'buyer');
              assert.ok(
                where.id,
                'Ownership checks must retain the promised route ID'
              );
              return where.id === 'owned-address' ? { id: where.id } : null;
            },
            updateMany: async () => {
              resets++;
            },
            update: async ({ where }: { where: { id: string } }) => {
              assert.equal(where.id, 'owned-address');
              mutations++;
              return { id: where.id };
            },
            delete: async ({ where }: { where: { id: string } }) => {
              assert.equal(where.id, 'owned-address');
              mutations++;
            },
          },
          order: {
            count: async ({ where }: { where: { addressId: string } }) => {
              assert.equal(where.addressId, 'owned-address');
              return orderCount;
            },
          },
        },
      },
    }
  );
  for (const method of ['PUT', 'DELETE'] as const) {
    for (const [id, status] of [
      ['other-address', 404],
      ['owned-address', 200],
    ] as const) {
      const response = await addressRoute[method](
        new NextRequest(`http://127.0.0.1/api/addresses/${id}`, {
          method,
          ...(method === 'PUT'
            ? {
                body: JSON.stringify({
                  fullName: 'Synthetic',
                  phone: '000',
                  country: 'IR',
                  province: 'Synthetic',
                  city: 'Synthetic',
                  line1: 'Synthetic',
                }),
              }
            : {}),
        }),
        { params: Promise.resolve({ id }) }
      );
      assert.equal(response.status, status);
    }
  }
  assert.equal(mutations, 2, 'Other-account addresses must never be mutated');
  const edit = (data: object) =>
    addressRoute.PUT(
      new NextRequest('http://127.0.0.1/api/addresses/' + address.id, {
        method: 'PUT',
        body: JSON.stringify(data),
      }),
      { params: Promise.resolve({ id: address.id }) }
    );
  // A waiting PUT must check order usage after acquiring its lock.
  waitForOrder = true;
  const pending = edit({ ...address, line1: 'Racing edit', isDefault: true });
  await Promise.race([
    locked.promise,
    pending.then(() => assert.fail('PUT did not wait for the lock')),
  ]);
  orderCount = 1;
  committed.resolve();
  assert.equal((await pending).status, 409);
  waitForOrder = false;
  const refused = await edit({
    ...address,
    postal: 'Changed',
    isDefault: true,
  });
  assert.equal(refused.status, 409);
  assert.equal(typeof (await refused.json()).error, 'string');
  assert.equal(mutations, 2);
  assert.equal(resets, 0);
  assert.equal((await edit({ isDefault: true })).status, 200);
  assert.equal((await edit({ ...address, isDefault: false })).status, 200);
  assert.equal(resets, 1);
  assert.equal(mutations, 4);
  console.log(
    '✓ Promised order/address parameters retain ownership and safe projection'
  );
}
run().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
