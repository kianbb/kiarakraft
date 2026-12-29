import { isStagingDeployment } from '@/lib/deployment-policy';
import { createHash } from 'node:crypto';
import { scheduleJobs } from './schedule';
import type { Prisma, PrismaClient, Product } from '@prisma/client';
import { enqueue } from './enqueue';
import { PRODUCT_ENHANCEMENT_ENABLED } from './policy';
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
  product: Pick<Product, 'id' | 'title' | 'description' | 'revision'>,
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
  const { revision } = await tx.product.update({
    where: { id: productId, sellerId },
    data: { revision: { increment: 1 } },
    select: { revision: true },
  });
  await tx.productEnhancementSuggestion.deleteMany({ where: { productId } });
  if (isStagingDeployment()) return false;
  const keys = productKeys(productId);
  const jobs = await tx.job.findMany({
    where: {
      dedupeKey: { in: Object.values(keys) },
      status: { in: ['PENDING', 'RUNNING'] },
      sourceRevision: revision - 1,
    },
    select: { type: true, payload: true },
  });
  let queued = false;
  for (const job of jobs) {
    if (job.type === 'NOTIFICATION') continue;
    if (job.type === 'PRODUCT_ENHANCEMENT' && !PRODUCT_ENHANCEMENT_ENABLED)
      continue;
    const payload = parsePayload(job.type, job.payload);
    await enqueue(job.type, payload, {
      tx,
      sourceRevision: revision,
      dedupeKey: keys[job.type],
    });
    queued = true;
  }
  return queued;
}

export async function withImageRevision<T>(
  db: Pick<PrismaClient, '$transaction'>,
  productId: string,
  sellerId: string,
  write: (tx: Prisma.TransactionClient) => Promise<T>
) {
  const { queued, result } = await db.$transaction(async tx => {
    const queued = await reviseProductImages(tx, productId, sellerId);
    return { queued, result: await write(tx) };
  });
  if (queued) scheduleJobs();
  return result;
}
