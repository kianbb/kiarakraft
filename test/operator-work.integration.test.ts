import '../scripts/dev/guard-test.mjs';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { prisma } from '../lib/prisma';
import { withCSRF } from '../lib/csrf';
import * as events from '../lib/events';
import * as fulfillment from '../lib/fulfillment';
import * as jsonInput from '../lib/json-input';
import * as moderation from '../lib/product-moderation';
import * as imageId from '../lib/product-image-id';
import * as profileRead from '../lib/seller-profile-read';
import * as shopDetails from '../lib/shop-details';
import * as shopPicture from '../lib/shop-picture';
import {
  reserveDocument,
  finalizeDocument,
} from '../lib/seller-document-store';
import * as work from '../lib/operator-work';
import * as documents from '../lib/seller-documents';
import { enqueueNotification } from '../lib/jobs/notification-enqueue';
import { loadRoute } from './helpers/load-route';

type Handler = (
  req: NextRequest,
  context: { params: Promise<{ id: string; documentId: string }> }
) => Promise<Response>;
async function run() {
  const prefix = randomUUID();
  const ids = Array.from({ length: 51 }, (_, i) => prefix + '-' + i);
  const sellerId = ids[0];
  const productId = prefix + '-product';
  const reviewIds = [prefix + '-first', prefix + '-second'];
  let session = { id: 'kk_local_admin', role: 'ADMIN' };
  let emails = 0;
  const refreshed: string[] = [];
  const dependencies = {
    'next/server': { NextResponse },
    zod: { z },
    '@/lib/jobs/schedule': { scheduleDueJobs() {}, scheduleJobs() {} },
    '@/lib/auth': {
      auth: async () => ({
        user: { ...session, email: 'synthetic@example.invalid' },
      }),
    },
    '@/lib/prisma': { prisma },
    '@/lib/csrf': { withCSRF },
    '@/lib/rateLimit': {
      adminRateLimit: {},
      withRateLimit: (_: unknown, h: Handler) => h,
    },
    '@/lib/json-input': jsonInput,
    '@/lib/fulfillment': fulfillment,
    '@/lib/operator-work': work,
    '@/lib/log': { log: { info() {} } },
    '@/lib/events': events,
    '@/lib/product-moderation': moderation,
    '@/lib/public-product': await import('../lib/public-product'),
    '@/lib/cache': {
      revalidateSellerPublication() {},
      revalidateProductPublication({ slug }: { slug: string }) {
        refreshed.push(slug);
      },
    },
    '@/lib/jobs/notification-enqueue': { enqueueNotification },
    '@/lib/email': {
      sendEmail: async () => {
        emails++;
        return { success: true };
      },
    },
    '@/lib/email-templates/SellerVerificationEmail': () => null,
    '@/lib/seller-documents': documents,
    '@/lib/seller-document-provider': {},
    '@/lib/audit-log': {},
    'next/navigation': {},
  };
  const operator = loadRoute('lib/operator.ts', dependencies);
  const modules = { ...dependencies, '@/lib/operator': operator };
  const actions = loadRoute<
    typeof import('../app/[locale]/admin/moderation/actions')
  >('app/[locale]/admin/moderation/actions.ts', modules);
  const api = loadRoute<{ GET: Handler; POST: Handler }>(
    'app/api/admin/work/route.ts',
    { ...modules, '@/app/[locale]/admin/moderation/actions': actions }
  );
  const verify = loadRoute<{ POST: Handler }>(
    'app/api/admin/sellers/verify/route.ts',
    modules
  );
  const review = loadRoute<{ PATCH: Handler }>(
    'app/api/admin/reviews/[id]/status/route.ts',
    modules
  );
  const returns = loadRoute<{ PATCH: Handler }>(
    'app/api/admin/returns/[id]/status/route.ts',
    modules
  );
  const list = loadRoute<{ GET: Handler }>(
    'app/api/admin/sellers/[id]/documents/route.ts',
    modules
  );
  const download = loadRoute<{ GET: Handler }>(
    'app/api/admin/sellers/[id]/documents/[documentId]/route.ts',
    modules,
    { globals: { Response } }
  );
  function request(
    handler: Handler,
    id: string,
    method: string,
    body?: object
  ) {
    return handler(
      new NextRequest(
        'http://127.0.0.1/api/admin/work?queue=sellers&id=' + id,
        {
          method,
          headers: {
            'content-type': 'application/json',
            origin: 'http://127.0.0.1',
            host: '127.0.0.1',
          },
          body: body && JSON.stringify(body),
        }
      ),
      { params: Promise.resolve({ id, documentId: 'synthetic' }) }
    );
  }
  try {
    await prisma.user.createMany({
      data: ids.map((id, i) => ({
        id,
        role: 'SELLER',
        email: id + '@example.invalid',
        name: 'Account ' + id,
        password: 'unused-' + i,
      })),
    });
    await prisma.sellerProfile.createMany({
      data: ids.map((id, i) => ({
        id,
        userId: id,
        handle: id,
        shopName: 'Workshop ' + id,
        displayName: 'Maker ' + id,
        createdAt: new Date(2025, 0, i + 1),
      })),
    });
    await prisma.product.create({
      data: {
        id: productId,
        sellerId,
        slug: productId,
        priceToman: 1,
        title: 'Synthetic',
        description: 'Synthetic',
        active: false,
        eligibilityStatus: 'APPROVED',
      },
    });
    const first = await prisma.review.create({
      data: { id: reviewIds[0], userId: ids[1], productId, rating: 5 },
    });
    const second = await prisma.review.create({
      data: { id: reviewIds[1], userId: ids[2], productId, rating: 1 },
    });
    const initial = await work.readMaker(sellerId);
    assert.ok(initial);
    const decide = (
      maker: typeof initial,
      action = 'verify',
      message?: string
    ) =>
      request(verify.POST, maker.id, 'POST', {
        sellerId: maker.id,
        action,
        message,
        expectedUpdatedAt: maker.updatedAt,
        expectedUserUpdatedAt: maker.user.updatedAt,
      });
    const change = (row: typeof first, status: string) =>
      request(review.PATCH, row.id, 'PATCH', {
        status,
        expectedStatus: row.status,
        expectedUpdatedAt: row.updatedAt,
      });
    for (const role of ['BUYER', 'SELLER', 'ADMIN']) {
      // Even a token still claiming ADMIN must match the stored role.
      session = { id: role === 'BUYER' ? 'kk_local_buyer' : ids[1], role };
      assert.equal((await decide(initial)).status, 403);
      assert.equal((await change(first, 'APPROVED')).status, 401);
      assert.equal(
        (await request(returns.PATCH, sellerId, 'PATCH', {})).status,
        401
      );
      for (const handler of [list.GET, download.GET, api.GET])
        assert.equal((await request(handler, sellerId, 'GET')).status, 403);
      assert.equal((await request(api.POST, sellerId, 'POST', {})).status, 403);
      assert.equal(await actions.reviewProduct('fa', new FormData()), 'denied');
    }
    session = { id: 'kk_local_admin', role: 'ADMIN' };
    for (const q of [
      initial.shopName,
      initial.displayName,
      initial.user.email,
      initial.user.name!,
    ]) {
      const result = await work.readWork(
        work.workQuery('sellers', { q }),
        'fa'
      );
      assert.deepEqual(
        result.rows.map(row => row.id),
        [sellerId]
      );
    }
    const newest = await work.readWork(
      work.workQuery('sellers', { q: ids[50] }),
      'en'
    );
    assert.deepEqual(
      newest.rows.map(row => row.id),
      [ids[50]]
    );
    const past = await work.readWork(
      work.workQuery('sellers', { q: prefix, page: '999' }),
      'en'
    );
    assert.equal(past.last, 3);
    assert.equal(past.current, 3);
    assert.equal(past.rows.length, 11);
    assert.equal((await decide(initial, 'reject')).status, 400);
    assert.equal((await decide(initial, 'reject', '    four ')).status, 400);
    await prisma.sellerProfile.update({
      where: { id: sellerId },
      data: {
        bio: 'Updated',
        updatedAt: new Date(Date.parse(initial.updatedAt) + 1),
      },
    });
    assert.equal((await decide(initial)).status, 409);
    assert.equal(emails, 0);
    const fresh = await work.readMaker(sellerId);
    assert.ok(fresh && !fresh.verified && !fresh.verificationNotes);
    assert.equal(
      (await prisma.product.findUniqueOrThrow({ where: { id: productId } }))
        .active,
      false
    );
    async function pendingCount() {
      const count = (await work.waitingWork()).find(
        line => line.label === 'makers'
      )?.count;
      assert.ok(count !== undefined);
      return count;
    }
    const before = await pendingCount();
    const refusals = await Promise.all([
      decide(fresh, 'reject', 'First reason'),
      decide(fresh, 'reject', 'Second reason'),
    ]);
    assert.deepEqual(refusals.map(r => r.status).sort(), [200, 409]);
    const afterRefusal = await work.readMaker(sellerId);
    assert.ok(afterRefusal && !afterRefusal.verified);
    assert.equal(
      afterRefusal.verificationNotes,
      refusals[0].ok ? 'First reason' : 'Second reason'
    );
    assert.equal(afterRefusal.status, 'REFUSED');
    assert.ok(afterRefusal.refusedAt);
    assert.equal(await pendingCount(), before - 1);
    const refused = await work.readWork(
      work.workQuery('sellers', { q: prefix, status: 'REFUSED' }),
      'fa'
    );
    assert.deepEqual(refused.filters, [
      { tab: 'PENDING', count: 50 },
      { tab: 'REFUSED', count: 1 },
      { tab: 'APPROVED', count: 0 },
      { tab: 'ALL', count: 51 },
    ]);
    assert.deepEqual(
      refused.rows.map(row => row.id),
      [sellerId]
    );
    assert.equal(
      (await decide(afterRefusal, 'reject', 'Repeated reason')).status,
      409
    );
    assert.equal(emails, 1);
    // An active approved listing is still hidden while its maker is refused.
    const activeId = productId + '-active';
    await prisma.product.create({
      data: {
        id: activeId,
        slug: activeId,
        sellerId,
        title: 'Already active',
        description: 'Synthetic listing',
        priceToman: 1,
        active: true,
        eligibilityStatus: 'APPROVED',
      },
    });
    const attempts = await Promise.all([
      decide(afterRefusal),
      decide(afterRefusal),
    ]);
    assert.deepEqual(attempts.map(r => r.status).sort(), [200, 409]);
    assert.equal(emails, 2);
    assert.equal((await work.readMaker(sellerId))?.verificationNotes, null);
    const accepted = await work.readMaker(sellerId);
    assert.ok(accepted && accepted.verified);
    assert.equal((await decide(accepted)).status, 409);
    const publications = await prisma.event.findMany({
      where: { sellerId, type: 'LISTING_PUBLISHED' },
      select: { productId: true },
    });
    assert.deepEqual(
      publications.map(row => row.productId).sort(),
      [productId, activeId].sort()
    );
    assert.equal(accepted.status, 'APPROVED');
    assert.equal(accepted.refusedAt, undefined);
    assert.equal(await pendingCount(), before - 1);

    const shopId = ids[1];
    const profile = loadRoute<{ PUT: Handler }>(
      'app/api/seller/profile/route.ts',
      {
        ...modules,
        '@/lib/auth': {
          auth: async () => ({ user: { id: shopId, role: 'SELLER' } }),
        },
        '@/lib/product-image-id': imageId,
        '@/lib/shop-details': shopDetails,
        '@/lib/shop-picture': shopPicture,
        '@/lib/seller-profile-read': profileRead,
        '@/lib/cache': {
          revalidateSellerPublication() {},
        },
      }
    );
    const save = (bio: string | null) =>
      request(profile.PUT, shopId, 'PUT', { expectedUserId: shopId, bio });
    async function maker() {
      const current = await work.readMaker(shopId);
      assert.ok(current);
      return current;
    }
    const reason = 'Please update your details';
    assert.equal((await decide(await maker(), 'reject', reason)).status, 200);
    assert.equal((await save(null)).status, 200);
    assert.equal((await maker()).status, 'REFUSED');
    assert.equal(await pendingCount(), before - 2);
    const saved = await save('Revised details');
    assert.equal(saved.status, 200);
    const self = (await saved.json()).sellerProfile;
    assert.ok(!('refusedAt' in self) && !('verificationNotes' in self));
    const reopened = await maker();
    assert.equal(reopened.status, 'PENDING');
    assert.equal(reopened.verificationNotes, reason);
    assert.equal(await pendingCount(), before - 1);

    // If the decision commits first the edit reopens it. Otherwise the
    // decision must fail its version check.
    const [edit, decision] = await Promise.all([
      save('Newer details'),
      decide(reopened, 'reject', 'Another reason'),
    ]);
    assert.equal(edit.status, 200);
    assert.ok([200, 409].includes(decision.status));
    const editedShop = await maker();
    assert.equal(editedShop.bio, 'Newer details');
    assert.equal(editedShop.status, 'PENDING');
    assert.equal(
      editedShop.verificationNotes,
      decision.ok ? 'Another reason' : reason
    );

    assert.equal((await decide(editedShop, 'reject', reason)).status, 200);
    const prior = await maker();
    const upload = await reserveDocument(shopId, 'image/jpeg', 100);
    const reserved = await maker();
    assert.equal(reserved.status, 'REFUSED');
    assert.notEqual(reserved.updatedAt, prior.updatedAt);
    assert.equal((await decide(prior)).status, 409);
    await finalizeDocument(upload.id, shopId);
    const completed = await maker();
    assert.notEqual(completed.updatedAt, reserved.updatedAt);
    assert.equal((await decide(reserved)).status, 409);
    assert.equal(completed.status, 'PENDING');
    assert.equal(completed.verificationNotes, reason);
    assert.equal(await pendingCount(), before - 1);

    const rating = async (ratingAvg: number, ratingCount: number) =>
      assert.deepEqual(
        await prisma.product.findUniqueOrThrow({
          where: { id: productId },
          select: { ratingAvg: true, ratingCount: true },
        }),
        { ratingAvg, ratingCount }
      );
    const read = () =>
      prisma.review.findUniqueOrThrow({ where: { id: first.id } });
    await prisma.review.update({
      where: { id: first.id },
      data: {
        title: 'Updated',
        updatedAt: new Date(first.updatedAt.getTime() + 1),
      },
    });
    refreshed.length = 0;
    assert.equal((await change(first, 'APPROVED')).status, 409);
    assert.deepEqual(refreshed, []);
    assert.equal((await read()).status, 'PENDING');
    await rating(0, 0);
    const edited = await read();
    assert.equal((await change(edited, 'APPROVED')).status, 200);
    await rating(5, 1);
    assert.deepEqual(refreshed, [productId]);
    assert.equal((await change(await read(), 'REJECTED')).status, 200);
    await rating(0, 0);
    assert.deepEqual(refreshed, [productId, productId]);
    const pair = await Promise.all([
      change(await read(), 'APPROVED'),
      change(second, 'APPROVED'),
    ]);
    assert.deepEqual(
      pair.map(r => r.status),
      [200, 200]
    );
    await rating(3, 2);
    const current = await read();
    const race = await Promise.all([
      change(current, 'REJECTED'),
      change(current, 'REJECTED'),
    ]);
    assert.deepEqual(race.map(r => r.status).sort(), [200, 409]);
    await rating(1, 1);
    console.log(
      'Operator authorization, maker search, conditional decisions and serialized ratings passed.'
    );
  } finally {
    await prisma.job.deleteMany({
      where: {
        type: 'NOTIFICATION',
        OR: reviewIds.map(id => ({
          payload: { path: ['reviewId'], equals: id },
        })),
      },
    });
    await prisma.review.deleteMany({ where: { productId } });
    await prisma.event.deleteMany({ where: { sellerId } });
    await prisma.product.deleteMany({ where: { sellerId } });
    await prisma.sellerDocument.deleteMany({ where: { sellerId: ids[1] } });
    await prisma.sellerProfile.deleteMany({ where: { id: { in: ids } } });
    await prisma.user.deleteMany({ where: { id: { in: ids } } });
    await prisma.$disconnect();
  }
}
run().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
