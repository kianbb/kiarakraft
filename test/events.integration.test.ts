import '../scripts/dev/guard-test.mjs';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { prisma } from '../lib/prisma';
import * as events from '../lib/events';
import * as jsonInput from '../lib/json-input';
import * as publicProduct from '../lib/public-product';
import * as atomicRateLimit from '../lib/rateLimit-atomic';
import { loadRoute } from './helpers/load-route';

async function run() {
  const prefix = 'event-test-' + randomUUID();
  const sellerId = 'kk_local_shop';
  const productId = prefix + '-view';
  const secondProductId = prefix + '-other';
  const sessionId = randomUUID();
  const secondSessionId = randomUUID();
  const ingressKey = prefix + '-ingress';
  const ingressLimit = 120;
  const firstViewKey = events.productViewWindowKey(productId, sessionId);
  const keys = [
    ingressKey,
    firstViewKey,
    events.productViewWindowKey(productId, secondSessionId),
    events.productViewWindowKey(secondProductId, sessionId),
  ];
  const where = { productId: { startsWith: prefix } };
  const viewCount = async (id = productId) =>
    (
      await prisma.productViewDaily.aggregate({
        where: { productId: id },
        _sum: { count: true },
      })
    )._sum.count ?? 0;
  const fillerPrefix = 'events:view:' + prefix;

  try {
    const createListing = (id: string) =>
      prisma.$transaction(async tx => {
        await tx.$executeRaw`SET LOCAL TIME ZONE 'Pacific/Kiritimati'`;
        await tx.product.create({
          data: {
            id,
            slug: id,
            sellerId,
            title: 'Synthetic listing',
            description: 'Synthetic description',
            priceToman: 1200,
            eligibilityStatus: 'APPROVED',
          },
        });
        await events.recordEvent(tx, {
          type: 'LISTING_CREATED',
          actorRole: 'SELLER',
          actorId: 'kk_local_seller',
          productId: id,
          sellerId,
        });
        assert.equal(await tx.event.count({ where: { productId: id } }), 1);
        if (id !== productId && id !== secondProductId)
          throw new Error('synthetic transaction failure');
      });
    const rolledBackId = prefix + '-rollback';
    await assert.rejects(
      createListing(rolledBackId),
      /synthetic transaction failure/
    );
    assert.equal(
      await prisma.product.count({ where: { id: rolledBackId } }),
      0
    );
    assert.equal(
      await prisma.event.count({ where: { productId: rolledBackId } }),
      0
    );
    await createListing(productId);
    await createListing(secondProductId);
    assert.equal(await prisma.product.count({ where: { id: productId } }), 1);
    const created = await prisma.event.findFirstOrThrow({
      where: { productId },
    });
    assert.ok(Math.abs(created.occurredAt.getTime() - Date.now()) < 10_000);

    let clock = 0;
    let limiterCalls = 0;
    const callbacks: Array<() => Promise<void>> = [];
    const view = loadRoute<typeof import('../app/api/products/views/route')>(
      'app/api/products/views/route.ts',
      {
        'next/server': {
          after: (fn: () => Promise<void>) => callbacks.push(fn),
        },
        '@/lib/events': events,
        '@/lib/json-input': jsonInput,
        '@/lib/prisma': { prisma },
        '@/lib/public-product': publicProduct,
        '@/lib/rateLimit-atomic': {
          ...atomicRateLimit,
          createAtomicRateLimiter(
            config: Parameters<
              typeof atomicRateLimit.createAtomicRateLimiter
            >[0]
          ) {
            assert.equal(config.maxRequests, ingressLimit);
            assert.equal(config.failClosed, true);
            for (const forwardedFor of ['192.0.2.1', '192.0.2.2']) {
              const request = new Request(
                'http://local.invalid/api/products/views',
                {
                  headers: { 'x-forwarded-for': forwardedFor },
                }
              );
              assert.equal(
                config.keyGenerator?.(request),
                'events:view-ingress'
              );
            }
            const admit = atomicRateLimit.createAtomicRateLimiter({
              ...config,
              keyGenerator: () => ingressKey,
            });
            return (request: Request) => {
              limiterCalls++;
              return admit(request);
            };
          },
        },
      },
      { globals: { Response, performance: { now: () => clock } } }
    );
    const beacon = (
      body: object,
      agent = 'Mozilla/5.0 Firefox/144.0',
      site = 'same-origin'
    ) =>
      view.POST(
        new Request('http://127.0.0.1/api/products/views', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'User-Agent': agent,
            'Sec-Fetch-Site': site,
            Cookie: 'synthetic-deployment-protection=pass',
          },
          body: JSON.stringify(body),
        })
      );
    const firstView = { productId, sessionId, locale: 'fa' } as const;
    assert.equal((await beacon(firstView, 'Googlebot')).status, 204);
    assert.equal(
      (await beacon(firstView, undefined, 'cross-site')).status,
      403
    );
    assert.equal(
      (await beacon({ ...firstView, sessionId: 'not-a-uuid' })).status,
      400
    );
    assert.equal(callbacks.length, 0);
    assert.equal((await beacon(firstView)).status, 204);
    assert.equal((await beacon({ ...firstView, locale: 'en' })).status, 204);
    assert.equal(await viewCount(), 0);
    await Promise.all(callbacks.splice(0).map(callback => callback()));
    assert.equal(await viewCount(), 1);

    assert.equal(await prisma.event.count({ where: { productId } }), 1);
    const first = await prisma.productViewDaily.findFirstOrThrow({
      where: { productId },
    });
    const window = await prisma.rateLimit.findUniqueOrThrow({
      where: { identifier: firstViewKey },
    });
    assert.equal(
      window.resetTime.getTime() - window.updatedAt.getTime(),
      3_600_000
    );
    assert.equal(
      first.day.toISOString().slice(0, 10),
      window.updatedAt.toISOString().slice(0, 10)
    );

    assert.equal(
      (await beacon({ ...firstView, productId: secondProductId })).status,
      204
    );
    assert.equal(
      (await beacon({ ...firstView, sessionId: secondSessionId })).status,
      204
    );
    assert.equal(
      (await beacon({ ...firstView, productId: rolledBackId })).status,
      204
    );
    await Promise.all(callbacks.splice(0).map(callback => callback()));
    assert.equal(await viewCount(), 2);
    assert.equal(await viewCount(secondProductId), 1);
    assert.equal(await viewCount(rolledBackId), 0);
    assert.equal(
      await prisma.productViewDaily.count({ where: { productId } }),
      1
    );

    await prisma.rateLimit.update({
      where: { identifier: firstViewKey },
      data: { resetTime: new Date(0) },
    });
    assert.equal((await beacon(firstView)).status, 204);
    await callbacks.shift()?.();
    assert.equal(await viewCount(), 3);

    // Different session UUIDs still compete for the last route-wide slot.
    await prisma.rateLimit.update({
      where: { identifier: ingressKey },
      data: { count: ingressLimit - 1 },
    });
    const contenders = Array.from({ length: 3 }, () => randomUUID());
    const results = await Promise.all(
      contenders.map(sessionId => beacon({ ...firstView, sessionId }))
    );
    assert.deepEqual(
      results.map(result => result.status).sort(),
      [204, 429, 429]
    );
    assert.equal(callbacks.length, 1);
    const contenderKeys = contenders.map(candidate =>
      events.productViewWindowKey(productId, candidate)
    );
    keys.push(...contenderKeys);
    await callbacks.shift()?.();
    assert.equal(
      await prisma.rateLimit.count({
        where: { identifier: { in: contenderKeys } },
      }),
      1
    );
    assert.equal(await viewCount(), 4);

    await prisma.rateLimit.update({
      where: { identifier: ingressKey },
      data: { resetTime: new Date(0) },
    });
    const reopened = await beacon(firstView);
    assert.equal(reopened.status, 204);
    assert.equal(
      reopened.headers.get('x-ratelimit-remaining'),
      String(ingressLimit - 1)
    );
    await callbacks.shift()?.();
    assert.equal(await viewCount(), 4);

    // Start with a full instance bucket. Excess requests must reach
    // neither the shared limiter nor the after-response queue.
    clock += 60_000;
    limiterCalls = 0;
    const flood = await Promise.all(
      Array.from({ length: 20 }, () =>
        beacon({ ...firstView, sessionId: randomUUID() })
      )
    );
    assert.equal(flood.filter(response => response.status === 204).length, 12);
    assert.equal(flood.filter(response => response.status === 429).length, 8);
    assert.equal(limiterCalls, 12);
    assert.equal(callbacks.length, 12);
    clock += 499;
    assert.equal((await beacon(firstView)).status, 429);
    assert.equal(limiterCalls, 12);
    clock += 1;
    assert.equal((await beacon(firstView)).status, 204);
    assert.equal(limiterCalls, 13);
    callbacks.length = 0;

    // Race two unique sessions for the last storage slot, then free one
    // expired key without waiting for cron. Never evict a live key.
    const open =
      events.maxProductViewWindows -
      1 -
      (await prisma.rateLimit.count({
        where: {
          identifier: { startsWith: 'events:view:' },
          resetTime: { gt: new Date() },
        },
      }));
    await prisma.$executeRaw`
      INSERT INTO "RateLimit" ("id","identifier","resetTime","updatedAt")
      SELECT ${prefix} || i, ${fillerPrefix} || i,
        (now() AT TIME ZONE 'UTC') + INTERVAL '1 hour', now() AT TIME ZONE 'UTC'
      FROM generate_series(1, ${open}::integer) AS i
    `;
    const extra = [randomUUID(), randomUUID()];
    keys.push(
      ...extra.map(session => events.productViewWindowKey(productId, session))
    );
    const reserve = (session: string) =>
      prisma.$transaction(tx =>
        events.recordProductView(tx, { ...firstView, sessionId: session })
      );
    const admitted = await Promise.all(extra.map(reserve));
    assert.deepEqual(admitted.sort(), [false, true]);
    assert.equal(await viewCount(), 5);
    const keyCount = () =>
      prisma.rateLimit.count({
        where: { identifier: { startsWith: 'events:view:' } },
      });
    assert.equal(await keyCount(), events.maxProductViewWindows);
    await prisma.rateLimit.update({
      where: { identifier: fillerPrefix + '1' },
      data: { resetTime: new Date(0) },
    });
    assert.equal(await reserve(sessionId), false);
    assert.equal(await keyCount(), events.maxProductViewWindows - 1);
    assert.equal(
      (await Promise.all(extra.map(reserve))).filter(Boolean).length,
      1
    );
    assert.equal(await viewCount(), 6);
    assert.equal(await keyCount(), events.maxProductViewWindows);

    const expired = new Date('1999-02-27T00:00:00Z');
    const cutoff = new Date('1999-02-28T00:00:00Z');
    const now = new Date('2001-02-28T23:59:59Z');
    const retained = new Error('roll back retention fixtures and sweep');
    await assert.rejects(
      prisma.$transaction(async tx => {
        await tx.productViewDaily.createMany({
          data: [expired, cutoff].map(day => ({ productId, day, count: 12 })),
        });
        await events.recordEvent(tx, {
          type: 'ORDER_PLACED',
          actorRole: 'BUYER',
          productId,
          occurredAt: expired,
        });
        await tx.rateLimit.update({
          where: {
            identifier: firstViewKey,
          },
          data: { resetTime: expired },
        });
        assert.ok((await events.deleteExpiredProductViews(tx, now)) >= 1);
        assert.equal(
          await tx.rateLimit.count({
            where: {
              identifier: firstViewKey,
            },
          }),
          0
        );
        assert.equal(
          await tx.productViewDaily.count({
            where: { productId, day: expired },
          }),
          0
        );
        assert.equal(
          await tx.productViewDaily.count({
            where: { productId, day: cutoff },
          }),
          1
        );
        assert.equal(
          await tx.event.count({
            where: { productId, type: 'ORDER_PLACED', occurredAt: expired },
          }),
          1
        );
        throw retained;
      }),
      error => error === retained
    );

    const from = '2097-12-02';
    const to = '2097-12-03';
    for (const [listing, moves] of [
      [
        'a',
        [
          ['LISTING_CREATED', '01T23:59:50'],
          ['LISTING_PUBLISHED', '02T00:00:00'],
          ['LISTING_PUBLISHED', '02T00:01:00'],
        ],
      ],
      [
        'b',
        [
          ['LISTING_CREATED', '02T00:00:00'],
          ['LISTING_PUBLISHED', '02T00:00:30'],
        ],
      ],
      [
        'c',
        [
          ['LISTING_CREATED', '01T00:00:00'],
          ['LISTING_PUBLISHED', '01T01:00:00'],
          ['LISTING_PUBLISHED', '02T01:00:00'],
        ],
      ],
      ['d', [['LISTING_PUBLISHED', '02T02:00:00']]],
      [
        'e',
        [
          ['LISTING_CREATED', '02T23:00:00'],
          ['LISTING_PUBLISHED', '03T00:00:00'],
        ],
      ],
    ] as const) {
      await prisma.$transaction(async tx => {
        for (const [type, time] of moves) {
          await events.recordEvent(tx, {
            type,
            occurredAt: new Date(`2097-12-${time}Z`),
            actorRole: 'SELLER',
            actorId: 'kk_local_seller',
            productId: prefix + '-' + listing,
            sellerId,
          });
        }
      });
    }

    await prisma.productViewDaily.createMany({
      data: [
        { productId, day: new Date('2097-12-01'), count: 11 },
        { productId, day: new Date(from), count: 3 },
        { productId: secondProductId, day: new Date(from), count: 7 },
        { productId, day: new Date(to), count: 14 },
      ],
    });
    let role = 'BUYER';
    const metrics = loadRoute<typeof import('../app/api/admin/metrics/route')>(
      'app/api/admin/metrics/route.ts',
      {
        '@/lib/operator': {
          currentOperator: async () =>
            role === 'ADMIN' ? { id: 'synthetic-metrics-user', role } : null,
        },
        '@/lib/events': events,
        '@/lib/prisma': { prisma },
      },
      { globals: { Response } }
    );
    const read = (query: string) =>
      metrics.GET(new Request('http://127.0.0.1/api/admin/metrics?' + query));
    assert.equal((await read(`from=${from}&to=${to}`)).status, 403);
    role = 'ADMIN';
    assert.equal((await read(`from=${to}&to=${from}`)).status, 400);
    const response = await read(`from=${from}&to=${to}`);
    assert.equal(response.status, 200);
    assert.equal(response.headers.get('cache-control'), 'private, no-store');
    const result = await response.json();
    assert.deepEqual(result, {
      counts: {
        LISTING_CREATED: 2,
        LISTING_SUBMITTED: 0,
        LISTING_APPROVED: 0,
        LISTING_REJECTED: 0,
        LISTING_PUBLISHED: 5,
        PRODUCT_VIEWED: 10,
        ORDER_PLACED: 0,
        PAYMENT_CONFIRMED: 0,
        ORDER_SHIPPED: 0,
        ORDER_DELIVERED: 0,
        RETURN_REQUESTED: 0,
      },
      medianListingPublishMs: 20_000,
    });
    assert.equal(
      (await (await read('from=2097-12-01&to=2097-12-02')).json())
        .medianListingPublishMs,
      3_600_000
    );
    assert.equal(
      (await (await read('from=2097-12-03&to=2097-12-04')).json())
        .medianListingPublishMs,
      3_600_000
    );
    assert.equal(
      (await (await read('from=2097-12-04&to=2097-12-05')).json())
        .medianListingPublishMs,
      null
    );
    assert.equal(
      (await (await read('from=2097-12-04&to=2097-12-05')).json()).counts
        .PRODUCT_VIEWED,
      0
    );
    assert.equal(
      (
        await (
          await read('from=2097-12-02T12:00:00Z&to=2097-12-03T12:00:00Z')
        ).json()
      ).counts.PRODUCT_VIEWED,
      14
    );
    console.log(
      'PostgreSQL event commit and rollback, view admission and de-duplication, retention and admin metrics passed'
    );
  } finally {
    await prisma.productViewDaily.deleteMany({ where });
    await prisma.event.deleteMany({ where });
    await prisma.product.deleteMany({ where: { id: { startsWith: prefix } } });
    await prisma.rateLimit.deleteMany({
      where: {
        OR: [
          { identifier: { in: keys } },
          { identifier: { startsWith: fillerPrefix } },
        ],
      },
    });
    await prisma.$disconnect();
  }
}

run().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
