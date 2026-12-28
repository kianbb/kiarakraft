import '../scripts/dev/guard-test.mjs';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { prisma } from '../lib/prisma';
import { loadRoute } from './helpers/load-route';
import * as policy from '../lib/jobs/policy';
import * as registry from '../lib/jobs/registry';
import * as productJobs from '../lib/jobs/product-enqueue';
import { enqueue, runJobs } from '../lib/jobs';
import { handlers } from '../lib/jobs/handlers';
import {
  enqueueProductJobs,
  reviseProductImages,
} from '../lib/jobs/product-enqueue';
import type { JobHandlers } from '../lib/jobs/registry';

async function run() {
  const prefix = 'job-' + randomUUID();
  const productId = prefix;
  const event = {
    event: 'order_paid',
    orderId: prefix,
    channel: 'email',
  } as const;
  const options = { workerId: prefix, limit: 4 };
  const owned = {
    OR: [
      { dedupeKey: { startsWith: prefix } },
      { payload: { path: ['productId'], equals: productId } },
      { payload: { path: ['orderId'], equals: prefix } },
    ],
  };
  const read = (dedupeKey: string) =>
    prisma.job.findUniqueOrThrow({ where: { dedupeKey } });
  const due = (dedupeKey: string) =>
    prisma.job.update({
      where: { dedupeKey },
      data: { runAfter: new Date(0) },
    });
  const fixture = (key: string, maxAttempts = 4) =>
    enqueue('NOTIFICATION', event, { dedupeKey: key, maxAttempts });
  const withHandler = (NOTIFICATION: JobHandlers['NOTIFICATION']) => ({
    handlers: { ...handlers, NOTIFICATION },
  });
  try {
    assert.equal(
      await prisma.job.count({
        where: { status: { in: ['PENDING', 'RUNNING'] } },
      }),
      0,
      'Expected an idle synthetic queue'
    );
    await assert.rejects(
      prisma.$transaction(async tx => {
        await enqueue('NOTIFICATION', event, { tx });
        assert.equal(await tx.job.count({ where: owned }), 1);
        throw new Error('synthetic rollback');
      }),
      /synthetic rollback/
    );
    assert.equal(await prisma.job.count({ where: owned }), 0);

    // Use one transaction for the non-UTC session and all worker statements.
    await prisma.$transaction(async tx => {
      await tx.$executeRaw`SET LOCAL TIME ZONE 'Pacific/Kiritimati'`;
      const worker = loadRoute<typeof import('../lib/jobs/runner')>(
        'lib/jobs/runner.ts',
        {
          'node:crypto': { randomUUID },
          '@sentry/nextjs': { captureMessage() {} },
          '@/lib/prisma': {
            prisma: {
              $queryRaw: tx.$queryRaw.bind(tx),
              $executeRaw: tx.$executeRaw.bind(tx),
              $transaction: (callback: (db: typeof tx) => unknown) =>
                callback(tx),
            },
          },
          './handlers': { handlers },
          './policy': policy,
          './registry': registry,
        },
        { globals: { AbortController, setTimeout, clearTimeout } }
      );
      const now = Date.now();
      const hour = 3600_000;
      const day = 24 * hour;
      const future = new Date(now + hour);
      for (const [status, days] of [
        ['SUCCEEDED', 30],
        ['CANCELLED', 30],
        ['FAILED', 90],
      ] as const) {
        for (const offset of [-hour, hour]) {
          await tx.job.create({
            data: {
              type: 'NOTIFICATION',
              payload: event,
              status,
              completedAt: new Date(now - days * day + offset),
              dedupeKey: prefix + status + offset,
            },
          });
        }
      }
      await enqueue('NOTIFICATION', event, {
        tx,
        dedupeKey: prefix + '-later',
        runAfter: future,
      });
      await enqueue('NOTIFICATION', event, { tx, dedupeKey: prefix + '-now' });
      const counts = await worker.runJobs(
        options,
        withHandler(async () => ({}))
      );
      assert.equal(counts.claimed, 1);
      assert.equal(counts.succeeded, 1);
      const finished = await tx.job.findUniqueOrThrow({
        where: { dedupeKey: prefix + '-now' },
      });
      for (const date of [
        finished.runAfter,
        finished.createdAt,
        finished.updatedAt,
        finished.completedAt!,
      ])
        assert.ok(Math.abs(date.getTime() - now) < 10000);
      assert.equal(await worker.deleteExpiredJobs(), 3);
      assert.equal(
        await tx.job.count({
          where: { ...owned, completedAt: { lt: new Date(now - day) } },
        }),
        3
      );
      for (const status of ['SUCCEEDED', 'CANCELLED', 'FAILED']) {
        assert.ok(
          await tx.job.findUnique({
            where: { dedupeKey: prefix + status + hour },
          })
        );
      }
      const later = await tx.job.findUniqueOrThrow({
        where: { dedupeKey: prefix + '-later' },
      });
      assert.equal(later.status, 'PENDING');
      assert.equal(later.runAfter.getTime(), future.getTime());
      await tx.job.deleteMany({ where: owned });
    });

    const bad = prefix + '-bad';
    await prisma.job.create({
      data: {
        type: 'NOTIFICATION',
        payload: {},
        dedupeKey: bad,
        maxAttempts: 4,
      },
    });
    assert.equal((await runJobs(options)).failed, 1);
    const invalid = await read(bad);
    assert.equal(invalid.status, 'FAILED');
    assert.equal(invalid.attempts, 1);
    assert.equal(invalid.lastError, 'invalid job payload');

    const ids = Array.from({ length: 12 }, (_, i) => prefix + '-' + i);
    await Promise.all(
      ids.map(orderId =>
        enqueue('NOTIFICATION', { ...event, orderId }, { dedupeKey: orderId })
      )
    );
    const seen: string[] = [];
    const concurrent = withHandler(async payload => {
      assert.ok('orderId' in payload);
      seen.push(payload.orderId);
      return {};
    });
    const batches = await Promise.all(
      Array.from({ length: 6 }, (_, i) =>
        runJobs({ ...options, workerId: prefix + i }, concurrent)
      )
    );
    assert.equal(
      batches.reduce((n, b) => n + b.succeeded, 0),
      ids.length
    );
    assert.deepEqual(seen.sort(), ids.sort());
    assert.equal(
      await prisma.job.count({
        where: { ...owned, attempts: 1, status: 'SUCCEEDED' },
      }),
      ids.length
    );

    const retry = prefix + '-retry';
    await fixture(retry, 2);
    const broken = withHandler(async () => {
      throw new Error('private@example.invalid ' + 'x'.repeat(500));
    });
    assert.equal((await runJobs(options, broken)).retried, 1);
    const first = await read(retry);
    assert.equal(first.status, 'PENDING');
    assert.equal(first.attempts, 1);
    assert.equal(first.lastError, 'handler failed');
    assert.equal(first.runAfter.getTime() - first.updatedAt.getTime(), 30_000);
    assert.equal((await runJobs(options, broken)).claimed, 0);
    await due(retry);
    assert.equal((await runJobs(options, broken)).failed, 1);
    const last = await read(retry);
    assert.equal(last.status, 'FAILED');
    assert.equal(last.attempts, 2);
    assert.ok(last.completedAt);
    assert.equal(last.lockedBy, null);

    const timeout = prefix + '-timeout';
    await fixture(timeout, 1);
    let aborted = false;
    const slow = withHandler(
      async (_payload, { signal }) =>
        new Promise(resolve => {
          signal.addEventListener('abort', () => {
            aborted = true;
            resolve({});
          });
        })
    );
    assert.equal(
      (await runJobs(options, { ...slow, timeoutMs: 10 })).failed,
      1
    );
    assert.ok(aborted);
    assert.equal((await read(timeout)).lastError, 'handler timed out');

    const expired = prefix + '-expired';
    const exhausted = prefix + '-exhausted';
    await fixture(expired, 2);
    await fixture(exhausted, 1);
    await prisma.job.updateMany({
      where: { dedupeKey: { in: [expired, exhausted] } },
      data: {
        status: 'RUNNING',
        attempts: 1,
        lockedAt: new Date(0),
        lockedBy: 'dead-worker',
      },
    });
    const recovered = await runJobs(options);
    assert.equal(recovered.recovered, 2);
    assert.equal(recovered.failed, 1);
    assert.equal(recovered.retried, 1);
    assert.equal((await read(exhausted)).lastError, 'lease expired');
    await due(expired);
    assert.equal(
      (
        await runJobs(
          options,
          withHandler(async () => ({}))
        )
      ).succeeded,
      1
    );
    assert.equal((await read(expired)).attempts, 2);

    const product = await prisma.product.create({
      data: {
        id: productId,
        slug: prefix,
        sellerId: 'kk_local_shop',
        title: 'کاسه',
        description: 'Synthetic bowl',
        priceToman: 1,
      },
    });
    assert.equal(product.revision, 0);
    await prisma.$transaction(tx => enqueueProductJobs(tx, product, true));
    await prisma.$transaction(tx =>
      reviseProductImages(tx, productId, product.sellerId)
    );
    await Promise.all(
      [0, 1, 1].map(sourceRevision =>
        enqueue(
          'PRODUCT_TRANSLATION',
          { productId },
          {
            sourceRevision,
            dedupeKey: 'product-translation:' + productId,
          }
        )
      )
    );
    await enqueue(
      'PRODUCT_ENHANCEMENT',
      { productId, useAI: true },
      { sourceRevision: 1 }
    );
    const queued = await prisma.job.findMany({
      where: { payload: { path: ['productId'], equals: productId } },
    });
    assert.equal(queued.length, 2);
    assert.ok(queued.every(job => job.sourceRevision === 1));
    assert.deepEqual(queued.map(job => job.type).sort(), [
      'PRODUCT_ASSESSMENT',
      'PRODUCT_TRANSLATION',
    ]);
    await prisma.product.update({
      where: { id: productId },
      data: { revision: { increment: 1 } },
    });
    assert.equal((await runJobs(options)).succeeded, 2);
    assert.equal(
      await prisma.job.count({
        where: { ...owned, status: 'SUCCEEDED', note: 'superseded' },
      }),
      2
    );

    const assessment = 'product-assessment:' + productId;
    await enqueue(
      'PRODUCT_ASSESSMENT',
      { productId },
      { sourceRevision: 2, dedupeKey: assessment }
    );
    const old = await read(assessment);
    const duringEdit: JobHandlers = {
      ...handlers,
      async PRODUCT_ASSESSMENT(payload, context) {
        const result = await handlers.PRODUCT_ASSESSMENT(payload, context);
        assert.ok(result.commit);
        await prisma.$transaction(async tx => {
          const edited = await tx.product.update({
            where: { id: productId },
            data: {
              title: 'New title',
              revision: { increment: 1 },
              eligibilityReasons: 'new revision',
            },
          });
          await enqueueProductJobs(tx, edited, false);
        });
        return result;
      },
    };
    assert.equal(
      (await runJobs(options, { handlers: duringEdit })).succeeded,
      1
    );
    assert.equal(
      (await prisma.job.findUniqueOrThrow({ where: { id: old.id } })).note,
      'superseded'
    );
    assert.equal((await read(assessment)).sourceRevision, 3);
    assert.equal(
      (await prisma.product.findUniqueOrThrow({ where: { id: productId } }))
        .eligibilityReasons,
      'new revision'
    );
    assert.equal((await runJobs(options)).succeeded, 1);
    assert.equal((await read(assessment)).note, 'assessment disabled');

    // The isolated mock translator is a pass-through and needs no Azure key.
    assert.equal(process.env.TRANSLATOR_PROVIDER, 'mock');
    const source = await prisma.$transaction(async tx => {
      const updated = await tx.product.update({
        where: { id: productId },
        data: {
          revision: { increment: 1 },
          title: 'کاسه',
          images: { create: { url: 'https://images.invalid/synthetic' } },
        },
      });
      await enqueueProductJobs(tx, updated, true);
      return updated;
    });
    // A legacy job must also exit before spending or storing any data.
    const legacy = await prisma.job.create({
      data: {
        type: 'PRODUCT_ENHANCEMENT',
        payload: { productId, useAI: true },
        sourceRevision: source.revision,
        dedupeKey: prefix + '-legacy',
      },
    });
    const results = await runJobs(options);
    assert.equal((await read(legacy.dedupeKey!)).note, 'enhancement disabled');
    assert.equal(results.succeeded, 3);
    const saved = await prisma.product.findUniqueOrThrow({
      where: { id: productId },
      include: {
        enhancementSuggestion: true,
        translations: true,
        images: true,
      },
    });
    assert.equal(saved.title, source.title);
    assert.deepEqual(
      saved.images.map(img => img.url),
      ['https://images.invalid/synthetic']
    );
    assert.equal(saved.translations[0].title, source.title);
    assert.equal(
      saved.translations[0].sourceHash,
      productJobs.productSourceHash(source)
    );
    assert.equal(saved.enhancementSuggestion, null);

    const lost = prefix + '-lost';
    await fixture(lost);
    const staleWorker = withHandler(async () => {
      await prisma.job.update({
        where: { dedupeKey: lost },
        data: { lockedBy: 'other-lease' },
      });
      return {
        commit: async tx => {
          await tx.product.update({
            where: { id: productId },
            data: { title: 'stale write' },
          });
        },
      };
    });
    assert.equal((await runJobs(options, staleWorker)).leaseLost, 1);
    assert.equal((await read(lost)).lockedBy, 'other-lease');
    assert.equal(
      (await prisma.product.findUniqueOrThrow({ where: { id: productId } }))
        .title,
      source.title
    );
    console.log(
      'Job concurrency, rollback, retries, timeout, lease recovery and fencing, dedupe, superseded revisions, mock translation, disabled enhancement, invalid payloads, UTC and retention passed'
    );
  } finally {
    await prisma.job.deleteMany({ where: owned });
    await prisma.productTranslation.deleteMany({ where: { productId } });
    await prisma.listingImage.deleteMany({ where: { productId } });
    await prisma.product.deleteMany({ where: { id: productId } });
    await prisma.$disconnect();
  }
}

run().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
