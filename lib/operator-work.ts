import type { Prisma } from '@prisma/client';
import { prisma } from './prisma';
import { displayDigits, latinDigits } from './digits';
import { listingTitleTranslations, translatedTitle } from './listing-title';
import { tabWhere, type Params } from './operator-orders';
import {
  GALLERY_REVIEW_REASON,
  MODERATION_PAGE_SIZE,
  moderationPageNumber,
  reviewPageQuery,
  reviewQueue,
  reviewTags,
} from './product-moderation';

const aggregate = { _count: true, _min: { createdAt: true } } as const;
const makerFilters = {
  PENDING: { verified: false, refusedAt: null },
  REFUSED: { verified: false, refusedAt: { not: null } },
  APPROVED: { verified: true },
  ALL: {},
} satisfies Record<string, Prisma.SellerProfileWhereInput>;

function makerStatus({
  verified,
  refusedAt,
}: {
  verified: boolean;
  refusedAt: Date | null;
}) {
  if (verified) return 'APPROVED';
  return refusedAt ? 'REFUSED' : 'PENDING';
}

export async function waitingWork() {
  const lines = [
    [
      'transfers',
      'orders?status=PENDING',
      prisma.order.aggregate({
        ...aggregate,
        where: tabWhere('PENDING'),
      }),
    ],
    [
      'dispatch',
      'orders?status=PAID',
      prisma.order.aggregate({
        ...aggregate,
        where: tabWhere('PAID'),
      }),
    ],
    [
      'requests',
      'returns?status=REQUESTED',
      prisma.returnRequest.aggregate({
        ...aggregate,
        where: { status: 'REQUESTED' },
      }),
    ],
    [
      'products',
      'moderation',
      prisma.product.aggregate({ ...aggregate, where: reviewQueue }),
    ],
    [
      'makers',
      'sellers?status=PENDING',
      prisma.sellerProfile.aggregate({
        ...aggregate,
        where: makerFilters.PENDING,
      }),
    ],
    [
      'feedback',
      'reviews?status=PENDING',
      prisma.review.aggregate({ ...aggregate, where: { status: 'PENDING' } }),
    ],
  ] as const;
  return Promise.all(
    lines.map(async ([label, path, read]) => {
      const result = await read.catch(() => null);
      const oldest = result?._min.createdAt;
      const minutes = oldest
        ? Math.max(0, Math.floor((Date.now() - oldest.getTime()) / 60000))
        : null;
      return { label, path, count: result?._count, minutes };
    })
  );
}

const tabs = {
  sellers: ['PENDING', 'REFUSED', 'APPROVED', 'ALL'],
  moderation: ['REVIEW'],
  reviews: ['PENDING', 'APPROVED', 'REJECTED'],
  returns: ['REQUESTED', 'APPROVED', 'RECEIVED', 'REJECTED', 'REFUNDED'],
} as const;
export type Queue = keyof typeof tabs;
export function isQueue(value: string): value is Queue {
  return Object.hasOwn(tabs, value);
}
export function workQuery(queue: Queue, { status, q, page }: Params) {
  return {
    queue,
    status: tabs[queue].find(tab => tab === status) ?? tabs[queue][0],
    q: queue === 'sellers' && typeof q === 'string' ? q.trim() : '',
    page: moderationPageNumber(page),
  };
}

function makerSearch(q: string): Prisma.SellerProfileWhereInput {
  if (!q) return {};
  const latin = latinDigits(q);
  return {
    OR: [...new Set([q, latin, displayDigits(latin, 'fa')])].flatMap(term => {
      const match = {
        contains: term.replace(/[\\%_]/g, '\\$&'),
        mode: 'insensitive' as const,
      };
      return [
        { shopName: match },
        { displayName: match },
        { user: { name: match } },
        { user: { email: match } },
      ];
    }),
  };
}

const summary = {
  id: true,
  shopName: true,
  displayName: true,
  verified: true,
  refusedAt: true,
  createdAt: true,
} as const;
const contact = { name: true, email: true } as const;
const picture = {
  title: true,
  translations: listingTitleTranslations,
  images: {
    take: 1,
    orderBy: [{ sortOrder: 'asc' }, { id: 'asc' }],
    select: { url: true },
  },
} satisfies Prisma.ProductSelect;
const version = { id: true, status: true, updatedAt: true } as const;
const snapshot = { isolationLevel: 'RepeatableRead' } as const;

export async function readMaker(id: string) {
  return prisma.$transaction(async tx => {
    const maker = await tx.sellerProfile.findUnique({
      where: { id },
      select: {
        ...summary,
        updatedAt: true,
        bio: true,
        phone: true,
        province: true,
        city: true,
        address: true,
        website: true,
        region: true,
        verificationNotes: true,
        verifiedAt: true,
        user: { select: { ...contact, updatedAt: true } },
        products: { where: reviewQueue, select: { id: true }, take: 1 },
        _count: {
          select: {
            products: {
              where: {
                isTest: false,
                OR: [
                  { eligibilityStatus: 'REVIEW' },
                  { active: false, eligibilityStatus: 'APPROVED' },
                ],
              },
            },
          },
        },
      },
    });
    if (!maker) return null;
    const { products, ...details } = maker;
    return {
      queue: 'maker' as const,
      ...details,
      hasQueuedProducts: products.length > 0,
      status: makerStatus(maker),
      refusedAt: maker.refusedAt?.toISOString(),
      // Legacy onboarding stored document counts here. Only the private
      // document loader should supply any document information.
      verificationNotes:
        /^Onboarding completed on .*\. Documents uploaded: \d+$/.test(
          maker.verificationNotes ?? ''
        )
          ? null
          : maker.verificationNotes,
      createdAt: maker.createdAt.toISOString(),
      verifiedAt: maker.verifiedAt?.toISOString(),
      updatedAt: maker.updatedAt.toISOString(),
      user: { ...maker.user, updatedAt: maker.user.updatedAt.toISOString() },
    };
  }, snapshot);
}

export async function readWork(
  query: ReturnType<typeof workQuery>,
  locale: string,
  focus?: string
) {
  const { queue, status, q, page } = query;
  return prisma.$transaction(async tx => {
    const search = makerSearch(q);
    const counts = new Map<string, number>();
    if (queue === 'sellers') {
      for (const tab of tabs.sellers) {
        if (tab === 'ALL') continue;
        counts.set(
          tab,
          await tx.sellerProfile.count({
            where: { ...search, ...makerFilters[tab] },
          })
        );
      }
      counts.set(
        'ALL',
        [...counts.values()].reduce((sum, n) => sum + n, 0)
      );
    } else if (queue === 'moderation') {
      counts.set('REVIEW', await tx.product.count({ where: reviewQueue }));
    } else {
      const groups =
        queue === 'returns'
          ? await tx.returnRequest.groupBy({ by: ['status'], _count: true })
          : await tx.review.groupBy({ by: ['status'], _count: true });
      for (const row of groups) counts.set(row.status, row._count);
    }
    const filters = tabs[queue].map(tab => ({
      tab,
      count: counts.get(tab) ?? 0,
    }));
    const take = MODERATION_PAGE_SIZE;
    const last = Math.max(1, Math.ceil((counts.get(status) ?? 0) / take));
    const current = Math.min(page, last);
    const paging = { filters, status, current, last, q };
    const range = {
      take,
      skip: (current - 1) * take,
      orderBy: [{ createdAt: 'asc' as const }, { id: 'asc' as const }],
    };
    if (queue === 'sellers') {
      const rows = await tx.sellerProfile.findMany({
        ...range,
        where: {
          ...search,
          ...makerFilters[status as keyof typeof makerFilters],
        },
        select: { ...summary, user: { select: contact } },
      });
      return {
        queue,
        ...paging,
        rows: rows.map(row => ({
          ...row,
          status: makerStatus(row),
          refusedAt: row.refusedAt?.toISOString(),
          createdAt: row.createdAt.toISOString(),
        })),
      };
    }
    // Read the decision target even when it has moved to another tab.
    if (queue === 'moderation') {
      const products = await tx.product.findMany({
        ...reviewPageQuery(current),
        take,
      });
      const target = focus
        ? await tx.product.findUnique({
            where: { id: focus },
            select: { eligibilityStatus: true, revision: true },
          })
        : null;
      return {
        queue,
        ...paging,
        target: target && {
          status: target.eligibilityStatus,
          stamp: String(target.revision),
        },
        rows: products.map(({ eligibilityReasons, tags, ...row }) => ({
          ...row,
          tags: reviewTags(tags),
          galleryChanged: eligibilityReasons === GALLERY_REVIEW_REASON,
        })),
      };
    }
    if (queue === 'reviews') {
      const reviews = await tx.review.findMany({
        ...range,
        where: { status },
        select: {
          ...version,
          createdAt: true,
          title: true,
          body: true,
          rating: true,
          user: { select: { name: true } },
          product: { select: picture },
        },
      });
      const target = focus
        ? await tx.review.findUnique({ where: { id: focus }, select: version })
        : null;
      return {
        queue,
        ...paging,
        target: target && {
          status: target.status,
          stamp: target.updatedAt.toISOString(),
        },
        rows: reviews.map(({ product, ...row }) => ({
          ...row,
          createdAt: row.createdAt.toISOString(),
          updatedAt: row.updatedAt.toISOString(),
          productTitle: translatedTitle(product, locale) ?? product.title,
          image: product.images[0]?.url,
        })),
      };
    }
    if (
      status === 'REFUSED' ||
      status === 'ALL' ||
      status === 'PENDING' ||
      status === 'REVIEW'
    )
      throw Error('Invalid return status');
    const requests = await tx.returnRequest.findMany({
      ...range,
      where: { status },
      select: {
        ...version,
        createdAt: true,
        orderId: true,
        reason: true,
        user: { select: contact },
        orderItem: {
          select: {
            quantity: true,
            snapshotTitle: true,
            snapshotTitleEn: true,
            snapshotImageUrl: true,
            product: { select: picture },
          },
        },
      },
    });
    const target = focus
      ? await tx.returnRequest.findUnique({
          where: { id: focus },
          select: version,
        })
      : null;
    return {
      queue,
      ...paging,
      target: target && {
        status: target.status,
        stamp: target.updatedAt.toISOString(),
      },
      rows: requests.map(({ orderItem: item, ...row }) => ({
        ...row,
        createdAt: row.createdAt.toISOString(),
        updatedAt: row.updatedAt.toISOString(),
        quantity: item.quantity,
        productTitle:
          (locale === 'en' ? item.snapshotTitleEn : item.snapshotTitle) ??
          translatedTitle(item.product, locale) ??
          item.snapshotTitle ??
          item.product.title,
        image: item.snapshotImageUrl ?? item.product.images[0]?.url,
      })),
    };
  }, snapshot);
}

export type Work =
  | Awaited<ReturnType<typeof readWork>>
  | NonNullable<Awaited<ReturnType<typeof readMaker>>>;
