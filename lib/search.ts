import { Prisma } from '@prisma/client';
import { publicProductWhere } from '@/lib/public-product';
import { prisma } from '@/lib/prisma';
import { factKeys } from '@/lib/product-fields';
import {
  englishProductTitle,
  makerName,
  untranslatedEnglish,
} from '@/lib/persian-text';
import { canTranslateOnRead, savedTranslationsOnly } from '@/lib/translator';
import { matchProducts, searchWords } from '@/lib/search-text';
import fa from '@/locales/fa.json';
import en from '@/locales/en.json';

export interface SearchFilters {
  query?: string;
  categoryId?: string;
  minPrice?: number;
  maxPrice?: number;
  sellerId?: string;
  verifiedOnly?: boolean;
  sortBy?: 'relevance' | 'price_asc' | 'price_desc' | 'newest' | 'oldest';
  page?: number;
  limit?: number;
  locale?: string;
  clampPage?: boolean;
  inStockFirst?: boolean;
}

type SearchRow = {
  id: string;
  slug: string;
  title: string;
  description: string;
  englishTitle: string | null;
  englishDescription: string | null;
  category: string | null;
  categoryName: string | null;
  tags: Prisma.JsonValue;
  facts: string[] | null;
  displayName: string;
  handle: string | null;
  shopName: string;
};

function englishCopy(
  product: { slug: string; title: string },
  title?: string | null,
  description?: string | null
) {
  const { slug } = product;
  if (title == null) {
    const samples = en.home.sampleProducts;
    if (slug === 'handmade-ceramic-bowl') return samples.ceramicBowl;
    if (slug === 'silver-turquoise-necklace') return samples.silverNecklace;
  }
  // A live translation may replace missing copy on the product page.
  // Search never requests one or guesses that the slug will be displayed.
  return {
    title:
      !title && canTranslateOnRead
        ? ''
        : englishProductTitle(
            slug,
            title ?? product.title,
            savedTranslationsOnly && title != null
          ),
    description:
      description && !untranslatedEnglish(description, savedTranslationsOnly)
        ? description
        : '',
  };
}

function tagLabels(tags: Prisma.JsonValue) {
  const strings = (values: Prisma.JsonValue | undefined) =>
    Array.isArray(values)
      ? values.filter((value): value is string => typeof value === 'string')
      : [];
  const labels =
    tags && typeof tags === 'object' && !Array.isArray(tags)
      ? [...strings(tags.fa), ...strings(tags.en)]
      : strings(tags);
  return labels.map(label => label.replaceAll('_', ' '));
}

function searchFields(row: SearchRow) {
  const english = englishCopy(row, row.englishTitle, row.englishDescription);
  const slug = row.category as keyof typeof fa.categories | null;
  const category =
    slug && Object.hasOwn(fa.categories, slug)
      ? [fa.categories[slug], en.categories[slug]]
      : [row.categoryName ?? ''];
  return [
    [row.title, english.title],
    [...tagLabels(row.tags), ...category, ...(row.facts ?? [])],
    [row.displayName, row.shopName, makerName(row, 'en', row.displayName)],
    [row.description, english.description],
  ];
}

// Select just the public card data (including the gallery) for the page.
const card = {
  id: true,
  slug: true,
  title: true,
  description: true,
  priceToman: true,
  stock: true,
  images: {
    select: { url: true, alt: true },
    orderBy: [{ sortOrder: 'asc' }, { id: 'asc' }],
  },
  translations: {
    where: { locale: 'en' },
    select: { title: true, description: true },
  },
  seller: {
    select: {
      id: true,
      handle: true,
      displayName: true,
      shopName: true,
      verified: true,
    },
  },
  category: { select: { id: true, name: true, slug: true } },
} satisfies Prisma.ProductSelect;

export function catalogQueries(filters: SearchFilters) {
  const {
    categoryId,
    sellerId,
    minPrice,
    maxPrice,
    sortBy = 'relevance',
  } = filters;
  const words = searchWords(filters.query ?? '');
  const where = Prisma.sql`
    WHERE p.active = ${publicProductWhere.active}
      AND p."eligibilityStatus" = ${publicProductWhere.eligibilityStatus}
      AND p."isTest" = ${publicProductWhere.isTest}
      ${categoryId ? Prisma.sql`AND p."categoryId" = ${categoryId}` : Prisma.empty}
      ${sellerId ? Prisma.sql`AND p."sellerId" = ${sellerId}` : Prisma.empty}
      ${minPrice !== undefined ? Prisma.sql`AND p."priceToman" >= ${minPrice}` : Prisma.empty}
      ${maxPrice !== undefined ? Prisma.sql`AND p."priceToman" <= ${maxPrice}` : Prisma.empty}
      AND s.verified
  `;
  const from = Prisma.sql`FROM "Product" p JOIN "SellerProfile" s ON s.id = p."sellerId"`;
  const order = {
    price_asc: Prisma.sql`p."priceToman" ASC,`,
    price_desc: Prisma.sql`p."priceToman" DESC,`,
    newest: filters.inStockFirst
      ? Prisma.sql`(p.stock > 0) DESC,`
      : Prisma.empty,
    oldest: Prisma.empty,
    relevance: words.length ? Prisma.sql`(p.stock > 0) DESC,` : Prisma.empty,
  }[sortBy];
  const orderBy = Prisma.sql`ORDER BY ${order} p."createdAt" ${sortBy === 'oldest' ? Prisma.sql`ASC` : Prisma.sql`DESC`}, p.id ASC`;

  return {
    words,
    relevance: sortBy === 'relevance',
    candidates: Prisma.sql`
      SELECT p.id, p.slug, p.title, p.description, p.tags,
        t.title AS "englishTitle", t.description AS "englishDescription",
        c.slug AS category, c.name AS "categoryName", a.facts,
        s."displayName", s."shopName", s.handle
      ${from}
      LEFT JOIN "Category" c ON c.id = p."categoryId"
      LEFT JOIN "ProductTranslation" t ON t."productId" = p.id AND t.locale = 'en'
      LEFT JOIN (
        SELECT "productId", array_agg(value) AS facts FROM "ProductAttribute"
        WHERE key::text IN (${Prisma.join(Object.values(factKeys))})
        GROUP BY "productId"
      ) a ON a."productId" = p.id
      ${where} ${orderBy}
    `,
    count: Prisma.sql`SELECT count(*)::int AS total ${from} ${where}`,
    page: (limit: number, offset: number) => Prisma.sql`
      SELECT p.id ${from} ${where} ${orderBy}
      LIMIT ${limit} OFFSET ${offset}
    `,
  };
}

export async function searchProducts(filters: SearchFilters = {}) {
  const query = catalogQueries(filters);
  const { words } = query;
  const limit = Math.min(Math.max(1, filters.limit ?? 20), 100);
  const requestedPage = Math.max(1, filters.page ?? 1);

  // A gallery edit can also withdraw approval. Keep matching, count and
  // hydration on one snapshot even if the edit commits between reads.
  return prisma.$transaction(
    async tx => {
      let total: number;
      let similar = false;
      let matches: { id: string }[] | undefined;
      if (words.length) {
        // The filtered catalog is small. Read the search fields once and run
        // the very same Unicode and visibility rules as the query and page.
        const rows = await tx.$queryRaw<SearchRow[]>(query.candidates);
        ({ matches, similar } = matchProducts(
          rows,
          words,
          searchFields,
          query.relevance
        ));
        total = matches.length;
      } else {
        const [count] = await tx.$queryRaw<{ total: number }[]>(query.count);
        total = count.total;
      }

      const pages = Math.ceil(total / limit);
      const page = filters.clampPage
        ? Math.min(requestedPage, Math.max(1, pages))
        : requestedPage;
      const offset = (page - 1) * limit;
      const rows =
        offset >= total
          ? []
          : matches
            ? matches.slice(offset, offset + limit)
            : await tx.$queryRaw<{ id: string }[]>(query.page(limit, offset));
      const cards = await tx.product.findMany({
        where: { id: { in: rows.map(row => row.id) } },
        select: card,
      });
      const byId = new Map(cards.map(product => [product.id, product]));
      const products = rows.map(({ id }) => {
        const { translations, ...product } = byId.get(id)!;
        if (filters.locale !== 'en') return product;
        const saved = translations[0];
        const english = englishCopy(product, saved?.title, saved?.description);
        return {
          ...product,
          title: english.title || product.title,
          description: english.description || product.description,
        };
      });
      return {
        products,
        similar,
        pagination: {
          page,
          limit,
          total,
          totalPages: pages,
          pages,
          hasNext: page < pages,
          hasPrev: page > 1,
        },
      };
    },
    { isolationLevel: 'RepeatableRead' }
  );
}
