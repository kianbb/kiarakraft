import Link from 'next/link';
import { getTranslations } from 'next-intl/server';
import {
  purchasePage,
  summaryPanel,
} from '@/components/checkout/PurchaseSummary';
import {
  OrderCode,
  OrderDate,
  OrderStatus,
} from '@/components/order/OrderMeta';
import { SameUser } from '@/components/SameUser';
import { Button } from '@/components/ui/button';
import { readDashboard, shownStatus } from '@/lib/seller-read';
import { formatPrice } from '@/lib/utils';
import { AddProduct, textLink } from './list';
import { ProductRow } from './product-row';
import { readSellerPage, type SellerPageProps } from './read-page';
import { LoadError } from './seller-actions';

export default async function SellerDashboard({
  params,
  identityCollectionEnabled,
}: {
  params: SellerPageProps['params'];
  identityCollectionEnabled: boolean;
}) {
  const { locale, home, userId, data } = await readSellerPage(
    params,
    '',
    readDashboard
  );
  const t = await getTranslations({ locale, namespace: 'seller' });
  const orders = await getTranslations({ locale, namespace: 'orders' });
  const header = (
    <header className="flex flex-wrap items-center justify-between gap-3">
      <h1 className="text-section font-extrabold">{t('dashboard')}</h1>
      <AddProduct />
    </header>
  );
  if (!data)
    return (
      <div className={`${purchasePage} space-y-7`}>
        {header}
        <LoadError />
      </div>
    );

  const { result, verified } = data;
  const attention = (
    [
      [result.paid, 'readyToShip', 'orders?status=PAID'],
      [result.rejected, 'needsChanges', 'products?status=rejected'],
      [result.waiting, 'inReview', 'products?status=waiting'],
    ] as const
  ).filter(([count]) => count > 0);
  const number = new Intl.NumberFormat(locale);
  const figures = [
    ['products', number.format(result.totalProducts)],
    ['orders', number.format(result.totalOrders)],
    ['totalRevenue', formatPrice(result.income, locale)],
    [
      'averageRating',
      result.rating === null
        ? t('noReviewsYet')
        : t('ratingSummary', {
            average: result.rating.toLocaleString(locale, {
              minimumFractionDigits: 1,
              maximumFractionDigits: 1,
            }),
            count: result.reviewCount,
          }),
    ],
  ] as const;
  return (
    <SameUser userId={userId}>
      <div className={`${purchasePage} space-y-7 lg:space-y-9`}>
        {header}
        {(attention.length > 0 || !verified) && (
          <section className={summaryPanel}>
            <h2 className="text-intro font-bold">{t('attention')}</h2>
            {attention.length > 0 && (
              <ul role="list" className="flex flex-wrap gap-x-6 gap-y-1">
                {attention.map(([count, label, path]) => (
                  <li key={label}>
                    <Link className={textLink} href={`${home}/${path}`}>
                      {t(label, { count })}
                    </Link>
                  </li>
                ))}
              </ul>
            )}
            {!verified && (
              <div className="space-y-3">
                <p>
                  {t(
                    identityCollectionEnabled
                      ? 'verificationPendingMessage'
                      : data.refused
                        ? 'refusedVerificationDescription'
                        : 'manualVerificationDescription'
                  )}
                </p>
                <div className="flex flex-wrap gap-2">
                  {identityCollectionEnabled && (
                    <Button asChild className="max-w-full text-center">
                      <Link href={`${home}/onboarding`}>
                        {t('completeOnboarding')}
                      </Link>
                    </Button>
                  )}
                  <Button
                    asChild
                    variant="outline"
                    className="max-w-full text-center"
                  >
                    <Link href={`${home}/profile`}>{t('updateProfile')}</Link>
                  </Button>
                </div>
              </div>
            )}
          </section>
        )}
        <dl className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,9rem),1fr))] gap-4 border-y py-5">
          {figures.map(([label, value]) => (
            <div key={label} className="min-w-0">
              <dt className="text-caption text-muted-foreground">{t(label)}</dt>
              <dd className="text-intro font-extrabold">{value}</dd>
            </div>
          ))}
        </dl>
        <nav
          aria-label={t('dashboard')}
          className="flex flex-wrap gap-x-6 gap-y-2"
        >
          <Link className={textLink} href={`${home}/orders`}>
            {t('manageOrders')}
          </Link>
          <Link className={textLink} href={`${home}/products`}>
            {t('manageProducts')}
          </Link>
          <Link className={textLink} href={`${home}/profile`}>
            {t('shopDetails')}
          </Link>
        </nav>
        <div className="grid gap-8 lg:grid-cols-2">
          {result.orders.length > 0 && (
            <section className="min-w-0">
              <h2 className="mb-3 text-intro font-bold">{t('recentOrders')}</h2>
              <ul role="list" className="divide-y border-y">
                {result.orders.map(order => (
                  <li key={order.id} className="space-y-2 py-5">
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <h3 className="min-w-0 font-bold">
                        <Link
                          href={`${home}/orders?q=${encodeURIComponent(order.id)}`}
                          className="text-primary underline underline-offset-4"
                        >
                          {orders('orderNumber')} <OrderCode value={order.id} />
                        </Link>
                      </h3>
                      <OrderStatus status={shownStatus(order)} />
                    </div>
                    <p className="text-caption text-muted-foreground">
                      <OrderDate date={order.createdAt} />
                    </p>
                    <p>
                      {t('ownSubtotal')}{' '}
                      <strong>{formatPrice(order.subtotal, locale)}</strong>
                    </p>
                  </li>
                ))}
              </ul>
            </section>
          )}
          {result.products.length > 0 && (
            <section className="min-w-0">
              <h2 className="mb-3 text-intro font-bold">
                {t('recentProducts')}
              </h2>
              <ul role="list" className="divide-y border-y">
                {result.products.map(product => (
                  <li key={product.id}>
                    <ProductRow product={product} verified={verified} compact />
                  </li>
                ))}
              </ul>
            </section>
          )}
        </div>
      </div>{' '}
    </SameUser>
  );
}
