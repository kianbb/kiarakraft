import * as jsonInput from '../lib/json-input';
import assert from 'node:assert/strict';
import * as orderRead from '../lib/order-read';
import * as orderStatus from '../lib/orderStatus';
import * as fulfillment from '../lib/fulfillment';
import { loadRoute } from './helpers/load-route';
import { jsx } from 'react/jsx-runtime';
import { renderToStaticMarkup } from 'react-dom/server';
import * as intl from 'next-intl';
import { SessionProvider } from 'next-auth/react';
import { AppRouterContext } from 'next/dist/shared/lib/app-router-context.shared-runtime';
import { SellerList } from '../app/[locale]/seller/list';
import en from '../locales/en.json';
import fa from '../locales/fa.json';

type Response = {
  status: number;
  data: unknown;
  headers?: Record<string, string>;
};
type Handler = (request: unknown, context?: unknown) => Promise<Response>;
type ListQuery = {
  where: { items: { some: { product: { sellerId: string } } } };
  select: typeof orderRead.sellerOrderSelect & {
    items: { where: { product: { sellerId: string } } };
  };
};

const firstProfile = 'synthetic-profile';
const otherProfile = 'other-profile';
const address = {
  fullName: 'Synthetic delivery recipient',
  phone: '000',
  line1: 'Synthetic address',
  line2: null,
  city: 'Synthetic city',
  province: 'Synthetic province',
  postal: '00000',
};
const makeItem = (sellerId: string, title: string, unitPriceToman: number) => ({
  id: `item-${sellerId}`,
  quantity: 2,
  unitPriceToman,
  product: {
    sellerId,
    title,
    description: 'private-unneeded-product-description',
    images: [
      { url: '/synthetic.jpg', alt: title, publicId: 'private-asset-id' },
    ],
  },
});
const firstItem = makeItem(firstProfile, 'Synthetic bowl', 250_000);
const otherItem = makeItem(
  otherProfile,
  'Other seller synthetic scarf',
  700_000
);
const sampleOrder = {
  id: 'synthetic-order',
  status: 'PAID',
  createdAt: '2026-05-01T12:00:00.000Z',
  updatedAt: '2026-05-02T12:00:00.000Z',
  totalToman: 1_950_000,
  userId: 'private-buyer-account-id',
  addressId: 'private-address-id',
  user: {
    email: 'private-buyer@example.invalid',
    name: 'Private account name',
  },
  address: {
    ...address,
    userId: 'private-buyer-account-id',
    country: 'IR',
    isDefault: true,
  },
  shipping: {
    history: {
      events: [
        {
          updatedBy: 'private-operator@example.invalid',
          notes: 'private-operator-note',
        },
      ],
    },
  },
  items: [firstItem, otherItem],
};

function pickSelected(
  row: Record<string, unknown>,
  select: Record<string, unknown>
) {
  return Object.fromEntries(
    Object.keys(select)
      .filter(key => select[key] === true)
      .map(key => [key, row[key]])
  );
}

function setup(
  options: {
    sellerIds?: string[];
    listStatuses?: string[];
    shipment?: { method: string; status: string };
    hasProfile?: boolean;
    role?: string;
    statusChanged?: boolean;
    profileId?: string;
  } = {}
) {
  const profileId = options.profileId ?? firstProfile;
  let listQuery: ListQuery | undefined;
  let writes = 0;
  let notifications = 0;
  const dependencies = {
    '@/lib/json-input': jsonInput,
    'next/server': {
      NextResponse: {
        json: (
          data: unknown,
          options?: { status?: number; headers?: Record<string, string> }
        ) => ({
          status: options?.status ?? 200,
          data,
          headers: options?.headers,
        }),
      },
    },
    '@/lib/jobs/schedule': { scheduleDueJobs() {} },
    '@/lib/auth': {
      auth: async () => ({
        user: {
          email: 'seller@example.invalid',
          role: options.role ?? 'SELLER',
        },
      }),
    },
    '@/lib/prisma': {
      prisma: {
        user: {
          findUnique: async () => ({
            id: 'synthetic-user',
            sellerProfile:
              options.hasProfile === false ? null : { id: profileId },
          }),
        },
        order: {
          findMany: async (query: ListQuery) => {
            listQuery = query;
            const select = query.select;
            const itemSelect = select.items.select;
            const productSelect = itemSelect.product.select;
            const orders = [
              sampleOrder,
              { ...sampleOrder, id: 'other-order', items: [otherItem] },
              ...(options.listStatuses ?? []).map(status => ({
                ...sampleOrder,
                id: `${status.toLowerCase()}-order`,
                status,
              })),
            ];
            return orders
              .filter(order =>
                order.items.some(
                  item =>
                    item.product.sellerId ===
                    query.where.items.some.product.sellerId
                )
              )
              .map(order => ({
                ...pickSelected(order, select),
                shipping: options.shipment ?? null,
                address: pickSelected(order.address, select.address.select),
                items: order.items
                  .filter(
                    item =>
                      item.product.sellerId ===
                      select.items.where.product.sellerId
                  )
                  .map(item => ({
                    ...pickSelected(item, itemSelect),
                    product: {
                      ...pickSelected(item.product, productSelect),
                      images: item.product.images.map(image =>
                        pickSelected(image, productSelect.images.select)
                      ),
                    },
                  })),
              }));
          },
          findUnique: async () => ({
            id: 'synthetic-order',
            status: 'PAID',
            items: (options.sellerIds ?? [profileId]).map(sellerId => ({
              product: { sellerId },
            })),
          }),
        },
        $transaction: (operation: (tx: unknown) => Promise<unknown>) =>
          operation({
            $executeRaw: async (
              _sql: TemplateStringsArray,
              _id: string,
              type: string,
              raw: string
            ) => {
              assert.equal(type, 'NOTIFICATION');
              assert.equal(JSON.parse(raw).event, 'order_shipped');
              notifications++;
              return 1;
            },
            $queryRaw: async () => [
              {
                id: 'synthetic-order',
                status: options.statusChanged ? 'CANCELED' : 'PAID',
              },
            ],
            event: { create: async () => ({}) },
            orderShipping: { findUnique: async () => null },
            order: {
              update: async ({
                where,
                data,
              }: {
                where: { status: string };
                data: object;
              }) => {
                assert.equal(where.status, 'PAID');
                writes++;
                return {
                  id: sampleOrder.id,
                  userId: sampleOrder.userId,
                  addressId: sampleOrder.addressId,
                  totalToman: sampleOrder.totalToman,
                  createdAt: sampleOrder.createdAt,
                  updatedAt: new Date(sampleOrder.updatedAt),
                  ...data,
                };
              },
            },
          }),
      },
    },
    '@/lib/rateLimit': {
      sellerRateLimit: {},
      withRateLimit: (_config: unknown, handler: Handler) => handler,
    },
    '@/lib/csrf': { withCSRF: (handler: Handler) => handler },
    '@/lib/order-read': orderRead,
    '@/lib/orderStatus': orderStatus,
    '@/lib/fulfillment': fulfillment,
    '@sentry/nextjs': { setUser: () => {}, captureException: () => {} },
  };
  const list = loadRoute<{ GET: Handler }>(
    'app/api/seller/orders/route.ts',
    dependencies
  );
  const status = loadRoute<{ PATCH: Handler }>(
    'app/api/seller/orders/[id]/status/route.ts',
    dependencies
  );
  return {
    list: () => list.GET({ url: 'http://127.0.0.1/api/seller/orders' }),
    update: () =>
      status.PATCH(
        new Request('http://local.invalid', {
          method: 'PATCH',
          body: JSON.stringify({ action: 'mark_shipped' }),
        }),
        {
          params: Promise.resolve({ id: 'synthetic-order' }),
        }
      ),
    query: () => {
      assert.ok(listQuery);
      return listQuery;
    },
    writes: () => writes,
    notifications: () => notifications,
  };
}

async function sellerPageChecks() {
  const { readSellerPage } = loadRoute<
    typeof import('../app/[locale]/seller/read-page')
  >(
    'app/[locale]/seller/read-page.ts',
    {
      'next/navigation': { redirect: () => assert.fail('unexpected redirect') },
      'next-intl/server': { setRequestLocale() {} },
      '@/i18n/request': { chooseLocale: (locale: string) => locale },
      '@/lib/auth': {
        auth: async () => ({ user: { role: 'SELLER', id: 'seller' } }),
      },
      '@/lib/db': {
        prisma: {
          $transaction: async () => {
            throw new Error('private database details');
          },
        },
      },
      '@/lib/jobs/schedule': { scheduleDueJobs() {} },
    },
    { console: { ...console, error() {} } }
  );
  for (const [locale, messages] of [
    ['fa', fa],
    ['en', en],
  ] as const) {
    for (const section of ['products', 'orders'] as const) {
      const { data } = await readSellerPage(
        Promise.resolve({ locale }),
        '/' + section,
        async () => ({ current: 1, last: 1 })
      );
      assert.equal(data, null);
      const render = (signedInAs: string) =>
        renderToStaticMarkup(
          jsx(SessionProvider, {
            session: {
              user: { id: signedInAs, role: 'SELLER' },
              expires: '2100-01-01',
            },
            children: jsx(AppRouterContext.Provider, {
              value: {},
              children: jsx(intl.NextIntlClientProvider, {
                locale,
                messages,
                timeZone: 'Asia/Tehran',
                children: jsx(SellerList, {
                  userId: 'seller',
                  section,
                  query: { page: 1, status: '', q: '' },
                  result: data,
                  children: null,
                }),
              }),
            }),
          })
        );
      // Another account in the same browser must not see this page.
      assert.equal(render('someone-else'), '');
      const html = render('seller');
      assert.ok(html.includes('role="alert"'));
      assert.ok(html.includes(messages.seller.loadFailed));
      assert.ok(html.includes(messages.cart.retry));
      assert.ok(!html.includes('private database details'));
      assert.ok(!html.includes(messages.seller.noProductsYet));
      assert.ok(!html.includes(messages.seller.noOrdersYet));
    }
    const badge = loadRoute<
      typeof import('../components/products/ProductStatusBadge')
    >('components/products/ProductStatusBadge.tsx', {
      'react/jsx-runtime': await import('react/jsx-runtime'),
      react: await import('react'),
      'next-intl': intl,
      'next/navigation': { useRouter: () => ({}) },
      '@/components/ui/badge': await import('../components/ui/badge'),
      '@/components/ui/button': await import('../components/ui/button'),
      '@/components/ui/dialog': await import('../components/ui/dialog'),
      '@/lib/persian-text': await import('../lib/persian-text'),
      '@/lib/digits': await import('../lib/digits'),
    });
    const html = renderToStaticMarkup(
      jsx(intl.NextIntlClientProvider, {
        locale,
        messages,
        timeZone: 'Asia/Tehran',
        children: jsx(badge.ProductStatusBadge, {
          id: 'item',
          status: 'PENDING',
          description: messages.seller.pendingDescription,
          reason: null,
        }),
      })
    );
    assert.ok(html.includes(messages.seller.eligibility_pending));
    assert.ok(html.includes(messages.seller.pendingDescription));
    assert.ok(!html.includes('%'));
  }
}

async function run() {
  await sellerPageChecks();
  const pickup = await setup({
    shipment: { method: 'PICKUP', status: 'PROCESSING' },
  }).list();
  assert.deepEqual(JSON.parse(JSON.stringify(pickup.data))[0].address, {
    fullName: address.fullName,
    phone: address.phone,
  });
  const returned = await setup({
    shipment: { method: 'STANDARD', status: 'RETURNED' },
  }).list();
  assert.equal(JSON.parse(JSON.stringify(returned.data))[0].address, null);
  const owner = setup();
  const list = await owner.list();
  assert.equal(list.status, 200);
  assert.equal(
    owner.query().where.items.some.product.sellerId,
    'synthetic-profile'
  );
  assert.equal(
    owner.query().select.items.where.product.sellerId,
    'synthetic-profile'
  );
  assert.deepEqual(Object.keys(owner.query().select).sort(), [
    'address',
    'createdAt',
    'id',
    'items',
    'shipping',
    'status',
  ]);
  assert.equal(list.headers?.['Cache-Control'], 'private, no-store');
  assert.deepEqual(JSON.parse(JSON.stringify(list.data)), [
    {
      id: sampleOrder.id,
      status: sampleOrder.status,
      createdAt: sampleOrder.createdAt,
      address,
      items: [
        {
          id: firstItem.id,
          quantity: firstItem.quantity,
          unitPriceToman: firstItem.unitPriceToman,
          product: {
            title: firstItem.product.title,
            images: [{ url: '/synthetic.jpg', alt: firstItem.product.title }],
          },
        },
      ],
    },
  ]);
  const secondList = await setup({ profileId: otherProfile }).list();
  assert.equal(secondList.status, 200);
  const secondOrders = JSON.parse(JSON.stringify(secondList.data));
  assert.deepEqual(
    secondOrders.map((order: { id: string }) => order.id),
    [sampleOrder.id, 'other-order']
  );
  for (const order of secondOrders) {
    assert.equal(order.items.length, 1);
    assert.equal(order.items[0].id, otherItem.id);
  }
  const hiddenStatuses = ['PENDING', 'CANCELED', 'UNKNOWN'];
  const deliveryStatuses = ['PROCESSING', 'SHIPPED', 'DELIVERED'];
  const statusList = await setup({
    listStatuses: [...hiddenStatuses, ...deliveryStatuses],
  }).list();
  assert.equal(statusList.status, 200);
  const ordersByStatus = new Map(
    (statusList.data as orderRead.SellerOrder[]).map(order => [
      order.status,
      order,
    ])
  );
  for (const status of [...hiddenStatuses, ...deliveryStatuses]) {
    const order = ordersByStatus.get(status);
    assert.ok(order, `${status} orders must remain visible`);
    assert.deepEqual(
      order.address,
      hiddenStatuses.includes(status) ? null : address
    );
    assert.equal(order.items.length, 1);
    assert.equal(order.items[0].id, firstItem.id);
  }

  const updated = await owner.update();
  assert.equal(
    updated.status,
    200,
    'Profile owner must be able to fulfill own order'
  );
  assert.deepEqual(JSON.parse(JSON.stringify(updated.data)), {
    id: sampleOrder.id,
    status: 'SHIPPED',
    totalToman: sampleOrder.totalToman,
    createdAt: sampleOrder.createdAt,
    updatedAt: sampleOrder.updatedAt,
  });
  assert.equal(owner.writes(), 1);
  assert.equal(owner.notifications(), 2, 'one job per channel');

  for (const sellerIds of [
    ['other-profile'],
    ['synthetic-profile', 'other-profile'],
    ['synthetic-user'],
  ]) {
    const other = setup({ sellerIds });
    assert.equal(
      (await other.update()).status,
      403,
      'Wrong owner/mixed order must not be writable'
    );
    assert.equal(other.writes(), 0);
    assert.equal(other.notifications(), 0);
  }
  const noProfile = setup({ hasProfile: false });
  assert.equal((await noProfile.list()).status, 403);
  assert.equal((await noProfile.update()).status, 403);
  const buyer = setup({ role: 'BUYER' });
  assert.equal((await buyer.list()).status, 401);
  assert.equal((await buyer.update()).status, 401);
  const changed = setup({ statusChanged: true });
  assert.equal(
    (await changed.update()).status,
    409,
    'Concurrent cancellation must not be overwritten'
  );
  assert.equal(changed.writes(), 0);
  assert.equal(changed.notifications(), 0);
  console.log('✓ seller order ownership/projection handler regressions passed');
}

run().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
