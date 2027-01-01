import { z } from 'zod';
import type { Prisma } from '@prisma/client';
import { readJsonInput, JsonInputError } from './json-input';
import {
  hasTagSeparator,
  isListingText,
  parseTags,
  PRODUCT_INPUT_LIMITS,
} from './product-fields';
export { PRODUCT_INPUT_LIMITS };

export async function resolveCategory(
  tx: Prisma.TransactionClient,
  slug?: string
) {
  if (slug === undefined) return;
  const category = await tx.category.findUnique({
    where: { slug },
    select: { id: true },
  });
  if (!category)
    throw new JsonInputError('Invalid category', 400, {
      category: 'Unknown category',
    });
  return category.id;
}

export function listingTags(tags: Prisma.JsonValue, locale: string) {
  const value =
    tags && typeof tags === 'object' && !Array.isArray(tags)
      ? tags[locale]
      : tags;
  if (typeof value === 'string') return parseTags(value);
  return Array.isArray(value)
    ? value.filter((tag): tag is string => typeof tag === 'string')
    : [];
}

// Keep the stored shape (including the other language), and leave null or
// missing lists untouched when the form submits the same empty list.
export function changedTags(
  previous: Prisma.JsonValue,
  locale: string,
  submitted?: string[],
  keepCommaTags: string[] = []
) {
  if (!submitted) return;
  const current = listingTags(previous, locale);
  const tags = [...submitted];
  // Only restore exact tags from the locked listing, once per occurrence.
  const retained = [...keepCommaTags];
  current.forEach((tag, index) => {
    const match = retained.indexOf(tag);
    if (match === -1) return;
    retained.splice(match, 1);
    tags.splice(index, 0, tag);
  });
  if (retained.length || tags.length > PRODUCT_INPUT_LIMITS.tags)
    throw new JsonInputError('Invalid tags', 400, {
      tags: 'Invalid retained tags',
    });
  if (
    current.length === tags.length &&
    current.every((tag, i) => tag === tags[i])
  )
    return;
  return previous && typeof previous === 'object' && !Array.isArray(previous)
    ? { ...previous, [locale]: tags }
    : tags;
}

const nonnegativeInteger = z
  .number()
  .int()
  .min(0)
  .max(PRODUCT_INPUT_LIMITS.postgresIntMax);
const price = nonnegativeInteger.min(PRODUCT_INPUT_LIMITS.priceMin);
const title = z
  .string()
  .max(PRODUCT_INPUT_LIMITS.title)
  .trim()
  .min(1)
  .refine(isListingText);
const description = z
  .string()
  .max(PRODUCT_INPUT_LIMITS.description)
  .trim()
  .min(PRODUCT_INPUT_LIMITS.descriptionMin)
  .refine(isListingText);
const category = z
  .string()
  .max(PRODUCT_INPUT_LIMITS.category)
  .regex(/^[a-z0-9-]+$/);
const imageUrl = z
  .string()
  .max(PRODUCT_INPUT_LIMITS.imageUrl)
  .refine(value => {
    try {
      const url = new URL(value);
      return (
        url.protocol === 'https:' && !url.username && !url.password && !url.hash
      );
    } catch {
      return false;
    }
  }, 'Image URL must use HTTPS without credentials or a fragment');
const tag = z
  .string()
  .max(PRODUCT_INPUT_LIMITS.tag)
  .refine(value => !hasTagSeparator(value))
  .trim()
  .min(1)
  .refine(isListingText);
const tags = z.union([
  z.array(tag).max(PRODUCT_INPUT_LIMITS.tags),
  z
    .string()
    .max(PRODUCT_INPUT_LIMITS.tagsText)
    .transform(parseTags)
    .pipe(z.array(tag).max(PRODUCT_INPUT_LIMITS.tags)),
]);
const image = z
  .object({
    url: imageUrl,
    alt: z
      .string()
      .max(PRODUCT_INPUT_LIMITS.imageAlt)
      .refine(isListingText)
      .optional(),
    sortOrder: z
      .number()
      .int()
      .min(0)
      .max(PRODUCT_INPUT_LIMITS.images - 1)
      .optional(),
  })
  .strict();

export const createProductSchema = z
  .object({
    expectedUserId: z.string().optional(),
    name: title,
    description,
    price,
    // Preserve the database default and the API's existing optional-image behavior.
    stock: nonnegativeInteger.default(0),
    category: category.optional(),
    slug: z
      .string()
      .max(PRODUCT_INPUT_LIMITS.slug)
      .regex(/^[\p{L}\p{N}-]*$/u)
      .optional(),
    images: z.array(image).max(PRODUCT_INPUT_LIMITS.images).default([]),
    tags: tags.optional(),
    useAI: z.boolean().default(true),
  })
  .strict();

export const updateProductSchema = z
  .object({
    title: title.optional(),
    description: description.optional(),
    priceToman: price.optional(),
    stock: nonnegativeInteger.optional(),
    active: z.boolean().optional(),
    category: category.optional(),
    keepCommaTags: z
      .array(z.string().max(PRODUCT_INPUT_LIMITS.tag).refine(hasTagSeparator))
      .max(PRODUCT_INPUT_LIMITS.tags)
      .optional(),
    tagLocale: z.enum(['fa', 'en']).default('fa'),
    imageUrl: z.union([z.literal(''), imageUrl]).optional(),
    tags: tags.optional(),
    useAI: z.boolean().default(true),
  })
  .strict()
  .refine(
    data =>
      [
        data.title,
        data.description,
        data.priceToman,
        data.stock,
        data.active,
        data.category,
        data.tags,
      ].some(value => value !== undefined),
    'Provide at least one editable product field'
  )
  .refine(data => !data.keepCommaTags || data.tags !== undefined, {
    path: ['tags'],
  });

// Keep the product-facing contract while sharing the bounded JSON reader.
export { JsonInputError as ProductInputError } from './json-input';
export async function readProductInput<T extends z.ZodType>(
  request: Pick<Request, 'headers' | 'body'>,
  schema: T
): Promise<z.output<T>> {
  return readJsonInput(request, schema, PRODUCT_INPUT_LIMITS.bodyBytes);
}
