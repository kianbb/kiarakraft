import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import sanitizeHtml from 'sanitize-html';
import { checkAccessInventory } from './access-inventory.mjs';
import { accessFixtures } from './access-fixtures.mjs';

// Each row is a source path, with a concrete URL for dynamic segments.
// Audience supplies the negative controls. Extra rows below use valid bodies
// against both an existing foreign record and a missing one.
export function accessTable(f = {}) {
  const {
    order,
    shared,
    item,
    address,
    line,
    shop,
    product,
    photo,
    doc,
    review,
    request,
    shipment,
    pending,
    stamp,
  } = f;
  const sellerProduct = 'api/seller/products/' + product;
  const documents = 'api/admin/sellers/' + shop + '/documents';
  const routes = [];
  function add(audience, method, path, url = path, body) {
    routes.push([method, path, audience, '/' + url, body]);
  }
  add('redirect', 'GET', '[locale]/order/[id]', 'en/order/' + order);
  add(
    'redirect',
    'GET',
    '[locale]/order/success',
    'en/order/success?orderId=' + order
  );
  for (const path of [
    'robots.txt',
    'sitemap/products.xml',
    'sitemap/shops.xml',
    'sitemap/static.xml',
    'api/health',
    'api/products',
  ])
    add('public', 'GET', path);
  add('public', 'GET', 'api/products/[id]', 'api/products/' + product);
  add('sameOrigin', 'POST', 'api/products/views');
  add('public', 'GET', 'api/auth/[...nextauth]', 'api/auth/session');
  add(
    'login',
    'POST',
    'api/auth/[...nextauth]',
    'api/auth/callback/credentials'
  );
  add('invalid', 'POST', 'api/auth/register', undefined, {
    name: 'Synthetic',
    email: f.newEmail,
    password: 'Synthetic!3' + f.key,
    role: 'ADMIN',
  });
  add('invalid', 'POST', 'api/contact');
  add('invalid', 'POST', 'api/auth/forgot-password');
  add('invalid', 'GET', 'api/auth/reset-password');
  add('invalid', 'POST', 'api/auth/reset-password');
  add('disabled', 'POST', 'api/payments/callback');
  add(
    'redirect',
    'GET',
    'api/payments/callback',
    'api/payments/callback?orderId=' + order
  );
  add('disabled', 'GET', 'api/push/subscribe');
  add('scheduler', 'GET', 'api/jobs/cron');
  add('scheduler', 'POST', 'api/jobs/run');
  for (const path of ['api/account/password', 'api/addresses', 'api/cart']) {
    add('member', 'GET', path);
    add('member', 'POST', path);
  }
  add('member', 'GET', 'api/account/data/export');
  for (const method of ['PUT', 'DELETE']) {
    add('member', method, 'api/addresses/[id]', 'api/addresses/' + address, {
      isDefault: true,
    });
    add('member', method, 'api/cart/[id]', 'api/cart/' + line, { quantity: 3 });
  }
  add('member', 'POST', 'api/orders', undefined, {
    addressId: address,
    shippingMethod: 'STANDARD',
  });
  add('member', 'GET', 'api/orders/[id]', 'api/orders/' + order);
  add('member', 'POST', 'api/payments/create', undefined, { orderId: order });
  add(
    'member',
    'GET',
    'api/returns',
    'api/returns?orderId=' + shared + '&orderItemId=' + item
  );
  add('member', 'POST', 'api/returns', undefined, {
    orderId: shared,
    orderItemId: item,
    reason: 'Synthetic request',
  });
  add(
    'member',
    'GET',
    'api/reviews/check',
    'api/reviews/check?orderId=' + shared
  );
  add('member', 'POST', 'api/reviews', undefined, {
    orderId: shared,
    productId: product,
    rating: 5,
  });
  for (const path of ['subscribe', 'unsubscribe'])
    add('member', 'POST', 'api/push/' + path);
  add('upload', 'POST', 'api/upload/image');
  add('seller403', 'POST', 'api/seller/documents/upload');
  add('identity', 'POST', 'api/seller/onboarding/complete');
  add('flag', 'GET', 'api/seller/listing-draft');
  add('seller', 'POST', 'api/seller/listing-draft');
  for (const path of ['orders', 'products', 'profile', 'stats'])
    add('seller', 'GET', 'api/seller/' + path);
  add(
    'seller',
    'PATCH',
    'api/seller/orders/[id]/status',
    'api/seller/orders/' + order + '/status',
    { action: 'mark_delivered' }
  );
  add('seller403', 'PUT', 'api/seller/profile');
  add('seller', 'POST', 'api/seller/products');
  add('seller', 'GET', 'api/seller/products/[id]/get', sellerProduct + '/get');
  for (const method of ['GET', 'PUT', 'DELETE'])
    add(
      'seller',
      method,
      'api/seller/products/[id]',
      sellerProduct,
      method === 'PUT' ? { stock: 12 } : undefined
    );
  for (const method of ['PATCH', 'POST'])
    add(
      'seller403',
      method,
      'api/seller/products/[id]/images',
      sellerProduct + '/images',
      { order: [{ id: photo, sortOrder: 0 }] }
    );
  for (const method of ['PATCH', 'DELETE'])
    add(
      'seller403',
      method,
      'api/seller/products/[id]/images/[imageId]',
      sellerProduct + '/images/' + photo,
      { alt: 'Replacement' }
    );
  add('operator', 'GET', 'api/diag');
  add(
    'operator',
    'GET',
    'api/admin/metrics',
    'api/admin/metrics?from=2026-01-01&to=2026-01-02'
  );
  add('operator', 'GET', 'api/admin/orders/[id]', 'api/admin/orders/' + order);
  add(
    'operator',
    'PATCH',
    'api/admin/orders/[id]/status',
    'api/admin/orders/' + order + '/status',
    {
      action: 'mark_delivered',
      expectedStatus: 'SHIPPED',
      expectedShipping: stamp,
    }
  );
  add('operator', 'POST', 'api/admin/payments/mark-paid', undefined, {
    orderId: order,
    amountToman: 100000,
    reference: 'Synthetic',
  });
  add(
    'operator401',
    'PATCH',
    'api/admin/returns/[id]/status',
    'api/admin/returns/' + request + '/status',
    {
      status: 'APPROVED',
      expectedStatus: 'REQUESTED',
      expectedUpdatedAt: stamp,
    }
  );
  add(
    'operator401',
    'PATCH',
    'api/admin/reviews/[id]/status',
    'api/admin/reviews/' + review + '/status',
    { status: 'APPROVED', expectedStatus: 'PENDING', expectedUpdatedAt: stamp }
  );
  add('documents', 'GET', 'api/admin/sellers/[id]/documents', documents);
  add(
    'documents',
    'GET',
    'api/admin/sellers/[id]/documents/[documentId]',
    documents + '/' + doc
  );
  add('operator', 'POST', 'api/admin/sellers/verify', undefined, {
    sellerId: pending,
    action: 'verify',
    expectedUpdatedAt: stamp,
    expectedUserUpdatedAt: stamp,
  });
  add(
    'operator',
    'PUT',
    'api/admin/shipping/[id]',
    'api/admin/shipping/' + shipment,
    { status: 'DELIVERED', expectedUpdatedAt: stamp }
  );
  add(
    'operator',
    'GET',
    'api/admin/work',
    'api/admin/work?queue=sellers&id=' + shop
  );
  add(
    'operator',
    'POST',
    'api/admin/work',
    'api/admin/work?locale=en',
    new URLSearchParams({
      productId: f.moderation,
      revision: '0',
      decision: 'approve',
    })
  );

  const pages = [
    ...[
      'about',
      'auth/login',
      'auth/register',
      'cart',
      'checkout',
      'contact',
      'explore',
      'forgot-password',
      'help',
      'legal/photo-credits',
      'legal/privacy',
      'legal/refunds',
      'legal/shipping',
      'legal/terms',
      'order/failed',
      'order/placed',
      'reset-password',
      'sell',
    ].map(path => [path, 'public']),
    ['(public)/product/[slug]', 'public', 'product/' + product],
    ['shop/[handle]', 'public', 'shop/' + shop],
    ['sell/apply', 'redirect', 'sell/apply', 'sell'],
    ['account/orders', 'member'],
    ['account/wishlist', 'member'],
    ...['', '/return', '/review'].map(suffix => [
      'account/orders/[id]' + suffix,
      'member',
      'account/orders/' + order + suffix,
    ]),
    ...[
      'seller',
      'seller/orders',
      'seller/products',
      'seller/products/new',
      'seller/profile',
    ].map(path => [path, 'seller']),
    [
      'seller/products/[id]/edit',
      'seller',
      'seller/products/' + product + '/edit',
    ],
    ['seller/onboarding', 'seller', 'seller/onboarding', 'seller'],
    ['seller/settings', 'seller', 'seller/settings', 'seller/profile'],
    ['admin', 'operator'],
    ['admin/[queue]', 'operator', 'admin/moderation'],
    ['admin/orders', 'operator'],
    ['admin/orders/[id]', 'operator', 'admin/orders/' + order],
    ['admin/payments', 'operator', 'admin/payments', 'admin/orders'],
    ['admin/shipping', 'operator', 'admin/shipping', 'admin/orders'],
    ['admin/sellers/[id]', 'operator', 'admin/sellers/' + shop],
  ];
  // Root page lives directly in the locale directory.
  pages.push(['', 'public']);
  const actions = [
    ['lib/actions/wishlist.ts#toggleWishlistAction', 'POST', 'buyerB', 'added'],
    [
      'lib/actions/wishlist.ts#removeFromWishlistAction',
      'POST',
      'buyerB',
      'removed',
    ],
    [
      'lib/actions/wishlist.ts#getUserWishlist',
      'GET',
      'buyerA',
      'account/wishlist',
    ],
    [
      'app/[locale]/admin/moderation/actions.ts#reviewProduct',
      'POST',
      'operator',
      'api/admin/work',
    ],
  ];
  return { routes, pages, actions };
}

const outsiders = ['visitor', 'deleted'];
const nonOperators = [
  'buyerA',
  'buyerB',
  'sellerA',
  'sellerB',
  'waiting',
  'refused',
  'demoted',
];

function hide(response, ...values) {
  const text = response.text.replace(/[۰-۹]/g, digit =>
    String(digit.charCodeAt(0) - 0x6f0)
  );
  for (const value of values)
    assert.ok(!text.includes(value), 'Private fixture value in response');
}
function uncached(response) {
  const header = response.headers.get('cache-control') ?? '';
  assert.match(header, /no-store/);
  assert.doesNotMatch(header, /public|s-maxage/i);
}
function missingPage(response) {
  assert.ok(
    response.status === 404 ||
      response.text.includes('NEXT_HTTP_ERROR_FALLBACK;404'),
    'Expected missing page'
  );
}
export function redirected(response, target, origin) {
  if (response.status === 307) {
    assert.equal(
      new URL(response.headers.get('location'), origin).pathname,
      target
    );
  } else {
    assert.equal(response.status, 200);
    assert.ok(
      response.text.includes('NEXT_REDIRECT') &&
        (response.text.includes(';' + target + ';') ||
          response.text.includes(';' + target + '?')),
      'Expected streamed redirect to ' + target
    );
  }
}

export async function checkAccess({
  client,
  kind,
  origin,
  browser,
  login,
  assertPrivateJSON,
}) {
  await accessFixtures(client, kind, async (f, snapshot) => {
    const table = accessTable(f);
    checkAccessInventory(table);
    const people = { visitor: browser(f.ip) };
    for (const [person, user] of Object.entries(f.users))
      people[person] = await login(person, user, f.ip);
    // Retain the original authenticated cookies on every request, even if the
    // previous answer expired or refreshed the session.
    const downgrade = await client.query(
      `UPDATE "User" SET role='BUYER' WHERE id=$1 AND role='ADMIN'`,
      [f.users.demoted.id]
    );
    const deleted = await client.query(
      `DELETE FROM "User" WHERE id=$1 AND role='ADMIN'`,
      [f.users.deleted.id]
    );
    assert.equal(downgrade.rowCount, 1);
    assert.equal(deleted.rowCount, 1);
    const privateValues = [
      f.phone,
      f.otherPhone,
      f.endpoint,
      f.secret,
      f.users.buyerA.email,
      f.draft,
      'contact0' + f.key,
      'documentLocation' + f.key,
    ];
    async function send(
      person,
      method,
      url,
      expected,
      body,
      headers = {},
      writes = false
    ) {
      const label = person + ' ' + method + ' ' + url;
      const before = method !== 'GET' && !writes ? await snapshot() : null;
      const options = {
        method,
        redirect: 'manual',
        keepSession: true,
        expectedUnavailable: expected === 503,
        headers: { origin, ...headers },
      };
      if (method !== 'GET') {
        if (body instanceof URLSearchParams) options.body = body;
        else {
          options.headers['content-type'] ??= 'application/json';
          options.body = JSON.stringify(body ?? {});
        }
      }
      const response = await people[person](url, options);
      if (before) {
        const after = await snapshot();
        for (const name of Object.keys(before))
          assert.ok(before[name] === after[name], label + ' changed ' + name);
      }
      if (expected !== null) assert.equal(response.status, expected, label);
      if (
        response.status >= 400 ||
        person === 'deleted' ||
        person === 'demoted' ||
        person === 'visitor'
      )
        hide(response, ...privateValues);
      if (
        response.headers.get('content-type')?.includes('application/json') &&
        person !== 'operator'
      )
        assertPrivateJSON(response.json());
      return response;
    }
    const session = person => send(person, 'GET', '/api/auth/session', 200);
    assert.equal((await session('deleted')).json()?.user, undefined);
    assert.equal((await session('demoted')).json().user.role, 'BUYER');
    const context = { f, send, origin, privateValues, client };
    await checkRoutes(table.routes, context);
    await checkOwnership(table.routes, context);
    await checkPages(table.pages, context);
    await checkActions(table.actions, context);
    await checkWithdrawal(context);
    await checkTransfer(context);
  });
  console.log(
    '✓ HTTP access matrix, stale sessions, response privacy and unchanged records'
  );
}

async function checkRoutes(routes, { f, send, privateValues }) {
  for (const [method, path, rule, url, body] of routes) {
    const check = (person, status, headers) =>
      send(person, method, url, status, body, headers);
    switch (rule) {
      case 'login': // Real Auth.js POST already exercised for every fixture.
        continue;
      case 'public': {
        const result = await check('visitor', 200);
        if (path === 'sitemap/products.xml' || path === 'sitemap/shops.xml')
          uncached(result);
        for (const { shop, product } of f.hidden) hide(result, shop, product);
        continue;
      }
      case 'redirect': {
        const result = await check('visitor', 307);
        const location = result.headers.get('location');
        if (path === 'api/payments/callback') {
          assert.match(location, /order\/failed\?reason=payment_not_found$/);
          uncached(result);
        } else assert.ok(location.endsWith('/en/account/orders/' + f.order));
        continue;
      }
      case 'invalid':
        await check('visitor', 400);
        if (method === 'POST' && path.endsWith('-password'))
          await check('visitor', 403, { origin: 'https://other.invalid' });
        continue;
      case 'disabled':
        await check('visitor', 503);
        continue;
      case 'sameOrigin':
        await check('visitor', 403);
        continue;
      case 'scheduler':
        for (const person of ['visitor', 'operator']) await check(person, 401);
        continue;
      case 'flag':
        for (const person of ['visitor', 'buyerA', 'sellerA', 'deleted']) {
          const response = await check(person, 200);
          uncached(response);
          assert.deepEqual(response.json(), { enabled: false });
        }
        continue;
      case 'operator':
      case 'operator401':
      case 'documents': {
        for (const person of [...outsiders, ...nonOperators]) {
          const status =
            rule === 'operator401' ||
            (rule === 'documents' && outsiders.includes(person))
              ? 401
              : 403;
          const denial = await check(person, status);
          hide(denial, ...privateValues);
          if (path === 'api/admin/work' && method === 'POST')
            assert.deepEqual(denial.json(), { result: 'denied' });
        }
        if (method === 'GET') {
          const response = await check(
            'operator',
            path.endsWith('[documentId]') ? 409 : 200
          );
          uncached(response);
          if (path.endsWith('/documents'))
            assert.equal(response.json().documents[0].id, f.doc);
          if (path === 'api/admin/orders/[id]')
            assert.equal(response.json().address.phone, f.phone);
        } else {
          // The operator reaches input validation without committing a decision.
          await send(
            'operator',
            method,
            url,
            400,
            body instanceof URLSearchParams ? new URLSearchParams() : {}
          );
        }
        break;
      }
      case 'identity':
        for (const person of [...outsiders, 'buyerB', 'sellerB'])
          await check(person, 403);
        break;
      case 'member':
        for (const person of outsiders) await check(person, 401);
        if (method === 'GET') {
          const response = await check('buyerA', 200);
          if (path !== 'api/account/password') uncached(response);
          if (path === 'api/returns')
            assert.equal(response.json().returns[0].reason, f.secret);
          if (path === 'api/reviews/check')
            assert.equal(response.json().reviews[0].body, f.secret);
          if (path === 'api/addresses')
            assert.equal(response.json()[0].phone, f.phone);
        }
        break;
      case 'seller':
      case 'seller403':
      case 'upload':
        for (const person of outsiders) await check(person, 401);
        for (const person of [
          'buyerA',
          'demoted',
          ...(rule === 'upload' ? [] : ['operator']),
        ])
          await check(person, rule === 'seller403' ? 403 : 401);
        if (method === 'GET') uncached(await check('sellerA', 200));
        break;
      default:
        assert.fail('Missing rule for ' + path);
    }
    if (method !== 'GET') {
      const actor = rule.startsWith('operator')
        ? 'operator'
        : rule === 'member'
          ? 'buyerA'
          : 'sellerA';
      const denial = await check(actor, 403, {
        origin: 'https://other.invalid',
      });
      assert.match(denial.text, /CSRF/);
    }
  }
}

async function checkOwnership(routes, { f, send, privateValues, client }) {
  // Compare the complete denial, including successful empty/idempotent replies.
  async function same(person, method, url, body, status, id) {
    const first = await send(person, method, url, status, body);
    const other = await send(
      person,
      method,
      url.replace(id, f.missing),
      status,
      body && JSON.parse(JSON.stringify(body).replaceAll(id, f.missing))
    );
    hide(first, ...privateValues);
    assert.equal(
      first.text,
      other.text,
      method + ' ' + url + ' differs from missing'
    );
    return first;
  }
  const get = (person, path) => send(person, 'GET', path, 200);
  for (const [method, path, , url, body] of routes) {
    if (
      [
        'api/addresses/[id]',
        'api/cart/[id]',
        'api/orders/[id]',
        'api/reviews/check',
        'api/reviews',
        'api/returns',
        'api/payments/create',
        'api/orders',
      ].includes(path)
    ) {
      const id = path.startsWith('api/cart')
        ? f.line
        : path.startsWith('api/addresses') || path === 'api/orders'
          ? f.address
          : path.startsWith('api/re')
            ? f.shared
            : f.order;
      const status =
        path === 'api/orders'
          ? 400
          : (path === 'api/returns' && method === 'GET') ||
              (path === 'api/cart/[id]' && method === 'DELETE')
            ? 200
            : 404;
      await same('buyerB', method, url, body, status, id);
    }
    if (path.startsWith('api/seller/products/[id]'))
      await same('sellerB', method, url, body, 404, f.product);
    if (path.includes('[imageId]'))
      await same(
        'sellerB',
        method,
        url.replace(f.product, f.otherProduct),
        body,
        404,
        f.photo
      );
  }
  await same(
    'sellerB',
    'PATCH',
    '/api/seller/products/' + f.otherProduct + '/images',
    { order: [{ id: f.photo, sortOrder: 0 }] },
    404,
    f.photo
  );
  await same(
    'operator',
    'GET',
    '/api/admin/sellers/' + f.otherShop + '/documents/' + f.doc,
    undefined,
    404,
    f.doc
  );
  for (const person of ['buyerB', 'sellerB']) {
    const result = await get(
      person,
      '/api/account/data/export?userId=' + f.users.buyerA.id
    );
    assert.equal(result.json().personalInfo.id, f.users[person].id);
    hide(result, f.phone, f.secret, f.product, f.draft, f.order, f.shared);
  }
  assert.ok(
    (await get('sellerA', '/api/account/data/export')).text.includes(f.draft)
  );
  await send('buyerB', 'POST', '/api/push/unsubscribe', 200, {
    endpoint: f.endpoint,
    userId: f.users.buyerA.id,
  });
  const bCart = await get('buyerB', '/api/cart');
  assert.deepEqual(
    bCart.json().map(row => row.id),
    [f.otherLine]
  );
  const bAddresses = await get('buyerB', '/api/addresses');
  assert.deepEqual(
    bAddresses.json().map(row => row.id),
    [f.otherAddress]
  );
  const foreignLine = await send('buyerB', 'POST', '/api/orders', 409, {
    addressId: f.otherAddress,
    shippingMethod: 'STANDARD',
    itemIds: [f.line],
  });
  hide(foreignLine, f.phone, f.product);
  const { id, fullName, phone, country, province, city, line1, line2, postal } =
    bAddresses.json()[0];
  const changed = await send('buyerB', 'POST', '/api/orders', 409, {
    reviewed: {
      address: {
        id,
        fullName,
        phone,
        country,
        province,
        city,
        line1,
        line2,
        postal,
      },
      shippingMethod: 'STANDARD',
      shippingPriceToman: 50000,
      lines: [{ id: f.otherLine, quantity: 1, unitPriceToman: 1 }],
    },
  });
  assert.equal(changed.json().revisedCart[0].product.priceToman, 100000);
  const profile = await get(
    'sellerB',
    '/api/seller/profile?sellerId=' + f.shop
  );
  assert.equal(profile.json().sellerProfile.id, f.otherShop);
  hide(profile, ...privateValues);
  await send('sellerB', 'PUT', '/api/seller/profile', 403, {
    expectedUserId: f.users.sellerA.id,
    shopName: 'Changed',
  });
  const draft = {
    expectedUserId: f.users.sellerA.id,
    productId: f.product,
    name: 'Handmade bowl',
    description: 'Synthetic item',
  };
  await send('sellerB', 'POST', '/api/seller/listing-draft', 403, draft);
  await send('sellerB', 'POST', '/api/seller/documents/upload', 503, {
    sellerId: f.shop,
  });
  await send('sellerB', 'PUT', '/api/seller/products/' + f.product, 404, {
    draftId: f.draft,
    stock: 1,
  });
  await send('sellerB', 'PUT', '/api/seller/products/' + f.otherProduct, 400, {
    stock: 1,
    sellerId: f.shop,
    eligibilityStatus: 'APPROVED',
  });
  await send('sellerB', 'POST', '/api/seller/products', 403, {
    name: draft.name,
    description: draft.description,
    price: 1234,
    images: [
      { url: 'https://res.cloudinary.com/synthetic/image/upload/foreign.jpg' },
    ],
  });
  for (const { person, product, shop } of f.hidden) {
    const result = await send(person, 'PUT', '/api/seller/profile', 200, {
      expectedUserId: f.users[person].id,
      verified: true,
      role: 'ADMIN',
      userId: f.users.sellerA.id,
    });
    assert.equal(result.json().sellerProfile.verified, false);
    await send(person, 'PUT', '/api/seller/products/' + product, 403, {
      active: true,
    });
    await send(person, 'POST', '/api/seller/products', 400, {
      name: draft.name,
      description: draft.description,
      price: 1000,
      active: true,
      verified: true,
      eligibilityStatus: 'APPROVED',
    });
    await same(
      'visitor',
      'GET',
      '/api/products/' + product,
      undefined,
      404,
      product
    );
    // The demoted account is a buyer with no cart. A denied first
    // addition must not even leave an empty cart behind.
    for (const buyer of ['buyerB', 'demoted'])
      await send(buyer, 'POST', '/api/cart', 404, {
        productId: product,
        quantity: 1,
      });
    hide(await get('visitor', '/api/products?search=' + f.key), product, shop);
    hide(await get('visitor', '/en/explore?q=' + f.key), product, shop);
  }
  for (const person of ['sellerA', 'sellerB']) {
    const mine = person === 'sellerA';
    const result = await get(person, '/api/seller/orders');
    const orders = result.json();
    assert.equal(orders.length, mine ? 2 : 1);
    const shared = orders.find(row => row.id === f.shared);
    assert.deepEqual(Object.keys(shared).sort(), [
      'address',
      'createdAt',
      'id',
      'items',
      'status',
    ]);
    assert.deepEqual(Object.keys(shared.address).sort(), [
      'city',
      'fullName',
      'line1',
      'line2',
      'phone',
      'postal',
      'province',
    ]);
    assert.equal(shared.address.phone, f.phone);
    assert.deepEqual(
      shared.items.map(line => line.id),
      [mine ? f.item : 'otherItem' + f.key]
    );
    hide(
      result,
      f.users.buyerA.email,
      f.secret,
      'title' + (mine ? 1 : 0) + f.key
    );
    await send(
      person,
      'PATCH',
      '/api/seller/orders/' + f.shared + '/status',
      403,
      { action: 'mark_delivered' }
    );
  }
  await send(
    'sellerB',
    'PATCH',
    '/api/seller/orders/' + f.order + '/status',
    403,
    { action: 'mark_delivered' }
  );
  const products = await get(
    'sellerB',
    '/api/seller/products?sellerId=' + f.shop
  );
  assert.deepEqual(
    products.json().map(product => product.id),
    [f.otherProduct]
  );
  assert.equal(
    (await get('sellerB', '/api/seller/stats')).json().totalOrders,
    1
  );
  await send(
    'buyerA',
    'PUT',
    '/api/addresses/' + f.address,
    403,
    { isDefault: true },
    { origin: 'https://other.invalid', referer: 'http://127.0.0.1/' }
  );
  // The same order needs less contact information when picked up.
  await client.query(`UPDATE "OrderShipping" SET method='PICKUP' WHERE id=$1`, [
    f.shipment,
  ]);
  const pickup = (await get('sellerA', '/api/seller/orders'))
    .json()
    .find(order => order.id === f.order);
  assert.deepEqual(pickup.address, {
    fullName: 'Synthetic recipient',
    phone: f.phone,
  });
  await client.query(
    `UPDATE "OrderShipping" SET status='RETURNED' WHERE id=$1`,
    [f.shipment]
  );
  const returned = (await get('sellerA', '/api/seller/orders'))
    .json()
    .find(order => order.id === f.order);
  assert.equal(returned.address, null);
  // Warm the listing and its card on a different product page. Both must
  // reflect the edit on the first request inside the cache window.
  async function checkInventory(count, price) {
    for (const locale of ['fa', 'en']) {
      const product = await get(
        'visitor',
        `/${locale}/product/${f.otherProduct}`
      );
      const label =
        locale === 'fa'
          ? `${count.toLocaleString('fa')} عدد موجود`
          : `${count} items in stock`;
      assert.ok(
        product.text.includes('>' + label + '</span>'),
        `Expected ${label} in ${locale} product HTML`
      );
      const other = await get('visitor', `/${locale}/product/${f.product}`);
      const card = other.text
        .match(/<article\b[^>]*>[\s\S]*?<\/article>/g)
        ?.find(part =>
          part.includes(`href="/${locale}/product/${f.otherProduct}"`)
        );
      assert.ok(
        card?.includes('>' + price.toLocaleString(locale)),
        `Expected ${price} on the related card in ${locale}`
      );
    }
  }
  await checkInventory(5, 100000);
  // Saving one's own inventory cannot attach another seller's draft.
  const inventory = await send(
    'sellerB',
    'PUT',
    '/api/seller/products/' + f.otherProduct,
    200,
    { draftId: f.draft, stock: 4, priceToman: 123456 },
    {},
    true
  );
  hide(inventory, f.draft, 'draftText' + f.key);
  await checkInventory(4, 123456);
  const saved = await client.query(
    'SELECT id FROM "ListingDraft" WHERE id=$1 AND "savedAt" IS NULL',
    [f.draft]
  );
  assert.equal(saved.rowCount, 1);
}

async function checkPages(pages, { f, origin, send, privateValues }) {
  for (const locale of ['fa', 'en']) {
    const base = '/' + locale;
    async function visit(person, path, rsc = false, expected = null) {
      const result = await send(
        person,
        'GET',
        base + (path ? '/' + path : '') + (rsc ? '?_rsc=' : ''),
        expected,
        undefined,
        rsc ? { RSC: '1' } : {}
      );
      if (expected === 200) {
        assert.match(
          result.headers.get('content-type'),
          rsc ? /text\/x-component/ : /text\/html/
        );
        assert.doesNotMatch(
          result.text,
          /NEXT_HTTP_ERROR_FALLBACK;404|NEXT_REDIRECT/
        );
      }
      return result;
    }
    for (const [source, rule, path = source, target] of pages) {
      if (rule === 'public') {
        await visit('visitor', path, false, 200);
        continue;
      }
      if (rule === 'redirect') {
        redirected(await visit('visitor', path), base + '/' + target, origin);
        continue;
      }
      const owner = {
        operator: 'operator',
        seller: 'sellerA',
        member: 'buyerA',
      }[rule];
      for (const rsc of [false, true]) {
        const allowed = await visit(owner, path, rsc, target ? null : 200);
        if (target) redirected(allowed, base + '/' + target, origin);
        else {
          uncached(allowed);
          if (path === 'seller/orders') {
            hide(allowed, f.users.buyerA.email, 'title1' + f.key, f.secret);
            assert.ok(allowed.text.includes(f.shared));
          }
        }
        const visitor = await visit('visitor', path, rsc);
        redirected(visitor, base + '/auth/login', origin);
        if (rule === 'operator') {
          for (const person of ['deleted', 'demoted']) {
            const denial = await visit(person, path, rsc);
            redirected(denial, base, origin);
            hide(denial, 'data-admin-content', f.users.operator.id);
          }
        }
        if (rule === 'member') {
          redirected(
            await visit('deleted', path, rsc),
            base + '/auth/login',
            origin
          );
          const foreign = await visit('buyerB', path, rsc);
          hide(foreign, ...privateValues, f.product);
          if (source.includes('[id]')) missingPage(foreign);
          else {
            assert.equal(foreign.status, 200);
            hide(foreign, f.order, f.shared);
          }
        }
      }
      if (rule === 'operator') {
        for (const person of ['buyerA', 'sellerB', 'waiting', 'refused'])
          await visit(person, path, false, 403);
      }
      if (rule === 'seller') {
        for (const person of ['buyerB', 'operator'])
          await visit(person, path, false, 403);
        for (const rsc of [false, true]) {
          const second = await visit('sellerB', path, rsc, target ? null : 200);
          hide(
            second,
            'title0' + f.key,
            'description0' + f.key,
            'contact0' + f.key,
            f.order,
            f.users.buyerA.email,
            f.secret,
            f.photo,
            f.draft
          );
        }
      }
    }
    for (const { shop, product } of f.hidden) {
      for (const path of ['shop/' + shop, 'product/' + product]) {
        for (const rsc of [false, true]) {
          const result = await visit('visitor', path, rsc);
          missingPage(result);
          hide(
            result,
            'studio2' + f.key,
            'studio3' + f.key,
            'title2' + f.key,
            'title3' + f.key
          );
        }
      }
    }
  }
}

async function checkActions(actions, { f, client, send }) {
  // Use the local build's client action references. Server-only calls use
  // their actual page or HTTP adapter instead of a fabricated action ID.
  const { node } = JSON.parse(
    readFileSync('.next/server/server-reference-manifest.json', 'utf8')
  );
  const saved = async () =>
    (
      await client.query(
        'SELECT "userId" FROM "WishlistItem" WHERE "productId"=$1 ORDER BY "userId"',
        [f.product]
      )
    ).rows.map(row => row.userId);
  for (const [entry, method, person, expected] of actions) {
    const name = entry.split('#')[1];
    if (name === 'getUserWishlist') {
      const page = await send(person, method, '/en/' + expected, 200);
      assert.ok(page.text.includes(f.product));
      continue;
    }
    if (name === 'reviewProduct') {
      const result = await send(
        person,
        method,
        '/' + expected + '?locale=en',
        200,
        new URLSearchParams({
          productId: f.moderation,
          revision: '0',
          decision: 'approve',
        }),
        {},
        true
      );
      assert.equal(result.json().result, 'approved');
      const product = await client.query(
        'SELECT "eligibilityStatus" FROM "Product" WHERE id=$1',
        [f.moderation]
      );
      assert.equal(product.rows[0].eligibilityStatus, 'APPROVED');
      continue;
    }
    const action = Object.keys(node).find(id => node[id].exportedName === name);
    assert.ok(action, 'No client reference for ' + name);
    const call = (actor, writes) =>
      send(
        actor,
        method,
        '/en/account/wishlist',
        200,
        expected === 'added' ? [f.product] : [[f.product]],
        {
          'next-action': action,
          accept: 'text/x-component',
          'content-type': 'text/plain;charset=UTF-8',
        },
        writes
      );
    for (const visitor of outsiders) {
      const denied = await call(visitor, false);
      assert.match(denied.text, /Authentication required/);
    }
    const answer = await call(person, true);
    assert.match(answer.headers.get('content-type'), /text\/x-component/);
    assert.match(answer.text, /"success":true/);
    assert.deepEqual(
      await saved(),
      expected === 'added'
        ? [f.users.buyerA.id, f.users.buyerB.id]
        : [f.users.buyerA.id]
    );
  }
}

// Use the buyer's existing records after the shop loses approval. Keep the
// current slug distinct from the product ID, which still identifies the line.
async function checkWithdrawal({ f, client, send }) {
  const pending = 'pending' + f.key;
  const title = 'Recorded ceramic bowl';
  const current = 'Unpublished live bowl';
  const slug = 'unpublished-' + f.key;
  const sql = (query, params) => client.query(query, params);
  await sql(
    `INSERT INTO "Order" (id,"userId","addressId",status,"totalToman","updatedAt")
    VALUES ($1,$2,$3,'PENDING',100000,NOW())`,
    [pending, f.users.buyerA.id, f.address]
  );
  await sql(
    `INSERT INTO "OrderItem" (id,"orderId","productId",quantity,"unitPriceToman")
    VALUES ($1,$2,$3,1,100000)`,
    ['pendingItem' + f.key, pending, f.product]
  );
  for (const table of ['CartItem', 'OrderItem', 'WishlistItem']) {
    await sql(`UPDATE "${table}" SET "snapshotTitle"=$1 WHERE "productId"=$2`, [
      title,
      f.product,
    ]);
  }
  await sql('UPDATE "SellerProfile" SET verified=false WHERE id=$1', [f.shop]);
  await sql('UPDATE "Product" SET title=$1, slug=$2 WHERE id=$3', [
    current,
    slug,
    f.product,
  ]);
  const read = async (path, rsc = false) => {
    const result = await send(
      'buyerA',
      'GET',
      path,
      200,
      undefined,
      rsc ? { RSC: '1' } : {}
    );
    hide(result, current, slug);
    assert.ok(
      result.text.includes(title),
      path + ' must include recorded title'
    );
    return result;
  };
  const cart = (await read('/api/cart')).json();
  assert.deepEqual(cart, [
    { id: f.line, quantity: 1, unavailable: true, title, imageUrl: null },
  ]);
  const receipt = (await read('/api/orders/' + f.order)).json();
  assert.equal(receipt.items[0].product.unavailable, true);
  for (const locale of ['fa', 'en']) {
    for (const rsc of [false, true]) {
      for (const path of ['orders/' + f.order, 'wishlist']) {
        const response = await read(
          '/' + locale + '/account/' + path + (rsc ? '?_rsc=' : ''),
          rsc
        );
        assert.match(
          response.headers.get('content-type'),
          rsc ? /text\/x-component/ : /text\/html/
        );
      }
    }
  }
  const exported = (await read('/api/account/data/export')).json();
  assert.equal(exported.reviews.reviews[0].id, f.review);
  assert.equal(exported.returns.requests[0].orderItem.snapshotTitle, title);
  assert.equal(exported.wishlist.items[0].unavailable, true);
  const own = (
    await send('sellerA', 'GET', '/api/account/data/export', 200)
  ).json();
  const listing = own.sellerData.profile.products.find(p => p.id === f.product);
  assert.equal(listing.title, current);
  assert.equal(listing.slug, slug);
  const checkout = await send('buyerA', 'POST', '/api/orders', 409, {
    addressId: f.address,
    shippingMethod: 'STANDARD',
  });
  hide(checkout, current, slug);
  assert.deepEqual(checkout.json().revisedCart, cart);
  await send(
    'buyerA',
    'DELETE',
    '/api/cart/' + f.line,
    200,
    undefined,
    {},
    true
  );
  assert.deepEqual((await send('buyerA', 'GET', '/api/cart', 200)).json(), []);
  const payment = await send(
    'buyerA',
    'POST',
    '/api/payments/create',
    409,
    { orderId: pending },
    {},
    true
  );
  hide(payment, current, slug);
  assert.deepEqual(payment.json(), {
    error: 'insufficient_stock',
    orderCanceled: true,
    cartRestored: true,
    details: [
      {
        productId: f.product,
        reason: 'inactive',
        title,
        requested: 1,
        available: 0,
      },
    ],
  });
  const restored = (await read('/api/cart')).json();
  assert.equal(restored.length, 1);
  assert.deepEqual(restored[0], { ...cart[0], id: restored[0].id });
  const state = await sql(
    `SELECT o.status,p.id AS payment FROM "Order" o LEFT JOIN "Payment" p ON p."orderId"=o.id WHERE o.id=$1`,
    [pending]
  );
  assert.deepEqual(state.rows, [{ status: 'CANCELED', payment: null }]);

  // A canceled order can still have a pending transfer record.
  await sql(
    `INSERT INTO "Payment" (id,"orderId",gateway,status,"amountToman","updatedAt")
     VALUES ($1,$1,'OFFLINE','PENDING',100000,now())`,
    [pending]
  );
  // The withdrawn shop has a waiting listing, but none in the operator queue.
  await sql(`UPDATE "Product" SET "eligibilityStatus"='REVIEW' WHERE id=$1`, [
    f.moderation,
  ]);
  for (const locale of ['fa', 'en']) {
    const readPage = async (person, path) => {
      const page = await send(person, 'GET', `/${locale}/${path}`, 200);
      // Exclude the serialized translation dictionary.
      return sanitizeHtml(page.text, {
        allowedTags: ['p', 'a'],
        allowedAttributes: {},
      });
    };
    const maker = await readPage('operator', 'admin/sellers/' + f.shop);
    const waiting =
      locale === 'fa'
        ? 'محصولات در انتظار تأیید · ۱'
        : 'Products waiting for approval · 1';
    assert.ok(
      maker.includes(`<p>${waiting}</p>`),
      'Expected a plain waiting count outside the queue'
    );
    for (const [person, area] of [
      ['buyerA', 'account'],
      ['operator', 'admin'],
    ]) {
      const html = await readPage(person, `${area}/orders/${pending}`);
      assert.ok(
        html.includes(locale === 'fa' ? 'پرداخت نشده' : 'Not paid'),
        person + ' unpaid cancellation'
      );
      assert.ok(
        !html.includes(
          locale === 'fa'
            ? 'در انتظار تأیید پرداخت'
            : 'Awaiting payment confirmation'
        )
      );
    }
  }
}

// Exercise the committed payment, Next's post-response worker and isolated mail
// adapter together. Only the order reference and locale belong in the queue.
async function checkTransfer({ f, client, send }) {
  const orderId = 'transfer' + f.key;
  const key = 'order_transfer:' + orderId + ':email';
  await client.query(
    `INSERT INTO "Order" (id,"userId","addressId",status,"totalToman","updatedAt")
    VALUES ($1,$2,$3,'PENDING',150000,NOW())`,
    [orderId, f.users.buyerA.id, f.address]
  );
  await client.query(
    `INSERT INTO "OrderItem" (id,"orderId","productId",quantity,"unitPriceToman","snapshotTitle")
     VALUES ($1,$1,$2,1,100000,'Synthetic bowl')`,
    [orderId, f.otherProduct]
  );
  await client.query(
    `INSERT INTO "OrderShipping" (id,"orderId",method,"priceToman",status,"updatedAt")
     VALUES ($1,$1,'STANDARD',50000,'PROCESSING',NOW())`,
    [orderId]
  );
  const pay = (paymentMethod, status) =>
    send(
      'buyerA',
      'POST',
      '/api/payments/create?locale=en',
      status,
      { orderId, paymentMethod },
      {},
      status === 200
    );
  try {
    await pay('online', 400);
    const created = await pay('bank_transfer', 200);
    assert.deepEqual(Object.keys(created.json()), ['redirectUrl']);
    for (let i = 0; i < 100; i++) {
      const {
        rows: [job],
      } = await client.query(
        'SELECT status, note, payload, "lastError" FROM "Job" WHERE "dedupeKey"=$1',
        [key]
      );
      assert.ok(job);
      assert.deepEqual(job.payload, {
        event: 'order_transfer',
        orderId,
        channel: 'email',
        locale: 'en',
      });
      assert.equal(job.lastError, null);
      if (job.status === 'SUCCEEDED') {
        assert.equal(job.note, null);
        return;
      }
      await new Promise(resolve => setTimeout(resolve, 100));
    }
    assert.fail('Transfer email job did not complete');
  } finally {
    await client.query('DELETE FROM "Job" WHERE "dedupeKey"=$1', [key]);
  }
}
