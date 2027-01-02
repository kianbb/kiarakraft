import type { Prisma, PrismaClient, Product } from '@prisma/client';
import { z } from 'zod';
import { getBilingualProgress } from './progress-messages';
import { recordEvent } from './events';

export const MANUAL_REVIEW =
  'AI assessment unavailable - manual review required';
export const GALLERY_REVIEW_REASON = 'GALLERY_CHANGED';

// The payment transaction checks stock separately. Once a buyer has initiated
// a transfer, changes to moderation cannot invalidate the existing order.
export const settlementProductWhere = {
  active: true,
  isTest: false,
} as const satisfies Prisma.ProductWhereInput;

export const purchaseProductWhere = {
  ...settlementProductWhere,
  eligibilityStatus: 'APPROVED',
} as const satisfies Prisma.ProductWhereInput;

export function canPurchase(
  product: Pick<Product, 'active' | 'isTest' | 'eligibilityStatus'>
) {
  return (
    product.active === purchaseProductWhere.active &&
    product.isTest === purchaseProductWhere.isTest &&
    product.eligibilityStatus === purchaseProductWhere.eligibilityStatus
  );
}

type CheckoutProduct = Pick<
  Product,
  'active' | 'isTest' | 'eligibilityStatus' | 'stock'
>;

export function checkoutIssue(
  product: CheckoutProduct | undefined,
  quantity: number
) {
  if (!product || !canPurchase(product)) return 'inactive';
  if (product.stock < quantity) return 'insufficient_stock';
  return null;
}

export function availableForCheckout(product: CheckoutProduct) {
  return checkoutIssue(product, 1) === null;
}

// These source states are also predicates on the conditional writes, so a
// decision made during an assessment or review cannot be overwritten.
export const pendingAssessment = { eligibilityStatus: 'PENDING' } as const;
export function canAssess(product: Pick<Product, 'eligibilityStatus'>) {
  return product.eligibilityStatus === pendingAssessment.eligibilityStatus;
}

export const reviewQueue = {
  eligibilityStatus: 'REVIEW',
  active: true,
  isTest: false,
  seller: { verified: true },
} as const satisfies Prisma.ProductWhereInput;

type Listing = Pick<Product, 'eligibilityStatus'> & {
  eligibilityReasons?: string | null;
};
export type ListingEvent =
  | { type: 'sellerSave'; manualOnly: boolean }
  | { type: 'galleryChange' }
  | {
      type: 'assessment';
      status: 'APPROVED' | 'REJECTED';
      confidence: number | null;
      reasons: string;
    }
  | { type: 'assessmentUnavailable' }
  | { type: 'approve' }
  | { type: 'reject'; reason: string };

function review(reason: string | null) {
  return {
    eligibilityStatus: 'REVIEW',
    eligibilityConfidence: null,
    eligibilityReasons: reason,
  } as const;
}

export function newListing(manualOnly: boolean) {
  return manualOnly
    ? review(MANUAL_REVIEW)
    : {
        ...pendingAssessment,
        eligibilityConfidence: null,
        eligibilityReasons: getBilingualProgress('step1'),
      };
}

// Call with the locked listing, or use the source status and revision in the
// same conditional update. Invalid events must never produce a partial write.
export function transitionListing(current: Listing, event: ListingEvent) {
  switch (event.type) {
    case 'sellerSave':
      // A rejection followed by resubmission also needs a human decision.
      if (current.eligibilityStatus === 'REVIEW')
        return review(current.eligibilityReasons ?? null);
      if (current.eligibilityStatus === 'REJECTED') return review(null);
      if (canAssess(current) || current.eligibilityStatus === 'APPROVED')
        return newListing(event.manualOnly);
      break;
    case 'galleryChange':
      // Cover both save orders. A text edit can have put an approved product
      // into PENDING just before the gallery mutation.
      if (current.eligibilityStatus === 'APPROVED')
        return review(GALLERY_REVIEW_REASON);
      return review(
        current.eligibilityStatus === 'REVIEW'
          ? (current.eligibilityReasons ?? null)
          : null
      );
    case 'assessment':
    case 'assessmentUnavailable':
      if (!canAssess(current)) break;
      if (event.type === 'assessmentUnavailable') return review(MANUAL_REVIEW);
      return {
        eligibilityStatus: event.status,
        eligibilityConfidence: event.confidence,
        eligibilityReasons: event.reasons,
      };
    case 'approve':
    case 'reject':
      if (current.eligibilityStatus !== reviewQueue.eligibilityStatus) break;
      return {
        eligibilityStatus: event.type === 'approve' ? 'APPROVED' : 'REJECTED',
        eligibilityConfidence: null,
        eligibilityReasons: event.type === 'reject' ? event.reason : null,
      };
  }
  throw new Error(
    `Invalid listing transition from ${current.eligibilityStatus} on ${event.type}`
  );
}

export const MODERATION_PAGE_SIZE = 20;

const reviewPageSchema = z
  .string()
  .regex(/^[1-9]\d{0,5}$/)
  .transform(Number);
export const moderationPageNumber = (value: unknown) =>
  reviewPageSchema.safeParse(value).data ?? 1;

// Review all languages, regardless of the reviewer’s display locale.
export function reviewTags(tags: Prisma.JsonValue): string[] {
  const groups =
    tags && typeof tags === 'object' && !Array.isArray(tags)
      ? Object.values(tags)
      : [tags];
  return groups.flat().filter((tag): tag is string => typeof tag === 'string');
}

export function reviewPageQuery(page: number) {
  return {
    where: reviewQueue,
    orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
    skip: (page - 1) * MODERATION_PAGE_SIZE,
    take: MODERATION_PAGE_SIZE + 1,
    select: {
      id: true,
      revision: true,
      priceToman: true,
      stock: true,
      seller: { select: { displayName: true } },
      eligibilityReasons: true,
      title: true,
      description: true,
      attributes: { select: { key: true, value: true } },
      category: { select: { slug: true, name: true } },
      tags: true,
      images: {
        orderBy: [{ sortOrder: 'asc' }, { id: 'asc' }],
        select: { id: true, url: true, alt: true },
      },
    },
  } satisfies Prisma.ProductFindManyArgs;
}

export const reviewDecisionSchema = z
  .object({
    id: z.cuid(),
    revision: z
      .string()
      .regex(/^\d+$/)
      .transform(Number)
      .pipe(z.int().min(0).max(2147483647)),
    decision: z.enum(['approve', 'reject']),
    reason: z.string().trim().max(1000),
  })
  .refine(input => input.decision === 'approve' || input.reason.length > 0);

export async function decideProductReview(
  db: Pick<PrismaClient, '$transaction'>,
  input: z.output<typeof reviewDecisionSchema>,
  actor: { actorId: string; locale?: 'fa' | 'en' }
) {
  return db.$transaction(async tx => {
    const [product] = await tx.product.updateManyAndReturn({
      where: { ...reviewQueue, id: input.id, revision: input.revision },
      data: transitionListing(
        reviewQueue,
        input.decision === 'approve'
          ? { type: 'approve' }
          : { type: 'reject', reason: input.reason }
      ),
      select: { id: true, slug: true, sellerId: true },
    });
    if (!product) return;

    const attribution = {
      ...actor,
      actorRole: 'ADMIN',
      productId: product.id,
      sellerId: product.sellerId,
    } as const;
    const approved = input.decision === 'approve';
    await recordEvent(tx, {
      ...attribution,
      type: approved ? 'LISTING_APPROVED' : 'LISTING_REJECTED',
    });
    // An approved review-queue entry is already active and publicly eligible.
    if (approved)
      await recordEvent(tx, { ...attribution, type: 'LISTING_PUBLISHED' });

    return { id: product.id, slug: product.slug };
  });
}
