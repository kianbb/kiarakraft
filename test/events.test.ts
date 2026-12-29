import assert from 'node:assert/strict';
import {
  eventSchema,
  isProductViewBot,
  metricsRangeSchema,
  productViewSchema,
} from '../lib/events';

const listing = {
  type: 'LISTING_CREATED',
  actorRole: 'SELLER',
  actorId: 'synthetic-seller',
  productId: 'synthetic-product',
  locale: 'fa',
};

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

console.log(
  'Event validation, personal-key rejection, bot filtering and date ranges passed'
);
