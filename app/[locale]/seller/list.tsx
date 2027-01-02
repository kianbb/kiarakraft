import type { ReactNode } from 'react';
import Link from 'next/link';
import { ArrowLeft, Plus } from 'lucide-react';
import { useLocale, useTranslations } from 'next-intl';
import { purchasePage } from '@/components/checkout/PurchaseSummary';
import { SameUser } from '@/components/SameUser';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { orderFilters, type ListQuery } from '@/lib/seller-read';
import { SellerActions, LoadError } from './seller-actions';

export const textLink =
  'inline-flex min-h-control max-w-full items-center gap-2 font-semibold text-primary underline underline-offset-4';

export function AddProduct() {
  const locale = useLocale();
  const t = useTranslations('seller');
  return (
    <Button asChild className="max-w-full gap-2 text-center">
      <Link href={`/${locale}/seller/products/new`}>
        <Plus aria-hidden="true" className="size-5 shrink-0" />
        {t('addProduct')}
      </Link>
    </Button>
  );
}

export function SellerList({
  userId,
  section,
  query,
  result,
  children,
}: {
  userId: string;
  section: 'orders' | 'products';
  query: ListQuery;
  result: { current: number; last: number; emptyShop?: boolean } | null;
  children: ReactNode;
}) {
  const locale = useLocale();
  const t = useTranslations('seller');
  const common = useTranslations('common');
  const orders = useTranslations('orders');
  const home = `/${locale}/seller`;
  const path = `${home}/${section}`;
  const products = section === 'products';
  const { q, status } = query;
  const emptyShop = products && result?.emptyShop;
  const filtered = !emptyShop && !!(q || status);
  const options = products
    ? [
        ['rejected', t('eligibility_rejected')],
        ['waiting', t('awaitingReview')],
        ['approved', t('eligibility_approved')],
      ]
    : Object.entries(orderFilters).map(([value, label]) => [
        value,
        orders(label),
      ]);
  function href(page: number) {
    const params = new URLSearchParams();
    if (q) params.set('q', q);
    if (status) params.set('status', status);
    if (page > 1) params.set('page', String(page));
    return params.size ? `${path}?${params}` : path;
  }
  return (
    <SameUser userId={userId}>
      <div className={purchasePage}>
        <header className="mb-6 space-y-3">
          <Link className={textLink} href={home}>
            <ArrowLeft
              aria-hidden="true"
              className="size-5 shrink-0 rtl:rotate-180"
            />
            {t('backToDashboard')}
          </Link>
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h1 className="text-section font-extrabold">{t(section)}</h1>
            {products && !emptyShop && <AddProduct />}
          </div>
        </header>
        {!emptyShop && (
          <form
            role="search"
            action={path}
            method="get"
            key={href(1)}
            className="mb-7 flex flex-wrap items-end gap-3"
          >
            <label className="min-w-0 grow basis-64 space-y-1">
              <span className="block font-semibold">
                {t(products ? 'searchProducts' : 'searchOrders')}
              </span>
              <Input type="search" name="q" dir="auto" defaultValue={q} />
            </label>
            <label className="min-w-0 grow basis-52 space-y-1 sm:grow-0">
              <span className="block font-semibold">{t('filterStatus')}</span>
              <select
                name="status"
                defaultValue={status}
                className="block min-h-control w-full rounded-control border border-input bg-background px-2 py-2 text-reading"
              >
                <option value="">{t('allStates')}</option>
                {options.map(([value, label]) => (
                  <option key={value} value={value}>
                    {label}
                  </option>
                ))}
              </select>
            </label>
            <Button type="submit" className="max-w-full">
              {t('search')}
            </Button>
            {filtered && (
              <Link href={path} className={textLink}>
                {t('clearFilters')}
              </Link>
            )}
          </form>
        )}
        {!result ? (
          <LoadError />
        ) : (
          <SellerActions key={`list:${href(query.page)}`}>
            {children || (
              <div className="space-y-2 rounded-panel bg-muted px-4 py-12 text-center">
                <h2 className="text-intro font-bold">
                  {products
                    ? t(filtered ? 'noProductsFound' : 'noProductsYet')
                    : t(filtered ? 'noOrdersFound' : 'noOrdersYet')}
                </h2>
                {emptyShop && <AddProduct />}
                {filtered && <p>{t('tryDifferentSearch')}</p>}
              </div>
            )}
            {result.last > 1 && (
              <nav
                aria-label={t(section)}
                className="mt-7 flex flex-wrap items-center gap-3"
              >
                {result.current > 1 && (
                  <Button asChild variant="outline" className="max-w-full">
                    <Link href={href(result.current - 1)}>
                      {common('previous')}
                    </Link>
                  </Button>
                )}
                <p>
                  {orders('pageOf', {
                    current: result.current,
                    last: result.last,
                  })}
                </p>
                {result.current < result.last && (
                  <Button asChild variant="outline" className="max-w-full">
                    <Link href={href(result.current + 1)}>
                      {common('next')}
                    </Link>
                  </Button>
                )}
              </nav>
            )}
          </SellerActions>
        )}
      </div>{' '}
    </SameUser>
  );
}
