import * as moderation from '../lib/product-moderation';
import * as jsonInput from '../lib/json-input';
import assert from 'node:assert/strict';
import * as crypto from 'node:crypto';
import * as progress from '../lib/progress-messages';
import * as policy from '../lib/jobs/policy';
import * as registry from '../lib/jobs/registry';
import { NextResponse } from 'next/server';
import { JobType } from '@prisma/client';
import { retryDelaySeconds } from '../lib/jobs/policy';
import {
  dispatch,
  InvalidJobPayload,
  parsePayload,
  payloadSchemas,
  type JobHandlers,
} from '../lib/jobs/registry';
import { loadRoute } from './helpers/load-route';

async function reviewLockOrder() {
  for (const removed of [false, true]) {
    const trace: string[] = [];
    const tx = {
      async $queryRaw(sql: TemplateStringsArray, ...args: string[]) {
        const query = sql.join('?');
        if (!trace.length) {
          assert.match(
            query,
            /FROM "Product".*JOIN "Review"[\s\S]*FOR UPDATE OF p/
          );
          trace.push('product');
          return [{ id: 'listing' }];
        }
        assert.match(query, /FROM "Review".*"productId" = \? FOR UPDATE/);
        assert.deepEqual(args, ['review', 'listing']);
        trace.push('review');
        return removed ? [] : [{ productId: 'listing', status: 'PENDING' }];
      },
      review: {
        update: async () => {
          trace.push('update');
          return { id: 'review' };
        },
        aggregate: async () => ({ _avg: { rating: 4 }, _count: 1 }),
      },
      product: { update: async () => trace.push('rating') },
    };
    const route = loadRoute<{
      PATCH: (request: Request, ctx: object) => Promise<Response>;
    }>('app/api/admin/reviews/[id]/status/route.ts', {
      '@/lib/json-input': jsonInput,
      '@/lib/operator': { currentOperator: async () => ({ id: 'admin' }) },
      '@/lib/cache': { revalidateProduct() {}, revalidateReviews() {} },
      '@/lib/fulfillment': {
        isConcurrentChange(error: unknown) {
          throw error;
        },
      },
      'next/server': { NextResponse },
      '@/lib/jobs/schedule': { scheduleDueJobs() {}, scheduleJobs() {} },
      '@/lib/auth': {
        auth: async () => ({
          user: { role: 'ADMIN', email: 'staff@example.invalid' },
        }),
      },
      '@/lib/prisma': {
        prisma: { $transaction: (fn: (db: typeof tx) => unknown) => fn(tx) },
      },
      '@/lib/csrf': { withCSRF: (fn: unknown) => fn },
      '@/lib/rateLimit': { withRateLimit: (_: unknown, fn: unknown) => fn },
      '@/lib/jobs/notification-enqueue': {
        enqueueNotification: async () => trace.push('notify'),
      },
      '@sentry/nextjs': {
        captureException(error: unknown) {
          throw error;
        },
      },
    });
    const response = await route.PATCH(
      new Request('http://localhost', {
        method: 'PATCH',
        body: JSON.stringify({
          status: 'APPROVED',
          expectedStatus: 'PENDING',
          expectedUpdatedAt: new Date().toISOString(),
        }),
      }),
      { params: { id: 'review' } }
    );
    assert.equal(response.status, removed ? 404 : 200);
    assert.deepEqual(
      trace,
      removed
        ? ['product', 'review']
        : ['product', 'review', 'update', 'rating', 'notify']
    );
  }
}

async function orderNotifications() {
  let current: object;
  const sent: string[] = [];
  const { handlers } = loadRoute<typeof import('../lib/jobs/handlers')>(
    'lib/jobs/handlers.ts',
    {
      './products': {},
      './registry': registry,
      '@/lib/prisma': {
        prisma: {
          order: {
            findUnique: async ({
              select,
            }: {
              select: Record<string, unknown>;
            }) => {
              assert.deepEqual(JSON.parse(JSON.stringify(select)), {
                userId: true,
                status: true,
                payment: { select: { status: true } },
                shipping: { select: { status: true, trackingNo: true } },
              });
              return current;
            },
          },
        },
      },
      '@/lib/notifications': {
        sendNotification: async ({ type }: { type: string }) => {
          sent.push(type);
          return [{ success: true }];
        },
      },
    }
  );
  for (const [event, status, payment, shipping, deliver] of [
    ['order_paid', 'PAID', 'PAID', 'PROCESSING', true],
    ['order_paid', 'CANCELED', 'PAID', null, false],
    ['order_paid', 'PAID', 'REFUNDED', null, false],
    ['order_paid', 'SHIPPED', 'PAID', 'SHIPPED', true],
    ['order_paid', 'DELIVERED', 'PAID', 'DELIVERED', true],
    ['order_paid', 'DELIVERED', 'PAID', 'RETURNED', false],
    ['order_paid', 'SHIPPED', 'REFUNDED', 'SHIPPED', false],
    ['order_shipped', 'SHIPPED', 'PAID', null, true],
    ['order_shipped', 'DELIVERED', 'PAID', 'DELIVERED', true],
    ['order_shipped', 'PAID', 'PAID', 'PROCESSING', false],
    ['order_shipped', 'SHIPPED', 'PAID', 'PROCESSING', false],
    ['order_shipped', 'SHIPPED', 'PAID', 'RETURNED', false],
    ['order_delivered', 'DELIVERED', 'PAID', 'DELIVERED', true],
    ['order_delivered', 'SHIPPED', 'PAID', 'SHIPPED', false],
    ['order_delivered', 'DELIVERED', null, 'DELIVERED', false],
  ] as const) {
    current = {
      userId: 'buyer',
      status,
      payment: payment ? { status: payment } : null,
      shipping: shipping ? { status: shipping } : null,
    };
    const before = sent.length;
    const result = await handlers.NOTIFICATION(
      { event, channel: 'email', orderId: 'order' },
      {
        jobId: 'notification',
        signal: new AbortController().signal,
        sourceRevision: null,
      }
    );
    assert.deepEqual(sent.slice(before), deliver ? [event] : []);
    assert.equal(result.note, deliver ? undefined : 'superseded');
  }
}

async function run() {
  await reviewLockOrder();
  await orderNotifications();
  assert.deepEqual(
    [1, 2, 3, 4, 7, 8, 10].map(retryDelaySeconds),
    [30, 60, 120, 240, 1920, 3600, 3600]
  );
  assert.deepEqual(
    Object.keys(payloadSchemas).sort(),
    Object.values(JobType).sort()
  );
  const signal = new AbortController().signal;
  const calls: string[] = [];
  const handlers: JobHandlers = {
    async PRODUCT_TRANSLATION({ productId }, context) {
      assert.equal(context.jobId, 'job');
      assert.equal(context.signal, signal);
      assert.equal(context.sourceRevision, 3);
      calls.push(productId);
      return {};
    },
    async PRODUCT_ENHANCEMENT({ useAI }) {
      calls.push(String(useAI));
      return {};
    },
    async PRODUCT_ASSESSMENT() {
      calls.push('assessment');
      return {};
    },
    async NOTIFICATION({ event }) {
      calls.push(event);
      return {};
    },
  };
  const product = { productId: 'sample' };
  for (const type of Object.values(JobType)) {
    const payload =
      type === 'NOTIFICATION'
        ? { event: 'order_shipped', channel: 'push', orderId: 'order-1' }
        : type === 'PRODUCT_ENHANCEMENT'
          ? { ...product, useAI: false }
          : product;
    await dispatch(
      handlers,
      {
        id: 'job',
        type,
        payload,
        sourceRevision: type === 'NOTIFICATION' ? null : 3,
      },
      signal
    );
  }
  assert.deepEqual(calls, ['sample', 'false', 'assessment', 'order_shipped']);
  for (const bad of [
    null,
    {},
    { productId: '' },
    { ...product, useAI: 'yes' },
    { ...product, useAI: true, title: 'private' },
  ]) {
    assert.throws(
      () => parsePayload('PRODUCT_ENHANCEMENT', bad),
      InvalidJobPayload
    );
  }
  for (const sourceRevision of [null, -1, 0.5]) {
    assert.throws(
      () =>
        dispatch(
          handlers,
          {
            id: 'job',
            type: 'PRODUCT_TRANSLATION',
            payload: product,
            sourceRevision,
          },
          signal
        ),
      InvalidJobPayload
    );
  }
  assert.throws(
    () =>
      parsePayload('NOTIFICATION', {
        event: 'review_approved',
        channel: 'email',
        orderId: 'wrong',
      }),
    InvalidJobPayload
  );
  assert.throws(
    () =>
      parsePayload('NOTIFICATION', {
        event: 'order_paid',
        channel: 'sms',
        orderId: 'order-1',
      }),
    InvalidJobPayload
  );
  assert.throws(
    () => parsePayload('constructor' as JobType, {}),
    InvalidJobPayload
  );
  assert.equal(calls.length, 4);

  const env: Record<string, string> = {};
  let runs = 0;
  let sweeps = 0;
  let productViewSweeps = 0;
  let comparisons = 0;
  const { runJobsRequest, sweepJobsRequest } = loadRoute<
    typeof import('../lib/jobs/http')
  >(
    'lib/jobs/http.ts',
    {
      'node:crypto': {
        ...crypto,
        timingSafeEqual(a: Buffer, b: Buffer) {
          comparisons++;
          assert.equal(a.length, 32);
          assert.equal(b.length, 32);
          return crypto.timingSafeEqual(a, b);
        },
      },
      './policy': policy,
      'next/server': { NextResponse },
      '@/lib/deployment-policy': {
        isStagingDeployment: () => env.KK_DEPLOYMENT_MODE === 'staging',
      },
      '@/lib/events': {
        deleteExpiredProductViews: async () => ++productViewSweeps,
      },
      '@/lib/prisma': { prisma: {} },
      './runner': {
        deleteExpiredJobs: async () => {
          sweeps++;
          return 3;
        },
        runJobs: async ({ limit }: { limit: number }) => {
          runs++;
          assert.equal(limit, runs === 1 ? 4 : 25);
          return { claimed: 2, succeeded: 1, failed: 1 };
        },
      },
    },
    { env }
  );
  const request = (authorization: string) =>
    runJobsRequest(
      new Request('http://127.0.0.1/api/jobs/run', {
        method: 'POST',
        headers: { authorization },
      })
    );
  assert.equal((await request('Bearer undefined')).status, 401);
  env.CRON_SECRET = 'synthetic';
  for (const value of ['', 'Bearer wrong', 'synthetic'])
    assert.equal((await request(value)).status, 401);
  env.KK_DEPLOYMENT_MODE = 'staging';
  assert.equal((await request('Bearer synthetic')).status, 503);
  assert.equal(runs, 0);
  delete env.KK_DEPLOYMENT_MODE;
  assert.deepEqual(await (await request('Bearer synthetic')).json(), {
    claimed: 2,
    succeeded: 1,
    failed: 1,
  });
  assert.equal(runs, 1);
  assert.equal(comparisons, 4);
  assert.equal(sweeps, 0);
  const daily = (authorization: string) =>
    sweepJobsRequest(
      new Request('http://127.0.0.1/api/jobs/cron', {
        headers: { authorization },
      })
    );
  assert.equal((await daily('Bearer wrong')).status, 401);
  assert.equal(sweeps, 0);
  assert.deepEqual(await (await daily('Bearer synthetic')).json(), {
    claimed: 2,
    succeeded: 1,
    failed: 1,
    deleted: 3,
    deletedProductViews: 1,
  });
  assert.equal(sweeps, 1);
  assert.equal(productViewSweeps, 1);

  const callbacks: Array<() => Promise<void>> = [];
  let backgroundRuns = 0;
  let dueBatch = false;
  const { scheduleJobs, scheduleDueJobs } = loadRoute<
    typeof import('../lib/jobs/schedule')
  >('lib/jobs/schedule.ts', {
    'node:crypto': crypto,
    'next/server': { after: (fn: () => Promise<void>) => callbacks.push(fn) },
    '@/lib/deployment-policy': { isStagingDeployment: () => false },
    './throttle': { reserveDueBatch: async () => dueBatch },
    './runner': {
      runJobs: async ({ limit }: { limit: number }) => {
        assert.equal(limit, 4);
        backgroundRuns++;
      },
    },
  });
  scheduleJobs();
  assert.equal(backgroundRuns, 0);
  await callbacks[0]();
  assert.equal(backgroundRuns, 1);

  scheduleDueJobs();
  await callbacks[1]();
  assert.equal(backgroundRuns, 1);
  dueBatch = true;
  scheduleDueJobs();
  assert.equal(backgroundRuns, 1);
  await callbacks[2]();
  assert.equal(backgroundRuns, 2);

  // One failed persistence operation must not hide the other outcomes.
  const reports: unknown[] = [];
  const logs: unknown[] = [];
  const claimed = ['unrecorded', 'invalid', 'valid'].map(id => ({
    id,
    type: 'PRODUCT_ASSESSMENT',
    sourceRevision: 0,
    lockedBy: 'worker',
    attempts: 1,
    maxAttempts: 4,
    payload: id === 'valid' ? product : { private: 'secret' },
  }));
  let queries = 0;
  const runner = loadRoute<typeof import('../lib/jobs/runner')>(
    'lib/jobs/runner.ts',
    {
      'node:crypto': crypto,
      '@sentry/nextjs': {
        captureMessage: (_message: string, context: unknown) =>
          reports.push(context),
      },
      '@/lib/product-moderation': moderation,
      '@/lib/log': {
        log: {
          error: (event: string, fields: unknown) =>
            logs.push({ event, fields }),
        },
      },
      '@/lib/progress-messages': progress,
      './registry': registry,
      './handlers': { handlers },
      './policy': policy,
      '@/lib/prisma': {
        prisma: {
          $queryRaw: async () => (queries++ ? claimed : []),
          $executeRaw: async (_sql: unknown, ...values: unknown[]) => {
            if (values.includes('unrecorded'))
              throw new Error('database write failed');
            return 1;
          },
          $transaction: (fn: (tx: unknown) => unknown) =>
            fn({ $executeRaw: async () => 1 }),
        },
      },
    },
    {
      globals: {
        AbortController,
        setTimeout,
        clearTimeout,
      },
    }
  );
  const batch = await runner.runJobs({ limit: 3, workerId: 'test' });
  assert.deepEqual(
    { ...batch },
    {
      claimed: 3,
      succeeded: 1,
      failed: 1,
      retried: 0,
      deferred: 0,
      leaseLost: 0,
      recovered: 0,
      unrecorded: 1,
    }
  );
  const tags = { jobId: 'invalid', jobType: 'PRODUCT_ASSESSMENT' };
  assert.deepEqual(JSON.parse(JSON.stringify(logs)), [
    { event: 'job_failed', fields: tags },
  ]);
  assert.deepEqual(JSON.parse(JSON.stringify(reports)), [
    { level: 'error', tags },
  ]);

  let role = 'SELLER';
  const admin = loadRoute<typeof import('../app/api/admin/jobs/route')>(
    'app/api/admin/jobs/route.ts',
    {
      'next/server': { NextResponse },
      '@/lib/jobs/schedule': { scheduleDueJobs },
      '@/lib/auth': { auth: async () => ({ user: { id: 'fixture', role } }) },
      '@/lib/prisma': {
        prisma: {
          job: {
            findMany: async (query: {
              where: { status: string };
              take: number;
              select: object;
            }) => {
              assert.equal(role, 'ADMIN');
              assert.equal(query.where.status, 'FAILED');
              assert.equal(query.take, 50);
              assert.deepEqual(Object.keys(query.select).sort(), [
                'attempts',
                'completedAt',
                'createdAt',
                'lastError',
                'type',
                'updatedAt',
              ]);
              return [];
            },
          },
        },
      },
    }
  );
  assert.equal((await admin.GET()).status, 403);
  assert.equal(callbacks.length, 3);
  role = 'ADMIN';
  const response = await admin.GET();
  assert.equal(response.status, 200);
  assert.equal(callbacks.length, 4);
  assert.match(response.headers.get('cache-control') ?? '', /no-store/);
  console.log(
    'Job backoff, registry, payload validation, authorization, scheduling, failure isolation, reporting and admin projection passed'
  );
}
run().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
