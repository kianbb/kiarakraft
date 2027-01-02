import type { Prisma } from '@prisma/client';
import { notFound } from 'next/navigation';
import { getTranslations, setRequestLocale } from 'next-intl/server';
import Link from 'next/link';
import { db } from '@/lib/db';
import { publicProductWhere, publicProductSelect } from '@/lib/public-product';
import { getApprovedProductRatings } from '@/lib/product-ratings';
import {
  contentLang,
  englishProductTitle,
  mainlyPersian,
  makerName,
  untranslatedEnglish,
} from '@/lib/persian-text';
import {
  savedTranslationsOnly,
  translateProductFields,
} from '@/lib/translator';
import { Badge } from '@/components/ui/badge';
import { ProductGallery } from '@/components/products/ProductGallery';
import { ProductFacts } from '@/components/products/ProductFacts';
import { ProductCard } from '@/components/products/ProductCard';
import { ProductRating } from '@/components/products/ProductRating';
import { RatingStars } from '@/components/products/RatingStars';
import { AddToCartButton } from '@/components/products/AddToCartButton';
import { PriceWithFx } from '@/components/ui/price-with-fx';
import { VerifiedBadge } from '@/components/ui/verified-badge';
import { ProductJsonLd, BreadcrumbJsonLd } from '@/components/seo/JsonLd';
import { ChevronRight, Store } from 'lucide-react';
import { WishlistButton } from '@/components/wishlist/WishlistButton';
import { ProductViewTracker } from '@/components/analytics/ProductViewTracker';
import { FirstPartyProductView } from '@/components/analytics/FirstPartyProductView';
import { SHIPPING_METHODS, SHIPPING_PRICES } from '@/lib/shipping';
import { RETURN_WINDOW_DAYS } from '@/lib/return-eligibility';
import type { Metadata } from 'next';

const deliveryFrom = Math.min(
  ...SHIPPING_METHODS.filter(method => method !== 'PICKUP').map(
    method => SHIPPING_PRICES[method]
  )
);

// Revalidate pages periodically to pick up product changes
export const revalidate = 60;
// Allow dynamic params so new products work without rebuilding
export const dynamicParams = true;

export async function generateStaticParams() {
  // Skip static generation if DATABASE_URL is not available (e.g., CI without secrets)
  if (!process.env.DATABASE_URL) {
    console.warn('DATABASE_URL not set, skipping static params generation');
    return [];
  }

  try {
    const products = await db.product.findMany({
      where: publicProductWhere,
      select: { slug: true },
    });
    const locales: Array<'fa' | 'en'> = ['fa', 'en'];
    return products.flatMap(p =>
      locales.map(locale => ({ slug: p.slug, locale }))
    );
  } catch (error) {
    console.warn('Database unavailable during static generation:', error);
    // Return empty array - pages will be generated dynamically at request time
    return [];
  }
}

type Locale = 'fa' | 'en';
type Params = Promise<{ locale: Locale; slug: string }>;

export async function generateMetadata({
  params,
}: {
  params: Params;
}): Promise<Metadata> {
  const { locale, slug } = await params;
  setRequestLocale(locale);

  const [p, tProduct, tHome] = await Promise.all([
    db.product.findFirst({
      where: { slug, ...publicProductWhere },
      select: {
        title: true,
        description: true,
        images: {
          orderBy: publicProductSelect.images.orderBy,
          select: { url: true },
          take: 1,
        },
        translations:
          locale === 'en' ? publicProductSelect.translations : false,
      },
    }),
    getTranslations({ locale, namespace: 'product' }),
    // For demo products, use homepage translations to localize name/description in EN
    getTranslations({ locale, namespace: 'home' }),
  ]);

  // If product does not exist, avoid throwing notFound() here to prevent potential soft 404s.
  // The page component below will throw notFound() and ensure a proper 404 status.
  if (!p) {
    return {
      title: tProduct('notFound'),
      description: tProduct('notFoundDescription'),
      robots: { index: false, follow: false },
    };
  }

  // Localize demo products that were seeded in Persian-only
  let title = p?.title ?? tProduct('notFound');
  let description = p?.description ?? tProduct('notFoundDescription');
  if (locale === 'en') {
    const saved = p.translations?.find(row => row.locale === 'en');
    if (saved) {
      title = saved.title;
      description = mainlyPersian(saved.description)
        ? tHome('hero.description')
        : saved.description;
    } else if (slug === 'handmade-ceramic-bowl') {
      title = tHome('sampleProducts.ceramicBowl.title');
      description = tHome('sampleProducts.ceramicBowl.description');
    } else if (slug === 'silver-turquoise-necklace') {
      title = tHome('sampleProducts.silverNecklace.title');
      description = tHome('sampleProducts.silverNecklace.description');
    } else {
      // Final guard: if text still appears Persian, keep the original instead of generating generic names
      const hasFa = (s?: string) => /[\u0600-\u06FF]/.test(s || '');
      // Don't modify the title if it contains Persian - better to show Persian than "Product xyz"
      if (hasFa(description)) {
        description = tHome('hero.description');
      }
    }
  }
  const base = 'https://www.kiarakraft.com';
  const path = `/${locale}/product/${slug}`;
  return {
    title,
    description,
    alternates: {
      canonical: `${base}${path}`,
      languages: {
        'fa-IR': `${base}/fa/product/${slug}`,
        'en-US': `${base}/en/product/${slug}`,
      },
    },
    openGraph: {
      title,
      description,
      type: 'website',
      images: p?.images?.[0]?.url ? [p.images?.[0]?.url] : [],
    },
  };
}

async function localizeProduct(
  product: {
    slug: string;
    title: string;
    description: string;
    translations: { locale: string; title: string; description: string }[];
  },
  locale: Locale,
  tHome: Awaited<ReturnType<typeof getTranslations<'home'>>>
) {
  if (locale === 'fa') {
    return { title: product.title, description: product.description };
  }

  const saved = product.translations.find(row => row.locale === 'en');
  let title = saved?.title;
  let description = saved?.description;
  const hasPersian = (text: string) => /[\u0600-\u06FF]/.test(text);
  if (
    !savedTranslationsOnly &&
    (!title || !description) &&
    (hasPersian(product.title) || hasPersian(product.description))
  ) {
    try {
      const en = await translateProductFields(
        { title: product.title, description: product.description },
        'fa',
        'en'
      );
      title = title || en.title;
      description = description || en.description;
    } catch {
      // Keep the existing fallback when the translator is unavailable.
    }
  }

  const useSaved = savedTranslationsOnly && Boolean(saved);
  if (!saved && product.slug === 'handmade-ceramic-bowl') {
    return {
      title: tHome('sampleProducts.ceramicBowl.title'),
      description: tHome('sampleProducts.ceramicBowl.description'),
    };
  }
  if (!saved && product.slug === 'silver-turquoise-necklace') {
    return {
      title: tHome('sampleProducts.silverNecklace.title'),
      description: tHome('sampleProducts.silverNecklace.description'),
    };
  }

  title ??= product.title;
  description ??= product.description;
  // Saved English copy may include Persian craft terms.
  return {
    title: englishProductTitle(product.slug, title, useSaved),
    description: untranslatedEnglish(description, useSaved) ? '' : description,
  };
}

async function relatedProducts(
  tx: Prisma.TransactionClient,
  productId: string,
  categoryId: string,
  locale: string
) {
  const read = (available: boolean, take: number) =>
    tx.product.findMany({
      where: {
        ...publicProductWhere,
        categoryId,
        stock: available ? { gt: 0 } : { lte: 0 },
        id: { not: productId },
      },
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      take,
      select: {
        id: true,
        title: true,
        slug: true,
        description: true,
        priceToman: true,
        stock: true,
        seller: {
          select: {
            displayName: true,
            shopName: true,
            handle: true,
            verified: true,
          },
        },
        images: {
          orderBy: publicProductSelect.images.orderBy,
          take: 1,
          select: { url: true, alt: true },
        },
        translations: {
          where: { locale },
          select: { title: true, description: true },
        },
      },
    });
  const available = await read(true, 4);
  if (available.length === 4) return available;
  return available.concat(await read(false, 4 - available.length));
}

export default async function Page({ params }: { params: Params }) {
  const { locale, slug } = await params;
  setRequestLocale(locale);

  // Prisma can fetch relations separately. Read approval and facts together
  // so a concurrent seller edit cannot expose an unreviewed revision.
  const { product, related } = await db.$transaction(
    async tx => {
      const product = await tx.product.findFirst({
        where: { slug, ...publicProductWhere },
        select: {
          ...publicProductSelect,
          attributes: { select: { key: true, value: true } },
        },
      });
      // A sale between the two stock groups must not duplicate a card.
      const related = product?.categoryId
        ? await relatedProducts(tx, product.id, product.categoryId, locale)
        : [];
      return { product, related };
    },
    { isolationLevel: 'RepeatableRead' }
  );
  if (!product) notFound();

  const [t, tCategories, tHome, tNav, tCommon, reviews] = await Promise.all([
    getTranslations({ locale, namespace: 'product' }),
    getTranslations({ locale, namespace: 'categories' }),
    getTranslations({ locale, namespace: 'home' }),
    getTranslations({ locale, namespace: 'navigation' }),
    getTranslations({ locale, namespace: 'common' }),
    db.review.findMany({
      where: { productId: product.id, status: 'APPROVED' },
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      take: 5,
      select: { rating: true, title: true, body: true, createdAt: true },
    }),
  ]);

  const [localized, ratings] = await Promise.all([
    localizeProduct(product, locale, tHome),
    getApprovedProductRatings(db.review, [
      product.id,
      ...related.map(item => item.id),
    ]),
  ]);
  const rating = ratings.get(product.id);
  const { title, description } = localized;
  const { category, seller } = product;
  const shop = makerName(
    seller,
    locale,
    seller.shopName.trim() || seller.displayName.trim() || seller.handle || ''
  );
  const region =
    locale === 'en' && seller.region === 'تهران' ? 'Tehran' : seller.region;
  // A maker may use one name for the shop and themselves. Show it once.
  const [firstFact, secondFact] = [
    ...new Set([seller.displayName.trim(), region]),
  ].filter((fact): fact is string => !!fact && fact !== shop);
  const categoryName =
    category &&
    (tCategories.has(category.slug)
      ? tCategories(category.slug)
      : category.name);

  const explore = `/${locale}/explore`;
  const breadcrumbs = [
    { name: tNav('home'), href: `/${locale}` },
    ...(category
      ? [
          {
            name: categoryName || t('category'),
            href: `${explore}?category=${encodeURIComponent(category.slug)}`,
          },
        ]
      : []),
    { name: title, href: `/${locale}/product/${slug}` },
  ];
  let tagValues = product.tags;
  if (tagValues && typeof tagValues === 'object' && !Array.isArray(tagValues)) {
    const translated = tagValues[locale];
    tagValues =
      Array.isArray(translated) && translated.length
        ? translated
        : (tagValues.fa ?? null);
  }
  const tagLabels = Array.isArray(tagValues)
    ? tagValues.flatMap(tag =>
        typeof tag === 'string' && tag.trim() ? [tag.replace(/_/g, ' ')] : []
      )
    : [];

  const dateFormat = new Intl.DateTimeFormat(
    locale === 'fa' ? 'fa-IR-u-ca-persian-nu-arabext' : 'en-US',
    {
      dateStyle: 'medium',
      timeZone: locale === 'fa' ? 'Asia/Tehran' : 'UTC',
    }
  );

  const wishlist = (
    <WishlistButton
      productId={product.id}
      initialIsInWishlist={false}
      variant="large"
      className="size-control min-h-11 min-w-11 border border-input bg-background text-foreground hover:bg-accent hover:text-primary"
      labels={{ add: t('addToWishlist'), remove: t('removeFromWishlist') }}
    />
  );

  return (
    <>
      <ProductViewTracker slug={slug} locale={locale} />
      <FirstPartyProductView productId={product.id} locale={locale} />
      <ProductJsonLd
        product={{
          title,
          description,
          priceToman: product.priceToman,
          images: product.images.map(({ url, alt }) => ({
            url,
            alt: alt || undefined,
          })),
          seller: { displayName: seller.displayName, handle: seller.handle! },
          ratingAvg: rating?.average ?? 0,
          ratingCount: rating?.count ?? 0,
          slug: product.slug,
        }}
        locale={locale}
      />
      <BreadcrumbJsonLd
        items={breadcrumbs.map(({ name, href }, index) => ({
          name,
          url: `https://www.kiarakraft.com${href}`,
          position: index + 1,
        }))}
      />

      <div className="mx-auto max-w-page px-gutter py-8 lg:py-14">
        <nav
          aria-label={t('breadcrumb')}
          className="mb-4 text-caption text-muted-foreground"
        >
          <ol role="list" className="flex flex-wrap items-center gap-x-2">
            {breadcrumbs.map(({ name, href }, index) => (
              <li
                key={href}
                className="flex min-w-0 items-center gap-2 wrap-anywhere"
              >
                {index > 0 && (
                  <ChevronRight
                    className="size-4 shrink-0 rtl:rotate-180"
                    aria-hidden="true"
                  />
                )}
                {index === breadcrumbs.length - 1 ? (
                  <span aria-current="page" dir="auto">
                    {name}
                  </span>
                ) : (
                  <Link
                    href={href}
                    className="inline-flex min-h-6 items-center rounded-sm underline underline-offset-4 hover:text-primary"
                    dir="auto"
                  >
                    {name}
                  </Link>
                )}
              </li>
            ))}
          </ol>
        </nav>

        <div className="grid items-start gap-5 lg:grid-cols-[minmax(0,1.05fr)_minmax(0,1fr)] lg:gap-11">
          <ProductGallery
            key={product.id}
            title={title}
            photos={product.images}
          />

          <div className="min-w-0 space-y-5">
            <div className="space-y-2">
              <h1
                className="text-[1.625rem] leading-(--leading-heading) font-extrabold wrap-anywhere lg:text-[2.125rem]"
                dir="auto"
              >
                {title}
              </h1>
              <div className="flex flex-wrap items-baseline gap-x-3 gap-y-2">
                <div className="min-w-0 text-section font-extrabold wrap-anywhere text-primary">
                  <PriceWithFx amount={product.priceToman} />
                </div>
                {product.stock > 0 ? (
                  <span className="text-caption font-medium text-muted-foreground">
                    {t('unitsInStock', { count: product.stock })}
                  </span>
                ) : (
                  <Badge variant="destructive">{t('outOfStock')}</Badge>
                )}
              </div>
              {rating && <ProductRating rating={rating} />}
            </div>

            <div className="flex items-start gap-3.5 rounded-panel border p-3.5">
              <Store
                className="mt-1 size-6 shrink-0 text-primary"
                aria-hidden="true"
              />
              <div className="min-w-0 space-y-0.5 wrap-anywhere">
                {seller.handle ? (
                  <Link
                    href={`/${locale}/shop/${seller.handle}`}
                    lang={contentLang(shop, locale)}
                    className="inline-flex min-h-6 items-center rounded-sm font-bold underline underline-offset-4 hover:text-primary"
                    dir="auto"
                  >
                    {shop}
                  </Link>
                ) : (
                  <p
                    className="font-bold"
                    dir="auto"
                    lang={contentLang(shop, locale)}
                  >
                    {shop}
                  </p>
                )}
                {firstFact && (
                  <p className="text-caption text-muted-foreground">
                    <bdi lang={contentLang(firstFact, locale)}>{firstFact}</bdi>
                    {secondFact && (
                      <>
                        {' '}
                        ·{' '}
                        <bdi lang={contentLang(secondFact, locale)}>
                          {secondFact}
                        </bdi>
                      </>
                    )}
                  </p>
                )}
                {seller.verified && (
                  <div className="flex items-center gap-1.5 text-caption text-success">
                    <div aria-hidden="true" className="flex shrink-0">
                      <VerifiedBadge
                        verified
                        size="sm"
                        variant="compact"
                        className="text-success"
                      />
                    </div>
                    {t('verifiedSeller')}
                  </div>
                )}
              </div>
            </div>

            {product.stock > 0 ? (
              <AddToCartButton
                key={product.id}
                product={{ id: product.id, slug, stock: product.stock }}
              >
                {wishlist}
              </AddToCartButton>
            ) : (
              wishlist
            )}

            {description && (
              <div>
                <h2 className="mb-2 text-intro font-bold">
                  {t('description')}
                </h2>
                <p
                  className="wrap-anywhere whitespace-pre-line text-muted-foreground"
                  dir="auto"
                >
                  {description}
                </p>
              </div>
            )}

            <ProductFacts attributes={product.attributes} locale={locale} />

            {tagLabels.length > 0 && (
              <ul
                role="list"
                aria-label={t('tags')}
                className="flex flex-wrap gap-2"
              >
                {[...new Set(tagLabels)].map(tag => (
                  <li key={tag} className="min-w-0">
                    <Link
                      href={`${explore}?q=${encodeURIComponent(tag)}`}
                      className="inline-flex min-h-6 items-center rounded-full bg-secondary px-2.5 py-1 text-caption font-medium wrap-anywhere hover:underline"
                      dir="auto"
                      lang={contentLang(tag, locale)}
                    >
                      {tag}
                    </Link>
                  </li>
                ))}
              </ul>
            )}

            <div className="space-y-1 rounded-panel bg-muted px-4.5 py-3.5 text-caption wrap-anywhere">
              <p>
                {t('shippingFrom', {
                  price: deliveryFrom,
                  currency: tCommon('currency'),
                })}
              </p>
              <p>{t('returnTerms', { days: RETURN_WINDOW_DAYS })}</p>
            </div>
          </div>
        </div>

        {reviews.length > 0 && (
          <section
            aria-labelledby="product-reviews"
            className="mt-10 border-t pt-7 lg:mt-14"
          >
            <h2
              id="product-reviews"
              className="mb-4 text-section font-extrabold"
            >
              {t('reviews')}
            </h2>
            <ul role="list" className="divide-y">
              {reviews.map((review, index) => (
                <li key={index} className="space-y-1 py-4 wrap-anywhere">
                  <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-caption text-muted-foreground">
                    <div className="flex flex-wrap items-center gap-2">
                      <div aria-hidden="true" className="inline-flex">
                        <RatingStars rating={review.rating} />
                      </div>
                      {t('reviewRating', { rating: review.rating })}
                    </div>
                    <time dateTime={review.createdAt.toISOString()}>
                      {dateFormat.format(review.createdAt)}
                    </time>
                  </div>
                  {review.title && (
                    <h3
                      className="font-bold"
                      dir="auto"
                      lang={contentLang(review.title, locale)}
                    >
                      {review.title}
                    </h3>
                  )}
                  {review.body && (
                    <p
                      className="whitespace-pre-line"
                      dir="auto"
                      lang={contentLang(review.body, locale)}
                    >
                      {review.body}
                    </p>
                  )}
                </li>
              ))}
            </ul>
          </section>
        )}
      </div>

      {related.length > 0 && (
        <section
          aria-labelledby="related-products"
          className="bg-muted py-10 lg:py-14"
        >
          <div className="mx-auto max-w-page px-gutter">
            <h2
              id="related-products"
              className="mb-4 text-section font-extrabold lg:mb-6"
            >
              {t('relatedProducts')}
            </h2>
            <div className="grid grid-cols-pair gap-3 lg:grid-cols-4 lg:gap-5.5">
              {related.map(({ translations, images, ...item }) => (
                <ProductCard
                  key={item.id}
                  product={{
                    ...item,
                    title: translations[0]?.title || item.title,
                    description:
                      translations[0]?.description || item.description,
                    images: images.map(({ url, alt }) => ({
                      url,
                      alt: alt || undefined,
                    })),
                    rating: ratings.get(item.id),
                  }}
                  compact
                  sizes="(min-width: 77.5rem) 282px, (min-width: 64rem) calc(25vw - 28.5px), calc(50vw - 28px)"
                />
              ))}
            </div>
          </div>
        </section>
      )}
    </>
  );
}
