import { checkoutRequest } from '../lib/checkout-review';
import * as listingTitle from '../lib/listing-title';
import * as cart from '../lib/cart';
import * as jsonInput from '../lib/json-input';
import * as events from '../lib/events';
import assert from 'node:assert/strict';
import { z } from 'zod';
import * as preflight from '../lib/orderPreflight';
import * as shipping from '../lib/shipping';
import * as moderation from '../lib/product-moderation';
import { loadRoute } from './helpers/load-route';

const destination = {
  id: 'synthetic-address',
  fullName: 'Buyer',
  phone: '000',
  country: 'IR',
  province: 'Test',
  city: 'Test',
  line1: 'Original',
  line2: null,
  postal: null,
};
// Execute the actual order handler with synthetic persistence/auth adapters.
// No Prisma, provider credentials, application server, or database is loaded.
async function placeOrder(
  body: Record<string, unknown>,
  productOverrides: Partial<{
    seller: { verified: boolean };
    active: boolean;
    isTest: boolean;
    eligibilityStatus: string;
  }> = {},
  quantityAfterLock = 2
) {
  const createdOrders: Record<string, unknown>[] = [];
  const createdShipping: Record<string, unknown>[] = [];
  let transactions = 0;
  const product = {
    id: 'synthetic-product',
    title: 'Synthetic craft',
    priceToman: 250000,
    active: true,
    isTest: false,
    eligibilityStatus: 'APPROVED',
    seller: { verified: true },
    stock: 5,
    ...productOverrides,
  };
  const tx = {
    $queryRaw: async (sql: TemplateStringsArray, ...values: string[]) => {
      if (sql.join('').includes('FROM "Address"')) {
        assert.match(sql.join(''), /"userId".*\s+FOR SHARE/);
        assert.equal(values[1], 'synthetic-buyer');
        return values[0] === destination.id ? [destination] : [];
      }
      return [product];
    },
    order: {
      create: async ({ data }: { data: Record<string, unknown> }) => {
        createdOrders.push(data);
        return { id: 'synthetic-order', ...data };
      },
    },
    orderShipping: {
      create: async ({ data }: { data: Record<string, unknown> }) => {
        createdShipping.push(data);
      },
    },
    event: { create: async () => ({}) },
    orderItem: { create: async () => ({}) },
    productTranslation: { findMany: async () => [] },
    cartItem: {
      findMany: async () => [
        {
          id: 'synthetic-line',
          productId: product.id,
          quantity: quantityAfterLock,
          product: {
            ...product,
            images: [],
            translations: [],
            seller: { displayName: 'Synthetic', ...product.seller },
          },
        },
      ],
      deleteMany: async () => ({ count: 1 }),
    },
  };
  const prisma = {
    user: { findUnique: async () => ({ id: 'synthetic-buyer' }) },
    cart: {
      findUnique: async () => ({
        id: 'synthetic-cart',
        items: [
          { id: 'synthetic-line', productId: product.id, quantity: 2, product },
        ],
      }),
    },
    $transaction: async (callback: (value: typeof tx) => Promise<unknown>) => {
      transactions++;
      return callback(tx);
    },
  };
  type Handler = (request: unknown) => Promise<{
    status: number;
    data: {
      revisedAddress?: unknown;
      shippingPriceToman?: number;
      itemIds?: string[];
      revisedCart?: unknown[];
    };
  }>;
  const dependencies: Record<string, unknown> = {
    '@/lib/json-input': jsonInput,
    '@/lib/listing-title': listingTitle,
    '@/lib/cart': cart,
    'next/server': {
      NextResponse: {
        json: (data: unknown, options?: { status?: number }) => ({
          status: options?.status ?? 200,
          data,
        }),
      },
    },
    '@/lib/auth': {
      auth: async () => ({ user: { email: 'buyer@example.invalid' } }),
    },
    '@/lib/events': events,
    '@/lib/prisma': { prisma },
    '@/lib/rateLimit': {
      orderRateLimit: {},
      withRateLimit: (_config: unknown, handler: Handler) => handler,
    },
    '@/lib/csrf': { withCSRF: (handler: Handler) => handler },
    '@/lib/shipping': shipping,
    '@/lib/orderPreflight': preflight,
    '@/lib/product-moderation': moderation,
    zod: { z },
  };
  const routeExports = loadRoute<{ POST: Handler }>(
    'app/api/orders/route.ts',
    dependencies
  );
  const response = await routeExports.POST(
    new Request('http://local.invalid', {
      method: 'POST',
      body: JSON.stringify(body),
    })
  );
  return { response, createdOrders, createdShipping, transactions };
}

async function run() {
  // Old and tampered clients cannot select a charge. Assert persisted amounts,
  // including the order total, rather than just checking the price lookup.
  for (const [method, expectedPrice] of [
    ['STANDARD', 50000],
    ['EXPRESS', 120000],
    ['PICKUP', 0],
  ] as const) {
    for (const suppliedPrice of [0, -1, 1, 999999, '0', undefined]) {
      const result = await placeOrder({
        addressId: 'synthetic-address',
        shippingMethod: method,
        ...(suppliedPrice === undefined
          ? {}
          : { shippingPrice: suppliedPrice }),
      });
      assert.equal(result.response.status, 200, `${method} should be accepted`);
      assert.equal(result.createdShipping[0].method, method);
      assert.equal(result.createdShipping[0].priceToman, expectedPrice);
      assert.equal(result.createdOrders[0].totalToman, 500000 + expectedPrice);
    }
  }
  for (const method of ['OVERNIGHT', 'express', '__proto__', '', null]) {
    const result = await placeOrder({
      addressId: 'synthetic-address',
      shippingMethod: method,
      shippingPrice: 0,
    });
    assert.equal(result.response.status, 400);
    assert.equal(
      result.transactions,
      0,
      'Invalid method must not write orders'
    );
    assert.equal(result.createdShipping.length, 0);
  }
  for (const overrides of [
    { seller: { verified: false } },
    { active: false },
    { isTest: true },
    { eligibilityStatus: 'REVIEW' },
    { eligibilityStatus: 'PENDING' },
    { eligibilityStatus: 'REJECTED' },
  ]) {
    const result = await placeOrder(
      {
        addressId: 'synthetic-address',
        shippingMethod: 'STANDARD',
      },
      overrides
    );
    assert.equal(
      result.response.status,
      409,
      'Revoked/test products cannot be ordered'
    );
    assert.equal(result.createdOrders.length, 0);
    assert.equal(result.createdShipping.length, 0);
  }
  const selection = {
    addressId: 'synthetic-address',
    shippingMethod: 'PICKUP',
  };
  const line = { id: 'synthetic-line', quantity: 2, unitPriceToman: 250000 };
  const saved = { ...destination, isDefault: true, userId: 'private' };
  const request = checkoutRequest(
    [{ id: line.id, quantity: 2, product: { priceToman: 250000 } }],
    saved,
    'PICKUP',
    0
  );
  const { reviewed } = request;
  assert.deepEqual(request, {
    reviewed: {
      lines: [line],
      address: destination,
      shippingMethod: 'PICKUP',
      shippingPriceToman: 0,
    },
  });
  const oldSchema = z.object({
    addressId: z.string().max(50),
    shippingMethod: z.enum(shipping.SHIPPING_METHODS),
    itemIds: z.array(z.string().max(100)).min(1).max(50).optional(),
  });
  assert.ok(oldSchema.safeParse(selection).success);
  assert.ok(!oldSchema.safeParse(request).success);
  for (const lines of [
    null,
    [],
    [line, line],
    [{ ...line, id: '' }],
    [{ ...line, id: 'x'.repeat(101) }],
    [{ ...line, extra: 1 }],
    [{ ...line, quantity: 0 }],
    [{ ...line, quantity: 1.5 }],
    [{ ...line, quantity: '2' }],
    [{ ...line, quantity: 2147483648 }],
    [{ ...line, unitPriceToman: -1 }],
    [{ ...line, unitPriceToman: 1.5 }],
    [{ ...line, unitPriceToman: '250000' }],
    [{ ...line, unitPriceToman: 2147483648 }],
    Array.from({ length: 51 }, (_, i) => ({ ...line, id: String(i) })),
  ]) {
    const result = await placeOrder({ reviewed: { ...reviewed, lines } });
    assert.equal(result.response.status, 400);
    assert.equal(result.transactions, 0);
  }
  for (const invalid of [
    { ...selection, reviewedLines: [line], itemIds: [line.id] },
    { ...selection, reviewedLines: [line] },
    { ...selection, ...request },
    { ...request, itemIds: [line.id] },
    { ...request, paymentMethod: 'cash_on_delivery' },
    { ...selection, paymentMethod: 'online' },
    { ...request, paymentMethod: 'online' },
    { ...request, addressId: destination.id },
    { ...request, shippingMethod: 'PICKUP' },
    { reviewed: { ...reviewed, extra: true } },
    { reviewed: { ...reviewed, address: saved } },
    {
      reviewed: { ...reviewed, address: { ...destination, postal: undefined } },
    },
    { reviewed: { ...reviewed, address: { ...destination, line2: 123 } } },
    { reviewed: { ...reviewed, shippingPriceToman: -1 } },
    { reviewed: { ...reviewed, shippingPriceToman: '0' } },
    { reviewed: { ...reviewed, shippingPriceToman: 1.5 } },
    { reviewed: { ...reviewed, shippingMethod: 'UNKNOWN' } },
  ]) {
    const ambiguous = await placeOrder(invalid);
    assert.equal(ambiguous.response.status, 400);
    assert.equal(ambiguous.transactions, 0);
  }
  for (const field of Object.keys(destination)) {
    const result = await placeOrder({
      reviewed: {
        ...reviewed,
        address: { ...destination, [field]: 'changed' },
      },
    });
    assert.equal(result.response.status, 409);
    assert.equal(result.createdOrders.length, 0);
    assert.equal(result.createdShipping.length, 0);
    assert.deepEqual(
      result.response.data.revisedAddress,
      field === 'id' ? null : destination
    );
    assert.equal(result.response.data.revisedCart?.length, 1);
    assert.equal(result.response.data.itemIds?.length, 0);
  }
  const priceChange = await placeOrder({
    reviewed: { ...reviewed, shippingMethod: 'STANDARD' },
  });
  assert.equal(priceChange.response.status, 409);
  assert.equal(priceChange.response.data.shippingPriceToman, 50000);
  assert.equal(priceChange.response.data.revisedCart?.length, 1);
  assert.equal(priceChange.createdOrders.length, 0);
  assert.equal(priceChange.createdShipping.length, 0);
  const confirmed = await placeOrder({
    reviewed: {
      ...reviewed,
      shippingMethod: 'STANDARD',
      shippingPriceToman: priceChange.response.data.shippingPriceToman,
    },
  });
  assert.equal(confirmed.response.status, 200);
  assert.equal(confirmed.createdShipping[0].priceToman, 50000);
  assert.equal(confirmed.createdOrders[0].totalToman, 550000);
  for (const changed of [
    { quantity: 1 },
    { unitPriceToman: 250001 },
    { unitPriceToman: 249999 },
  ]) {
    const result = await placeOrder({
      reviewed: { ...reviewed, lines: [{ ...line, ...changed }] },
    });
    assert.equal(result.response.status, 409);
    assert.equal(result.createdOrders.length, 0);
    assert.equal(result.createdShipping.length, 0);
  }
  // The initial cart matches the review, but a writer commits before the lock.
  const raced = await placeOrder(request, {}, 3);
  assert.equal(raced.response.status, 409);
  assert.equal(raced.createdOrders.length, 0);
  const accepted = await placeOrder(request);
  assert.equal(accepted.response.status, 200);
  assert.equal(accepted.createdOrders[0].totalToman, 500000);
  console.log(
    '✓ checkout shipping, reviewed lines and orderability handler regressions passed'
  );
}

run().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
