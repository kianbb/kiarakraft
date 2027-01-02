import Link from 'next/link';
import { redirect } from 'next/navigation';
import { getTranslations } from 'next-intl/server';
import { SameUser } from '@/components/SameUser';
import { Notice } from '@/components/checkout/PurchasePage';
import { purchasePage } from '@/components/checkout/PurchaseSummary';
import { OrderDate } from '@/components/order/OrderMeta';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { displayDigits, displayOrderNumber } from '@/lib/digits';
import { requireOperator } from '@/lib/operator';
import {
  listQuery,
  readOrders,
  tabs,
  type Params,
} from '@/lib/operator-orders';
import { formatPrice } from '@/lib/utils';

const link =
  'inline-flex min-h-control max-w-full items-center font-semibold text-primary underline underline-offset-4';

export default async function AdminOrdersPage({
  params,
  searchParams,
}: {
  params: Promise<{ locale: string }>;
  searchParams: Promise<Params>;
}) {
  const { locale } = await params;
  const operator = await requireOperator(locale);
  const query = listQuery(await searchParams);
  const { q, status } = query;
  const path = `/${locale}/admin/orders`;
  function href(tab: string, page = 1) {
    const params = new URLSearchParams({ status: tab });
    if (q) params.set('q', q);
    if (page > 1) params.set('page', String(page));
    return `${path}?${params}`;
  }
  const result = await readOrders(query, locale).catch(() => null);
  if (result && result.current !== query.page)
    redirect(href(status, result.current));
  const t = await getTranslations('operatorOrders');
  const orders = await getTranslations('orders');
  const common = await getTranslations('common');
  const number = new Intl.NumberFormat(locale);
  return (
    <SameUser userId={operator.id}>
      <div className={purchasePage}>
        <header className="mb-6 space-y-3">
          <Link href={`/${locale}/admin`} className={link}>
            {t('home')}
          </Link>
          <h1 className="text-section font-extrabold">{t('title')}</h1>
        </header>
        <form
          role="search"
          method="get"
          action={path}
          key={href(status)}
          className="mb-6 flex flex-wrap items-end gap-3"
        >
          <input type="hidden" name="status" value={status} />
          <label className="min-w-0 grow basis-64 space-y-1">
            <span className="block font-semibold">{t('searchLabel')}</span>
            <Input type="search" name="q" defaultValue={q} dir="auto" />
          </label>
          <Button className="max-w-full" type="submit">
            {t('search')}
          </Button>
          {q && (
            <Link className={link} href={`${path}?status=${status}`}>
              {t('clear')}
            </Link>
          )}
        </form>
        {!result ? (
          <Notice>
            <p>{t('loadFailed')}</p>
            <a href={href(status, query.page)} className={link}>
              {t('retry')}
            </a>
          </Notice>
        ) : (
          <>
            <nav aria-label={t('filter')} className="mb-6 flex flex-wrap gap-2">
              {tabs.map(tab => (
                <Link
                  key={tab}
                  href={href(tab)}
                  aria-current={status === tab ? 'page' : undefined}
                  className={`inline-flex min-h-control max-w-full flex-wrap items-center gap-x-2 rounded-control border px-3 py-2 font-semibold ${status === tab ? 'border-primary bg-primary text-primary-foreground' : 'border-input bg-card hover:bg-muted'}`}
                >
                  {t(`tabs.${tab}`)}{' '}
                  <span>{number.format(result.counts[tab])}</span>
                </Link>
              ))}
            </nav>
            {result.orders.length === 0 ? (
              <p className="rounded-panel bg-muted p-6 text-center">
                {q && result.counts.ALL > 0 ? (
                  <>
                    {t('otherTabs')}{' '}
                    <Link className={link} href={href('ALL')}>
                      {t('allResults')}
                    </Link>
                  </>
                ) : (
                  t('empty')
                )}
              </p>
            ) : (
              <ul role="list" className="divide-y rounded-panel border bg-card">
                {result.orders.map(order => (
                  <li key={order.id}>
                    <Link
                      prefetch={false}
                      href={`${path}/${encodeURIComponent(order.id)}`}
                      className="grid gap-3 rounded-panel p-4 hover:bg-muted sm:p-5 lg:grid-cols-[1fr_1.3fr_1.6fr_1fr_1.3fr] lg:items-center"
                    >
                      <div>
                        <span className="font-bold text-primary underline underline-offset-4">
                          <span className="sr-only">
                            {orders('orderNumber')}{' '}
                          </span>
                          <bdi dir="ltr">
                            {displayOrderNumber(order.id.slice(-8), locale)}
                          </bdi>
                        </span>
                        <p className="text-caption text-muted-foreground">
                          <OrderDate date={order.createdAt} />
                        </p>
                      </div>
                      <div>
                        <bdi>
                          {displayDigits(
                            order.user.name || order.user.email,
                            locale
                          )}
                        </bdi>
                        <p className="text-caption text-muted-foreground">
                          <bdi>{displayDigits(order.address.city, locale)}</bdi>
                        </p>
                      </div>
                      <div className="text-caption">
                        {order.items.map((item, index) => (
                          <p key={index} className="line-clamp-2">
                            {number.format(item.quantity)} ×{' '}
                            <bdi>{displayDigits(item.title, locale)}</bdi>
                          </p>
                        ))}
                        {order._count.items > order.items.length &&
                          t('more', {
                            count: order._count.items - order.items.length,
                          })}
                      </div>
                      <strong>{formatPrice(order.totalToman, locale)}</strong>
                      <span
                        className={
                          order.next === 'moneyHeld'
                            ? 'font-bold text-warning'
                            : 'font-semibold'
                        }
                      >
                        {t(order.next)}
                      </span>
                    </Link>
                  </li>
                ))}
              </ul>
            )}
            {result.last > 1 && (
              <nav
                aria-label={orders('pagination')}
                className="mt-6 flex flex-wrap items-center gap-4"
              >
                {result.current > 1 && (
                  <Link
                    className={link}
                    href={href(status, result.current - 1)}
                  >
                    {common('previous')}
                  </Link>
                )}
                <p>
                  {orders('pageOf', {
                    current: result.current,
                    last: result.last,
                  })}
                </p>
                {result.current < result.last && (
                  <Link
                    className={link}
                    href={href(status, result.current + 1)}
                  >
                    {common('next')}
                  </Link>
                )}
              </nav>
            )}
          </>
        )}
      </div>
    </SameUser>
  );
}
