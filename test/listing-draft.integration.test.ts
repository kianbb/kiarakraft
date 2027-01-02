import '../scripts/dev/guard-test.mjs';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { MockLanguageModelV4 } from 'ai/test';
import { prisma } from '../lib/prisma';
import * as csrf from '../lib/csrf';
import * as events from '../lib/events';
import * as rateLimit from '../lib/rate-limit-window';
import * as productInput from '../lib/product-input';
import * as listingDraft from '../lib/listing-draft';
import * as moderation from '../lib/product-moderation';
import * as productJobs from '../lib/jobs/product-enqueue';
import { draftPhotos } from '../lib/listing-draft-photos';
import { productPhotoOwnerPrefix } from '../lib/product-image-id';
import { createGateway, listingDraftConfig } from '../lib/ai/gateway';
import { env, response } from './helpers/ai-model';
import { loadRoute } from './helpers/load-route';

const config = {
  ...env,
  AI_MONTHLY_USER_BUDGET_USD: '1',
  AI_MONTHLY_GLOBAL_BUDGET_USD: '2',
  AI_TEXT_REQUEST_RESERVATION_USD: '0.05',
};
const unknown = { value: null, uncertain: true };
const content = {
  titleFa: 'کاسه آبی',
  descriptionFa: 'کاسه آبی '.repeat(30).trim(),
  titleEn: 'Blue bowl',
  descriptionEn: 'English copy',
  attributes: {
    material: { value: 'رس', uncertain: false },
    technique: unknown,
    dimensions: unknown,
    region: { value: 'تهران', uncertain: true },
    care: unknown,
  },
  category: 'ceramics',
  tagsFa: ['کاسه', 'سفال'],
  tagsEn: ['bowl'],
  photoTips: ['عکس نزدیک بگیرید.'],
  unsupportedClaims: ['unverified'],
};

async function run() {
  const rollback = new Error('rollback drafts');
  await assert.rejects(
    prisma.$transaction(
      async tx => {
        async function maker() {
          const id = randomUUID();
          return tx.user.create({
            data: {
              id,
              email: id + '@example.invalid',
              role: 'SELLER',
              password: 'synthetic',
              sellerProfile: {
                create: {
                  displayName: 'Private maker',
                  handle: id,
                  shopName: 'Private shop',
                },
              },
            },
            select: {
              id: true,
              email: true,
              role: true,
              sellerProfile: { select: { id: true } },
            },
          });
        }
        const user = await maker();
        const sellerId = user.sellerProfile!.id;
        const other = await maker();
        const foreign = await tx.product.create({
          data: {
            sellerId: other.sellerProfile!.id,
            title: 'Other',
            description: 'Other listing',
            slug: randomUUID(),
            priceToman: 1,
          },
        });
        let actor: typeof user | null = null;
        let configured = true;
        let reservations = 0;
        let downloads = 0;
        const model = new MockLanguageModelV4({
          doGenerate: async () => response(content),
        });
        const gateway = createGateway({
          env: config,
          model: () => ({ model, dispatched: true }),
          timeoutMs: 5000,
          reserve: async ({ userId, kind, purpose }) => {
            reservations++;
            assert.equal(userId, user.id);
            return {
              id: randomUUID(),
              userId: user.id,
              actorId: user.id,
              kind,
              purpose,
              reservedUsd: 0.05,
              userMonthlyReservedUsd: 0.05,
              globalMonthlyReservedUsd: 0.05,
              userLimitUsd: 1,
            };
          },
          settle: async () => {},
        });
        const dependencies = {
          'next/server': { NextResponse: Response },
          '@/lib/auth': { auth: async () => actor && { user: actor } },
          '@/lib/csrf': csrf,
          '@/lib/prisma': {
            prisma: {
              user: tx.user,
              sellerProfile: tx.sellerProfile,
              product: tx.product,
              listingDraft: tx.listingDraft,
              rateLimit: tx.rateLimit,
              $queryRaw: tx.$queryRaw.bind(tx),
              $transaction: (fn: (db: typeof tx) => unknown) => fn(tx),
            },
          },
          '@/lib/ai/gateway': {
            ...gateway,
            listingDraftConfig: (id: string) =>
              listingDraftConfig(id, configured ? config : {}),
          },
          '@/lib/listing-draft-photos': {
            draftPhotos: (...args: [string[], string, string, AbortSignal]) =>
              draftPhotos(...args, async () => {
                downloads++;
                return new Response(new Uint8Array([1, 2]), {
                  headers: { 'Content-Type': 'image/png' },
                });
              }),
          },
          '@/lib/listing-draft': listingDraft,
          '@/lib/product-input': productInput,
          '@/lib/rate-limit-window': rateLimit,
          '@/lib/rateLimit': {
            withRateLimit: (_limit: unknown, handler: unknown) => handler,
          },
          '@/lib/jobs/product-enqueue': productJobs,
          '@/lib/jobs/schedule': { scheduleJobs() {}, scheduleDueJobs() {} },
          '@/lib/product-moderation': moderation,
          '@/lib/deployment-policy': { isStagingDeployment: () => false },
          '@/lib/events': events,
          '@/lib/cache': { revalidateProductPublication: async () => {} },
          '@sentry/nextjs': {
            setUser() {},
            captureException(error: unknown) {
              throw error;
            },
          },
        };
        type Handler = (
          req: Request,
          ctx: { params: { id: string } }
        ) => Promise<Response>;
        const draft = loadRoute<{
          POST: Handler;
          GET: () => Promise<Response>;
        }>('app/api/seller/listing-draft/route.ts', dependencies, {
          env: { NEXT_PUBLIC_CLOUDINARY_CLOUD_NAME: 'test-cloud' },
        });
        const { POST } = loadRoute<{ POST: Handler }>(
          'app/api/seller/products/route.ts',
          dependencies,
          { env: { NEXT_PUBLIC_CLOUDINARY_CLOUD_NAME: 'test-cloud' } }
        );
        const { PUT, DELETE } = loadRoute<{ PUT: Handler; DELETE: Handler }>(
          'app/api/seller/products/[id]/route.ts',
          dependencies
        );
        const origin = 'http://localhost';
        const send = (handler: Handler, body: object, id = '', from = origin) =>
          handler(
            new Request(origin, {
              method:
                handler === PUT
                  ? 'PUT'
                  : handler === DELETE
                    ? 'DELETE'
                    : 'POST',
              headers: {
                host: 'localhost',
                origin: from,
                'Content-Type': 'application/json',
              },
              body: JSON.stringify(body),
            }),
            { params: { id } }
          );
        const photo = (id: string) =>
          'https://res.cloudinary.com/test-cloud/image/upload/v1/' +
          productPhotoOwnerPrefix(id) +
          'cover.png';
        const words = {
          expectedUserId: user.id,
          name: ' کاسه ',
          description: 'لعاب آبی روشن',
        };
        const ask = (extra: object = {}) =>
          send(draft.POST, { ...words, ...extra });
        assert.equal((await ask()).status, 401);
        actor = { ...user, role: 'BUYER' };
        assert.equal((await ask()).status, 401);
        actor = other;
        assert.equal((await ask()).status, 403);
        actor = user;
        assert.equal(
          (await send(draft.POST, words, '', 'https://other.invalid')).status,
          403
        );
        configured = false;
        assert.deepEqual(await (await draft.GET()).json(), { enabled: false });
        assert.equal((await ask()).status, 503);
        configured = true;
        for (const contact of [
          { name: 'maker@example.invalid' },
          { description: '(۰۲۱) ۱۲۳۴-۵۶۷۸' },
        ]) {
          const refused = await ask({ ...contact, photos: [photo(user.id)] });
          assert.equal(refused.status, 400);
          assert.deepEqual(await refused.json(), { error: 'CONTACT_DETAILS' });
        }
        assert.equal(
          await tx.rateLimit.count({
            where: {
              identifier: 'user:' + user.id + ':/api/seller/listing-draft',
            },
          }),
          0
        );
        assert.equal(reservations, 0);
        assert.equal(downloads, 0);
        assert.equal(await tx.listingDraft.count({ where: { sellerId } }), 0);
        assert.equal((await ask({ productId: foreign.id })).status, 404);
        assert.equal((await ask({ photos: [photo(other.id)] })).status, 422);
        const original = {
          ...words,
          price: 1000,
          category: 'ceramics',
          images: [{ url: photo(user.id) }],
        };
        const plain = await send(POST, original);
        assert.equal(plain.status, 200);
        const product = await plain.json();
        assert.equal(
          (
            await ask({
              productId: product.id,
              photos: [photo(user.id).replace('cover', 'other')],
            })
          ).status,
          403
        );
        assert.equal(reservations, 0);
        assert.equal(downloads, 0);
        assert.equal(await tx.listingDraft.count({ where: { sellerId } }), 0);

        const proposed = await ask({ photos: [photo(user.id)] });
        assert.equal(proposed.status, 200);
        const proposal = await proposed.json();
        const { draftId, fields } = proposal;
        assert.deepEqual(Object.keys(proposal).sort(), [
          'draftId',
          'fields',
          'photoTips',
        ]);
        const sent = model.doGenerateCalls[0].prompt[1];
        assert.equal(sent.role, 'user');
        assert.equal(sent.content.length, 2);
        assert.equal(sent.content[0].type, 'text');
        assert.equal(
          sent.content[0].text,
          (words.name + '\n' + words.description).trim()
        );
        assert.equal(sent.content[1].type, 'file');
        for (const privateValue of [
          user.id,
          user.email,
          sellerId,
          'Private maker',
          'Private shop',
          photo(user.id),
        ])
          assert.ok(!JSON.stringify(sent).includes(privateValue));
        assert.deepEqual(fields, {
          title: content.titleFa,
          description: content.descriptionFa,
          category: 'ceramics',
          material: 'رس',
          tags: 'کاسه، سفال',
        });
        assert.equal(downloads, 1);
        assert.equal(reservations, 1);
        const read = (id: string) =>
          tx.listingDraft.findUniqueOrThrow({ where: { id } });
        const stored = await read(draftId);
        assert.equal(stored.productId, null);
        assert.equal(stored.sellerId, sellerId);
        assert.equal(stored.name, words.name);
        assert.equal(stored.description, words.description);
        assert.deepEqual(stored.photos, [photo(user.id)]);
        assert.deepEqual(stored.content, content);
        assert.equal(stored.model, listingDraftConfig(user.id, config)!.model);
        assert.equal(stored.promptVersion, 'draft-listing.v1');
        assert.equal(stored.outcomes, null);
        actor = other;
        const foreignSave = await send(POST, {
          ...original,
          expectedUserId: other.id,
          images: [],
          draftId,
          draftActions: { title: 'use' },
        });
        assert.equal(foreignSave.status, 200);
        assert.deepEqual(await read(draftId), stored);
        actor = user;
        const saved = await send(POST, {
          ...original,
          draftId,
          name: fields.title + ' کوچک',
          facts: { material: fields.material },
          tags: content.tagsFa,
          draftActions: {
            title: 'use',
            description: 'undo',
            material: 'use',
            tags: 'use',
            region: 'use',
          },
        });
        assert.equal(saved.status, 200);
        const created = await saved.json();
        assert.equal(created.eligibilityStatus, 'PENDING');
        assert.equal(created.description, words.description);
        assert.deepEqual(created.facts, { material: fields.material });
        assert.equal((await read(draftId)).productId, created.id);
        assert.deepEqual((await read(draftId)).outcomes, {
          title: 'edited',
          description: 'rejected',
          material: 'accepted',
          tags: 'accepted',
        });
        const existing = await ask({
          productId: product.id,
          photos: [photo(user.id)],
        });
        assert.equal(existing.status, 200);
        const next = await existing.json();
        assert.equal((await read(next.draftId)).productId, product.id);
        assert.equal(
          (await tx.product.findUniqueOrThrow({ where: { id: product.id } }))
            .title,
          product.title
        );
        const edit = {
          draftId: next.draftId,
          title: fields.title,
          description: fields.description + ' ویرایش من',
          tagLocale: 'en',
          draftActions: {
            title: 'use',
            description: 'use',
            category: 'use',
            tags: 'use',
          },
        };
        assert.equal((await send(PUT, edit, created.id)).status, 200);
        assert.equal((await read(next.draftId)).savedAt, null);
        assert.equal((await send(PUT, edit, product.id)).status, 200);
        assert.deepEqual((await read(next.draftId)).outcomes, {
          title: 'accepted',
          description: 'edited',
          category: 'accepted',
        });
        assert.equal(
          (await send(PUT, { draftId: 'missing', stock: 4 }, product.id))
            .status,
          200
        );
        assert.equal((await ask()).status, 429);
        assert.equal(reservations, 2);
        assert.equal(model.doGenerateCalls.length, 2);
        assert.equal((await send(DELETE, {}, created.id)).status, 200);
        assert.equal(
          await tx.listingDraft.count({ where: { id: draftId } }),
          0
        );
        // A seller can also have drafts that were never saved to a product.
        const orphan = await maker();
        const detached = await tx.listingDraft.create({
          data: {
            ...stored,
            id: randomUUID(),
            sellerId: orphan.sellerProfile!.id,
            content,
            outcomes: undefined,
          },
        });
        await tx.sellerProfile.delete({ where: { userId: orphan.id } });
        assert.equal(
          await tx.listingDraft.count({ where: { id: detached.id } }),
          0
        );
        throw rollback;
      },
      { timeout: 30000 }
    ),
    error => error === rollback
  );
  console.log(
    'Listing draft ownership, reservation boundaries and save outcomes passed'
  );
}

run()
  .catch(error => {
    console.error(error);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
