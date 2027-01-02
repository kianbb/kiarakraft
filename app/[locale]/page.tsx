import { getTranslations, setRequestLocale } from 'next-intl/server';
import Link from 'next/link';
import Image from 'next/image';
import { Button } from '@/components/ui/button';
import { ProductCard } from '@/components/products/ProductCard';
import { Metadata } from 'next';
import { searchProducts } from '@/lib/search';
import { CATEGORY_IMAGES } from '@/lib/assets';
import { RETURN_WINDOW_DAYS } from '@/lib/return-eligibility';
import { prisma } from '@/lib/prisma';
import { getApprovedProductRatings } from '@/lib/product-ratings';
import {
  OrganizationJsonLd,
  WebSiteJsonLd,
  BreadcrumbJsonLd,
} from '@/components/seo/JsonLd';

// Pre-render both locales for the dynamic [locale] segment to ensure correct SSG per-locale
export const dynamicParams = false;
// Refresh featured products and their approved ratings after the initial render.
export const revalidate = 60;
export function generateStaticParams() {
  return [{ locale: 'fa' }, { locale: 'en' }];
}

export async function generateMetadata({
  params,
}: {
  params: Promise<{ locale: string }>;
}): Promise<Metadata> {
  const { locale } = await params;
  setRequestLocale(locale);
  const isRTL = locale === 'fa';

  return {
    title: isRTL
      ? 'خانه | کیارا کرفت - بازار دست‌سازهای ایرانی'
      : 'Home | Kiara Kraft - Iranian Handmade Marketplace',
    description: isRTL
      ? 'محصولات منحصر به فرد دست‌ساز ایرانی را کشف کنید. از صنایع دستی سنتی تا هنرهای مدرن. از هنرمندان محلی حمایت کنید.'
      : 'Discover unique Iranian handcrafted products. From traditional crafts to modern artistry. Support local artisans.',
    alternates: {
      canonical: `/${locale}`,
      languages: {
        fa: '/fa',
        en: '/en',
      },
    },
    openGraph: {
      title: isRTL
        ? 'کیارا کرفت - بازار دست‌سازهای ایرانی'
        : 'Kiara Kraft - Iranian Handmade Marketplace',
      description: isRTL
        ? 'محصولات منحصر به فرد دست‌ساز ایرانی را کشف کنید'
        : 'Discover unique Iranian handcrafted products',
      url: `/${locale}`,
      locale: isRTL ? 'fa_IR' : 'en_US',
    },
  };
}

// Fetch real featured products from database
async function getFeaturedProducts(locale: string) {
  try {
    const results = await searchProducts({
      sortBy: 'newest',
      inStockFirst: true,
      limit: 4, // Show 4 featured products
      locale,
    });
    const ratings = await getApprovedProductRatings(
      prisma.review,
      results.products.map(product => product.id)
    );
    return results.products.map(product => ({
      id: product.id,
      title: product.title,
      slug: product.slug,
      description: product.description,
      priceToman: product.priceToman,
      stock: product.stock,
      rating: ratings.get(product.id),
      images: product.images.map(img => ({
        url: img.url,
        alt: img.alt || product.title,
      })),
      seller: {
        handle: product.seller.handle,
        displayName: product.seller.displayName,
        shopName: product.seller.shopName,
        verified: product.seller.verified,
      },
    }));
  } catch (error) {
    console.error('Error fetching featured products:', error);
    // Return empty array if there's an error
    return [];
  }
}

export default async function Home({
  params,
}: {
  params: Promise<{ locale: string }>;
}) {
  const { locale } = await params;
  setRequestLocale(locale);
  const [t, tCategories, tNav, featuredProducts] = await Promise.all([
    getTranslations({ locale, namespace: 'home' }),
    getTranslations({ locale, namespace: 'categories' }),
    getTranslations({ locale, namespace: 'navigation' }),
    getFeaturedProducts(locale),
  ]);
  const exploreHref = `/${locale}/explore`;

  return (
    <>
      <OrganizationJsonLd locale={locale} />
      <WebSiteJsonLd locale={locale} />
      <BreadcrumbJsonLd
        items={[
          {
            name: tNav('home'),
            url: `https://www.kiarakraft.com/${locale}`,
            position: 1,
          },
        ]}
      />

      <section className="bg-muted" aria-labelledby="hero-title">
        <div className="mx-auto grid max-w-page lg:grid-cols-[minmax(0,1.05fr)_minmax(0,0.95fr)] lg:items-center lg:gap-10 lg:px-gutter">
          <div className="px-gutter pt-7 pb-9 lg:col-start-1 lg:row-start-1 lg:px-0 lg:py-16">
            <h1
              id="hero-title"
              className="text-display font-extrabold text-balance"
            >
              {t('hero.heading')}
            </h1>
            <p className="mt-3.5 mb-7 max-w-[32em] text-intro text-muted-foreground">
              {t('hero.tagline')}
            </p>
            <div className="flex flex-wrap gap-3">
              <Button asChild className="min-h-[46px] px-5.5">
                <Link href={exploreHref} prefetch={false}>
                  {t('hero.cta')}
                </Link>
              </Button>
              <Button
                asChild
                variant="outline"
                className="min-h-[46px] border-primary px-5.5 text-primary hover:text-primary-hover"
              >
                <Link href={`/${locale}/sell`} prefetch={false}>
                  {tNav('sellOnKiaraKraft')}
                </Link>
              </Button>
            </div>
          </div>
          <div className="relative row-start-1 h-[300px] lg:col-start-2 lg:h-full lg:min-h-[480px]">
            <Image
              src={CATEGORY_IMAGES.ceramics}
              alt={t('hero.imageAlt')}
              fill
              className="object-cover object-[50%_45%]"
              sizes="(min-width: 77.5rem) 551px, (min-width: 64rem) calc(47.5vw - 38px), 100vw"
              loading="eager"
              fetchPriority="high"
              quality={85}
            />
          </div>
        </div>
      </section>

      <section
        className="mx-auto max-w-page px-gutter py-10 lg:py-14"
        aria-labelledby="category-title"
      >
        <h2
          id="category-title"
          className="mb-4 text-section font-extrabold lg:mb-5"
        >
          {t('featured.categories')}
        </h2>
        <ul
          role="list"
          className="-mx-gutter grid snap-x snap-proximity auto-cols-[38%] grid-flow-col gap-3 overflow-x-auto scroll-px-gutter px-gutter py-1.5 lg:mx-0 lg:snap-none lg:grid-flow-row lg:grid-cols-5 lg:gap-4.5 lg:overflow-visible lg:px-0"
        >
          {Object.entries(CATEGORY_IMAGES).map(([slug, image]) => (
            <li key={slug} className="min-w-0 snap-start">
              <Link
                href={`${exploreHref}?category=${slug}`}
                prefetch={false}
                className="group block rounded-panel text-center font-bold"
              >
                <div className="relative aspect-square overflow-hidden rounded-panel bg-muted">
                  <Image
                    src={image}
                    alt=""
                    fill
                    className="object-cover motion-safe:transition-transform motion-safe:group-hover:scale-105"
                    sizes="(min-width: 77.5rem) 226px, (min-width: 64rem) calc(20vw - 22.4px), calc(38vw - 15.2px)"
                    quality={85}
                  />
                </div>
                <span className="block pt-2.5 group-hover:text-primary">
                  {tCategories(slug)}
                </span>
              </Link>
            </li>
          ))}
        </ul>
      </section>

      <section
        className="bg-muted py-10 lg:py-14"
        aria-labelledby="featured-title"
      >
        <div className="mx-auto max-w-page px-gutter">
          <div className="mb-4 flex flex-wrap items-baseline justify-between gap-x-4 lg:mb-6">
            <h2 id="featured-title" className="text-section font-extrabold">
              {t('featured.products')}
            </h2>
            <Link
              href={exploreHref}
              prefetch={false}
              className="inline-flex min-h-control items-center rounded-sm text-caption font-semibold text-primary underline underline-offset-4 hover:text-primary-hover"
            >
              {t('viewAllProducts')}
            </Link>
          </div>
          {featuredProducts.length > 0 ? (
            <div className="grid grid-cols-pair gap-3 lg:grid-cols-4 lg:gap-5.5">
              {featuredProducts.map(product => (
                <ProductCard
                  key={product.id}
                  product={product}
                  compact
                  sizes="(min-width: 77.5rem) 282px, (min-width: 64rem) calc(25vw - 28.5px), calc(50vw - 28px)"
                />
              ))}
            </div>
          ) : (
            <p className="rounded-panel border bg-card px-4 py-10 text-center text-muted-foreground">
              {t('noFeaturedProducts')}
            </p>
          )}
        </div>
      </section>

      <ul
        role="list"
        className="mx-auto grid max-w-page gap-5 px-gutter py-10 lg:grid-cols-3 lg:gap-7 lg:py-14"
      >
        <li className="border-t-[3px] border-gold pt-3.5">
          <strong className="text-intro">{t('trust.maker.title')}</strong>
          <p className="mt-0.5 text-muted-foreground">
            {t('trust.maker.detail')}
          </p>
        </li>
        <li className="border-t-[3px] border-gold pt-3.5">
          <strong className="text-intro">{t('trust.shipping.title')}</strong>
          <p className="mt-0.5 text-muted-foreground">
            {t('trust.shipping.detail')}
          </p>
        </li>
        <li className="border-t-[3px] border-gold pt-3.5">
          <strong className="text-intro">
            {t('trust.returns.title', { days: RETURN_WINDOW_DAYS })}
          </strong>
          <p className="mt-0.5 text-muted-foreground">
            {t('trust.returns.detail')}
          </p>
        </li>
      </ul>
    </>
  );
}
