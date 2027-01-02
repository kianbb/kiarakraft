import assert from 'node:assert/strict';
import {
  createHash,
  randomBytes,
  randomUUID,
  timingSafeEqual,
} from 'node:crypto';
import pg from 'pg';
import { z } from 'zod';
import {
  baseGrants,
  baseTypes,
  grants,
  searchFunctions,
  table,
  runtimeGrantSql,
  verifyEventGrants,
  verifyJobGrants,
  verifyRuntimeGrants,
} from '../scripts/staging/runtime-grants.mjs';
import { require as tsxRequire } from 'tsx/cjs/api';
import { PrismaClient } from '@prisma/client';
import { PrismaPg } from '@prisma/adapter-pg';
import {
  assertLocalDatabase,
  safeEnvironment,
} from '../scripts/dev/environment.mjs';
import {
  connectLocal,
  isolatedClient,
  localPrismaPoolOptions,
  verifyIdentity,
} from '../scripts/dev/database.mjs';
const { verifyProductionDatabaseIdentity } = tsxRequire(
  '../lib/production-database.ts',
  import.meta.url
);
const { guardPrismaDatabase } = tsxRequire(
  '../lib/staging-database.ts',
  import.meta.url
);

async function checkGrants(runtime) {
  let checked = 0;
  for (const [allowed, names] of Object.entries(grants)) {
    for (const name of names) {
      for (const privilege of [
        'SELECT',
        'INSERT',
        'UPDATE',
        'DELETE',
        'TRUNCATE',
        'REFERENCES',
        'TRIGGER',
      ]) {
        const result = await runtime.query(
          'SELECT has_table_privilege($1, $2) AS allowed',
          [table(name), privilege]
        );
        assert.equal(
          result.rows[0].allowed,
          allowed.split(', ').includes(privilege),
          `${name} ${privilege}`
        );
        checked++;
      }
    }
  }
  assert.equal(checked, 210);
}

async function verifyFixtureCommerce(runtime, id) {
  await runtime.query('BEGIN');
  try {
    const rank = await runtime.query(
      "SELECT public.product_search_rank('rug', 'wool', 'rug') IS NOT NULL AS works"
    );
    assert.equal(rank.rows[0].works, true);
    for (let count = 1; count <= 2; count++) {
      const result = await runtime.query(
        `INSERT INTO public."RateLimit" (id,identifier,count,"resetTime","updatedAt")
         VALUES ($1,$1,1,NOW(),NOW())
         ON CONFLICT (identifier) DO UPDATE SET count = "RateLimit".count + 1
         RETURNING count`,
        [id]
      );
      assert.equal(result.rows[0].count, count);
    }
    const order = await runtime.query(
      `INSERT INTO public."Order" (id,"userId","addressId",status,"totalToman","updatedAt")
       SELECT $1,"userId",id,'SHIPPED',260000,NOW()
       FROM public."Address" WHERE id='kk_local_address' AND "userId"='kk_local_buyer'`,
      [id]
    );
    assert.equal(order.rowCount, 1);
    await runtime.query(
      `INSERT INTO public."OrderItem" (id,"orderId","productId",quantity,"unitPriceToman")
       VALUES ($1,$1,'kk_local_bowl',1,250000)`,
      [id]
    );
    await runtime.query(
      `INSERT INTO public."Payment" (id,"orderId",gateway,status,"amountToman","updatedAt")
       VALUES ($1,$1,'OFFLINE','PAID',260000,NOW())`,
      [id]
    );
    await runtime.query(
      `INSERT INTO public."OrderShipping" (id,"orderId",method,"priceToman",status,"updatedAt")
       VALUES ($1,$1,'STANDARD',10000,'SHIPPED',NOW())`,
      [id]
    );
    await runtime.query(
      `UPDATE public."OrderShipping" SET status='DELIVERED' WHERE id=$1`,
      [id]
    );
    await runtime.query(
      `INSERT INTO public."ReturnRequest" (id,"orderId","orderItemId","userId","updatedAt")
       VALUES ($1,$1,$1,'kk_local_buyer',NOW())`,
      [id]
    );
    const returned = await runtime.query(
      `UPDATE public."ReturnRequest" SET status='RECEIVED' WHERE id=$1 RETURNING status`,
      [id]
    );
    assert.equal(returned.rows[0].status, 'RECEIVED');
    await runtime.query(
      `INSERT INTO public."NotificationLog" (id,type,channel,status)
       VALUES ($1,'return_received','email','pending')`,
      [id]
    );
    await runtime.query(
      'SELECT id FROM public."Order" WHERE id=$1 FOR UPDATE',
      [id]
    );
  } finally {
    await runtime.query('ROLLBACK');
  }
}

// Use the real listing, checkout, capture and worker code, bound to a single
// restricted transaction. Synthetic handlers have no external side effects.
async function verifyJobWriters(guarded) {
  const { loadRoute } = tsxRequire('./helpers/load-route.ts', import.meta.url);
  const library = name => tsxRequire('../lib/' + name + '.ts', import.meta.url);
  const rollback = new Error('rollback restricted fixtures');
  const id = randomBytes(12).toString('hex');
  let listingId;
  let orderId;
  await assert.rejects(
    guarded.$transaction(
      async tx => {
        assert.equal(
          await tx.job.count({
            where: { status: { in: ['PENDING', 'RUNNING'] } },
          }),
          0
        );
        const db = {
          address: tx.address,
          cart: tx.cart,
          user: tx.user,
          payment: tx.payment,
          $executeRaw: tx.$executeRaw.bind(tx),
          $queryRaw: tx.$queryRaw.bind(tx),
          $transaction: callback => callback(tx),
        };
        const dependencies = {
          'node:crypto': { createHash, randomUUID, timingSafeEqual },
          'next/server': { NextResponse: Response },
          '@/lib/csrf': { withCSRF: fn => fn },
          '@/lib/rateLimit': { withRateLimit: (_, fn) => fn },
          '@/lib/jobs/schedule': { scheduleJobs() {}, scheduleDueJobs() {} },
          '@/lib/prisma': { prisma: db },
          '@/lib/events': library('events'),
          '@/lib/json-input': library('json-input'),
          '@/lib/deployment-policy': { isStagingDeployment: () => false },
          '@/lib/product-moderation': library('product-moderation'),
          '@sentry/nextjs': {
            captureException(error) {
              throw error;
            },
          },
          './policy': library('jobs/policy'),
          './registry': library('jobs/registry'),
        };
        const queue = loadRoute('lib/jobs/enqueue.ts', dependencies);
        const productJobs = loadRoute('lib/jobs/product-enqueue.ts', {
          ...dependencies,
          './enqueue': queue,
          './schedule': {},
          '@/lib/cache': {},
        });
        const post = (handler, body) =>
          handler(
            new Request('http://local.invalid', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify(body),
            })
          );
        const listing = loadRoute('app/api/seller/products/route.ts', {
          ...dependencies,
          '@/lib/auth': {
            auth: async () => ({
              user: { role: 'SELLER', email: 'seller@kiarakraft.invalid' },
            }),
          },
          '@/lib/product-input': library('product-input'),
          '@/lib/listing-draft': library('listing-draft'),
          '@/lib/input-sanitization': library('input-sanitization'),
          '@/lib/jobs/product-enqueue': productJobs,
        });
        const listed = await post(listing.POST, {
          slug: id,
          name: 'کاسه',
          description: 'Synthetic listing',
          facts: { material: 'Clay' },
          price: 250000,
          stock: 2,
          useAI: false,
        });
        assert.equal(listed.status, 200);
        listingId = (await listed.json()).id;
        assert.deepEqual(
          await tx.event.findMany({
            where: { productId: listingId },
            select: { type: true, actorId: true },
            orderBy: { type: 'asc' },
          }),
          [
            { type: 'LISTING_CREATED', actorId: 'kk_local_seller' },
            { type: 'LISTING_SUBMITTED', actorId: 'kk_local_seller' },
          ]
        );
        await tx.productEnhancementSuggestion.create({
          data: { productId: listingId, sourceRevision: 0, content: {} },
        });
        await tx.productEnhancementSuggestion.update({
          where: { productId: listingId },
          data: { content: { title: 'Draft' } },
        });
        await tx.productEnhancementSuggestion.delete({
          where: { productId: listingId },
        });

        await tx.product.update({
          where: { id: listingId },
          data: { eligibilityStatus: 'APPROVED' },
        });
        const cart = await tx.cart.upsert({
          where: { userId: 'kk_local_buyer' },
          create: { userId: 'kk_local_buyer' },
          update: {},
        });
        const item = await tx.cartItem.create({
          data: { cartId: cart.id, productId: listingId },
        });
        const checkout = loadRoute('app/api/orders/route.ts', {
          ...dependencies,
          '@/lib/auth': {
            auth: async () => ({ user: { email: 'buyer@kiarakraft.invalid' } }),
          },
          '@/lib/cart': library('cart'),
          '@/lib/listing-title': library('listing-title'),
          '@/lib/orderPreflight': library('orderPreflight'),
          '@/lib/shipping': library('shipping'),
          zod: { z },
        });
        const placed = await post(checkout.POST, {
          addressId: 'kk_local_address',
          shippingMethod: 'PICKUP',
          itemIds: [item.id],
        });
        assert.equal(placed.status, 200);
        const order = await placed.json();
        orderId = order.id;
        assert.equal(
          await tx.event.count({
            where: { orderId, type: 'ORDER_PLACED', actorId: 'kk_local_buyer' },
          }),
          1
        );
        await tx.payment.create({
          data: {
            orderId,
            gateway: 'OFFLINE',
            status: 'PENDING',
            amountToman: order.totalToman,
          },
        });
        const capture = loadRoute('app/api/admin/payments/mark-paid/route.ts', {
          ...dependencies,
          '@/lib/operator': loadRoute('lib/operator.ts', {
            ...dependencies,
            'next/navigation': {},
            '@/lib/auth': {
              auth: async () => ({
                user: { id: 'kk_local_admin', role: 'ADMIN' },
              }),
            },
          }),
          zod: { z },
          '@/lib/digits': library('digits'),
          '@/lib/jobs/notification-enqueue': loadRoute(
            'lib/jobs/notification-enqueue.ts',
            { './enqueue': queue }
          ),
          '@/lib/cache': { revalidateProductPublication() {} },
          '@/lib/orderStock': library('orderStock'),
          '@/lib/fulfillment': library('fulfillment'),
          '@/lib/offline-payment-order': library('offline-payment-order'),
        });
        const response = await post(capture.POST, {
          orderId,
          amountToman: order.totalToman,
          reference: 'Synthetic transfer',
        });
        assert.equal(response.status, 200);
        assert.equal(
          (await tx.payment.findUniqueOrThrow({ where: { orderId } })).status,
          'PAID'
        );
        assert.equal(
          (await tx.order.findUniqueOrThrow({ where: { id: orderId } })).status,
          'PAID'
        );
        // The same order has an admin capture and a buyer placement. Only
        // the buyer's own activity and the approved fields can be exported.
        const account = loadRoute('app/api/account/data/export/route.ts', {
          ...dependencies,
          '@/lib/db': {
            db: {
              ...db,
              order: tx.order,
              review: tx.review,
              returnRequest: tx.returnRequest,
              event: tx.event,
            },
          },
          '@/lib/auth': {
            auth: async () => ({
              user: { id: 'kk_local_buyer', role: 'BUYER' },
            }),
          },
          '@/lib/public-product': library('public-product'),
          '@/lib/order-read': library('order-read'),
          '@/lib/seller-profile-read': library('seller-profile-read'),
          '@/lib/wishlist': library('wishlist'),
        });
        const download = await account.GET();
        assert.equal(download.status, 200);
        const activity = (await download.json()).events;
        const forOrder = activity.filter(event => event.orderId === orderId);
        assert.equal(forOrder.length, 1);
        assert.equal(forOrder[0].type, 'ORDER_PLACED');
        assert.deepEqual(Object.keys(forOrder[0]).sort(), [
          'locale',
          'occurredAt',
          'orderId',
          'productId',
          'type',
        ]);
        assert.equal(
          activity.some(event => event.productId === listingId),
          false
        );

        const done = async () => ({});
        assert.equal(
          await tx.event.count({
            where: {
              orderId,
              type: 'PAYMENT_CONFIRMED',
              actorId: 'kk_local_admin',
            },
          }),
          1
        );
        const runner = loadRoute(
          'lib/jobs/runner.ts',
          {
            ...dependencies,
            '@/lib/progress-messages': library('progress-messages'),
            '@/lib/log': library('log'),
            '@sentry/nextjs': {},
            './handlers': {
              handlers: {
                PRODUCT_TRANSLATION: done,
                PRODUCT_ASSESSMENT: done,
                NOTIFICATION: done,
              },
            },
          },
          { globals: { AbortController, setTimeout, clearTimeout } }
        );
        const batch = await runner.runJobs({ limit: 4, workerId: id });
        assert.equal(batch.succeeded, 4);
        const removed = await tx.job.deleteMany({
          where: {
            status: 'SUCCEEDED',
            lockedBy: null,
            OR: [
              { payload: { path: ['productId'], equals: listingId } },
              { payload: { path: ['orderId'], equals: orderId } },
            ],
          },
        });
        assert.equal(removed.count, 4);

        const { recordProductView } = dependencies['@/lib/events'];
        await tx.productViewDaily.create({
          data: { productId: listingId, day: new Date('1999-01-01'), count: 5 },
        });
        const productView = {
          productId: listingId,
          locale: 'fa',
          sessionId: randomUUID(),
        };
        assert.equal(await recordProductView(tx, productView), true);
        assert.equal(await recordProductView(tx, productView), false);
        assert.equal(
          await recordProductView(tx, {
            ...productView,
            sessionId: randomUUID(),
          }),
          true
        );
        const cronSecret = 'synthetic-release-cron';
        const sweep = loadRoute(
          'lib/jobs/http.ts',
          {
            ...dependencies,
            '@/lib/prisma': { prisma: tx },
            './runner': runner,
          },
          { env: { CRON_SECRET: cronSecret } }
        );
        const daily = await sweep.sweepJobsRequest(
          new Request('http://local.invalid/api/jobs/cron', {
            headers: { Authorization: 'Bearer ' + cronSecret },
          })
        );
        assert.equal(daily.status, 200);
        assert.ok((await daily.json()).deletedProductViews >= 1);
        assert.deepEqual(
          await tx.productViewDaily.findMany({
            where: { productId: listingId },
            select: { count: true },
          }),
          [{ count: 2 }]
        );
        throw rollback;
      },
      { timeout: 15000 }
    ),
    error => error === rollback
  );
  assert.equal(await guarded.product.count({ where: { id: listingId } }), 0);
  assert.equal(
    await guarded.productViewDaily.count({ where: { productId: listingId } }),
    0
  );
  assert.equal(await guarded.order.count({ where: { id: orderId } }), 0);
  assert.equal(
    await guarded.event.count({
      where: { OR: [{ productId: listingId }, { orderId }] },
    }),
    0
  );
}

async function verifyGuardedPrisma(runtime, target, policy) {
  const prisma = new PrismaClient({
    adapter: new PrismaPg(localPrismaPoolOptions(target.href, 'test'), {
      schema: 'public',
    }),
  });
  try {
    const guarded = guardPrismaDatabase(prisma, () =>
      verifyProductionDatabaseIdentity(runtime, policy)
    );
    const [product, identity] = await guarded.$transaction(
      async transaction => [
        await transaction.product.findUnique({
          where: { id: 'kk_local_bowl' },
          select: { id: true },
        }),
        await transaction.$queryRaw`SELECT current_user::text AS role`,
      ]
    );
    assert.equal(product.id, 'kk_local_bowl');
    assert.deepEqual(identity, [{ role: policy.roleName }]);

    await verifyJobWriters(guarded);
    const refused = guardPrismaDatabase(prisma, () =>
      verifyProductionDatabaseIdentity(runtime, {
        ...policy,
        roleName: 'other_runtime',
      })
    );
    await assert.rejects(
      refused.product.count(),
      /identity or role permissions/
    );
  } finally {
    await prisma.$disconnect();
  }
}

async function main() {
  const env = safeEnvironment({ kind: 'test', nodeEnv: 'test' });
  const target = assertLocalDatabase(env.DATABASE_URL, 'test');
  const owner = await connectLocal(env.DATABASE_URL, 'test');
  const roleName = `kk_release_${randomBytes(6).toString('hex')}`;
  const role = pg.escapeIdentifier(roleName);
  const password = randomBytes(24).toString('base64url');
  let created = false;
  let runtime;
  try {
    await verifyIdentity(owner, 'test');
    await owner.query(`CREATE ROLE ${role} LOGIN PASSWORD ${pg.escapeLiteral(password)}
      NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT NOREPLICATION NOBYPASSRLS`);
    created = true;
    await owner.query(`GRANT CONNECT ON DATABASE kiarakraft_test TO ${role}`);
    await owner.query(`GRANT USAGE ON SCHEMA public TO ${role}`);
    for (const [privileges, names] of Object.entries(baseGrants)) {
      await owner.query(
        `GRANT ${privileges} ON ${names.map(table).join(', ')} TO ${role}`
      );
    }
    await owner.query(
      `GRANT USAGE ON TYPE ${baseTypes.map(table).join(', ')} TO ${role}`
    );
    await owner.query(
      `GRANT EXECUTE ON FUNCTION ${searchFunctions.map(name => `public.${name}`).join(', ')} TO ${role}`
    );

    const runtimeTarget = new URL(target);
    runtimeTarget.username = roleName;
    runtimeTarget.password = password;
    runtime = isolatedClient(runtimeTarget);
    await runtime.connect();
    const policy = { databaseName: 'kiarakraft_test', roleName };
    await verifyProductionDatabaseIdentity(runtime, policy);
    await assert.rejects(
      verifyProductionDatabaseIdentity(runtime, {
        ...policy,
        roleName: 'other_runtime',
      })
    );
    await assert.rejects(
      verifyJobGrants(runtime),
      /Missing runtime job privileges/
    );
    await assert.rejects(
      verifyEventGrants(runtime),
      /Missing runtime event privileges/
    );
    const grantSql = runtimeGrantSql(roleName);
    await owner.query(grantSql);
    await verifyRuntimeGrants(runtime);
    // Check explicit enum grants separately from privileges inherited via PUBLIC.
    const enumGrants = await owner.query(
      `SELECT t.typname AS name
       FROM pg_type t
       JOIN pg_namespace n ON n.oid = t.typnamespace
       CROSS JOIN LATERAL aclexplode(t.typacl) acl
       JOIN pg_roles r ON r.oid = acl.grantee
       WHERE n.nspname = 'public' AND r.rolname = $1
         AND t.typname IN ('EventActorRole', 'EventType', 'ProductAttributeKey') AND acl.privilege_type = 'USAGE'
       ORDER BY t.typname`,
      [roleName]
    );
    assert.deepEqual(enumGrants.rows, [
      { name: 'EventActorRole' },
      { name: 'EventType' },
      { name: 'ProductAttributeKey' },
    ]);
    await owner.query(`REVOKE INSERT ON TABLE ${table('Event')} FROM ${role}`);
    await assert.rejects(
      verifyRuntimeGrants(runtime),
      /Missing runtime event privileges/
    );
    await owner.query(grantSql);
    await verifyRuntimeGrants(runtime);
    await owner.query(
      `REVOKE UPDATE ON TABLE ${table('ProductViewDaily')} FROM ${role}`
    );
    await assert.rejects(
      verifyRuntimeGrants(runtime),
      /Missing runtime product view privileges/
    );
    await owner.query(grantSql);
    await verifyRuntimeGrants(runtime);
    await owner.query(
      `REVOKE DELETE ON TABLE ${table('ProductAttribute')} FROM ${role}`
    );
    await assert.rejects(
      verifyRuntimeGrants(runtime),
      /Missing runtime product attribute privileges/
    );
    await owner.query(grantSql);
    await verifyRuntimeGrants(runtime);
    await owner.query(
      `REVOKE UPDATE ON TABLE ${table('ListingDraft')} FROM ${role}`
    );
    await assert.rejects(
      verifyRuntimeGrants(runtime),
      /Missing runtime listing draft privileges/
    );
    await owner.query(grantSql);
    await verifyRuntimeGrants(runtime);
    await checkGrants(runtime);
    await verifyGuardedPrisma(runtime, runtimeTarget, policy);
    await verifyFixtureCommerce(runtime, roleName);
    for (const sql of [
      'SELECT id FROM public._prisma_migrations LIMIT 0',
      'DELETE FROM public."AuditLog" WHERE false',
      'UPDATE public."FxRate" SET rate = 1 WHERE false',
      'DELETE FROM public."Event" WHERE false',
      `UPDATE public."Event" SET locale = 'en' WHERE false`,
      `CREATE TABLE ${table(roleName)} (id text)`,
      `SET ROLE ${pg.escapeIdentifier(decodeURIComponent(target.username))}`,
    ]) {
      await assert.rejects(runtime.query(sql), { code: '42501' });
    }
    await owner.query(
      `GRANT SELECT (id) ON public._prisma_migrations TO ${role}`
    );
    try {
      await assert.rejects(verifyProductionDatabaseIdentity(runtime, policy));
    } finally {
      await owner.query(
        `REVOKE SELECT (id) ON public._prisma_migrations FROM ${role}`
      );
    }
    await verifyProductionDatabaseIdentity(runtime, policy);
    for (const name of [
      'Order',
      'OrderItem',
      'Payment',
      'OrderShipping',
      'ReturnRequest',
      'NotificationLog',
      'RateLimit',
    ]) {
      const result = await owner.query(
        `SELECT 1 FROM ${table(name)} WHERE id=$1`,
        [roleName]
      );
      assert.equal(result.rowCount, 0);
    }
  } finally {
    try {
      if (runtime) await runtime.end();
      if (created) {
        await owner.query(`DROP OWNED BY ${role}`);
        await owner.query(`DROP ROLE ${role}`);
      }
    } finally {
      await owner.end();
    }
  }
}

await main();
console.log(
  'Restricted login, 210 table privilege checks, listing and order events, offline capture, job batch, daily view retention, denials and rollback passed.'
);
