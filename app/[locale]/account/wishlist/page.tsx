import type { Metadata } from 'next';
import Link from 'next/link';
import { getTranslations, setRequestLocale } from 'next-intl/server';
import { Heart } from 'lucide-react';
import { purchasePage, Thumbnail } from '@/components/checkout/PurchaseSummary';
import { ProductCard } from '@/components/products/ProductCard';
import { SameUser } from '@/components/SameUser';
import { Button } from '@/components/ui/button';
import { chooseLocale } from '@/i18n/request';
import { getUserWishlist } from '@/lib/actions/wishlist';
import { prisma } from '@/lib/db';
import { displayDigits } from '@/lib/digits';
import { contentLang } from '@/lib/persian-text';
import { getApprovedProductRatings } from '@/lib/product-ratings';
import { LoadError, RemoveItem } from './WishlistActions';

type WishlistPageProps = { params: Promise<{ locale: string }> };

export async function generateMetadata({
  params,
}: WishlistPageProps): Promise<Metadata> {
  const { locale } = await params;
  const t = await getTranslations({ locale, namespace: 'wishlist' });
  return { title: t('pageTitle'), description: t('pageDescription') };
}

export default async function WishlistPage({ params }: WishlistPageProps) {
  const locale = chooseLocale((await params).locale);
  setRequestLocale(locale);
  const t = await getTranslations({ locale, namespace: 'wishlist' });
  const cart = await getTranslations({ locale, namespace: 'cart' });
  const { userId, items } = await getUserWishlist(locale);
  const ratings =
    items &&
    (await getApprovedProductRatings(
      prisma.review,
      items.flatMap(item => (item.unavailable ? [] : [item.productId]))
    ).catch(() => null));

  return (
    <SameUser userId={userId}>
      <div className={purchasePage}>
        <h1 className="mb-6 text-section font-extrabold">{t('title')}</h1>
        {!items || !ratings ? (
          <LoadError />
        ) : !items.length ? (
          <div className="flex flex-col items-center gap-4 rounded-panel bg-muted px-4 py-12 text-center">
            <Heart aria-hidden="true" className="size-10 text-primary" />
            <h2 className="text-intro font-bold">{t('empty.title')}</h2>
            <p className="max-w-md text-muted-foreground">
              {t('empty.description')}
            </p>
            <Button asChild className="mt-2 max-w-full">
              <Link href={`/${locale}/explore`}>
                {t('empty.exploreProducts')}
              </Link>
            </Button>
          </div>
        ) : (
          <>
            <h2 aria-live="polite" className="mb-5 text-muted-foreground">
              {t('itemCount', { count: items.length })}
            </h2>
            <ul
              role="list"
              className="grid grid-cols-1 gap-6 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4"
            >
              {items.map(item => {
                if (item.unavailable) {
                  const title = displayDigits(
                    item.title || cart('unavailable'),
                    locale
                  );
                  return (
                    <li key={item.id} className="min-w-0">
                      <article className="flex h-full flex-col items-start gap-4 rounded-panel border bg-muted p-4">
                        <Thumbnail src={item.imageUrl} />
                        <h3 className="font-bold">
                          <bdi lang={contentLang(title, locale)}>{title}</bdi>
                        </h3>
                        {item.title && (
                          <p className="text-muted-foreground">
                            {cart('unavailable')}
                          </p>
                        )}
                        <RemoveItem productId={item.productId} />
                      </article>
                    </li>
                  );
                }
                const { product } = item;
                return (
                  <li key={item.id} className="min-w-0">
                    <ProductCard
                      locale={locale}
                      saved
                      className="h-full max-w-none"
                      product={{
                        ...product,
                        title: displayDigits(product.title, locale),
                        rating: ratings.get(product.id),
                        images: product.images.map(({ url, alt }) => ({
                          url,
                          alt: alt || undefined,
                        })),
                      }}
                    />
                  </li>
                );
              })}
            </ul>
          </>
        )}
      </div>
    </SameUser>
  );
}
