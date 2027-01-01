import assert from 'node:assert/strict';
import {
  eventSchema,
  isProductViewBot,
  metricsRangeSchema,
  productViewSchema,
  recordEvents,
} from '../lib/events';
import type { Prisma } from '@prisma/client';
import * as rateWindow from '../lib/rate-limit-window';
import { loadRoute } from './helpers/load-route';

const listing = {
  type: 'LISTING_CREATED',
  actorRole: 'SELLER',
  actorId: 'synthetic-seller',
  productId: 'synthetic-product',
  locale: 'fa',
} as const;

assert.deepEqual(eventSchema.parse(listing), { ...listing, properties: {} });
assert.ok(
  eventSchema.safeParse({
    ...listing,
    properties: { revision: 2, automated: false, score: null },
  }).success
);
for (const key of [
  'email',
  'contactEmail',
  'e_mail',
  'Phone',
  'billingAddress',
  'first_name',
  'display-name',
  'session_id',
  'userAgent',
  'IP',
]) {
  assert.equal(
    eventSchema.safeParse({ ...listing, properties: { [key]: 1 } }).success,
    false,
    key
  );
}
for (const invalid of [
  { actorId: 'seller@example.invalid' },
  { type: 'UNKNOWN' },
  { type: 'PRODUCT_VIEWED' },
  { actorRole: 'OPERATOR' },
  { occurredAt: '2026-12-29T00:00:00Z' },
  { locale: 'ar' },
  { extra: true },
  { properties: { freeText: 'seller@example.invalid' } },
  { properties: { nested: { name: 'Private' } } },
  {
    properties: Object.fromEntries(
      Array.from({ length: 30 }, (_, i) => ['largeCounterProperty' + i, i])
    ),
  },
]) {
  assert.equal(
    eventSchema.safeParse({ ...listing, ...invalid }).success,
    false
  );
}

assert.ok(
  productViewSchema.safeParse({
    productId: listing.productId,
    sessionId: '6db5eb3a-b62d-4ef7-a53a-1e8fcd28f0bd',
    locale: 'en',
  }).success
);
for (const agent of [
  'Googlebot/2.1',
  'HeadlessChrome',
  'facebookexternalhit/1.1',
  '',
  null,
])
  assert.ok(isProductViewBot(agent));
assert.equal(isProductViewBot('Mozilla/5.0 Firefox/144.0'), false);
assert.ok(
  metricsRangeSchema.safeParse({
    from: '2026-12-01',
    to: '2026-12-02T13:00:00Z',
  }).success
);
for (const from of [
  '0000-01-01',
  '2026-02-30',
  '2026-01-01T00:00:00',
  '2026-12-02',
  '2027-01-01',
])
  assert.equal(
    metricsRangeSchema.safeParse({ from, to: '2026-12-02' }).success,
    false
  );

async function run() {
  const inserts: unknown[] = [];
  const tx = {
    event: { createMany: async (args: unknown) => inserts.push(args) },
  } as unknown as Pick<Prisma.TransactionClient, 'event'>;
  await assert.rejects(
    recordEvents(tx, [listing, { ...listing, properties: { email: 1 } }])
  );
  await recordEvents(tx, []);
  assert.equal(inserts.length, 0);
  const next = { ...listing, productId: 'second-product' };
  await recordEvents(tx, [listing, next]);
  assert.deepEqual(inserts, [
    { data: [eventSchema.parse(listing), eventSchema.parse(next)] },
  ]);

  const sessionId = '6db5eb3a-b62d-4ef7-a53a-1e8fcd28f0bd';
  const slots = new Map<string, string>();
  const { FirstPartyProductView } = loadRoute<
    typeof import('../components/analytics/FirstPartyProductView')
  >(
    'components/analytics/FirstPartyProductView.tsx',
    { react: { useEffect: (effect: () => void) => effect() } },
    {
      globals: {
        sessionStorage: {
          getItem: slots.get.bind(slots),
          setItem: slots.set.bind(slots),
        },
        crypto: { randomUUID: () => sessionId },
        fetch: async (url: string, init: RequestInit) => {
          assert.equal(url, '/api/products/views');
          assert.equal(init.credentials, 'same-origin');
          assert.deepEqual(JSON.parse(String(init.body)), {
            productId: listing.productId,
            locale: 'fa',
            sessionId,
          });
          sent++;
        },
      },
    }
  );
  let sent = 0;
  FirstPartyProductView({ productId: listing.productId, locale: 'fa' });
  assert.equal(sent, 1);

  const { createAtomicRateLimiter } = loadRoute<
    typeof import('../lib/rateLimit-atomic')
  >(
    'lib/rateLimit-atomic.ts',
    {
      './rate-limit-window': rateWindow,
      './prisma': {
        prisma: {
          $queryRaw: async () => {
            throw new Error('synthetic database outage');
          },
        },
      },
    },
    { console: { ...console, error: () => {} } }
  );
  const failClosed = createAtomicRateLimiter({
    windowMs: 60_000,
    maxRequests: 2,
    failClosed: true,
  });
  assert.equal(
    (await failClosed(new Request('http://local.invalid'))).allowed,
    false
  );

  console.log(
    'Event validation, bulk insert, beacon credentials, fail-closed admission, bot filtering and date ranges passed'
  );
}

run().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
