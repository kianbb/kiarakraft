import { latinDigits } from './digits';

export const PRODUCT_INPUT_LIMITS = {
  bodyBytes: 64 * 1024,
  postgresIntMax: 2_147_483_647,
  priceMin: 1,
  title: 200,
  description: 5000,
  descriptionMin: 10,
  fact: 160,
  care: 400,
  category: 80,
  slug: 200,
  images: 8,
  imageUrl: 2048,
  imageAlt: 200,
  tags: 20,
  tag: 80,
  tagsText: 2000,
} as const;

// The form and both description lists follow this order.
export const factKeys = {
  material: 'MATERIAL',
  technique: 'TECHNIQUE',
  region: 'REGION',
  dimensions: 'DIMENSIONS',
  care: 'CARE',
} as const;
export type FactName = keyof typeof factKeys;
export const factNames = Object.keys(factKeys) as FactName[];
export type ProductFacts = Partial<Record<FactName, string>>;
export type FactRow = { key: (typeof factKeys)[FactName]; value: string };

export function productFacts(rows: FactRow[]) {
  const facts: ProductFacts = {};
  for (const name of factNames) {
    const value = rows.find(row => row.key === factKeys[name])?.value;
    if (value) facts[name] = value;
  }
  return facts;
}

export function parseProductNumber(input: string) {
  const value = latinDigits(input.trim());
  if (!/^(?:\d+|\d{1,3}(?:[,،٬\s]\d{3})+)$/.test(value)) return null;
  const amount = Number(value.replace(/[,،٬\s]/g, ''));
  return amount <= PRODUCT_INPUT_LIMITS.postgresIntMax ? amount : null;
}

export function hasTagSeparator(tag: string) {
  return /[,،]/.test(tag);
}

export function parseTags(input: string) {
  return input
    .split(/[,،]/)
    .map(tag => tag.trim())
    .filter(Boolean);
}

// Product copy is plain text. Word choice is assessed during moderation.
export function isListingText(text: string) {
  return !/(?:<\s*\/?[a-z][^>]*>|<\s*script|javascript\s*:|(?:https?|ftp):\/\/|\bwww\.|\bon\w+\s*=)/i.test(
    text
  );
}
