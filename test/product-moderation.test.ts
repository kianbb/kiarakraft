import * as events from '../lib/events';
import assert from 'node:assert/strict';
import * as moderation from '../lib/product-moderation';
import * as policy from '../lib/jobs/policy';
import * as progress from '../lib/progress-messages';
import { loadRoute } from './helpers/load-route';

const id = 'cmoderationtest0001';
let revision = 5;
let status = 'REVIEW';
let reason: string | null = null;
let role = 'ADMIN';

const product = {
  async updateManyAndReturn({
    where,
    data,
  }: {
    where: { id: string; revision: number; eligibilityStatus: string };
    data: { eligibilityStatus: string; eligibilityReasons: string | null };
  }) {
    assert.equal(where.id, id);
    if (where.revision !== revision || where.eligibilityStatus !== status)
      return [];
    status = data.eligibilityStatus;
    reason = data.eligibilityReasons;
    return [{ id, slug: 'synthetic-listing', sellerId: 'synthetic-seller' }];
  },
};
const audited: unknown[] = [];
const recorded: unknown[] = [];
const { reviewProduct } = loadRoute<
  typeof import('../app/[locale]/admin/moderation/actions')
>('app/[locale]/admin/moderation/actions.ts', {
  'next/navigation': {
    notFound: () => {
      throw new Error('not found');
    },
    redirect: (location: string) => {
      throw new Error(location);
    },
  },
  '@/lib/auth': { auth: async () => ({ user: { id: 'operator', role } }) },
  '@/lib/audit-log': {
    AuditAction: {
      ADMIN_PRODUCT_REJECT: 'ADMIN_PRODUCT_REJECT',
      ADMIN_PRODUCT_APPROVE: 'ADMIN_PRODUCT_APPROVE',
    },
    createAuditLog: async (entry: unknown) => {
      audited.push(entry);
    },
  },
  '@/lib/cache': { revalidateProductPublication: async () => {} },
  '@/lib/product-moderation': moderation,
  '@/lib/prisma': {
    prisma: {
      $transaction: (callback: (tx: unknown) => unknown) =>
        callback({
          product,
          event: {
            create: async ({ data }: { data: unknown }) => recorded.push(data),
          },
        }),
    },
  },
});

function form(reviewed: number, decision: string, explanation = '') {
  const fields = new FormData();
  fields.set('productId', id);
  fields.set('revision', String(reviewed));
  fields.set('decision', decision);
  fields.set('reason', explanation);
  fields.set('page', '2');
  return fields;
}

function checkListingTransitions() {
  const states = ['PENDING', 'REVIEW', 'APPROVED', 'REJECTED'] as const;
  type State = (typeof states)[number];
  // Each column corresponds to a source state above. A null entry forbids the
  // write, including any change to confidence or the operator's reason.
  const cases: [moderation.ListingEvent, (State | null)[]][] = [
    [
      { type: 'sellerSave', manualOnly: false },
      ['PENDING', 'REVIEW', 'PENDING', 'REVIEW'],
    ],
    [
      { type: 'sellerSave', manualOnly: true },
      ['REVIEW', 'REVIEW', 'REVIEW', 'REVIEW'],
    ],
    [{ type: 'galleryChange' }, ['REVIEW', 'REVIEW', 'REVIEW', 'REVIEW']],
    [
      { type: 'assessment', status: 'APPROVED', confidence: 99, reasons: 'OK' },
      ['APPROVED', null, null, null],
    ],
    [
      {
        type: 'assessment',
        status: 'REJECTED',
        confidence: 99,
        reasons: 'Declined',
      },
      ['REJECTED', null, null, null],
    ],
    [{ type: 'assessmentUnavailable' }, ['REVIEW', null, null, null]],
    [{ type: 'approve' }, [null, 'APPROVED', null, null]],
    [
      { type: 'reject', reason: 'New photos required' },
      [null, 'REJECTED', null, null],
    ],
  ];
  const purchase = [false, false, true, false];
  const settle = [true, true, true, true];
  for (const [i, eligibilityStatus] of states.entries()) {
    const product = {
      active: true,
      isTest: false,
      eligibilityStatus,
      eligibilityReasons: null,
    };
    for (const [event, expected] of cases) {
      const apply = () => moderation.transitionListing(product, event);
      const label = `${eligibilityStatus} × ${JSON.stringify(event)}`;
      if (expected[i] === null)
        assert.throws(apply, /Invalid listing transition/, label);
      else assert.equal(apply().eligibilityStatus, expected[i], label);
    }
    const matches = (where: Partial<typeof product>) =>
      Object.entries(where).every(
        ([key, value]) => product[key as keyof typeof product] === value
      );
    assert.equal(
      moderation.canPurchase(product),
      purchase[i],
      eligibilityStatus
    );
    assert.equal(
      moderation.checkoutIssue({ ...product, stock: 2 }, 2),
      purchase[i] ? null : 'inactive',
      eligibilityStatus
    );
    assert.equal(
      moderation.checkoutIssue({ ...product, stock: 1 }, 2),
      purchase[i] ? 'insufficient_stock' : 'inactive',
      eligibilityStatus
    );
    assert.equal(
      matches(moderation.purchaseProductWhere),
      purchase[i],
      eligibilityStatus
    );
    assert.equal(
      matches(moderation.settlementProductWhere),
      settle[i],
      eligibilityStatus
    );
  }
  console.log(
    'Listing transitions passed for 4 states × 8 events, new purchases and settlement.'
  );
}

async function main() {
  checkListingTransitions();
  const {
    MODERATION_PAGE_SIZE: size,
    moderationPageNumber,
    reviewPageQuery,
  } = moderation;
  assert.equal(moderationPageNumber('2'), 2);
  assert.equal(moderationPageNumber('invalid'), 1);
  assert.equal(reviewPageQuery(2).skip, size);
  assert.equal(reviewPageQuery(2).take, size + 1);
  assert.deepEqual(reviewPageQuery(2).orderBy, [
    { createdAt: 'asc' },
    { id: 'asc' },
  ]);
  assert.equal(reviewPageQuery(2).select.revision, true);
  assert.ok(!('take' in reviewPageQuery(2).select.images));

  // The operator opened revision 5 before the gallery mutation advanced it.
  revision++;
  await assert.rejects(reviewProduct('fa', form(5, 'approve')), {
    message: '/fa/admin/moderation?page=2&notice=changed',
  });
  await assert.rejects(
    reviewProduct('en', form(5, 'reject', 'Please replace the cover photo.')),
    {
      message: '/en/admin/moderation?page=2&notice=changed',
    }
  );
  await assert.rejects(reviewProduct('en', form(6, 'reject', ' ')), {
    message: '/en/admin/moderation?page=2&notice=invalid',
  });
  assert.equal(status, 'REVIEW');
  assert.equal(audited.length, 0);

  role = 'SELLER';
  await assert.rejects(reviewProduct('en', form(6, 'approve')), /not found/);
  role = 'ADMIN';
  await assert.rejects(
    reviewProduct(
      'en',
      form(6, 'reject', '  Please replace the cover photo.  ')
    ),
    {
      message: '/en/admin/moderation?page=2&notice=rejected',
    }
  );
  assert.equal(status, 'REJECTED');
  assert.equal(reason, 'Please replace the cover photo.');
  await assert.rejects(
    reviewProduct('en', form(6, 'approve')),
    /notice=changed/
  );

  // A seller edit creates a new reviewable revision. An older form stays stale.
  revision++;
  status = 'REVIEW';
  await assert.rejects(reviewProduct('fa', form(7, 'approve')), {
    message: '/fa/admin/moderation?page=2',
  });
  assert.equal(status, 'APPROVED');
  assert.equal(reason, null);
  assert.deepEqual(JSON.parse(JSON.stringify(audited)), [
    {
      action: 'ADMIN_PRODUCT_REJECT',
      userId: 'operator',
      userRole: 'ADMIN',
      targetId: id,
      targetType: 'product',
      metadata: { revision: 6, reason: 'Please replace the cover photo.' },
      success: true,
    },
    {
      action: 'ADMIN_PRODUCT_APPROVE',
      userId: 'operator',
      userRole: 'ADMIN',
      targetId: id,
      targetType: 'product',
      metadata: { revision: 7 },
      success: true,
    },
  ]);

  assert.deepEqual(recorded, [
    {
      type: 'LISTING_REJECTED',
      actorRole: 'ADMIN',
      actorId: 'operator',
      productId: id,
      sellerId: 'synthetic-seller',
      locale: 'en',
      properties: {},
    },
    {
      type: 'LISTING_APPROVED',
      actorRole: 'ADMIN',
      actorId: 'operator',
      productId: id,
      sellerId: 'synthetic-seller',
      locale: 'fa',
      properties: {},
    },
    {
      type: 'LISTING_PUBLISHED',
      actorRole: 'ADMIN',
      actorId: 'operator',
      productId: id,
      sellerId: 'synthetic-seller',
      locale: 'fa',
      properties: {},
    },
  ]);

  const { assessProduct } = loadRoute<typeof import('../lib/jobs/products')>(
    'lib/jobs/products.ts',
    {
      '@/lib/prisma': {
        prisma: {
          product: {
            findUnique: async ({ where }: { where: { revision: number } }) =>
              where.revision === 8
                ? { id, revision: 8, eligibilityStatus: 'PENDING' }
                : null,
            updateMany: async () => ({ count: 1 }),
          },
        },
      },
      '@/lib/events': events,
      '@/lib/product-fields': await import('../lib/product-fields'),
      '@/lib/ai-budget': {},
      '@/lib/cache': {},
      '@/lib/product-moderation': moderation,
      '@/lib/progress-messages': progress,
      './policy': policy,
      './product-enqueue': {},
      './registry': {},
    }
  );
  const result = await assessProduct(
    { productId: id },
    {
      jobId: 'edited-product',
      sourceRevision: 8,
      signal: new AbortController().signal,
    }
  );
  assert.ok(result.commit);
  const tx = {
    $queryRaw: async () => [{ id }],
    product: {
      async updateManyAndReturn(input: unknown) {
        assert.deepEqual(JSON.parse(JSON.stringify(input)), {
          where: { id, eligibilityStatus: 'PENDING' },
          select: {
            active: true,
            isTest: true,
            eligibilityStatus: true,
            sellerId: true,
          },
          data: {
            eligibilityStatus: 'REVIEW',
            eligibilityConfidence: null,
            eligibilityReasons: moderation.MANUAL_REVIEW,
          },
        });
        return [{ eligibilityStatus: 'REVIEW' }];
      },
    },
  };
  await result.commit(tx as never);
  console.log(
    'Revision-bound moderation, paged galleries, rejection audit and assessment fallback passed.'
  );
}

main().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
