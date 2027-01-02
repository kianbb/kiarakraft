import type { SearchFilters } from './search';
import { hasSearchText } from './search-text';
import { latinDigits } from './digits';
import { parseQuantity } from './quantity';

export type ExploreSearchParams = Record<string, string | string[] | undefined>;
export type ExploreSort = NonNullable<SearchFilters['sortBy']>;

export const EXPLORE_SORTS = [
  'relevance',
  'newest',
  'oldest',
  'price_asc',
  'price_desc',
] as const satisfies readonly ExploreSort[];

export interface ExploreParams {
  q?: string;
  category?: string;
  minPrice?: number;
  maxPrice?: number;
  verified?: boolean;
  sort?: ExploreSort;
  page: number;
}

// The catalog stores toman as a PostgreSQL integer.
const MAX_PRICE = 2_147_483_647;
const priceSeparator = /[,٬ \u00a0\u202f]/g;

export function parseExplorePrice(input: string) {
  const digits = latinDigits(input.trim());
  if (!/^(?:\d+|\d{1,3}(?:[,٬ \u00a0\u202f]\d{3})+)$/.test(digits)) return null;
  return parseQuantity(digits.replace(priceSeparator, ''), 0, MAX_PRICE);
}

export function parsePageParam(input: ExploreSearchParams['page']) {
  const page = typeof input === 'string' ? latinDigits(input.trim()) : '';
  return /^\d+$/.test(page)
    ? Math.max(1, Math.min(Number(page), Number.MAX_SAFE_INTEGER))
    : 1;
}

export function parseExploreParams(raw: ExploreSearchParams): ExploreParams {
  const first = (param: string | string[] | undefined) =>
    (Array.isArray(param) ? param[0] : param)?.trim() ?? '';

  const minPrice = parseExplorePrice(first(raw.minPrice));
  const maxPrice = parseExplorePrice(first(raw.maxPrice));
  const inverted =
    minPrice !== null && maxPrice !== null && minPrice > maxPrice;
  const category = first(raw.category);
  const query = typeof raw.q === 'string' ? raw.q : first(raw.q);

  return {
    q: hasSearchText(query) ? query : undefined,
    category: category && category !== 'all' ? category : undefined,
    minPrice: inverted ? undefined : (minPrice ?? undefined),
    maxPrice: inverted ? undefined : (maxPrice ?? undefined),
    verified: first(raw.verified) === 'true',
    sort: EXPLORE_SORTS.find(sort => sort === first(raw.sort)),
    page: parsePageParam(first(raw.page)),
  };
}

export function exploreHref(
  locale: string,
  params: ExploreParams,
  changes: Partial<ExploreParams> = {}
) {
  const { q, category, minPrice, maxPrice, verified, sort, page } = {
    ...params,
    page: 1,
    ...changes,
  };
  const query = new URLSearchParams();
  if (q) query.set('q', q);
  if (category) query.set('category', category);
  if (minPrice !== undefined) query.set('minPrice', String(minPrice));
  if (maxPrice !== undefined) query.set('maxPrice', String(maxPrice));
  if (verified) query.set('verified', 'true');
  if (sort) query.set('sort', sort);
  if (page > 1) query.set('page', String(page));
  const search = query.toString();
  return `/${locale}/explore${search ? `?${search}` : ''}`;
}
