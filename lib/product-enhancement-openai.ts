import { draftListing, requireAIResult } from './ai/gateway';
import { PRODUCT_ENHANCEMENT_ENABLED } from './jobs/policy';

// This legacy job only stores text suggestions for a specific source revision.
// Seller approval and the photo-assisted flow belong to Phase 3C.
export async function enhanceProductBeforeApproval(product: {
  id: string;
  title: string;
  description: string;
  categorySlug?: string;
  price?: number;
  userId: string;
  signal?: AbortSignal;
}) {
  if (!PRODUCT_ENHANCEMENT_ENABLED) return { enhanced: false } as const;
  const { title, description, categorySlug, price, userId, signal } = product;
  const draft = requireAIResult(
    await draftListing(
      {
        userId,
        sellerText: JSON.stringify({ title, description, categorySlug, price }),
      },
      signal
    ),
    signal
  );
  return {
    enhanced: true,
    title: draft.titleFa,
    titleEn: draft.titleEn,
    description: draft.descriptionFa,
    descriptionEn: draft.descriptionEn,
    tags: draft.tagsFa,
    tagsEn: draft.tagsEn,
  } as const;
}
