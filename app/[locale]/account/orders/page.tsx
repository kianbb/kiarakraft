import { getTranslations, setRequestLocale } from 'next-intl/server';
import { redirect } from 'next/navigation';
import Link from 'next/link';
import { ArrowRight, ShoppingBag } from 'lucide-react';
import { purchasePage, Thumbnail } from '@/components/checkout/PurchaseSummary';
import {
  OrderCode,
  OrderDate,
  OrderStatus,
} from '@/components/order/OrderMeta';
import { SameUser } from '@/components/SameUser';
import { Button } from '@/components/ui/button';
import { chooseLocale } from '@/i18n/request';
import { auth } from '@/lib/auth';
import { prisma } from '@/lib/db';
import { displayDigits } from '@/lib/digits';
import { buyerOrderListingSelect, toBuyerOrderListing } from '@/lib/order-read';
import { formatPrice } from '@/lib/utils';

const pageSize = 12;

function ordersUrl(locale: string, page: number) {
  const path = `/${locale}/account/orders`;
  return page === 1 ? path : `${path}?page=${page}`;
}

async function readOrders(
  userId: string,
  request: string | string[] | undefined
) {
  const requested =
    typeof request === 'string' && /^[1-9][0-9]*$/.test(request)
      ? Number(request)
      : 1;

  return prisma.$transaction(
    async tx => {
      const where = { userId };
      const count = await tx.order.count({ where });
      const last = Math.max(1, Math.ceil(count / pageSize));
      const current = Math.min(requested, last);
      const orders = await tx.order.findMany({
        where,
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        skip: (current - 1) * pageSize,
        take: pageSize,
        select: {
          id: true,
          createdAt: true,
          status: true,
          totalToman: true,
          items: {
            orderBy: { id: 'asc' },
            take: 3,
            select: {
              id: true,
              productId: true,
              snapshotTitle: true,
              snapshotTitleEn: true,
              snapshotImageUrl: true,
              product: { select: buyerOrderListingSelect },
            },
          },
        },
      });
      return { count, current, last, orders };
    },
    { isolationLevel: 'RepeatableRead' }
  );
}

export default async function OrdersPage({
  params,
  searchParams,
}: {
  params: Promise<{ locale: string }>;
  searchParams: Promise<{ page?: string | string[] }>;
}) {
  const [{ locale: requestedLocale }, { page }] = await Promise.all([
    params,
    searchParams,
  ]);
  const locale = chooseLocale(requestedLocale);
  setRequestLocale(locale);
  const userId = (await auth())?.user?.id;
  if (!userId) {
    const callback = new URLSearchParams({ callbackUrl: ordersUrl(locale, 1) });
    redirect(`/${locale}/auth/login?${callback}`);
  }

  const [t, common, { count, current, last, orders }] = await Promise.all([
    getTranslations({ locale, namespace: 'orders' }),
    getTranslations({ locale, namespace: 'common' }),
    readOrders(userId, page),
  ]);

  return (
    <SameUser userId={userId}>
      <div className={purchasePage}>
        <header className="mb-7 space-y-2 lg:mb-9">
          <h1 className="text-section font-extrabold">{t('myOrders')}</h1>
          {count > 0 && (
            <p className="text-muted-foreground">
              {t('totalOrders', { count })}
            </p>
          )}
        </header>

        {orders.length === 0 ? (
          <div className="flex flex-col items-center gap-4 rounded-panel bg-muted px-4 py-12 text-center">
            <ShoppingBag aria-hidden="true" className="size-10 text-primary" />
            <h2 className="text-intro font-bold">{t('noOrders')}</h2>
            <p className="text-muted-foreground">{t('noOrdersDescription')}</p>
            <Button asChild className="mt-2 max-w-full">
              <Link href={`/${locale}/explore`}>{t('startShopping')}</Link>
            </Button>
          </div>
        ) : (
          <ul role="list" className="grid gap-4 lg:grid-cols-2">
            {orders.map(order => (
              <li key={order.id} className="min-w-0">
                <article className="relative flex h-full flex-col gap-4 rounded-panel border bg-card p-4 hover:border-primary motion-safe:transition-colors sm:p-6">
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div className="min-w-0">
                      <h2 id={`order-number-${order.id}`} className="font-bold">
                        {t('orderNumber')} <OrderCode value={order.id} />
                      </h2>
                      <p className="text-caption text-muted-foreground">
                        <OrderDate date={order.createdAt} />
                      </p>
                    </div>
                    <OrderStatus status={order.status} />
                  </div>
                  <div className="flex flex-wrap gap-2">
                    {order.items.map(item => {
                      const product = toBuyerOrderListing(item, locale);
                      return (
                        <Thumbnail
                          key={item.id}
                          src={product.images[0]?.url}
                          alt={displayDigits(product.title, locale)}
                          small
                        />
                      );
                    })}
                  </div>
                  <div className="mt-auto flex flex-wrap items-end justify-between gap-3 border-t pt-3">
                    <dl>
                      <dt className="text-caption text-muted-foreground">
                        {t('total')}
                      </dt>
                      <dd className="font-bold">
                        {formatPrice(order.totalToman, locale)}
                      </dd>
                    </dl>
                    <Link
                      href={`/${locale}/account/orders/${encodeURIComponent(order.id)}`}
                      id={`order-action-${order.id}`}
                      aria-labelledby={`order-action-${order.id} order-number-${order.id}`}
                      className="inline-flex min-h-control min-w-0 items-center gap-2 font-semibold text-primary underline underline-offset-4 after:absolute after:inset-0 after:rounded-panel"
                    >
                      {t('viewOrder')}
                      <ArrowRight
                        aria-hidden="true"
                        className="size-4 shrink-0 rtl:rotate-180"
                      />
                    </Link>
                  </div>
                </article>
              </li>
            ))}
          </ul>
        )}

        {last > 1 && (
          <nav
            aria-label={t('pagination')}
            className="mt-7 flex flex-wrap items-center gap-3"
          >
            {current > 1 && (
              <Button asChild variant="outline">
                <Link href={ordersUrl(locale, current - 1)}>
                  {common('previous')}
                </Link>
              </Button>
            )}
            <p>{t('pageOf', { current, last })}</p>
            {current < last && (
              <Button asChild variant="outline">
                <Link href={ordersUrl(locale, current + 1)}>
                  {common('next')}
                </Link>
              </Button>
            )}
          </nav>
        )}
      </div>{' '}
    </SameUser>
  );
}
