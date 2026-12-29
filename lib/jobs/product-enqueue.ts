import { isStagingDeployment } from '@/lib/deployment-policy';
import { revalidateProductPublication } from '@/lib/cache';
import { recordEvent } from '@/lib/events';
import { createHash } from 'node:crypto';
import { scheduleJobs } from './schedule';
import type { Prisma, PrismaClient, Product } from '@prisma/client';
import { enqueue } from './enqueue';
import { PRODUCT_ENHANCEMENT_ENABLED } from './policy';
import {
  canAssess,
  transitionListing,
  purchaseProductWhere,
} from '@/lib/product-moderation';
import { parsePayload } from './registry';

export function productSourceHash({
  title,
  description,
}: Pick<Product, 'title' | 'description'>) {
  return createHash('sha1')
    .update(title + '|' + description)
    .digest('hex');
}

function productKeys(id: string) {
  return {
    PRODUCT_TRANSLATION: `product-translation:${id}`,
    PRODUCT_ENHANCEMENT: `product-enhancement:${id}`,
    PRODUCT_ASSESSMENT: `product-assessment:${id}`,
  };
}

export async function enqueueProductJobs(
  tx: Prisma.TransactionClient,
  product: Pick<
    Product,
    'id' | 'title' | 'description' | 'revision' | 'eligibilityStatus'
  >,
  useAI: boolean,
  needsTranslation = true
) {
  const keys = productKeys(product.id);
  const options = { tx, sourceRevision: product.revision };
  const payload = { productId: product.id };

  if (
    needsTranslation &&
    /[\u0600-\u06FF]/.test(product.title + product.description)
  ) {
    await enqueue('PRODUCT_TRANSLATION', payload, {
      ...options,
      dedupeKey: keys.PRODUCT_TRANSLATION,
    });
  }
  if (PRODUCT_ENHANCEMENT_ENABLED) {
    await enqueue(
      'PRODUCT_ENHANCEMENT',
      { ...payload, useAI },
      {
        ...options,
        dedupeKey: keys.PRODUCT_ENHANCEMENT,
      }
    );
  }
  if (!canAssess(product)) return;
  await enqueue('PRODUCT_ASSESSMENT', payload, {
    ...options,
    dedupeKey: keys.PRODUCT_ASSESSMENT,
  });
}

// Image-only edits invalidate old results too. Carry forward outstanding work
// with its original AI preference, without restarting completed provider calls.
export async function reviseProductImages(
  tx: Prisma.TransactionClient,
  productId: string,
  sellerId: string
) {
  const product = await tx.product.update({
    where: { id: productId, sellerId },
    data: { revision: { increment: 1 } },
    select: {
      id: true,
      slug: true,
      revision: true,
      eligibilityStatus: true,
      eligibilityReasons: true,
      seller: { select: { userId: true } },
    },
  });
  const unpublished =
    product.eligibilityStatus === purchaseProductWhere.eligibilityStatus
      ? product
      : null;
  const moderation = transitionListing(product, { type: 'galleryChange' });
  await tx.product.update({
    where: { id: productId, sellerId },
    data: moderation,
  });
  if (product.eligibilityStatus !== moderation.eligibilityStatus) {
    await recordEvent(tx, {
      type: 'LISTING_SUBMITTED',
      actorRole: 'SELLER',
      actorId: product.seller.userId,
      productId,
      sellerId,
    });
  }
  await tx.productEnhancementSuggestion.deleteMany({ where: { productId } });
  if (isStagingDeployment()) return { queued: false, unpublished };
  const keys = productKeys(productId);
  const jobs = await tx.job.findMany({
    where: {
      dedupeKey: { in: Object.values(keys) },
      status: { in: ['PENDING', 'RUNNING'] },
      sourceRevision: product.revision - 1,
    },
    select: { type: true, payload: true },
  });
  let queued = false;
  for (const job of jobs) {
    if (job.type === 'NOTIFICATION') continue;
    if (job.type === 'PRODUCT_ASSESSMENT' && !canAssess(moderation)) continue;
    if (job.type === 'PRODUCT_ENHANCEMENT' && !PRODUCT_ENHANCEMENT_ENABLED)
      continue;
    const payload = parsePayload(job.type, job.payload);
    await enqueue(job.type, payload, {
      tx,
      sourceRevision: product.revision,
      dedupeKey: keys[job.type],
    });
    queued = true;
  }
  return { queued, unpublished };
}

export async function finishImageRevision({
  queued,
  unpublished,
}: Awaited<ReturnType<typeof reviseProductImages>>) {
  if (queued) scheduleJobs();
  if (unpublished) {
    try {
      await revalidateProductPublication(unpublished);
    } catch (error) {
      // A cache failure must never trigger cleanup of a committed image upload.
      console.warn('Gallery publication cache revalidation failed:', error);
    }
  }
}

export async function withImageRevision<T>(
  db: Pick<PrismaClient, '$transaction'>,
  productId: string,
  sellerId: string,
  write: (tx: Prisma.TransactionClient) => Promise<T>
) {
  const { revision, result } = await db.$transaction(async tx => {
    const revision = await reviseProductImages(tx, productId, sellerId);
    return { revision, result: await write(tx) };
  });
  await finishImageRevision(revision);
  return result;
}
