import { cache } from 'react';
import type { Metadata } from 'next';
import Image from 'next/image';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { getTranslations, setRequestLocale } from 'next-intl/server';
import { MapPin } from 'lucide-react';
import { ExplorePagination } from '@/components/explore/ExplorePagination';
import { ProductCard } from '@/components/products/ProductCard';
import { Button } from '@/components/ui/button';
import { VerifiedBadge } from '@/components/ui/verified-badge';
import { prisma } from '@/lib/db';
import { parsePageParam, type ExploreSearchParams } from '@/lib/explore-params';
import { contentLang, makerName } from '@/lib/persian-text';
import { getApprovedProductRatings } from '@/lib/product-ratings';
import { publicProductWhere } from '@/lib/public-product';
import { shopPicture } from '@/lib/shop-picture';
import { shopWebsiteUrl } from '@/lib/shop-website';

interface ShopPageProps {
  params: Promise<{ locale: string; handle: string }>;
  searchParams: Promise<ExploreSearchParams>;
}

const PAGE_SIZE = 20;

const readShop = cache(
  (handle: string, requestedPage: number, locale: string) =>
    prisma.$transaction(
      async tx => {
        const seller = await tx.sellerProfile.findUnique({
          where: { handle, verified: true },
          select: {
            handle: true,
            shopName: true,
            displayName: true,
            bio: true,
            city: true,
            province: true,
            website: true,
            avatarUrl: true,
            bannerUrl: true,
            verified: true,
            createdAt: true,
            _count: { select: { products: { where: publicProductWhere } } },
          },
        });
        if (!seller) return null;

        const count = seller._count.products;
        const totalPages = Math.ceil(count / PAGE_SIZE);
        const currentPage = Math.min(requestedPage, Math.max(1, totalPages));
        const products = count
          ? await tx.product.findMany({
              where: {
                ...publicProductWhere,
                seller: { handle, verified: true },
              },
              select: {
                id: true,
                title: true,
                slug: true,
                priceToman: true,
                stock: true,
                images: {
                  orderBy: { sortOrder: 'asc' },
                  select: { url: true },
                  take: 1,
                },
                translations: { where: { locale }, select: { title: true } },
              },
              orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
              skip: (currentPage - 1) * PAGE_SIZE,
              take: PAGE_SIZE,
            })
          : [];

        return {
          seller,
          count,
          totalPages,
          currentPage,
          products,
          name: makerName(
            seller,
            locale,
            seller.shopName.trim() || seller.displayName.trim() || handle
          ),
          banner: shopPicture(seller.bannerUrl),
          avatar: shopPicture(seller.avatarUrl),
        };
      },
      { isolationLevel: 'RepeatableRead' }
    )
);

async function getShopContext({ params, searchParams }: ShopPageProps) {
  const [{ locale, handle }, { page }] = await Promise.all([
    params,
    searchParams,
  ]);
  setRequestLocale(locale);
  const [shop, t] = await Promise.all([
    readShop(handle, parsePageParam(page), locale),
    getTranslations({ locale, namespace: 'shop' }),
  ]);
  return { locale, shop, t };
}

export async function generateMetadata(
  props: ShopPageProps
): Promise<Metadata> {
  const { locale, shop, t } = await getShopContext(props);
  if (!shop) {
    return {
      title: t('notFound.title'),
      description: t('notFound.description'),
      robots: { index: false, follow: false },
    };
  }

  const title = t('metadata.title', { name: shop.name });
  const description = t('metadata.description', { name: shop.name });
  const base = 'https://www.kiarakraft.com';
  const handle = encodeURIComponent(shop.seller.handle);
  const canonical = `${base}/${locale}/shop/${handle}`;
  const image = shop.banner || shop.avatar;

  return {
    title,
    description,
    alternates: {
      canonical,
      languages: {
        'fa-IR': `${base}/fa/shop/${handle}`,
        'en-US': `${base}/en/shop/${handle}`,
      },
    },
    openGraph: {
      title,
      description,
      url: canonical,
      type: 'website',
      images: image ? [image] : [],
    },
    twitter: {
      card: image ? 'summary_large_image' : 'summary',
      title,
      description,
      images: image ? [image] : [],
    },
  };
}

export default async function ShopPage(props: ShopPageProps) {
  const { locale, shop, t } = await getShopContext(props);
  if (!shop) notFound();

  const { seller, name, banner, avatar, count, products } = shop;
  const { handle, shopName, displayName, verified } = seller;
  const shopHref = `/${locale}/shop/${encodeURIComponent(handle)}`;
  const exploreHref = `/${locale}/explore`;
  const website = shopWebsiteUrl(seller.website);
  const places = [seller.city?.trim(), seller.province?.trim()].filter(
    (place): place is string => Boolean(place)
  );
  if (
    places.length === 2 &&
    places[0].localeCompare(places[1], locale, { sensitivity: 'accent' }) === 0
  ) {
    places.pop();
  }
  const placeParts = new Intl.ListFormat(locale, {
    type: 'unit',
    style: 'short',
  }).formatToParts(places);
  const sinceParts = new Intl.DateTimeFormat(
    locale === 'fa' ? 'fa-IR-u-ca-persian-nu-arabext' : 'en-US',
    { month: 'long', year: 'numeric', timeZone: 'Asia/Tehran' }
  ).formatToParts(seller.createdAt);
  // Intl puts the Persian year first; people write the month first.
  const since = (['month', 'year'] as const)
    .map(type => sinceParts.find(part => part.type === type)?.value)
    .join(' ');
  const ratings = await getApprovedProductRatings(
    prisma.review,
    products.map(product => product.id)
  );

  return (
    <div className="mx-auto max-w-page px-gutter pt-8 pb-12 lg:pt-12 lg:pb-16">
      <header className="rounded-panel border bg-muted">
        {banner && (
          <div className="relative aspect-[3/1] overflow-hidden rounded-t-panel">
            <Image
              src={banner}
              alt=""
              fill
              className="object-cover"
              sizes="(min-width: 77.5rem) 1200px, calc(100vw - 2.5rem)"
              loading="eager"
            />
          </div>
        )}

        <div className="space-y-4 p-4 sm:p-6 lg:p-8">
          <div className="flex flex-wrap items-center gap-4">
            <div className="relative grid size-16 shrink-0 place-items-center overflow-hidden rounded-full bg-card text-section font-extrabold text-primary sm:size-20">
              {avatar ? (
                <Image
                  src={avatar}
                  alt=""
                  fill
                  className="object-cover"
                  sizes="(min-width: 40rem) 80px, 64px"
                  loading="eager"
                />
              ) : (
                <span aria-hidden="true">{Array.from(name)[0]}</span>
              )}
            </div>
            <div className="min-w-0 basis-44 grow space-y-1">
              <h1
                className="text-display font-extrabold wrap-anywhere"
                lang={contentLang(name, locale)}
              >
                <bdi>{name}</bdi>
              </h1>
              <div className="flex flex-wrap items-center gap-x-3 gap-y-2 text-caption">
                <bdi
                  dir="ltr"
                  className="min-w-0 wrap-anywhere text-muted-foreground"
                >
                  @{handle}
                </bdi>
                {verified && (
                  <span className="inline-flex min-w-0 items-center gap-1.5 rounded-full bg-success-surface px-2.5 py-1 font-semibold text-success">
                    <span aria-hidden="true" className="flex shrink-0">
                      <VerifiedBadge
                        verified
                        size="sm"
                        variant="compact"
                        className="text-success"
                      />
                    </span>
                    <span className="min-w-0 wrap-anywhere">
                      {t('verified')}
                    </span>
                  </span>
                )}
              </div>
            </div>
          </div>

          {seller.bio?.trim() && (
            <p
              className="max-w-[65ch] text-reading wrap-anywhere whitespace-pre-wrap"
              dir="auto"
              lang={contentLang(seller.bio, locale)}
            >
              {seller.bio}
            </p>
          )}

          <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-caption wrap-anywhere text-muted-foreground">
            {places.length > 0 && (
              <p className="flex min-w-0 items-baseline gap-1.5">
                <MapPin
                  className="size-4 shrink-0 self-center"
                  aria-hidden="true"
                />
                <span>
                  {placeParts.map(({ type, value }, index) =>
                    type === 'element' ? (
                      <bdi key={index} lang={contentLang(value, locale)}>
                        {value}
                      </bdi>
                    ) : (
                      value
                    )
                  )}
                </span>
              </p>
            )}
            <p>{t('productCount', { count })}</p>
            <p>
              {t.rich('since', {
                month: since,
                date: chunks => (
                  <time dateTime={seller.createdAt.toISOString()}>
                    {chunks}
                  </time>
                ),
              })}
            </p>
            {website && (
              <a
                href={website}
                rel="noreferrer"
                className="inline-flex min-h-control items-center rounded-sm font-semibold text-primary underline underline-offset-4 hover:text-primary-hover"
              >
                {t('website')}
              </a>
            )}
          </div>
        </div>
      </header>

      <section aria-labelledby="shop-products" className="mt-8 lg:mt-12">
        <h2
          id="shop-products"
          className="mb-4 text-section font-extrabold lg:mb-6"
        >
          {t('products')}
        </h2>
        {products.length ? (
          <>
            <div className="grid grid-cols-pair gap-3 lg:grid-cols-4 lg:gap-5.5">
              {products.map(({ translations, ...product }, index) => (
                <ProductCard
                  key={product.id}
                  product={{
                    ...product,
                    title: translations[0]?.title || product.title,
                    description: '',
                    seller: { handle, shopName, displayName, verified },
                    rating: ratings.get(product.id),
                  }}
                  compact
                  priority={index < 4}
                  sizes="(min-width: 77.5rem) 284px, (min-width: 64rem) calc(25vw - 26.5px), calc(50vw - 26px)"
                />
              ))}
            </div>
            <ExplorePagination
              currentPage={shop.currentPage}
              totalPages={shop.totalPages}
              pageHref={page =>
                page === 1 ? shopHref : `${shopHref}?page=${page}`
              }
              locale={locale}
            />
          </>
        ) : (
          <div className="space-y-3 rounded-panel border bg-card px-4 py-8 text-center">
            <p className="text-reading font-semibold">{t('empty')}</p>
            <Button asChild>
              <Link href={exploreHref} prefetch={false}>
                {t('browse')}
              </Link>
            </Button>
          </div>
        )}
      </section>
    </div>
  );
}
