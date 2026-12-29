import { z } from 'zod';
import { validateImageUrl } from '../security-utils';

const actor = z.string().regex(/^(?!service:)[A-Za-z0-9:_-]{1,200}$/);
const text = z.string().trim().min(1);
const photo = z.strictObject({
  mediaType: z.enum(['image/jpeg', 'image/png', 'image/webp']),
  data: z
    .instanceof(Uint8Array)
    .refine(
      bytes => bytes.byteLength > 0 && bytes.byteLength <= 10 * 1024 * 1024
    ),
});

export const draftInput = z.strictObject({
  userId: actor,
  sellerText: text.max(5500),
  photos: z.array(photo).max(2).default([]),
});

const language = z.enum(['fa', 'en']);
export const translationInput = z
  .strictObject({
    from: language,
    to: language,
    texts: z.array(text.max(5000)).min(1).max(2),
  })
  .refine(input => input.from !== input.to);

// Check each field independently. Digits and punctuation give no language
// evidence, and an English description may include a Persian craft term.
function mainlyPersian(value: string) {
  const letters = value.match(/\p{L}/gu) ?? [];
  const persian = letters.filter(letter => /\p{Script=Arabic}/u.test(letter));
  return persian.length > letters.length / 2;
}

export const translationOutput = ({
  from,
  to,
  texts,
}: z.infer<typeof translationInput>) =>
  z
    .strictObject({
      translations: z.array(text.max(20000)).length(texts.length),
    })
    .refine(
      ({ translations }) =>
        from !== 'fa' || to !== 'en' || !translations.some(mainlyPersian)
    );

export const triageInput = z.strictObject({
  userId: actor,
  title: text.max(200),
  description: text.max(5000),
  categorySlug: z.string().max(80).optional(),
  price: z.int().nonnegative().optional(),
  imageUrl: z
    .string()
    .max(2048)
    .refine(value => {
      if (!validateImageUrl(value).valid) return false;
      const url = new URL(value);
      return !url.username && !url.password && !url.hash;
    })
    .optional(),
});

export const triageOutput = z.strictObject({
  status: z.enum(['APPROVED', 'REJECTED']),
  confidence: z.number().min(0).max(100),
  reasons: z.array(text).min(1),
  reasons_fa: z.array(text).min(1),
});

// Same listing categories and validation as the draft evaluation.
const categories = [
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

function countWords(text: string): number {
  // Count compounds joined by a Persian half-space as one word.
  const words = text.match(
    new RegExp('[\\p{L}\\p{N}\\p{M}]+(?:\\u200c[\\p{L}\\p{N}\\p{M}]+)*', 'gu')
  );
  return words?.length ?? 0;
}

function withinDescriptionLimit(text: string): boolean {
  const words = countWords(text);
  return words >= 60 && words <= 150;
}

const persianText = z
  .string()
  .refine(text => /[آ-ی]/.test(text), 'Use Persian text.');

export const draftSchema = z
  .strictObject({
    titleFa: persianText,
    descriptionFa: persianText,
    titleEn: text,
    descriptionEn: text,
    category: z.enum(categories),
    attributes: z.strictObject({
      material: attribute,
      technique: attribute,
      region: attribute,
      dimensions: attribute,
      care: attribute,
    }),
    tagsFa: z.array(text).max(8),
    tagsEn: z.array(text).max(8),
    photoTips: z.array(persianText).max(3),
    unsupportedClaims: z.array(text),
  })
  .refine(draft => withinDescriptionLimit(draft.descriptionFa), {
    path: ['descriptionFa'],
    message: 'Use 60 to 150 Persian words.',
  });

export type Draft = z.infer<typeof draftSchema>;
