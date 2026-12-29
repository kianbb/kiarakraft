import { z } from 'zod';

// Slugs shared by prisma/seed.ts and locales/fa.json.
export const categories = [
  'ceramics',
  'textiles',
  'jewelry',
  'woodwork',
  'painting',
] as const;

const attribute = z.strictObject({
  value: z.string().nullable(),
  uncertain: z.boolean(),
});

export const draftShape = z.strictObject({
  titleFa: z.string(),
  titleEn: z.string(),
  descriptionFa: z.string(),
  descriptionEn: z.string(),
  category: z.enum(categories),
  attributes: z.strictObject({
    material: attribute,
    technique: attribute,
    region: attribute,
    dimensions: attribute,
    care: attribute,
  }),
  tagsFa: z.array(z.string()),
  tagsEn: z.array(z.string()),
  photoTips: z.array(z.string()),
  unsupportedClaims: z.array(z.string()),
});

export function countWords(text: string): number {
  // Count compounds joined by a Persian half-space as one word.
  const words = text.match(
    new RegExp('[\\p{L}\\p{N}\\p{M}]+(?:\\u200c[\\p{L}\\p{N}\\p{M}]+)*', 'gu')
  );
  return words?.length ?? 0;
}

export function withinDescriptionLimit(text: string): boolean {
  const words = countWords(text);
  return words >= 60 && words <= 150;
}

const persianText = z
  .string()
  .refine(text => /[آ-ی]/.test(text), 'Use Persian text.');

export const draftSchema = draftShape
  .extend({
    titleFa: persianText,
    descriptionFa: persianText,
    titleEn: z.string().trim().min(1),
    descriptionEn: z.string().trim().min(1),
    tagsFa: draftShape.shape.tagsFa.max(8),
    tagsEn: draftShape.shape.tagsEn.max(8),
    photoTips: z.array(persianText).max(3),
  })
  .refine(draft => withinDescriptionLimit(draft.descriptionFa), {
    path: ['descriptionFa'],
    message: 'Use 60 to 150 Persian words.',
  });

export type Draft = z.infer<typeof draftSchema>;

const fact = z.strictObject({
  label: z.string().min(1),
  aliases: z.array(z.string().min(1)).min(1),
});

const photo = z.strictObject({
  pageUrl: z.url({
    protocol: /^https$/,
    hostname: /^commons\.wikimedia\.org$/,
  }),
  imageUrl: z.url({
    protocol: /^https$/,
    hostname: /^(?:thumb|upload)\.wikimedia\.org$/,
  }),
  author: z.string().min(1),
  licence: z.string().min(1),
  licenceUrl: z.url({ protocol: /^https$/ }),
});

const item = z.strictObject({
  id: z.string().min(1),
  photos: z.array(photo).min(1).max(2),
  sellerText: z.string().min(1),
  reference: z.strictObject({
    category: z.enum(categories),
    craftType: fact,
    material: z.array(fact),
    technique: z.array(fact).min(1),
    region: fact.nullable(),
    dimensions: fact.nullable(),
    mustNotClaim: z.array(fact),
  }),
});

export const datasetSchema = z.array(item);
export type Item = z.infer<typeof item>;
