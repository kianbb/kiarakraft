import '../scripts/dev/guard-test.mjs';
import * as events from '../lib/events';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { PassThrough } from 'node:stream';
import sharp from 'sharp';
import * as photoId from '../lib/product-image-id';
import * as imageInput from '../lib/product-image-input';
import { prisma } from '../lib/prisma';
import type { Prisma } from '@prisma/client';
import { loadRoute } from './helpers/load-route';
import * as progress from '../lib/progress-messages';
import * as productInput from '../lib/product-input';
import * as listingDraft from '../lib/listing-draft';
import * as productFields from '../lib/product-fields';
import { JOB_TICK_IDENTIFIER, reserveDueBatch } from '../lib/jobs/throttle';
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
import * as moderation from '../lib/product-moderation';
import { publicProductWhere, isPublicProduct } from '../lib/public-product';

const { reviewPageQuery } = moderation;
const decideReview = (
  db: typeof prisma,
  input: Parameters<typeof moderation.decideProductReview>[1]
) => moderation.decideProductReview(db, input, { actorId: 'kk_local_admin' });

// Exercise both HTTP writers with the real lock, transitions, events and job
// queue, but no worker or provider. Roll back the entire synthetic shop edit.
async function checkListingWrites() {
  const rollback = new Error('rollback listing checks');
  await assert.rejects(
    prisma.$transaction(
      async tx => {
        let sellerId = 'kk_local_shop';
        let sellerUser = 'kk_local_seller';
        let verified = true;
        const dependencies = {
          'next/server': { NextResponse: Response },
          '@/lib/auth': {
            auth: async () => ({
              user: {
                id: sellerUser,
                role: 'SELLER',
                email: 'seller@example.invalid',
              },
            }),
          },
          '@/lib/prisma': {
            prisma: {
              product: tx.product,
              user: {
                findUnique: async () => ({
                  id: sellerUser,
                  sellerProfile: { id: sellerId, verified },
                }),
              },
              $transaction: (write: (db: typeof tx) => unknown) => write(tx),
            },
          },
          '@/lib/deployment-policy': { isStagingDeployment: () => false },
          '@/lib/jobs/product-enqueue': productJobs,
          '@/lib/jobs/schedule': { scheduleJobs() {}, scheduleDueJobs() {} },
          '@/lib/product-input': productInput,
          '@/lib/listing-draft': listingDraft,
          '@/lib/events': events,
          '@/lib/public-product': { isPublicProduct },
          '@/lib/product-moderation': moderation,
          '@/lib/cache': { revalidateProductPublication: async () => {} },
          '@/lib/csrf': { withCSRF: (fn: unknown) => fn },
          '@/lib/rateLimit': {
            withRateLimit: (_limit: unknown, fn: unknown) => fn,
          },
          '@sentry/nextjs': {
            setUser() {},
            captureException(error: unknown) {
              throw error;
            },
          },
        };
        type Write = (
          request: Request,
          context: { params: { id: string } }
        ) => Promise<Response>;
        const { POST } = loadRoute<{ POST: Write }>(
          'app/api/seller/products/route.ts',
          dependencies
        );
        const { PUT, GET, DELETE } = loadRoute<{
          PUT: Write;
          GET: Write;
          DELETE: Write;
        }>('app/api/seller/products/[id]/route.ts', dependencies);
        const slug = 'form-' + randomUUID();
        const original = {
          name: 'کاسه',
          description: 'Better contrast between colors',
          category: 'ceramics',
          tags: 'سفال، blue, bowl',
          price: 1000,
          stock: 3,
          slug,
        };
        let id = '';
        async function write(handler: Write, body: object, expected = 200) {
          const response = await handler(
            new Request('http://localhost', {
              method: handler === POST ? 'POST' : 'PUT',
              headers: { 'content-type': 'application/json' },
              body: JSON.stringify(body),
            }),
            { params: { id } }
          );
          assert.equal(response.status, expected);
          return response.json();
        }
        const counts = async () => [
          await tx.product.count(),
          await tx.productAttribute.count(),
          await tx.listingImage.count(),
          await tx.event.count(),
        ];
        const beforeCreate = await counts();
        await write(
          POST,
          {
            ...original,
            expectedUserId: 'another-seller',
            images: [{ url: 'https://images.invalid/draft.png' }],
          },
          403
        );
        assert.deepEqual(await counts(), beforeCreate);
        await write(POST, { ...original, slug: slug + '-legacy' });
        const facts = {
          material: 'گل رس',
          dimensions: '20 cm',
          care: 'Wash by hand',
        };
        const submitted = await write(POST, {
          ...original,
          expectedUserId: 'kk_local_seller',
          facts: { ...facts, material: ' گل رس ', region: '  ' },
        });
        id = submitted.id;
        assert.deepEqual(submitted.facts, facts);
        async function readFacts(status = 200) {
          const result = await GET(new Request('http://localhost'), {
            params: { id },
          });
          assert.equal(result.status, status);
          return (await result.json()).facts;
        }
        assert.deepEqual(await readFacts(), facts);
        const where = { id };
        const read = () => tx.product.findUniqueOrThrow({ where });
        const jobs = () =>
          tx.job.findMany({
            where: { payload: { path: ['productId'], equals: id } },
            orderBy: { id: 'asc' },
          });
        const created = await read();
        assert.deepEqual(created.tags, ['سفال', 'blue', 'bowl']);
        assert.equal(created.categoryId, 'kk_local_ceramics');
        for (const handler of [POST, PUT]) {
          const base =
            handler === POST ? { ...original, slug: slug + '-invalid' } : {};
          const beforeInvalid = await counts();
          for (const invalid of [
            { extra: 'unknown' },
            { material: 'a'.repeat(161) },
            { care: 'a'.repeat(401) },
            { technique: 'https://example.invalid' },
            { region: '<script>alert(1)</script>' },
          ]) {
            const result = await write(
              handler,
              { ...base, stock: 1, facts: { dimensions: '12 cm', ...invalid } },
              400
            );
            assert.ok(
              Object.keys(result.fields).some(path => path.startsWith('facts'))
            );
          }
          assert.deepEqual(await counts(), beforeInvalid);
          assert.deepEqual(await read(), created);
          assert.deepEqual(await readFacts(), facts);
          for (const description of [
            'A <script>alert(1)</script>',
            'See https://example.invalid',
          ]) {
            const result = await write(handler, { ...base, description }, 400);
            assert.ok(result.fields.description);
          }
          const result = await write(handler, { ...base, category: slug }, 400);
          assert.ok(result.fields.category);
        }
        sellerId = 'another-shop';
        assert.equal(await readFacts(404), undefined);
        await write(PUT, { facts: { material: 'Wood', care: '' } }, 404);
        await write(
          PUT,
          { title: 'Foreign edit', stock: 1, category: 'ceramics', tags: [] },
          404
        );
        assert.deepEqual(await read(), created);
        sellerId = created.sellerId;
        assert.deepEqual(await readFacts(), facts);

        const approve = () =>
          tx.product.update({ where, data: { eligibilityStatus: 'APPROVED' } });
        await approve();
        await tx.job.updateMany({
          where: {
            type: 'PRODUCT_ASSESSMENT',
            payload: { path: ['productId'], equals: id },
          },
          data: {
            status: 'RUNNING',
            lockedBy: 'synthetic',
            lockedAt: new Date(),
          },
        });
        const queued = await jobs();
        assert.ok(queued.some(job => job.status === 'RUNNING'));
        assert.ok(queued.some(job => job.type === 'PRODUCT_TRANSLATION'));
        const suggestion = await tx.productEnhancementSuggestion.create({
          data: {
            productId: id,
            sourceRevision: created.revision,
            content: {},
          },
        });
        const submissions = () =>
          tx.event.count({
            where: { productId: id, type: 'LISTING_SUBMITTED' },
          });
        await write(PUT, { stock: 2 });
        assert.deepEqual(await readFacts(), facts);
        await write(PUT, { facts: { ...facts, care: ' Wash by hand ' } });
        assert.deepEqual(await readFacts(), facts);
        await write(PUT, {
          priceToman: 1200,
          title: original.name,
          description: original.description,
          category: original.category,
          tags: ['سفال', 'blue', 'bowl'],
        });
        const visible = await tx.product.findFirstOrThrow({
          where: { id, ...publicProductWhere },
        });
        assert.equal(visible.stock, 2);
        assert.equal(visible.priceToman, 1200);
        assert.equal(visible.revision, created.revision);
        assert.deepEqual(await readFacts(), facts);
        assert.deepEqual(await jobs(), queued);
        assert.equal(await submissions(), 1);
        assert.deepEqual(
          await tx.productEnhancementSuggestion.findUnique({
            where: { productId: id },
          }),
          suggestion
        );

        const other = await tx.category.create({
          data: { slug, name: 'Synthetic category' },
        });
        const edited = { ...facts, material: 'Porcelain' };
        const added = { ...edited, region: 'لالجین' };
        const remaining = {
          material: added.material,
          region: added.region,
          dimensions: added.dimensions,
        };
        for (const [patch, expected] of [
          [{ material: ' Porcelain ' }, edited],
          [{ region: 'لالجین' }, added],
          [{ care: '  ' }, remaining],
        ] as const) {
          const before = await approve();
          await write(PUT, { facts: patch });
          const after = await read();
          assert.equal(after.revision, before.revision + 1);
          assert.equal(after.eligibilityStatus, 'PENDING');
          assert.equal(
            await tx.product.findFirst({
              where: { id, ...publicProductWhere },
            }),
            null
          );
          assert.deepEqual(await readFacts(), expected);
          assert.equal(
            await tx.productAttribute.count({ where: { productId: id } }),
            Object.keys(expected).length
          );
          assert.ok(
            (await jobs()).some(
              job =>
                job.type === 'PRODUCT_ASSESSMENT' &&
                job.sourceRevision === after.revision
            )
          );
        }
        for (const patch of [
          { category: slug },
          { tags: 'کاسه، bowl' },
          { title: 'کاسه آبی' },
          { description: 'A better fit between two handles' },
        ]) {
          const before = await approve();
          await write(PUT, patch);
          const after = await read();
          assert.equal(after.revision, before.revision + 1);
          assert.equal(after.eligibilityStatus, 'PENDING');
          assert.ok(
            (await jobs()).some(
              job =>
                job.type === 'PRODUCT_ASSESSMENT' &&
                job.sourceRevision === after.revision
            )
          );
        }
        assert.equal((await read()).categoryId, other.id);
        assert.deepEqual((await read()).tags, ['کاسه', 'bowl']);
        await tx.product.update({
          where,
          data: {
            eligibilityStatus: 'APPROVED',
            tags: { fa: ['آبی'], en: ['blue'] },
          },
        });
        await write(PUT, { tagLocale: 'en', tags: ['azure'] });
        assert.deepEqual((await read()).tags, { fa: ['آبی'], en: ['azure'] });
        // Run the real worker up to the provider boundary on this transaction.
        let assessed:
          | {
              tags: string[];
              categorySlug: string;
              categoryName: string;
              facts: productFields.ProductFacts;
            }
          | undefined;
        const { assessProduct } = loadRoute<
          typeof import('../lib/jobs/products')
        >(
          'lib/jobs/products.ts',
          {
            ...dependencies,
            '@/lib/prisma': { prisma: tx },
            '@/lib/product-fields': productFields,
            '@/lib/ai-budget': {},
            '@/lib/progress-messages': progress,
            './policy': policy,
            './product-enqueue': productJobs,
            './registry': registry,
            '@/lib/moderation-ai': {
              assessProductWithAI: async (input: typeof assessed) => {
                assessed = input;
                return { status: 'APPROVED', confidence: 85, reasons: [] };
              },
            },
          },
          { env: { OPENAI_API_KEY: 'synthetic' } }
        );
        // Stay inside the rollback transaction. No scheduled work reaches providers.
        for (const refusedAt of [null, new Date()]) {
          const handle = slug + (refusedAt ? '-refused' : '-waiting');
          const shop = await tx.sellerProfile.create({
            data: {
              handle,
              shopName: handle,
              displayName: handle,
              verified: false,
              refusedAt,
              user: {
                create: {
                  email: handle + '@example.invalid',
                  password: 'synthetic',
                  role: 'SELLER',
                },
              },
            },
          });
          sellerUser = shop.userId;
          sellerId = shop.id;
          verified = shop.verified;
          const listing = await write(POST, {
            ...original,
            slug: handle,
            expectedUserId: sellerUser,
          });
          const own = { id: listing.id, sellerId };
          const stored = await tx.product.findFirstOrThrow({ where: own });
          assert.equal(stored.active, false);
          assert.equal(stored.eligibilityStatus, 'PENDING');
          assert.equal(
            await tx.product.findFirst({
              where: { ...own, ...publicProductWhere },
            }),
            null
          );
          // Legacy active rows must still be gated by the shop at commit time.
          await tx.product.update({ where: own, data: { active: true } });
          const job = await assessProduct(
            { productId: listing.id },
            {
              jobId: 'assessment',
              sourceRevision: stored.revision,
              signal: new AbortController().signal,
            }
          );
          assert.ok(job.commit);
          await job.commit(tx);
          assert.equal(
            (await tx.product.findUniqueOrThrow({ where: own }))
              .eligibilityStatus,
            'APPROVED'
          );
          assert.equal(
            await tx.event.count({
              where: { productId: listing.id, type: 'LISTING_PUBLISHED' },
            }),
            0
          );
        }
        sellerId = created.sellerId;
        sellerUser = 'kk_local_seller';
        verified = true;
        const revision = (await read()).revision;
        const assessment = await assessProduct(
          { productId: id },
          {
            jobId: 'fixture',
            sourceRevision: revision,
            signal: new AbortController().signal,
          }
        );
        assert.ok(assessment.commit);
        await assessment.commit(tx);
        assert.equal(
          await tx.event.count({
            where: { productId: id, type: 'LISTING_PUBLISHED' },
          }),
          1
        );
        assert.deepEqual(assessed?.tags.slice().sort(), ['azure', 'آبی']);
        assert.equal(assessed?.categorySlug, slug);
        assert.equal(assessed?.categoryName, other.name);
        assert.deepEqual(assessed?.facts, remaining);
        await tx.product.update({
          where,
          data: { eligibilityStatus: 'REVIEW' },
        });
        const query = reviewPageQuery(1);
        const reviewed = await tx.product.findFirstOrThrow({
          where: { ...query.where, id },
          select: query.select,
        });
        assert.equal(reviewed.revision, revision);
        assert.deepEqual(
          productFields.productFacts(reviewed.attributes),
          remaining
        );
        assert.deepEqual(reviewed.category, { slug, name: other.name });
        assert.deepEqual(reviewed.tags, { fa: ['آبی'], en: ['azure'] });
        await approve();
        await write(PUT, { tagLocale: 'fa', tags: '' });
        assert.deepEqual((await read()).tags, { fa: [], en: ['azure'] });
        assert.equal((await read()).eligibilityStatus, 'PENDING');

        const comma = 'blue, glazed';
        await tx.product.update({
          where,
          data: {
            eligibilityStatus: 'APPROVED',
            tags: { fa: ['آبی'], en: [comma, 'old'] },
          },
        });
        await write(PUT, { stock: 7 });
        assert.deepEqual((await read()).tags, {
          fa: ['آبی'],
          en: [comma, 'old'],
        });
        await write(
          PUT,
          { tagLocale: 'en', tags: ['new'], keepCommaTags: ['bogus, tag'] },
          400
        );
        await write(PUT, {
          tagLocale: 'en',
          tags: ['new'],
          keepCommaTags: [comma],
        });
        assert.deepEqual((await read()).tags, {
          fa: ['آبی'],
          en: [comma, 'new'],
        });
        assert.equal((await read()).eligibilityStatus, 'PENDING');

        for (const status of ['PENDING', 'REVIEW', 'REJECTED']) {
          const before = await tx.product.update({
            where,
            data: { eligibilityStatus: status, eligibilityReasons: 'note' },
          });
          await write(PUT, { stock: before.stock + 1 });
          const after = await read();
          const transition = moderation.transitionListing(before, {
            type: 'sellerSave',
            manualOnly: false,
          });
          assert.equal(after.eligibilityStatus, transition.eligibilityStatus);
          assert.equal(after.eligibilityReasons, transition.eligibilityReasons);
          assert.equal(after.revision, before.revision + 1);
          const types = (await jobs())
            .filter(job => job.sourceRevision === after.revision)
            .map(job => job.type)
            .sort();
          assert.deepEqual(
            types,
            status === 'PENDING'
              ? ['PRODUCT_ASSESSMENT', 'PRODUCT_TRANSLATION']
              : ['PRODUCT_TRANSLATION']
          );
        }
        const deleted = await DELETE(
          new Request('http://localhost', { method: 'DELETE' }),
          { params: { id } }
        );
        assert.equal(deleted.status, 200);
        assert.equal(
          await tx.productAttribute.count({ where: { productId: id } }),
          0
        );
        throw rollback;
      },
      { timeout: 15000 }
    ),
    rollback
  );
}

async function checkUploadRetries(productId: string) {
  const assets = new Set<string>();
  const deleted: string[] = [];
  const raceId = randomUUID();
  const waiting: (() => void)[] = [];
  const publish = loadRoute<typeof import('../lib/product-image-publish')>(
    'lib/product-image-publish.ts',
    {
      'node:crypto': { randomUUID },
      sharp,
      './log': { log: console },
      './product-image-id': photoId,
      './product-image-input': imageInput,
      './cloudinary': {
        cloudinary: {
          uploader: {
            upload_stream(
              { public_id, type }: { public_id: string; type: string },
              done: (error: null, result: unknown) => void
            ) {
              const stream = new PassThrough();
              stream.on('data', () => {
                assets.add(type + ':' + public_id);
                const finish = () =>
                  done(null, {
                    public_id,
                    type,
                    secure_url:
                      'https://res.cloudinary.com/test/image/upload/v1/' +
                      public_id +
                      '.png',
                  });
                // Both requests must pass the early lookup before either can commit.
                if (type === 'upload' && public_id.includes(raceId)) {
                  waiting.push(finish);
                  if (waiting.length === 2)
                    waiting.forEach(release => release());
                } else finish();
              });
              return stream;
            },
          },
        },
        deleteImageFromCloudinary: async (id: string, type: string) => {
          deleted.push(type + ':' + id);
          return assets.delete(type + ':' + id);
        },
      },
    }
  );
  const { POST } = loadRoute<{
    POST(
      request: Request,
      context: { params: Promise<{ id: string }> }
    ): Promise<Response>;
  }>('app/api/seller/products/[id]/images/route.ts', {
    'next/server': { NextResponse: Response },
    '@/lib/json-input': {},
    '@/lib/product-image-order': {},
    '@/lib/product-image-input': imageInput,
    '@/lib/product-image-publish': publish,
    '@/lib/jobs/product-enqueue': productJobs,
    '@/lib/jobs/schedule': { scheduleDueJobs() {} },
    '@/lib/prisma': { prisma },
    '@/lib/log': { log: console },
    '@/lib/deployment-policy': { isStagingDeployment: () => false },
    '@/lib/csrf': { withCSRF: (fn: unknown) => fn },
    '@/lib/rateLimit': { withRateLimit: (_: unknown, fn: unknown) => fn },
    '@/lib/auth': {
      auth: async () => ({
        user: {
          id: 'kk_local_seller',
          email: 'seller@kiarakraft.invalid',
          role: 'SELLER',
        },
      }),
    },
  });
  const file = new File(
    [
      await sharp({
        create: { width: 8, height: 8, channels: 3, background: '#286153' },
      })
        .png()
        .toBuffer(),
    ],
    'bowl.png',
    { type: 'image/png' }
  );
  async function upload(id: string, status = 200) {
    const body = new FormData();
    body.append('files', file);
    body.append('uploadId', id);
    const response = await POST(
      new Request('http://localhost', { method: 'POST', body }),
      { params: Promise.resolve({ id: productId }) }
    );
    assert.equal(response.status, status);
    return (await response.json()).images?.[0];
  }
  const count = () => prisma.listingImage.count({ where: { productId } });
  const read = () =>
    prisma.product.findUniqueOrThrow({ where: { id: productId } });
  const start = await count();
  const { revision } = await read();
  await upload('bad-id', 400);
  assert.equal(assets.size, 0);
  const firstId = randomUUID();
  const first = await upload(firstId);
  assert.deepEqual(await upload(firstId), first);
  assert.equal(await count(), start + 1);
  assert.equal(assets.size, 2);
  assert.equal(deleted.length, 0);
  const [a, b] = await Promise.all([upload(raceId), upload(raceId)]);
  assert.deepEqual(a, b);
  assert.equal(await count(), start + 2);
  assert.equal((await read()).revision, revision + 2);
  const winner = a.url.split('/v1/')[1].slice(0, -4);
  assert.ok(
    winner.startsWith(
      photoId.productPhotoOwnerPrefix('kk_local_seller') + raceId + '-'
    )
  );
  const loser = deleted[0].split(':')[1];
  assert.ok(loser.includes(raceId));
  assert.notEqual(loser, winner);
  assert.deepEqual(deleted.sort(), [
    'authenticated:' + loser,
    'upload:' + loser,
  ]);
  assert.ok(
    assets.has('authenticated:' + winner) && assets.has('upload:' + winner)
  );
  await prisma.listingImage.createMany({
    data: Array.from({ length: 8 - (await count()) }, (_, i) => ({
      productId,
      url: '/filler-' + i + '.png',
    })),
  });
  const approved = await prisma.product.update({
    where: { id: productId },
    data: { eligibilityStatus: 'APPROVED' },
  });
  assert.deepEqual(await upload(firstId), first);
  assert.equal(await count(), 8);
  assert.deepEqual(await read(), approved);
  assert.equal(deleted.length, 2);
}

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
          '@/lib/log': { log: { error() {} } },
          '@/lib/prisma': {
            prisma: {
              $queryRaw: tx.$queryRaw.bind(tx),
              $executeRaw: tx.$executeRaw.bind(tx),
              $transaction: (callback: (db: typeof tx) => unknown) =>
                callback(tx),
            },
          },
          '@/lib/product-moderation': moderation,
          '@/lib/progress-messages': progress,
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

    await checkListingWrites();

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

    const throttle = { identifier: JOB_TICK_IDENTIFIER };
    assert.equal(await reserveDueBatch(), false);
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
    const winners = await Promise.all(
      Array.from({ length: 8 }, () => reserveDueBatch())
    );
    assert.equal(winners.filter(Boolean).length, 1);
    assert.equal(await reserveDueBatch(), false);
    const slot = await prisma.rateLimit.findUniqueOrThrow({ where: throttle });
    assert.equal(slot.resetTime.getTime() - slot.updatedAt.getTime(), 60000);
    await prisma.rateLimit.update({
      where: throttle,
      data: { resetTime: new Date(0) },
    });
    assert.equal(await reserveDueBatch(), true);
    const recovered = await runJobs(
      options,
      withHandler(async () => ({}))
    );
    assert.equal(recovered.recovered, 2);
    assert.equal(recovered.failed, 1);
    assert.equal(recovered.retried, 1);
    assert.equal((await read(exhausted)).lastError, 'lease expired');
    assert.equal(recovered.succeeded, 1);
    assert.equal((await read(expired)).attempts, 2);

    const recent = prefix + '-recent';
    await fixture(recent);
    const lockedAt = new Date(
      Date.now() - (policy.JOB_LEASE_SECONDS + 1) * 1000
    );
    await prisma.job.update({
      where: { dedupeKey: recent },
      data: {
        status: 'RUNNING',
        attempts: 1,
        lockedAt,
        lockedBy: 'dead-worker',
      },
    });
    const waiting = await runJobs(options);
    assert.equal(waiting.recovered, 1);
    assert.equal(waiting.claimed, 0);
    assert.equal(
      (await read(recent)).runAfter.getTime(),
      lockedAt.getTime() + (policy.JOB_LEASE_SECONDS + 30) * 1000
    );
    await prisma.job.delete({ where: { dedupeKey: recent } });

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
    const deferredKey = prefix + '-allowance';
    await enqueue(
      'PRODUCT_TRANSLATION',
      { productId },
      { dedupeKey: deferredKey, sourceRevision: 0, maxAttempts: 1 }
    );
    const midnight = new Date(
      (Math.floor(Date.now() / 86400000) + 1) * 86400000
    );
    const limited = loadRoute<typeof import('../lib/jobs/products')>(
      'lib/jobs/products.ts',
      {
        '@/lib/product-fields': productFields,
        '@/lib/prisma': { prisma },
        '@/lib/events': events,
        '@/lib/ai-budget': {},
        '@/lib/cache': {},
        '@/lib/product-moderation': moderation,
        '@/lib/public-product': { isPublicProduct },
        '@/lib/progress-messages': progress,
        './product-enqueue': productJobs,
        './registry': registry,
        './policy': policy,
        '@/lib/translator': {
          translateProductForJob: async () => ({ deferUntil: midnight }),
        },
      }
    );
    const paused = await runJobs(options, {
      handlers: { ...handlers, PRODUCT_TRANSLATION: limited.translateProduct },
    });
    assert.equal(paused.deferred, 1);
    assert.equal(paused.succeeded, 0);
    const waitingTranslation = await read(deferredKey);
    assert.equal(waitingTranslation.status, 'PENDING');
    assert.equal(waitingTranslation.attempts, 0);
    assert.equal(waitingTranslation.lockedBy, null);
    assert.equal(waitingTranslation.runAfter.getTime(), midnight.getTime());
    assert.equal((await runJobs(options)).claimed, 0);
    await due(deferredKey);
    assert.equal((await runJobs(options)).succeeded, 1);
    await prisma.job.delete({ where: { dedupeKey: deferredKey } });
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
    // Pending translations follow the new revision. The old assessment is
    // fenced off because the changed gallery now requires an operator.
    assert.equal(
      queued.find(job => job.type === 'PRODUCT_TRANSLATION')?.sourceRevision,
      1
    );
    assert.equal(
      queued.find(job => job.type === 'PRODUCT_ASSESSMENT')?.sourceRevision,
      0
    );
    assert.deepEqual(queued.map(job => job.type).sort(), [
      'PRODUCT_ASSESSMENT',
      'PRODUCT_TRANSLATION',
    ]);
    await prisma.product.update({
      where: { id: productId },
      // Start an independent pending revision for the worker race tests.
      data: { revision: { increment: 1 }, ...moderation.newListing(false) },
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
          ...moderation.newListing(false),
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

    const readProduct = () =>
      prisma.product.findUniqueOrThrow({ where: { id: productId } });
    const assessing = progress.getBilingualProgress('step3');
    const prepareAssessment = async (
      revision: number,
      status = 'PENDING',
      reasons = assessing
    ) => {
      await prisma.product.update({
        where: { id: productId },
        data: { eligibilityStatus: status, eligibilityReasons: reasons },
      });
      await enqueue(
        'PRODUCT_ASSESSMENT',
        { productId },
        {
          sourceRevision: revision,
          maxAttempts: 1,
          dedupeKey: prefix + '-assessment-' + randomUUID(),
        }
      );
    };
    await prepareAssessment(source.revision);
    const deadline = await runJobs(options, {
      timeoutMs: 10,
      handlers: {
        ...handlers,
        PRODUCT_ASSESSMENT: async () => new Promise(() => {}),
      },
    });
    assert.equal(deadline.failed, 1);
    assert.equal((await readProduct()).eligibilityStatus, 'REVIEW');
    assert.equal(
      (await readProduct()).eligibilityReasons,
      moderation.MANUAL_REVIEW
    );

    for (const [revision, status, reasons, expected, expectedStatus] of [
      [
        source.revision,
        'PENDING',
        assessing,
        moderation.MANUAL_REVIEW,
        'REVIEW',
      ],
      [source.revision - 1, 'PENDING', assessing, assessing, 'PENDING'],
      [source.revision, 'APPROVED', 'approved', 'approved', 'APPROVED'],
      [source.revision, 'PENDING', 'staff note', 'staff note', 'PENDING'],
    ] as const) {
      await prepareAssessment(revision, status, reasons);
      await prisma.job.updateMany({
        where: { ...owned, status: 'PENDING' },
        data: {
          status: 'RUNNING',
          attempts: 1,
          lockedAt: new Date(0),
          lockedBy: 'crashed-worker',
        },
      });
      assert.equal((await runJobs(options)).failed, 1);
      const current = await readProduct();
      assert.equal(current.eligibilityStatus, expectedStatus);
      assert.equal(current.eligibilityReasons, expected);
    }

    // Exercise the real seller edit and worker against preserved English copy.
    const editRoute = loadRoute<{
      PUT: (
        request: Request,
        context: { params: { id: string } }
      ) => Promise<Response>;
    }>('app/api/seller/products/[id]/route.ts', {
      'next/server': { NextResponse: Response },
      '@/lib/auth': {
        auth: async () => ({
          user: { role: 'SELLER', email: 'seller@example.invalid' },
        }),
      },
      '@/lib/prisma': {
        prisma: {
          user: {
            findUnique: async () => ({
              id: 'kk_local_seller',
              sellerProfile: { id: product.sellerId, verified: true },
            }),
          },
          $transaction: prisma.$transaction.bind(prisma),
        },
      },
      '@/lib/deployment-policy': { isStagingDeployment: () => false },
      '@/lib/jobs/product-enqueue': productJobs,
      '@/lib/jobs/schedule': { scheduleJobs() {}, scheduleDueJobs() {} },
      '@/lib/product-input': productInput,
      '@/lib/listing-draft': listingDraft,
      '@/lib/events': events,
      '@/lib/product-moderation': moderation,
      '@/lib/cache': { revalidateProductPublication: async () => {} },
      '@/lib/csrf': { withCSRF: (fn: unknown) => fn },
      '@sentry/nextjs': { setUser() {}, captureException() {} },
    });
    const edit = async (body: object) => {
      const response = await editRoute.PUT(
        new Request('http://localhost', {
          method: 'PUT',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify(body),
        }),
        { params: { id: productId } }
      );
      assert.equal(response.status, 200);
    };
    const english = { productId_locale: { productId, locale: 'en' } };
    const readEnglish = () =>
      prisma.productTranslation.findUniqueOrThrow({ where: english });
    // Only a generated translation is invalidated by a source edit.
    await edit({ description: 'Updated text' });
    assert.equal((await readProduct()).eligibilityStatus, 'PENDING');
    assert.equal(
      await prisma.productTranslation.findUnique({ where: english }),
      null
    );
    assert.equal((await runJobs(options)).succeeded, 2);
    assert.equal((await readProduct()).eligibilityStatus, 'REVIEW');
    assert.equal(
      (await readProduct()).eligibilityReasons,
      moderation.MANUAL_REVIEW
    );
    assert.equal(
      (await readEnglish()).sourceHash,
      productJobs.productSourceHash(await readProduct())
    );

    const sellerCopy = {
      title: 'Hand-thrown bowl',
      description: 'I made this bowl on my wheel.',
      sourceHash: null,
    };
    // A seller may supply copy after the provider call starts, whether the
    // worker originally saw an empty slot or a stale generated translation.
    for (const previousHash of ['stale', null]) {
      if (previousHash) {
        await prisma.productTranslation.update({
          where: english,
          data: { sourceHash: previousHash },
        });
      } else {
        await prisma.productTranslation.delete({ where: english });
      }
      const key = prefix + '-race-' + previousHash;
      await enqueue(
        'PRODUCT_TRANSLATION',
        { productId },
        {
          dedupeKey: key,
          sourceRevision: (await readProduct()).revision,
        }
      );
      let authored: Awaited<ReturnType<typeof readEnglish>> | undefined;
      const race = await runJobs(options, {
        handlers: {
          ...handlers,
          async PRODUCT_TRANSLATION(payload, context) {
            const result = await handlers.PRODUCT_TRANSLATION(payload, context);
            assert.ok(result.commit);
            authored = await prisma.productTranslation.upsert({
              where: english,
              create: { productId, locale: 'en', ...sellerCopy },
              update: sellerCopy,
            });
            return result;
          },
        },
      });
      assert.equal(race.succeeded, 1);
      assert.equal((await read(key)).note, 'superseded');
      assert.deepEqual(await readEnglish(), authored);
    }

    const original = await readEnglish();
    const persianTitle = 'کاسه سفالی دست‌ساز';
    for (const patch of [
      { stock: 5 },
      { title: persianTitle },
      { description: 'توضیحات تازه برای کاسه' },
    ]) {
      await edit(patch);
      assert.deepEqual(await readEnglish(), original);
      assert.equal(
        (await runJobs(options)).claimed,
        0,
        'a listing under manual review cannot restart automatic assessment'
      );
      assert.deepEqual(await readEnglish(), original);
    }
    // A separately queued translation also respects unversioned copy.
    const protectedKey = prefix + '-protected';
    await enqueue(
      'PRODUCT_TRANSLATION',
      { productId },
      {
        dedupeKey: protectedKey,
        sourceRevision: (await readProduct()).revision,
      }
    );
    assert.equal((await runJobs(options)).succeeded, 1);
    assert.equal((await read(protectedKey)).note, 'superseded');
    assert.deepEqual(await readEnglish(), original);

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
      persianTitle
    );

    const reviewed = await prisma.product.findFirstOrThrow({
      where: { ...reviewPageQuery(1).where, id: productId },
      select: reviewPageQuery(1).select,
    });
    const submission = {
      productId,
      type: 'LISTING_SUBMITTED',
      actorRole: 'SELLER',
      actorId: 'kk_local_seller',
      sellerId: product.sellerId,
    } as const;
    const alreadySubmitted = await prisma.event.count({ where: submission });
    await prisma.$transaction(async tx => {
      await reviseProductImages(tx, productId, product.sellerId);
      await tx.listingImage.create({
        data: { productId, url: '/synthetic-review.png' },
      });
    });
    assert.equal(
      await prisma.event.count({ where: submission }),
      alreadySubmitted
    );
    const decision = {
      id: productId,
      revision: reviewed.revision,
      decision: 'approve',
      reason: '',
    } as const;
    assert.equal(await decideReview(prisma, decision), undefined);
    assert.equal((await readProduct()).eligibilityStatus, 'REVIEW');
    const revised = await prisma.product.findFirstOrThrow({
      where: { ...reviewPageQuery(1).where, id: productId },
      select: reviewPageQuery(1).select,
    });
    assert.equal(revised.images.length, reviewed.images.length + 1);
    assert.ok(
      await decideReview(prisma, {
        ...decision,
        revision: revised.revision,
      })
    );
    assert.equal((await readProduct()).eligibilityStatus, 'APPROVED');

    const visible = () =>
      prisma.product.findFirst({
        where: { id: productId, ...publicProductWhere },
        select: { revision: true },
      });
    const changeGallery = (
      change: (tx: Prisma.TransactionClient) => Promise<unknown>
    ) =>
      prisma.$transaction(async tx => {
        await reviseProductImages(tx, productId, product.sellerId);
        await change(tx);
      });
    await assert.rejects(
      changeGallery(async tx => {
        assert.equal(
          await tx.event.count({ where: submission }),
          alreadySubmitted + 1
        );
        throw new Error('synthetic gallery write failure');
      }),
      /synthetic gallery write failure/
    );
    assert.equal(
      await prisma.event.count({ where: submission }),
      alreadySubmitted
    );
    assert.equal((await visible())?.revision, revised.revision);

    const addedImage = `${productId}-second-photo`;
    for (const change of [
      (tx: Prisma.TransactionClient) =>
        tx.listingImage.create({
          data: {
            id: addedImage,
            productId,
            url: '/synthetic-detail.png',
            sortOrder: 1,
          },
        }),
      (tx: Prisma.TransactionClient) =>
        tx.listingImage.update({
          where: { id: addedImage, productId },
          data: { sortOrder: 2 },
        }),
      (tx: Prisma.TransactionClient) =>
        tx.listingImage.delete({
          where: { id: addedImage, productId },
        }),
    ]) {
      const approved = await visible();
      assert.ok(approved);
      const before = await prisma.event.count({ where: submission });
      await changeGallery(change);
      assert.equal(await prisma.event.count({ where: submission }), before + 1);
      assert.equal(await visible(), null);
      const queued = await prisma.product.findFirstOrThrow({
        where: { ...reviewPageQuery(1).where, id: productId },
      });
      assert.equal(queued.revision, approved.revision + 1);
      assert.equal(queued.eligibilityConfidence, null);
      assert.equal(queued.eligibilityReasons, moderation.GALLERY_REVIEW_REASON);
      assert.equal(
        await decideReview(prisma, {
          ...decision,
          revision: approved.revision,
        }),
        undefined
      );
      await edit({
        description: 'Updated after photo edit ' + queued.revision,
      });
      const saved = await readProduct();
      assert.equal(saved.revision, queued.revision + 1);
      assert.equal(saved.eligibilityStatus, 'REVIEW');
      assert.equal(saved.eligibilityReasons, moderation.GALLERY_REVIEW_REASON);
      assert.equal(await visible(), null);
      assert.equal((await runJobs(options)).claimed, 0);
      // Even an explicitly queued assessment for the latest revision is inert.
      await enqueue(
        'PRODUCT_ASSESSMENT',
        { productId },
        {
          sourceRevision: saved.revision,
          dedupeKey: assessment,
        }
      );
      assert.equal((await runJobs(options)).succeeded, 1);
      assert.equal((await read(assessment)).note, 'superseded');
      assert.equal(
        (await readProduct()).eligibilityReasons,
        moderation.GALLERY_REVIEW_REASON
      );
      assert.equal(await visible(), null);
      assert.equal(
        await decideReview(prisma, {
          ...decision,
          revision: queued.revision,
        }),
        undefined
      );
      assert.ok(
        await decideReview(prisma, {
          ...decision,
          revision: saved.revision,
        })
      );
      assert.equal((await visible())?.revision, saved.revision);
    }
    await checkUploadRetries(productId);
    console.log(
      'Job concurrency, rollback, retries, timeout, lease recovery and fencing, dedupe, superseded revisions, mock translation, seller copy preservation, disabled enhancement, invalid payloads, UTC and retention passed'
    );
    console.log(
      'Gallery add, reorder and removal require latest-revision approval across seller saves and queued assessments.'
    );
  } finally {
    await prisma.rateLimit.deleteMany({
      where: { identifier: JOB_TICK_IDENTIFIER },
    });
    await prisma.event.deleteMany({ where: { productId } });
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
