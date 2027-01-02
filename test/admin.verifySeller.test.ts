import * as jsonInput from '../lib/json-input';
import * as moderation from '../lib/product-moderation';
import * as events from '../lib/events';
import assert from 'node:assert/strict';
import { NextRequest, NextResponse } from 'next/server';
import type { ReactElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import SellerVerificationEmail from '../lib/email-templates/SellerVerificationEmail';
import { loadRoute } from './helpers/load-route';

type Handler = (request: NextRequest) => Promise<Response>;
type Notification = { to: string; subject: string; react: ReactElement };
type UpdateData = {
  verified: boolean;
  verificationNotes: string | null;
  refusedAt: Date | null;
  verifiedAt: Date | null;
  verifiedBy: string | null;
};

const admin = 'admin-verify@example.invalid';
const seller = 'seller-verify@example.invalid';
const shopName = 'Synthetic private shop name';
const notes = '  Synthetic sensitive verification note  ';
const message = "Please replace <b>the photo</b> of today's work.";
const adminId = 'synthetic-admin';
const sellerId = 'synthetic-seller';

async function checkVerification(
  action: 'verify' | 'reject',
  failure?: 'email' | 'update'
) {
  let update: UpdateData | undefined;
  let productsActivated = false;
  let notification: Notification | undefined;
  const refreshed: string[] = [];
  const tags: string[] = [];
  const cache = loadRoute('lib/cache.ts', {
    'next/cache': {
      revalidatePath(path: string, type?: string) {
        refreshed.push(path + (type ? '/' + type : ''));
      },
      revalidateTag(tag: string) {
        tags.push(tag);
      },
    },
  });
  const eventBatches: unknown[] = [];
  const entries: unknown[][] = [];
  const capture = (...args: unknown[]) => entries.push(args);
  const route = loadRoute<{ POST: Handler }>(
    'app/api/admin/sellers/verify/route.ts',
    {
      '@/lib/json-input': jsonInput,
      'next/server': { NextResponse },
      '@/lib/fulfillment': { isConcurrentChange: () => false },
      '@/lib/log': { log: { info: capture } },
      '@/lib/operator': {
        currentOperator: async () => ({
          id: adminId,
          email: admin,
          role: 'ADMIN',
        }),
      },
      '@/lib/events': events,
      '@/lib/product-moderation': moderation,
      '@/lib/public-product': await import('../lib/public-product'),
      '@/lib/cache': cache,
      '@/lib/prisma': {
        prisma: {
          $transaction(callback: (tx: unknown) => Promise<unknown>) {
            return callback(this);
          },
          $queryRaw: async () => [{ id: 'public-b' }],
          event: {
            createMany: async ({ data }: { data: unknown }) =>
              eventBatches.push(data),
          },
          sellerProfile: {
            update: async (query: { data: UpdateData }) => {
              if (failure === 'update')
                throw new Error(`Synthetic database exception: ${admin}`);
              update = query.data;
              return {
                id: sellerId,
                shopName,
                ...query.data,
                user: { email: seller, name: 'Synthetic seller' },
              };
            },
          },
          product: {
            updateMany: async () => {
              productsActivated = true;
              return { count: 1 };
            },
            findMany: async ({ where }: { where: unknown }) => {
              assert.deepEqual(JSON.parse(JSON.stringify(where)), {
                sellerId,
                active: true,
                isTest: false,
                eligibilityStatus: 'APPROVED',
                seller: { verified: true },
              });
              assert.equal(productsActivated, true);
              return [{ id: 'public-a' }, { id: 'public-b' }];
            },
          },
        },
      },
      '@/lib/email': {
        sendEmail: async (input: Notification) => {
          notification = input;
          if (failure === 'email')
            throw new Error(`Synthetic email provider exception: ${seller}`);
          return { success: true };
        },
      },
      '@/lib/email-templates/SellerVerificationEmail': SellerVerificationEmail,
      '@/lib/csrf': { withCSRF: (handler: Handler) => handler },
      '@/lib/rateLimit': {
        adminRateLimit: {},
        withRateLimit: (_config: unknown, handler: Handler) => handler,
      },
    },
    {
      console: {
        ...console,
        debug: capture,
        info: capture,
        log: capture,
        warn: capture,
        error: capture,
      },
    }
  );

  const response = await route.POST(
    new NextRequest('http://127.0.0.1/api/admin/sellers/verify', {
      method: 'POST',
      body: JSON.stringify({
        sellerId,
        action,
        notes,
        message: action === 'reject' ? message : undefined,
        expectedUpdatedAt: new Date().toISOString(),
        expectedUserUpdatedAt: new Date().toISOString(),
      }),
    })
  );
  const body = await response.json();
  if (failure === 'update') {
    assert.equal(response.status, 500);
    assert.deepEqual(body, { error: 'Failed to update seller verification' });
    assert.deepEqual(refreshed, []);
    assert.equal(notification, undefined);
    assert.deepEqual(entries, [['Seller verification update failed']]);
    return;
  }

  const approved = action === 'verify';
  assert.ok(update);
  const verifiedAt = update.verifiedAt?.toISOString() ?? null;
  assert.equal(verifiedAt !== null, approved);
  assert.equal(response.status, 200);
  assert.deepEqual(body, {
    success: true,
    emailSent: failure !== 'email',
    seller: {
      id: sellerId,
      shopName,
      verified: approved,
      verifiedAt,
    },
  });
  assert.equal(update.verified, approved);
  assert.equal(update.refusedAt === null, approved);
  if (!approved) assert.ok(update.refusedAt?.getTime());
  assert.equal(update.verificationNotes, approved ? null : message);
  assert.equal(update.verifiedBy, approved ? admin : null);
  assert.equal(productsActivated, approved);
  assert.deepEqual(
    eventBatches,
    approved
      ? [
          [
            {
              type: 'LISTING_PUBLISHED',
              actorRole: 'ADMIN',
              actorId: adminId,
              productId: 'public-a',
              sellerId,
              properties: {},
            },
            {
              type: 'LISTING_PUBLISHED',
              actorRole: 'ADMIN',
              actorId: adminId,
              productId: 'public-b',
              sellerId,
              properties: {},
            },
          ],
        ]
      : []
  );
  assert.deepEqual(
    refreshed.sort(),
    approved
      ? [
          '/fa',
          '/en',
          '/fa/explore',
          '/en/explore',
          '/[locale]/(public)/product/[slug]/page',
          '/[locale]/shop/[handle]/page',
          '/sitemap/products.xml',
          '/sitemap/shops.xml',
        ].sort()
      : []
  );
  if (approved) {
    assert.ok(tags.includes('products'));
    assert.ok(tags.includes('sellers'));
    assert.ok(tags.includes('seller:' + sellerId));
  }
  assert.ok(notification);
  assert.deepEqual(Object.keys(notification).sort(), [
    'react',
    'subject',
    'to',
  ]);
  assert.equal(notification.to, seller);
  assert.equal(
    notification.subject,
    approved
      ? 'تایید فروشندگی شما در کیارا کرفت'
      : 'نتیجه بررسی فروشندگی در کیارا کرفت'
  );
  const email = renderToStaticMarkup(notification.react);
  assert.ok(email.includes(approved ? 'تأیید فروشنده' : 'رد تأیید فروشنده'));
  assert.ok(
    email.includes(
      approved ? 'Seller Verification Approved' : 'Seller Verification Rejected'
    )
  );
  const dashboardLink = email.match(/<a\b[^>]*\shref="([^"]+)"/);
  assert.ok(dashboardLink, 'Missing seller dashboard link');
  const dashboardUrl = new URL(dashboardLink[1]);
  assert.equal(dashboardUrl.href, 'https://www.kiarakraft.com/fa/seller');
  assert.ok(!email.includes(notes.trim()));
  assert.equal(email.includes('Admin notes:'), !approved);
  assert.equal(email.includes('یادداشت مدیر:'), !approved);
  if (!approved)
    assert.ok(
      email.includes(
        'Please replace &lt;b&gt;the photo&lt;/b&gt; of today&#x27;s work.'
      )
    );
  assert.equal(
    JSON.stringify(entries),
    JSON.stringify([
      [
        'seller_verification_updated',
        { outcome: approved ? 'approved' : 'rejected' },
      ],
      ...(failure === 'email'
        ? [['Seller verification notification failed']]
        : []),
    ])
  );
}

async function checkIndependentCounts() {
  const aggregate = async () => ({
    _count: 2,
    _min: { createdAt: new Date(Date.now() - 90_000) },
  });
  const { waitingWork } = loadRoute<typeof import('../lib/operator-work')>(
    'lib/operator-work.ts',
    {
      './prisma': {
        prisma: {
          order: { aggregate },
          returnRequest: { aggregate },
          product: { aggregate },
          sellerProfile: {
            aggregate: async () => {
              throw Error('synthetic read failure');
            },
          },
          review: {
            aggregate: async () => ({ _count: 0, _min: { createdAt: null } }),
          },
        },
      },
      './digits': {},
      './operator-orders': { tabWhere: () => ({}) },
      './listing-title': {},
      './product-moderation': moderation,
    }
  );
  const lines = await waitingWork();
  assert.deepEqual(
    Array.from(lines, line => line.count),
    [2, 2, 2, 2, undefined, 0]
  );
  assert.equal(lines[0].minutes, 1);
  assert.equal(lines[5].minutes, null);
}

async function run() {
  await checkIndependentCounts();
  await checkVerification('verify');
  await checkVerification('reject', 'email');
  await checkVerification('verify', 'update');
  console.log(
    'Admin seller verification response, notification, and log privacy checks passed'
  );
}

run().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
