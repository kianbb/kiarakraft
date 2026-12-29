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
    return [{ id, slug: 'synthetic-listing' }];
  },
};
const audited: unknown[] = [];
const { reviewProduct } = loadRoute<
  typeof import('../app/[locale]/admin/moderation/actions')
>('app/[locale]/admin/moderation/actions.ts', {
  'next/cache': { revalidatePath() {} },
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
  '@/lib/cache': { revalidateProduct: async () => {} },
  '@/lib/product-moderation': moderation,
  '@/lib/prisma': { prisma: { product } },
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

async function main() {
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
      '@/lib/ai-budget': {},
      '@/lib/cache': {},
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
      async updateMany(input: unknown) {
        assert.deepEqual(JSON.parse(JSON.stringify(input)), {
          where: { id, eligibilityStatus: 'PENDING' },
          data: {
            eligibilityStatus: 'REVIEW',
            eligibilityConfidence: null,
            eligibilityReasons: policy.MANUAL_REVIEW,
          },
        });
        return { count: 1 };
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
