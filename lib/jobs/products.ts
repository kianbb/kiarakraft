import type { Prisma } from '@prisma/client';
import { prisma } from '@/lib/prisma';
import { productFacts } from '@/lib/product-fields';
import { AIBudgetError } from '@/lib/ai-budget';
import { isPublicProduct } from '@/lib/public-product';
import { recordEvent } from '@/lib/events';
import { revalidateProductPublication } from '@/lib/cache';
import { getBilingualProgress } from '@/lib/progress-messages';
import { PRODUCT_ENHANCEMENT_ENABLED } from './policy';
import {
  canAssess,
  pendingAssessment,
  reviewTags,
  transitionListing,
  type ListingEvent,
} from '@/lib/product-moderation';
import { productSourceHash } from './product-enqueue';
import {
  JobProviderFailure,
  type JobResult,
  type JobHandlers,
} from './registry';

function currentProduct(id: string, revision: number, forAssessment = false) {
  return prisma.product.findUnique({
    where: { id, revision },
    include: {
      attributes: forAssessment && { select: { key: true, value: true } },
      images: { orderBy: { sortOrder: 'asc' }, select: { url: true }, take: 1 },
      category: { select: { slug: true, name: true } },
      seller: { select: { userId: true } },
    },
  });
}

function withCurrentProduct(
  product: { id: string; revision: number },
  write: NonNullable<JobResult['commit']>,
  result: JobResult = {}
): JobResult {
  return {
    ...result,
    async commit(tx) {
      // Lock the source through both the result write and the job completion.
      const [current] = await tx.$queryRaw<{ id: string }[]>`
        SELECT "id" FROM "Product" WHERE "id" = ${product.id}
          AND "revision" = ${product.revision} FOR UPDATE
      `;
      if (!current) return 'superseded';
      return write(tx);
    },
  };
}

// Enhancement and assessment can overlap. Progress only moves forward, and
// never replaces a completed assessment or a manual review decision.
async function advanceProgress(
  id: string,
  revision: number,
  step: 'step2' | 'step3'
) {
  const previous = [getBilingualProgress('step1')];
  if (step === 'step3') previous.push(getBilingualProgress('step2'));
  await prisma.product.updateMany({
    where: {
      id,
      revision,
      ...pendingAssessment,
      eligibilityReasons: { in: previous },
    },
    data: { eligibilityReasons: getBilingualProgress(step) },
  });
}

function budgetDisabled(error: unknown) {
  return error instanceof AIBudgetError && error.code === 'DISABLED';
}

export const translateProduct: JobHandlers['PRODUCT_TRANSLATION'] = async (
  { productId },
  { sourceRevision, signal }
) => {
  const product = await currentProduct(productId, sourceRevision);
  if (!product) return { note: 'superseded' };
  const sourceHash = productSourceHash(product);
  const existing = await prisma.productTranslation.findUnique({
    where: { productId_locale: { productId, locale: 'en' } },
    select: { id: true, sourceHash: true },
  });
  if (
    existing &&
    (existing.sourceHash === null || existing.sourceHash === sourceHash)
  )
    return { note: 'superseded' };
  const { translateProductForJob } = await import('@/lib/translator');
  let translated;
  try {
    translated = await translateProductForJob(product, signal);
    if (!translated) return { note: 'translation disabled' };
    if ('deferUntil' in translated) return translated;
  } catch (error) {
    if (budgetDisabled(error)) return { note: 'translation disabled' };
    throw new JobProviderFailure('translation');
  }
  const { title, description } = translated;
  const content = { title, description, sourceHash };
  return withCurrentProduct(
    product,
    async tx => {
      // English copy can change independently during the provider call.
      // Replace only the generated row we read, or insert into an empty slot.
      const written = existing
        ? await tx.productTranslation.updateMany({
            where: { id: existing.id, sourceHash: existing.sourceHash },
            data: content,
          })
        : await tx.productTranslation.createMany({
            data: [{ productId, locale: 'en', ...content }],
            skipDuplicates: true,
          });
      if (!written.count) return 'superseded';
    },
    { afterCommit: () => revalidateProductPublication(product) }
  );
};

export const enhanceProduct: JobHandlers['PRODUCT_ENHANCEMENT'] = async (
  { productId, useAI },
  { sourceRevision, signal }
) => {
  if (!PRODUCT_ENHANCEMENT_ENABLED || !useAI || !process.env.OPENAI_API_KEY)
    return { note: 'enhancement disabled' };
  const product = await currentProduct(productId, sourceRevision);
  if (!product) return { note: 'superseded' };
  await advanceProgress(productId, sourceRevision, 'step2');
  let content: Prisma.InputJsonObject;
  try {
    // Text only. Never pass an image to the provider or persist image output.
    const { enhanceProductBeforeApproval } =
      await import('@/lib/product-enhancement-openai');
    const result = await enhanceProductBeforeApproval({
      id: productId,
      title: product.title,
      description: product.description,
      categorySlug: product.category?.slug,
      price: product.priceToman,
      userId: product.seller.userId,
      signal,
    });
    if (!result.enhanced) return {};
    const { title, titleEn, description, descriptionEn, tags, tagsEn } = result;
    content = { title, titleEn, description, descriptionEn, tags, tagsEn };
  } catch (error) {
    if (budgetDisabled(error)) return { note: 'enhancement disabled' };
    throw new JobProviderFailure('enhancement');
  }

  return withCurrentProduct(product, async tx => {
    const suggestion = { sourceRevision: product.revision, content };
    await tx.productEnhancementSuggestion.upsert({
      where: { productId },
      create: { productId, ...suggestion },
      update: suggestion,
    });
  });
};

export const assessProduct: JobHandlers['PRODUCT_ASSESSMENT'] = async (
  { productId },
  { sourceRevision, signal }
) => {
  const product = await currentProduct(productId, sourceRevision, true);
  if (!product || !canAssess(product)) return { note: 'superseded' };
  await advanceProgress(productId, sourceRevision, 'step3');
  let result: JobResult = {};
  let event: ListingEvent = { type: 'assessmentUnavailable' };
  if (process.env.OPENAI_API_KEY) {
    const { assessProductWithAI } = await import('@/lib/moderation-ai');
    try {
      const assessment = await assessProductWithAI({
        title: product.title,
        description: product.description,
        imageUrl: product.images[0]?.url,
        categorySlug: product.category?.slug,
        categoryName: product.category?.name,
        tags: reviewTags(product.tags),
        facts: productFacts(product.attributes),
        price: product.priceToman,
        userId: product.seller.userId,
        signal,
      });
      const en = assessment.reasons?.join('; ') || '';
      const fa = assessment.reasons_fa?.join('; ') || en;
      event = {
        type: 'assessment',
        status: assessment.status,
        confidence: assessment.confidence ?? null,
        reasons: JSON.stringify({
          en: en.slice(0, 4500),
          fa: fa.slice(0, 4500),
        }),
      };
    } catch (error) {
      result = budgetDisabled(error)
        ? { note: 'assessment disabled' }
        : { failure: 'assessment failed' };
    }
  } else {
    result = { note: 'assessment disabled' };
  }

  return withCurrentProduct(
    product,
    async tx => {
      if (result.failure) return; // The runner applies the fallback only on terminal failure.
      const [updated] = await tx.product.updateManyAndReturn({
        where: { id: productId, ...pendingAssessment },
        data: transitionListing(product, event),
        select: {
          active: true,
          isTest: true,
          eligibilityStatus: true,
          sellerId: true,
          seller: { select: { verified: true } },
        },
      });
      if (updated && isPublicProduct(updated)) {
        await recordEvent(tx, {
          type: 'LISTING_PUBLISHED',
          actorRole: 'SYSTEM',
          productId,
          sellerId: updated.sellerId,
        });
      }
    },
    { ...result, afterCommit: () => revalidateProductPublication(product) }
  );
};
