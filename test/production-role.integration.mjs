import assert from 'node:assert/strict';
import { randomBytes, randomUUID } from 'node:crypto';
import pg from 'pg';
import {
  baseGrants,
  baseTypes,
  grants,
  searchFunctions,
  table,
  jobGrantSql,
  verifyJobGrants,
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
  assert.equal(checked, 182);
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

// Use the real enqueue, offline capture and worker code, bound to a single
// restricted transaction. Synthetic handlers have no external side effects.
async function verifyJobWriters(guarded) {
  const { loadRoute } = tsxRequire('./helpers/load-route.ts', import.meta.url);
  const library = name => tsxRequire('../lib/' + name + '.ts', import.meta.url);
  const rollback = new Error('rollback restricted fixtures');
  const id = randomBytes(12).toString('hex');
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
          payment: tx.payment,
          $executeRaw: tx.$executeRaw.bind(tx),
          $queryRaw: tx.$queryRaw.bind(tx),
          $transaction: callback => callback(tx),
        };
        const dependencies = {
          'node:crypto': { randomUUID },
          '@/lib/prisma': { prisma: db },
          '@/lib/product-moderation': library('product-moderation'),
          './policy': library('jobs/policy'),
          './registry': library('jobs/registry'),
        };
        const queue = loadRoute('lib/jobs/enqueue.ts', dependencies);
        const { enqueueProductJobs } = loadRoute(
          'lib/jobs/product-enqueue.ts',
          {
            ...dependencies,
            './enqueue': queue,
            './schedule': {},
            '@/lib/cache': {},
            '@/lib/deployment-policy': library('deployment-policy'),
          }
        );
        const listing = await tx.product.create({
          data: {
            id,
            slug: id,
            sellerId: 'kk_local_shop',
            title: 'کاسه',
            description: 'Synthetic listing',
            priceToman: 250000,
          },
        });
        await enqueueProductJobs(tx, listing, false);
        await tx.productEnhancementSuggestion.create({
          data: { productId: id, sourceRevision: 0, content: {} },
        });
        await tx.productEnhancementSuggestion.update({
          where: { productId: id },
          data: { content: { title: 'Draft' } },
        });
        await tx.productEnhancementSuggestion.delete({
          where: { productId: id },
        });

        await tx.order.create({
          data: {
            id,
            userId: 'kk_local_buyer',
            addressId: 'kk_local_address',
            totalToman: 260000,
            items: {
              create: {
                productId: 'kk_local_bowl',
                quantity: 1,
                unitPriceToman: 250000,
              },
            },
            payment: {
              create: {
                gateway: 'OFFLINE',
                status: 'PENDING',
                amountToman: 260000,
              },
            },
          },
        });
        const capture = loadRoute('app/api/admin/payments/mark-paid/route.ts', {
          ...dependencies,
          '@/lib/json-input': library('json-input'),
          'next/server': { NextResponse: Response },
          '@/lib/auth': { auth: async () => ({ user: { role: 'ADMIN' } }) },
          '@/lib/csrf': { withCSRF: fn => fn },
          '@/lib/rateLimit': { withRateLimit: (_, fn) => fn },
          '@/lib/jobs/schedule': { scheduleJobs() {}, scheduleDueJobs() {} },
          '@/lib/jobs/notification-enqueue': loadRoute(
            'lib/jobs/notification-enqueue.ts',
            { './enqueue': queue }
          ),
          '@/lib/validation': library('validation'),
          '@/lib/orderStock': library('orderStock'),
          '@/lib/offline-payment-order': library('offline-payment-order'),
          '@sentry/nextjs': {
            captureException(error) {
              throw error;
            },
          },
        });
        const response = await capture.POST(
          new Request('http://local.invalid', {
            method: 'POST',
            body: JSON.stringify({ orderId: id }),
          })
        );
        assert.equal(response.status, 200);
        assert.equal(
          (await tx.payment.findUniqueOrThrow({ where: { orderId: id } }))
            .status,
          'PAID'
        );
        assert.equal(
          (await tx.order.findUniqueOrThrow({ where: { id } })).status,
          'PAID'
        );
        const done = async () => ({});
        const { runJobs } = loadRoute(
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
        const batch = await runJobs({ limit: 4, workerId: id });
        assert.equal(batch.succeeded, 4);
        const removed = await tx.job.deleteMany({
          where: {
            status: 'SUCCEEDED',
            lockedBy: null,
            OR: [
              { payload: { path: ['productId'], equals: id } },
              { payload: { path: ['orderId'], equals: id } },
            ],
          },
        });
        assert.equal(removed.count, 4);
        throw rollback;
      },
      { timeout: 15000 }
    ),
    error => error === rollback
  );
  assert.equal(await guarded.product.count({ where: { id } }), 0);
  assert.equal(await guarded.order.count({ where: { id } }), 0);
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
    await owner.query(jobGrantSql(roleName));
    await verifyJobGrants(runtime);
    await checkGrants(runtime);
    await verifyGuardedPrisma(runtime, runtimeTarget, policy);
    await verifyFixtureCommerce(runtime, roleName);
    for (const sql of [
      'SELECT id FROM public._prisma_migrations LIMIT 0',
      'DELETE FROM public."AuditLog" WHERE false',
      'UPDATE public."FxRate" SET rate = 1 WHERE false',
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
  'Restricted login, 182 effective grants, guarded Prisma, listing, offline capture, four-job batch, checkout-to-return SQL, denials and rollback passed.'
);
