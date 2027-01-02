import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import sanitizeHtml from 'sanitize-html';
import { checkAccess, redirected } from './helpers/access.mjs';
import { checkPageWeight } from './helpers/page-weight.mjs';
import { localDir, safeEnvironment } from '../scripts/dev/environment.mjs';
import { connectLocal, verifyIdentity } from '../scripts/dev/database.mjs';

// This test uses real local HTTP authentication, never a manufactured session.
// The same database identity guard runs before credential reads or mutations.
const env = safeEnvironment({ kind: 'dev', nodeEnv: 'test' });
const origin = new URL(env.NEXT_URL).origin;
const fixture = {
  buyer: 'kk_local_buyer',
  seller: 'kk_local_seller',
  shop: 'kk_local_shop',
  product: 'kk_local_bowl',
  address: 'kk_local_address',
};
const nonce = randomUUID();
const privateSentinel = `private-http-smoke-${nonce}`;
const orderFixture = {
  id: 'httpSmokeOrder' + nonce.replaceAll('-', ''),
  itemId: `http-smoke-order-item-${nonce}`,
  paymentId: `http-smoke-payment-${nonce}`,
  shippingId: `http-smoke-shipping-${nonce}`,
  trackingNo: `SYNTHETIC-${nonce}`,
  shippedAt: '2026-05-02T12:00:00.000Z',
};
const clientIP = `127.${parseInt(nonce.slice(0, 2), 16)}.${parseInt(nonce.slice(2, 4), 16)}.${parseInt(nonce.slice(4, 6), 16)}`;
const loginRateIdentifier = `ip_attempts:${clientIP}`;
const paymentCallback = '/api/payments/callback';
const smokeRateIdentifiers = [
  `ip:${clientIP}:${paymentCallback}`,
  ...[fixture.buyer, fixture.seller].flatMap(id => [
    `user:${id}:${paymentCallback}`,
    `user:${id}:/api/cart:read`,
    `user:${id}:/api/cart:change`,
  ]),
];
const profileRateIdentifier = `user:${fixture.seller}:/api/seller/profile`;
const privateKeys = [
  'password',
  'passwordChangedAt',
  'verificationNotes',
  'refusedAt',
  'verifiedBy',
  'nationalIdHash',
  'docsFolder',
];

function assertPrivateJSON(value) {
  if (!value || typeof value !== 'object') return;
  for (const [key, child] of Object.entries(value)) {
    assert.ok(!privateKeys.includes(key), `Private JSON field exposed: ${key}`);
    assertPrivateJSON(child);
  }
}

function assertReceiptMarkup(response, locale, receiptTitle) {
  assert.equal(response.status, 200);
  assert.match(response.headers.get('content-type'), /text\/html/);
  assert.match(response.text, new RegExp(`<html[^>]*lang="${locale}"`));
  // The serialized translation dictionary can contain text never rendered.
  // Drop hidden elements first: the second pass keeps text but not its wrapper.
  const visible = sanitizeHtml(response.text, {
    allowedTags: false,
    allowedAttributes: false,
    allowVulnerableTags: true,
    // Otherwise a bare `hidden` is dropped before the filter sees it.
    nonBooleanAttributes: [],
    // React streams content in <div hidden id="S:0"> and then reveals it.
    exclusiveFilter: ({ attribs }) =>
      ('hidden' in attribs && !/^S:/.test(attribs.id)) ||
      attribs['aria-hidden'] === 'true',
  });
  const markup = sanitizeHtml(visible, {
    allowedTags: ['h1', 'a'],
    allowedAttributes: { a: ['href'] },
  });
  assert.ok(
    markup.includes(`<h1>${receiptTitle}</h1>`),
    `Missing visible ${locale} receipt title`
  );
  return markup;
}

function browser(ip = clientIP) {
  const cookies = new Map();
  return async (relativePath, options = {}) => {
    const { keepSession, expectedUnavailable, ...init } = options;
    const target = new URL(relativePath, origin);
    assert.equal(
      target.origin,
      origin,
      'Off-origin HTTP requests are forbidden'
    );
    assert.equal(target.hostname, '127.0.0.1');
    assert.equal(target.protocol, 'http:');
    const headers = new Headers(options.headers);
    headers.set('x-forwarded-for', ip);
    if (cookies.size)
      headers.set(
        'cookie',
        [...cookies].map(([key, value]) => `${key}=${value}`).join('; ')
      );
    let response;
    try {
      response = await fetch(target, {
        ...init,
        headers,
        redirect: options.redirect ?? 'error',
        signal: AbortSignal.timeout(20000),
      });
    } catch {
      throw new Error(
        `Local HTTP request failed or redirected at ${target.pathname}`
      );
    }
    for (const cookie of keepSession ? [] : response.headers.getSetCookie()) {
      const pair = cookie.split(';')[0];
      const separator = pair.indexOf('=');
      const name = pair.slice(0, separator);
      const value = pair.slice(separator + 1);
      if (value) cookies.set(name, value);
      else cookies.delete(name);
    }
    const text = await response.text();
    assert.ok(
      response.status < 500 || (expectedUnavailable && response.status === 503),
      `Application returned HTTP ${response.status} at ${target.pathname}`
    );
    assert.ok(
      !text.includes(privateSentinel),
      `Private seller data exposed at ${target.pathname}`
    );
    return {
      status: response.status,
      headers: response.headers,
      text,
      json: () => JSON.parse(text),
    };
  };
}

async function run() {
  const client = await connectLocal(env.DATABASE_URL, env.KK_DATABASE_KIND);
  const readProfileRate = async () =>
    (
      await client.query('SELECT * FROM "RateLimit" WHERE identifier=$1', [
        profileRateIdentifier,
      ])
    ).rows[0];
  let baseline;
  let modified = false;
  try {
    await verifyIdentity(client, env.KK_DATABASE_KIND);
    const users = (
      await client.query(
        'SELECT id, email, role FROM "User" WHERE id = ANY($1::text[]) ORDER BY id',
        [[fixture.buyer, fixture.seller]]
      )
    ).rows;
    assert.equal(users.length, 2, 'Synthetic buyer and seller must exist');
    for (const role of ['BUYER', 'SELLER']) {
      const user = users.find(row => row.id === fixture[role.toLowerCase()]);
      assert.ok(
        user?.role === role &&
          user.email === `${role.toLowerCase()}@kiarakraft.invalid`,
        'Refusing non-fixture account'
      );
    }
    const shops = (
      await client.query(
        'SELECT id, "userId", handle, "verificationNotes", "docsFolder", "nationalIdHash", "verifiedBy" FROM "SellerProfile" WHERE id = $1 AND "userId" = $2',
        [fixture.shop, fixture.seller]
      )
    ).rows;
    assert.ok(
      shops.length === 1 && shops[0].handle === 'synthetic-studio',
      'Refusing non-fixture seller'
    );
    const products = (
      await client.query(
        'SELECT id, "sellerId", slug, stock, active, "isTest", "eligibilityStatus" FROM "Product" WHERE id = $1',
        [fixture.product]
      )
    ).rows;
    assert.ok(
      products.length === 1 &&
        products[0].sellerId === fixture.shop &&
        products[0].slug === 'synthetic-ceramic-bowl' &&
        products[0].active &&
        !products[0].isTest &&
        products[0].eligibilityStatus === 'APPROVED' &&
        products[0].stock >= 2,
      'Refusing missing or changed synthetic product'
    );
    const carts = (
      await client.query(
        'SELECT * FROM "Cart" WHERE "userId" = ANY($1::text[]) ORDER BY "userId"',
        [[fixture.buyer, fixture.seller]]
      )
    ).rows;
    const cartItems = (
      await client.query(
        'SELECT i.* FROM "CartItem" i JOIN "Cart" c ON c.id = i."cartId" WHERE c."userId" = ANY($1::text[]) AND i."productId" = $2 ORDER BY i.id',
        [[fixture.buyer, fixture.seller], fixture.product]
      )
    ).rows;
    baseline = {
      shop: shops[0],
      carts,
      cartItems,
      profileRate: await readProfileRate(),
    };

    const credentialPath = path.join(localDir, 'credentials.json');
    const credentialStat = statSync(credentialPath);
    assert.ok(
      credentialStat.isFile() &&
        (credentialStat.mode & 0o077) === 0 &&
        credentialStat.uid === process.getuid(),
      'Synthetic credential file must be owner-only'
    );
    const { password } = JSON.parse(readFileSync(credentialPath, 'utf8'));
    assert.ok(
      typeof password === 'string' && password.length >= 12,
      'Synthetic login credentials unavailable'
    );

    await client.query('BEGIN');
    try {
      // Only clear counters once the synthetic accounts and fixtures are verified.
      await client.query(
        'DELETE FROM "RateLimit" WHERE identifier = ANY($1::text[])',
        [smokeRateIdentifiers]
      );
      const changed = await client.query(
        'UPDATE "SellerProfile" SET "verificationNotes"=$1, "docsFolder"=$1, "nationalIdHash"=$1, "verifiedBy"=$1 WHERE id=$2 AND "userId"=$3',
        [privateSentinel, fixture.shop, fixture.seller]
      );
      assert.equal(changed.rowCount, 1);
      await client.query(
        `INSERT INTO "RateLimit" (id, identifier, count, "resetTime", "createdAt", "updatedAt")
         VALUES ($1, $2, 10, timezone('UTC', NOW()) - INTERVAL '2 minutes', timezone('UTC', NOW()), timezone('UTC', NOW()))`,
        [`http-smoke-expired-login-${nonce}`, loginRateIdentifier]
      );
      for (const [role, quantity] of [
        ['buyer', 1],
        ['seller', 2],
      ]) {
        const cartId =
          baseline.carts.find(cart => cart.userId === fixture[role])?.id ??
          `http-smoke-${nonce}-${role}`;
        await client.query(
          'INSERT INTO "Cart" (id, "userId", "createdAt", "updatedAt") VALUES ($1,$2,NOW(),NOW()) ON CONFLICT ("userId") DO NOTHING',
          [cartId, fixture[role]]
        );
        await client.query(
          'INSERT INTO "CartItem" (id, "cartId", "productId", quantity) VALUES ($1,$2,$3,$4) ON CONFLICT ("cartId", "productId") DO UPDATE SET quantity=EXCLUDED.quantity',
          [
            `http-smoke-item-${nonce}-${role}`,
            cartId,
            fixture.product,
            quantity,
          ]
        );
      }
      const insertedOrder = await client.query(
        `INSERT INTO "Order" (id, "userId", "addressId", status, "totalToman", "createdAt", "updatedAt")
         SELECT $1, $2, id, 'SHIPPED', 260000, TIMESTAMP '2026-05-01 12:00:00', NOW()
         FROM "Address" WHERE id=$3 AND "userId"=$2`,
        [orderFixture.id, fixture.buyer, fixture.address]
      );
      assert.equal(
        insertedOrder.rowCount,
        1,
        'Synthetic buyer address missing'
      );
      await client.query(
        `INSERT INTO "OrderItem" (id, "orderId", "productId", quantity, "unitPriceToman")
         VALUES ($1, $2, $3, 1, 250000)`,
        [orderFixture.itemId, orderFixture.id, fixture.product]
      );
      await client.query(
        `INSERT INTO "Payment" (id, "orderId", gateway, status, "amountToman", "createdAt", "updatedAt")
         VALUES ($1, $2, 'OFFLINE', 'PAID', 260000, NOW(), NOW())`,
        [orderFixture.paymentId, orderFixture.id]
      );
      await client.query(
        `INSERT INTO "OrderShipping" (id, "orderId", method, "priceToman", "trackingNo", status, history, "createdAt", "updatedAt")
         VALUES ($1, $2, 'STANDARD', 10000, $3, 'SHIPPED', $4::jsonb, NOW(), NOW())`,
        [
          orderFixture.shippingId,
          orderFixture.id,
          orderFixture.trackingNo,
          JSON.stringify({
            events: [
              {
                status: 'SHIPPED',
                timestamp: orderFixture.shippedAt,
                trackingNo: orderFixture.trackingNo,
                updatedBy: `${privateSentinel}@example.invalid`,
                notes: privateSentinel,
              },
              {
                kind: 'metadata',
                status: 'SHIPPED',
                timestamp: '2026-05-03T12:00:00.000Z',
                notes: privateSentinel,
              },
            ],
          }),
        ]
      );
      await client.query('COMMIT');
      modified = true;
    } catch (error) {
      await client.query('ROLLBACK');
      throw error;
    }

    const anonymous = browser();
    const health = await anonymous('/api/health');
    assert.equal(health.status, 200);
    assert.equal(health.json().services.database, 'connected');
    assert.equal(health.json().isolatedLocalDatabase, env.KK_DATABASE_KIND);
    assert.equal(
      health.json().isolatedLocalDatabasePort,
      new URL(env.DATABASE_URL).port
    );
    assert.match(health.headers.get('cache-control'), /no-store/);

    async function login(role, user, ip) {
      const request = browser(ip);
      const csrf = await request('/api/auth/csrf');
      assert.equal(csrf.status, 200);
      assert.ok(typeof csrf.json().csrfToken === 'string');
      const signedIn = await request('/api/auth/callback/credentials', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/x-www-form-urlencoded',
          'X-Auth-Return-Redirect': '1',
          Origin: origin,
          Referer: `${origin}/en/auth/login`,
        },
        body: new URLSearchParams({
          csrfToken: csrf.json().csrfToken,
          email: user?.email ?? `${role}@kiarakraft.invalid`,
          password,
          callbackUrl: `${origin}/en`,
        }),
      });
      assert.equal(signedIn.status, 200, 'Real credentials login failed');
      const destination = new URL(signedIn.json().url);
      const authError = destination.searchParams.get('error');
      assert.ok(
        !authError,
        `Credentials login returned ${authError && /^[A-Za-z]{1,40}$/.test(authError) ? authError : 'an authentication error'}`
      );
      assert.equal(
        destination.origin,
        origin,
        'Credentials login returned an off-origin destination'
      );
      const session = await request('/api/auth/session');
      assert.equal(session.status, 200);
      const sessionValue = session.json();
      assert.ok(
        sessionValue && typeof sessionValue === 'object',
        'Authenticated session missing after credentials login'
      );
      assert.equal(sessionValue.user?.id, user?.id ?? fixture[role]);
      assert.equal(sessionValue.user?.role, user?.role ?? role.toUpperCase());
      assertPrivateJSON(sessionValue);
      return request;
    }
    const buyer = await login('buyer');
    const seller = await login('seller');
    const loginWindow = await client.query(
      'SELECT count FROM "RateLimit" WHERE identifier=$1',
      [loginRateIdentifier]
    );
    assert.deepEqual(
      loginWindow.rows,
      [{ count: 2 }],
      'Expired login counter must restart for the two valid sign-ins'
    );
    assert.equal(
      (await anonymous('/api/auth/session')).json()?.user,
      undefined
    );

    for (const locale of ['fa', 'en']) {
      for (const [request, section] of [
        [buyer, 'seller'],
        [buyer, 'admin'],
        [seller, 'admin'],
      ]) {
        const denied = await request(`/${locale}/${section}`);
        assert.equal(denied.status, 403);
        assert.match(denied.headers.get('content-type'), /application\/json/);
        assert.deepEqual(denied.json(), { error: 'Unauthorized' });
      }
      for (const path of ['', '/orders', '/products']) {
        const route = `/${locale}/seller${path}`;
        const navigation = {
          headers: { accept: 'text/html' },
          redirect: 'manual',
        };
        const home = await buyer(route, navigation);
        assert.equal(home.status, 307);
        assert.equal(
          new URL(home.headers.get('location'), origin).pathname,
          `/${locale}`
        );
        const login = await anonymous(route, navigation);
        assert.equal(login.status, 307);
        const url = new URL(login.headers.get('location'), origin);
        assert.equal(url.pathname, `/${locale}/auth/login`);
        assert.equal(url.searchParams.get('callbackUrl'), route);
      }
      const onboarding = await seller(`/${locale}/seller/onboarding`, {
        redirect: 'manual',
      });
      redirected(onboarding, `/${locale}/seller`, origin);
      const page = await seller(`/${locale}/seller`);
      assert.equal(page.status, 200);
      const messages = JSON.parse(
        readFileSync(
          new URL(`../locales/${locale}.json`, import.meta.url),
          'utf8'
        )
      );
      assert.ok(page.text.includes(messages.seller.dashboard));
      assert.ok(!page.text.includes(`href="/${locale}/seller/onboarding"`));
      assert.ok(page.text.includes(`href="/${locale}/seller/profile"`));
      assert.doesNotMatch(page.text, /\s(?:name="nationalId"|type="file")/);
    }

    let missingPrivateCartHeader = false;
    for (const [request, quantity] of [
      [buyer, 1],
      [seller, 2],
      [buyer, 1],
    ]) {
      const cart = await request('/api/cart');
      assert.equal(cart.status, 200);
      assertPrivateJSON(cart.json());
      const item = cart.json().find(row => row.productId === fixture.product);
      assert.ok(
        item && item.quantity === quantity,
        'Cart crossed account boundaries or server uses another database'
      );
      assert.equal(item.product.seller.id, fixture.shop);
      if (!/no-store/.test(cart.headers.get('cache-control') ?? ''))
        missingPrivateCartHeader = true;
    }
    assert.equal((await anonymous('/api/cart')).status, 401);
    assert.equal(
      (await seller(`/api/seller/products/${fixture.product}/get`)).status,
      200
    );
    assert.equal(
      (await buyer(`/api/seller/products/${fixture.product}/get`)).status,
      401
    );
    const ownProfile = await seller('/api/seller/profile');
    assert.equal(ownProfile.status, 200);
    assert.match(ownProfile.headers.get('cache-control') ?? '', /no-store/);
    assert.equal(ownProfile.json().sellerProfile.id, fixture.shop);
    assertPrivateJSON(ownProfile.json());

    const ownExport = await seller('/api/account/data/export');
    assert.equal(ownExport.status, 200);
    assert.match(ownExport.headers.get('cache-control') ?? '', /no-store/);
    assertPrivateJSON(ownExport.json());
    const exportedProfile = ownExport.json().sellerData.profile;
    assert.equal(exportedProfile.id, fixture.shop);
    assert.ok(
      exportedProfile.products.some(product => product.id === fixture.product)
    );

    async function readOwnSellerOrder() {
      const response = await seller('/api/seller/orders');
      assert.equal(response.status, 200);
      assert.match(
        response.headers.get('cache-control') ?? '',
        /private, no-store/
      );
      const order = response.json().find(row => row.id === orderFixture.id);
      assert.ok(order, 'Synthetic order must remain visible to its seller');
      assert.equal(order.items[0].id, orderFixture.itemId);
      return order;
    }

    const shippedOrder = await readOwnSellerOrder();
    assert.equal(shippedOrder.status, 'SHIPPED');
    assert.ok(shippedOrder.address?.phone);
    async function checkSellerDelivery(visible) {
      for (const locale of ['fa', 'en']) {
        const path = `/${locale}/seller/orders?q=${orderFixture.id}`;
        for (const response of [
          await seller(path),
          await seller(path + '&_rsc=', { headers: { RSC: '1' } }),
        ]) {
          assert.equal(response.status, 200);
          assert.ok(response.text.includes(orderFixture.id));
          assert.equal(response.text.includes('not deliverable'), visible);
          assert.ok(!response.text.includes(orderFixture.trackingNo));
        }
      }
    }
    await checkSellerDelivery(true);
    const missingOrder = `/api/orders/http-smoke-missing-${nonce}`;
    assert.equal((await buyer(missingOrder)).status, 404);
    assert.equal((await anonymous(missingOrder)).status, 401);
    const orderPath = `/api/orders/${orderFixture.id}`;
    assert.equal((await seller(orderPath)).status, 404);
    assert.equal((await anonymous(orderPath)).status, 401);
    const transferPath = orderPath + '?view=transfer';
    assert.equal((await seller(transferPath)).status, 404);
    assert.equal((await anonymous(transferPath)).status, 401);
    async function checkTransfer(pending) {
      const response = await buyer(transferPath);
      assert.equal(response.status, 200);
      assert.match(response.headers.get('cache-control'), /private, no-store/);
      assert.deepEqual(response.json(), { pending });
    }
    await checkTransfer(false);
    const receipt = await buyer(orderPath);
    assert.equal(receipt.status, 200);
    assert.match(receipt.headers.get('cache-control'), /private, no-store/);
    const receiptData = receipt.json();
    assert.equal(receiptData.address.id, fixture.address);
    assert.equal(receiptData.items[0].product.id, fixture.product);
    assert.deepEqual(receiptData.shipping.history.events, [
      {
        status: 'SHIPPED',
        timestamp: orderFixture.shippedAt,
        trackingNo: orderFixture.trackingNo,
      },
    ]);
    const callbackPath = paymentCallback + '?orderId=' + orderFixture.id;
    const callbackOptions = {
      redirect: 'manual',
      headers: { referer: origin + '/en/checkout' },
    };
    const ownerReturn = await buyer(callbackPath, callbackOptions);
    assert.equal(ownerReturn.status, 307);
    assert.match(ownerReturn.headers.get('cache-control'), /private, no-store/);
    const ownerPath = ownerReturn.headers.get('location');
    assert.match(ownerPath, /^\/en\/order\//);
    const ownerLocation = new URL(ownerPath, origin);
    assert.equal(ownerLocation.origin, origin);
    assert.equal(ownerLocation.pathname, '/en/order/success');
    assert.equal(ownerLocation.searchParams.get('orderId'), orderFixture.id);
    for (const request of [seller, anonymous]) {
      const denied = await request(callbackPath, callbackOptions);
      assert.equal(denied.status, 307);
      assert.match(denied.headers.get('cache-control'), /private, no-store/);
      const deniedPath = denied.headers.get('location');
      assert.match(deniedPath, /^\/en\/order\//);
      const location = new URL(deniedPath, origin);
      assert.equal(location.origin, origin);
      assert.equal(location.pathname, '/en/order/failed');
      assert.equal(location.searchParams.get('reason'), 'payment_not_found');
      assert.equal(location.searchParams.get('orderId'), null);
    }
    const savedCommerce = await client.query(
      'SELECT o.status AS "orderStatus", p.status AS "paymentStatus" FROM "Order" o JOIN "Payment" p ON p."orderId"=o.id WHERE o.id=$1 AND p.id=$2',
      [orderFixture.id, orderFixture.paymentId]
    );
    assert.deepEqual(savedCommerce.rows, [
      { orderStatus: 'SHIPPED', paymentStatus: 'PAID' },
    ]);

    const accountValues = [
      env.TRANSFER_ACCOUNT_HOLDER,
      env.TRANSFER_BANK,
      env.TRANSFER_CARD_NUMBER,
      env.TRANSFER_IBAN,
    ];
    function checkAccount(response, show = false) {
      for (const value of accountValues) {
        assert.ok(value);
        assert.equal(
          response.text.includes(value),
          show,
          'Unexpected transfer account visibility'
        );
      }
      if (show) {
        assert.equal(response.status, 200);
        assert.match(response.headers.get('cache-control'), /private/);
        assert.match(response.headers.get('cache-control'), /no-store/);
      }
    }
    const receiptTitles = { fa: 'جزئیات سفارش', en: 'Order Details' };
    for (const locale of ['fa', 'en']) {
      const buyerOrderPage = `/${locale}/account/orders/${orderFixture.id}`;
      const redirects = [
        [`/${locale}/order/${orderFixture.id}`, buyerOrderPage],
        [`/${locale}/order/success?orderId=${orderFixture.id}`, buyerOrderPage],
        [`/${locale}/order/success`, `/${locale}/account/orders`],
      ];
      for (const [from, destination] of redirects) {
        const result = await buyer(from, { redirect: 'manual' });
        assert.equal(result.status, 307);
        assert.equal(
          new URL(result.headers.get('location'), origin).href,
          origin + destination
        );
      }
      const deniedReceipt = await seller(buyerOrderPage);
      // A streamed page keeps status 200 and carries the not-found marker instead.
      assert.ok(
        deniedReceipt.status === 404 ||
          deniedReceipt.text.includes('NEXT_HTTP_ERROR_FALLBACK;404')
      );
      for (const secret of [orderFixture.trackingNo, 'not deliverable'])
        assert.ok(!deniedReceipt.text.includes(secret));

      const orderHtml = await buyer(buyerOrderPage);
      checkAccount(orderHtml);
      checkAccount(
        await buyer(`/${locale}/order/placed?orderId=${orderFixture.id}`, {
          redirect: 'manual',
        })
      );
      const orderMarkup = assertReceiptMarkup(
        orderHtml,
        locale,
        receiptTitles[locale]
      );
      for (const shown of [orderFixture.trackingNo, 'not deliverable'])
        assert.ok(orderMarkup.includes(shown));
      const orderRsc = await buyer(`${buyerOrderPage}?_rsc=`, {
        headers: { RSC: '1' },
      });
      assert.equal(orderRsc.status, 200);
      assert.match(orderRsc.headers.get('content-type'), /text\/x-component/);
      assert.ok(orderRsc.text.includes(orderFixture.trackingNo));

      const product = await anonymous(
        `/api/products/${fixture.product}?locale=${locale}`
      );
      assert.equal(product.status, 200);
      assert.equal(product.json().id, fixture.product);
      assert.equal(product.json().seller.id, fixture.shop);
      assertPrivateJSON(product.json());
      const deliveryPage = await anonymous(`/${locale}/legal/shipping`);
      checkAccount(deliveryPage);
      for (const route of [
        `/${locale}/product/synthetic-ceramic-bowl`,
        `/${locale}/shop/synthetic-studio`,
      ]) {
        const html = await anonymous(`${route}?applicationSmoke=${nonce}`);
        assert.equal(html.status, 200);
        assert.match(html.headers.get('content-type'), /text\/html/);
        assert.match(html.text, new RegExp(`<html[^>]*lang="${locale}"`));
        assert.match(
          html.text,
          new RegExp(`<html[^>]*dir="${locale === 'fa' ? 'rtl' : 'ltr'}"`)
        );
        assert.ok(
          html.text.includes('synthetic-ceramic-bowl') ||
            html.text.includes(fixture.product)
        );
        checkAccount(html);
        if (route.includes('/product/')) {
          const rates =
            locale === 'fa'
              ? [
                  '۵۰٬۰۰۰ تومان',
                  '۵ تا ۷ روز کاری',
                  '۱۲۰٬۰۰۰ تومان',
                  '۲ تا ۳ روز کاری',
                  'دریافت از فروشگاه',
                  'رایگان',
                ]
              : [
                  '50,000 TMN',
                  '5 to 7 working days',
                  '120,000 TMN',
                  '2 to 3 working days',
                  'Store Pickup',
                  'Free',
                ];
          for (const value of rates) {
            for (const page of [html, deliveryPage])
              assert.ok(
                sanitizeHtml(page.text, { allowedTags: [] }).includes(value),
                value
              );
          }
        }
        const expectedContent = route.includes('/product/')
          ? product.json().title
          : 'Synthetic Studio';
        assert.ok(
          typeof expectedContent === 'string' && expectedContent.length > 0
        );
        assert.ok(
          html.text.includes(expectedContent),
          'Fixture content missing from rendered HTML'
        );
        // Next 16 validates the RSC cache key against router headers. A full
        // RSC request without state/prefetch headers has the empty cache key.
        const rsc = await anonymous(
          `${route}?applicationSmoke=${nonce}&_rsc=`,
          {
            headers: { RSC: '1' },
          }
        );
        assert.equal(rsc.status, 200);
        assert.match(rsc.headers.get('content-type'), /text\/x-component/);
        assert.ok(
          rsc.text.includes('synthetic-ceramic-bowl') ||
            rsc.text.includes(fixture.product)
        );
        assert.ok(
          rsc.text.includes(expectedContent),
          'Fixture content missing from rendered RSC'
        );
        // HTML/RSC contain legitimate translated field labels. Sentinel values,
        // rather than generic words such as "password", detect actual leakage.
      }
    }
    const paymentStatus = async status => {
      const changed = await client.query(
        'UPDATE "Payment" SET status=$1 WHERE id=$2 AND "orderId"=$3',
        [status, orderFixture.paymentId, orderFixture.id]
      );
      assert.equal(changed.rowCount, 1);
    };
    for (const status of ['PENDING', 'CANCELED']) {
      const changed = await client.query(
        'UPDATE "Order" SET status=$1 WHERE id=$2 AND "userId"=$3',
        [status, orderFixture.id, fixture.buyer]
      );
      assert.equal(changed.rowCount, 1);
      const order = await readOwnSellerOrder();
      assert.equal(order.status, status);
      assert.equal(order.address, null);
      await checkSellerDelivery(false);
      await paymentStatus('PENDING');
      await checkTransfer(status === 'PENDING');
      for (const locale of ['fa', 'en']) {
        for (const path of [
          `/${locale}/account/orders/${orderFixture.id}`,
          `/${locale}/order/placed?orderId=${orderFixture.id}`,
        ]) {
          for (const headers of [{}, { RSC: '1' }]) {
            const options = { headers, redirect: 'manual' };
            const target = headers.RSC
              ? path + (path.includes('?') ? '&' : '?') + '_rsc='
              : path;
            const own = await buyer(target, options);
            if (status === 'PENDING') {
              assert.equal(own.status, 200);
              assert.match(
                own.headers.get('content-type'),
                headers.RSC ? /text\/x-component/ : /text\/html/
              );
            }
            checkAccount(own, status === 'PENDING');
            checkAccount(await seller(target, options));
            checkAccount(await anonymous(target, options));
          }
        }
      }
      await paymentStatus('PAID');
      await checkTransfer(false);
    }
    // The same owned fixture now represents a delivered order with no
    // recorded delivery event. The receipt should show localized support.
    const delivered = await client.query(
      'UPDATE "Order" SET status=$1 WHERE id=$2 AND "userId"=$3',
      ['DELIVERED', orderFixture.id, fixture.buyer]
    );
    assert.equal(delivered.rowCount, 1);
    const deliveryHelp = {
      fa: 'تاریخ تحویل سفارش قابل تأیید نیست. برای پیگیری مرجوعی با پشتیبانی تماس بگیرید.',
      en: 'We could not confirm the delivery date. Contact support for help with a return.',
    };
    const supportLink = { fa: 'تماس با پشتیبانی', en: 'Contact support' };
    for (const locale of ['fa', 'en']) {
      const orderHtml = await buyer(
        `/${locale}/account/orders/${orderFixture.id}`
      );
      const markup = assertReceiptMarkup(
        orderHtml,
        locale,
        receiptTitles[locale]
      );
      assert.ok(
        markup.includes(deliveryHelp[locale]),
        `Missing visible ${locale} delivery help`
      );
      assert.ok(
        markup.includes(
          `<a href="/${locale}/contact">${supportLink[locale]}</a>`
        ),
        `Missing visible ${locale} support link`
      );
    }
    assert.ok(
      !missingPrivateCartHeader,
      'Authenticated cart response must be private/no-store'
    );
    await checkPageWeight(browser());
    await checkAccess({
      client,
      kind: env.KK_DATABASE_KIND,
      origin,
      browser,
      login,
      assertPrivateJSON,
    });
  } finally {
    try {
      if (modified) {
        // Restore verification data independently, even if a concurrent cart
        // change makes the later cart cleanup refuse to delete anything.
        const restored = await client.query(
          'UPDATE "SellerProfile" SET "verificationNotes"=$1, "docsFolder"=$2, "nationalIdHash"=$3, "verifiedBy"=$4 WHERE id=$5 AND "userId"=$6',
          [
            baseline.shop.verificationNotes,
            baseline.shop.docsFolder,
            baseline.shop.nationalIdHash,
            baseline.shop.verifiedBy,
            fixture.shop,
            fixture.seller,
          ]
        );
        assert.equal(
          restored.rowCount,
          1,
          'Synthetic seller disappeared before cleanup'
        );
        await client.query('BEGIN');
        try {
          const shipment = await client.query(
            'DELETE FROM "OrderShipping" WHERE id=$1 AND "orderId"=$2',
            [orderFixture.shippingId, orderFixture.id]
          );
          const item = await client.query(
            'DELETE FROM "OrderItem" WHERE id=$1 AND "orderId"=$2 AND "productId"=$3',
            [orderFixture.itemId, orderFixture.id, fixture.product]
          );
          const payment = await client.query(
            'DELETE FROM "Payment" WHERE id=$1 AND "orderId"=$2',
            [orderFixture.paymentId, orderFixture.id]
          );
          const order = await client.query(
            'DELETE FROM "Order" WHERE id=$1 AND "userId"=$2 AND "addressId"=$3',
            [orderFixture.id, fixture.buyer, fixture.address]
          );
          assert.equal(shipment.rowCount, 1);
          assert.equal(item.rowCount, 1);
          assert.equal(payment.rowCount, 1);
          assert.equal(order.rowCount, 1);
          for (const role of ['buyer', 'seller']) {
            const oldCart = baseline.carts.find(
              cart => cart.userId === fixture[role]
            );
            const cartId = oldCart?.id ?? `http-smoke-${nonce}-${role}`;
            const oldItem = baseline.cartItems.find(
              item => item.cartId === cartId
            );
            if (oldItem)
              await client.query(
                'UPDATE "CartItem" SET quantity=$1 WHERE id=$2 AND "cartId"=$3 AND "productId"=$4',
                [oldItem.quantity, oldItem.id, cartId, fixture.product]
              );
            else
              await client.query(
                'DELETE FROM "CartItem" WHERE "cartId"=$1 AND "productId"=$2',
                [cartId, fixture.product]
              );
            if (!oldCart) {
              const deleted = await client.query(
                'DELETE FROM "Cart" WHERE id=$1 AND "userId"=$2 AND NOT EXISTS (SELECT 1 FROM "CartItem" WHERE "cartId"=$1)',
                [cartId, fixture[role]]
              );
              assert.equal(
                deleted.rowCount,
                1,
                'Refusing to remove a concurrently changed fixture cart'
              );
            }
          }
          await client.query('DELETE FROM "RateLimit" WHERE identifier=$1', [
            loginRateIdentifier,
          ]);
          await client.query(
            'DELETE FROM "RateLimit" WHERE identifier = ANY($1::text[])',
            [smokeRateIdentifiers]
          );
          await client.query('DELETE FROM "RateLimit" WHERE identifier=$1', [
            profileRateIdentifier,
          ]);
          const previousRate = baseline.profileRate;
          if (previousRate)
            await client.query(
              'INSERT INTO "RateLimit" (id, identifier, count, "resetTime", "createdAt", "updatedAt") VALUES ($1,$2,$3,$4,$5,$6)',
              [
                previousRate.id,
                profileRateIdentifier,
                previousRate.count,
                previousRate.resetTime,
                previousRate.createdAt,
                previousRate.updatedAt,
              ]
            );
          await client.query('COMMIT');
        } catch (error) {
          await client.query('ROLLBACK');
          throw error;
        }
        const shop = (
          await client.query(
            'SELECT id, "userId", handle, "verificationNotes", "docsFolder", "nationalIdHash", "verifiedBy" FROM "SellerProfile" WHERE id=$1 AND "userId"=$2',
            [fixture.shop, fixture.seller]
          )
        ).rows[0];
        const carts = (
          await client.query(
            'SELECT * FROM "Cart" WHERE "userId" = ANY($1::text[]) ORDER BY "userId"',
            [[fixture.buyer, fixture.seller]]
          )
        ).rows;
        const cartItems = (
          await client.query(
            'SELECT i.* FROM "CartItem" i JOIN "Cart" c ON c.id=i."cartId" WHERE c."userId" = ANY($1::text[]) AND i."productId"=$2 ORDER BY i.id',
            [[fixture.buyer, fixture.seller], fixture.product]
          )
        ).rows;
        const smokeRates = await client.query(
          'SELECT id FROM "RateLimit" WHERE identifier = ANY($1::text[])',
          [smokeRateIdentifiers]
        );
        assert.equal(smokeRates.rowCount, 0);
        assert.ok(
          JSON.stringify({
            shop,
            carts,
            cartItems,
            profileRate: await readProfileRate(),
          }) === JSON.stringify(baseline),
          'Synthetic fixture baseline was not restored exactly'
        );
      }
    } finally {
      await client.end();
    }
  }
  console.log(
    '✓ local HTTP auth, ownership, cart isolation, seller profile/export and order contact, and fa/en HTML/RSC privacy smoke passed; fixture baseline restored'
  );
}

run().catch(error => {
  console.error(`Application HTTP smoke failed: ${error.message}`);
  process.exitCode = 1;
});
