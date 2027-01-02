import { cache } from 'react';
import Link from 'next/link';
import { getTranslations } from 'next-intl/server';
import { X } from 'lucide-react';
import { searchProducts } from '@/lib/search';
import {
  exploreHref,
  parseExploreParams,
  type ExploreSearchParams,
  type ExploreParams,
} from '@/lib/explore-params';
import { prisma } from '@/lib/prisma';
import { getApprovedProductRatings } from '@/lib/product-ratings';
import { ProductCard } from '@/components/products/ProductCard';
import {
  ExploreFilters,
  SearchError,
} from '@/components/explore/ExploreFilters';
import { ExplorePagination } from '@/components/explore/ExplorePagination';

export const revalidate = 0;
export const dynamic = 'force-dynamic';

interface PageProps {
  params: Promise<{ locale: string }>;
  searchParams: Promise<ExploreSearchParams>;
}

const CATEGORIES = [
  'ceramics',
  'textiles',
  'jewelry',
  'woodwork',
  'painting',
] as const;
const PRODUCTS_PER_PAGE = 12;
const noResults = {
  similar: false,
  products: [],
  pagination: { page: 1, total: 0, pages: 0 },
};

const getCategory = cache(async (slug: string) => {
  try {
    return await prisma.category.findUnique({
      where: { slug },
      select: { id: true, name: true },
    });
  } catch {
    console.error('Could not read the Explore category');
    return undefined;
  }
});

async function getExploreContext({ params, searchParams }: PageProps) {
  const [{ locale }, raw] = await Promise.all([params, searchParams]);
  const filters = parseExploreParams(raw);
  const [t, tCategories, category] = await Promise.all([
    getTranslations({ locale, namespace: 'explore' }),
    getTranslations({ locale, namespace: 'categories' }),
    filters.category ? getCategory(filters.category) : null,
  ]);
  const knownCategory = CATEGORIES.find(slug => slug === filters.category);
  const categoryName = knownCategory
    ? tCategories(knownCategory)
    : (category?.name ?? t('unknownCategory'));

  return { locale, filters, t, tCategories, category, categoryName };
}

async function getSearchResults(
  locale: string,
  filters: ExploreParams,
  categoryId?: string
) {
  if (filters.category && !categoryId) return noResults;
  try {
    const { products, pagination, similar } = await searchProducts({
      query: filters.q,
      categoryId,
      minPrice: filters.minPrice,
      maxPrice: filters.maxPrice,
      verifiedOnly: filters.verified,
      sortBy: filters.sort ?? (filters.q ? 'relevance' : 'newest'),
      limit: PRODUCTS_PER_PAGE,
      page: filters.page,
      locale,
      clampPage: true,
    });
    const ratings = await getApprovedProductRatings(
      prisma.review,
      products.map(product => product.id)
    );

    return {
      pagination,
      similar,
      products: products.map(product => ({
        id: product.id,
        title: product.title,
        slug: product.slug,
        description: product.description,
        priceToman: product.priceToman,
        stock: product.stock,
        images: product.images.map(image => ({
          url: image.url,
          alt: image.alt ?? undefined,
        })),
        seller: {
          handle: product.seller.handle,
          displayName: product.seller.displayName,
          shopName: product.seller.shopName,
          verified: product.seller.verified,
        },
        rating: ratings.get(product.id),
      })),
    };
  } catch {
    console.error('Could not load Explore results');
    return null;
  }
}

export async function generateMetadata(props: PageProps) {
  const { locale, filters, t, categoryName } = await getExploreContext(props);
  const { q, category } = filters;
  let title = t('title');
  let description = t('description');

  if (q && category) {
    title = t('metadata.searchCategoryTitle', {
      query: q,
      category: categoryName,
    });
    description = t('metadata.searchCategoryDescription', {
      query: q,
      category: categoryName,
    });
  } else if (q) {
    title = t('searchResultsFor', { query: q });
    description = t('metadata.searchDescription', { query: q });
  } else if (category) {
    title = t('metadata.categoryTitle', { category: categoryName });
    description = t('metadata.categoryDescription', { category: categoryName });
  }

  const canonicalUrl = `https://www.kiarakraft.com/${locale}/explore`;
  return {
    metadataBase: new URL('https://www.kiarakraft.com'),
    title,
    description,
    alternates: {
      canonical: canonicalUrl,
      languages: {
        'fa-IR': 'https://www.kiarakraft.com/fa/explore',
        'en-US': 'https://www.kiarakraft.com/en/explore',
      },
    },
    openGraph: {
      title,
      description,
      type: 'website',
      url: canonicalUrl,
      locale: locale === 'fa' ? 'fa_IR' : 'en_US',
      alternateLocale: locale === 'fa' ? 'en_US' : 'fa_IR',
    },
    twitter: {
      card: 'summary_large_image',
      title,
      description,
    },
  };
}

export default async function ExplorePage(props: PageProps) {
  const { locale, filters, t, tCategories, category, categoryName } =
    await getExploreContext(props);
  const result =
    category === undefined
      ? null
      : await getSearchResults(locale, filters, category?.id);
  const { q, minPrice, maxPrice, verified } = filters;
  const heading = q
    ? t('searchResultsFor', { query: q })
    : filters.category
      ? categoryName
      : t('title');
  if (!result) {
    return (
      <div className="mx-auto max-w-page space-y-4 px-gutter py-8">
        <h1 className="text-display font-extrabold whitespace-pre-wrap wrap-anywhere">
          {heading}
        </h1>
        <SearchError />
      </div>
    );
  }
  const { products, pagination, similar } = result;
  const categories = [
    { slug: undefined, name: t('filters.allCategories') },
    ...CATEGORIES.map(slug => ({ slug, name: tCategories(slug) })),
  ];
  const activeFilters: { key: keyof ExploreParams; label: string }[] = [];
  if (q) activeFilters.push({ key: 'q', label: q });
  if (filters.category)
    activeFilters.push({ key: 'category', label: categoryName });
  if (minPrice !== undefined) {
    activeFilters.push({
      key: 'minPrice',
      label: t('priceFrom', { price: minPrice }),
    });
  }
  if (maxPrice !== undefined) {
    activeFilters.push({
      key: 'maxPrice',
      label: t('priceTo', { price: maxPrice }),
    });
  }
  if (verified)
    activeFilters.push({ key: 'verified', label: t('filters.verifiedOnly') });
  const clearFilters = (
    <Link
      href={`/${locale}/explore`}
      prefetch={false}
      className="inline-flex min-h-control items-center rounded-control px-2 text-caption font-semibold text-primary underline underline-offset-4 hover:text-primary-hover"
    >
      {t('clearFilters')}
    </Link>
  );

  return (
    <div className="mx-auto max-w-page px-gutter pt-8 pb-12 lg:pt-12 lg:pb-16">
      <h1 className="text-display font-extrabold whitespace-pre-wrap wrap-anywhere">
        {heading}
      </h1>
      <p className="mt-1 text-reading text-muted-foreground" role="status">
        {similar && (
          <span className="block font-semibold text-foreground wrap-anywhere">
            {t('similarResults')}
          </span>
        )}
        {t('resultsCount', { count: pagination.total })}
      </p>

      <nav aria-label={t('categoryNavigation')} className="my-4 lg:my-5">
        <ul
          role="list"
          className="-mx-1.5 flex gap-2 overflow-x-auto px-1.5 py-1.5 lg:flex-wrap lg:overflow-visible"
        >
          {categories.map(({ slug, name }) => (
            <li key={slug ?? 'all'} className="shrink-0">
              <Link
                href={exploreHref(locale, filters, { category: slug })}
                prefetch={false}
                aria-current={filters.category === slug ? 'true' : undefined}
                className="inline-flex min-h-control items-center rounded-full border border-input bg-card px-4 text-caption font-semibold whitespace-nowrap hover:bg-accent aria-[current=true]:border-primary aria-[current=true]:bg-primary aria-[current=true]:text-primary-foreground"
              >
                {name}
              </Link>
            </li>
          ))}
        </ul>
      </nav>

      <ExploreFilters filters={filters} locale={locale} />

      {activeFilters.length > 0 && (
        <ul
          role="list"
          aria-label={t('activeFilters')}
          className="mt-4 flex flex-wrap items-center gap-2"
        >
          {activeFilters.map(({ key, label }) => (
            <li key={key} className="min-w-0 max-w-full">
              <Link
                href={exploreHref(locale, filters, { [key]: undefined })}
                prefetch={false}
                aria-label={t('removeFilter', { filter: label })}
                className="inline-flex min-h-control max-w-full items-center gap-2 rounded-full border border-input bg-card px-3 py-1 text-caption hover:bg-accent"
              >
                <bdi className="min-w-0 whitespace-pre-wrap wrap-anywhere">
                  {label}
                </bdi>
                <X className="size-4 shrink-0" aria-hidden="true" />
              </Link>
            </li>
          ))}
          {products.length > 0 && <li>{clearFilters}</li>}
        </ul>
      )}

      {products.length ? (
        <>
          <div className="mt-6 grid grid-cols-pair gap-3 lg:grid-cols-4 lg:gap-5.5">
            {products.map((product, index) => (
              <ProductCard
                key={product.id}
                product={product}
                compact
                priority={index < 4}
                sizes="(min-width: 77.5rem) 284px, (min-width: 64rem) calc(25vw - 26.5px), calc(50vw - 26px)"
              />
            ))}
          </div>
          <ExplorePagination
            currentPage={pagination.page}
            totalPages={pagination.pages}
            pageHref={page => exploreHref(locale, filters, { page })}
            locale={locale}
          />
        </>
      ) : (
        <div className="mt-6 rounded-panel border bg-card px-4 py-8 text-center">
          <p className="text-reading font-semibold">
            {q ? t('noSearchResults') : t('noResults')}
          </p>
          {activeFilters.length > 0 && (
            <div className="mt-1">{clearFilters}</div>
          )}
        </div>
      )}
    </div>
  );
}
