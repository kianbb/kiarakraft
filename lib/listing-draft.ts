import type { Prisma, Product } from '@prisma/client';
import { z } from 'zod';
import { draftSchema, type Draft } from './ai/schemas';
import {
  factNames,
  isListingText,
  productFacts,
  PRODUCT_INPUT_LIMITS as limits,
} from './product-fields';
import {
  createProductSchema,
  listingTags,
  productFactsSchema,
  type DraftActions,
  type DraftField,
} from './product-input';

const id = z.string().min(1).max(200);
export const listingDraftInput = z
  .strictObject({
    expectedUserId: id,
    productId: id.optional(),
    name: z.string().max(limits.title).refine(isListingText),
    description: z.string().max(limits.description).refine(isListingText),
    photos: z.array(z.string().min(1).max(limits.imageUrl)).max(2).default([]),
  })
  .refine(
    ({ name, description }) =>
      name.trim().length + description.trim().length >= 10
  );

// The full bilingual response stays in the private record. Offer only fields
// that can round-trip through the editor and normal product validation.
export function draftSuggestions(draft: Draft) {
  const fields: Partial<Record<DraftField, string>> = {};
  const { name, description, tags } = createProductSchema.shape;
  const title = name.safeParse(draft.titleFa).data;
  if (title && !/[\r\n]/.test(title)) fields.title = title;
  const copy = description.safeParse(draft.descriptionFa).data;
  if (copy) fields.description = copy;
  fields.category = draft.category;
  for (const key of factNames) {
    const { value, uncertain } = draft.attributes[key];
    if (value && !uncertain) {
      const fact = productFactsSchema.shape[key].safeParse(value).data;
      if (fact) fields[key] = fact;
    }
  }
  const list = tags.safeParse(draft.tagsFa).data;
  if (list?.length && !list.some(tag => /[\r\n]/.test(tag)))
    fields.tags = list.join('، ');
  return { fields, photoTips: draft.photoTips };
}

export type ListingSuggestions = ReturnType<typeof draftSuggestions> & {
  draftId: string;
};

export async function recordDraftSave(
  tx: Prisma.TransactionClient,
  product: Pick<Product, 'id' | 'sellerId' | 'title' | 'description' | 'tags'>,
  input: { draftId?: string; draftActions?: DraftActions; tagLocale?: string },
  creating: boolean
) {
  if (!input.draftId) return;
  const where = {
    id: input.draftId,
    sellerId: product.sellerId,
    productId: creating ? null : product.id,
    savedAt: null,
  };
  const row = await tx.listingDraft.findFirst({
    where,
    select: { content: true },
  });
  if (!row) return;
  const draft = draftSchema.safeParse(row.content).data;
  if (!draft) return;

  const { fields } = draftSuggestions(draft);
  const { category, attributes } = await tx.product.findUniqueOrThrow({
    where: { id: product.id },
    select: {
      category: { select: { slug: true } },
      attributes: { select: { key: true, value: true } },
    },
  });
  const saved = {
    ...productFacts(attributes),
    title: product.title,
    description: product.description,
    category: category?.slug,
  };
  const tags = listingTags(product.tags, input.tagLocale ?? 'fa');
  const outcomes: Record<string, 'accepted' | 'edited' | 'rejected'> = {};
  for (const key of Object.keys(fields) as DraftField[]) {
    const action = input.draftActions?.[key];
    if (action === 'undo') outcomes[key] = 'rejected';
    if (action !== 'use') continue;
    // A retained comma-containing tag is a single tag, even when the
    // displayed text looks identical to two proposed tags.
    const unchanged =
      key === 'tags'
        ? tags.length === draft.tagsFa.length &&
          tags.every((tag, index) => tag === draft.tagsFa[index])
        : saved[key] === fields[key];
    outcomes[key] = unchanged ? 'accepted' : 'edited';
  }
  // Claim an unattached draft once, even if two creates race.
  await tx.listingDraft.updateMany({
    where,
    data: { productId: product.id, savedAt: new Date(), outcomes },
  });
}
