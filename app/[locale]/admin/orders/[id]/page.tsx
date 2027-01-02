import Link from 'next/link';
import { notFound } from 'next/navigation';
import { getTranslations } from 'next-intl/server';
import { SameUser } from '@/components/SameUser';
import { Notice } from '@/components/checkout/PurchasePage';
import { purchasePage } from '@/components/checkout/PurchaseSummary';
import { requireOperator } from '@/lib/operator';
import { readOrder } from '@/lib/operator-orders';
import { OrderDetails } from './OrderDetails';

export default async function OrderPage({
  params,
}: {
  params: Promise<{ locale: string; id: string }>;
}) {
  const { locale, id } = await params;
  const operator = await requireOperator(locale);
  const order = await readOrder(id, locale).catch(() => undefined);
  if (order === null) notFound();
  const t = await getTranslations('operatorOrders');
  const orders = await getTranslations('orders');
  const path = `/${locale}/admin/orders`;
  return (
    <SameUser userId={operator.id}>
      <div className={purchasePage}>
        <Link
          href={path}
          className="mb-4 inline-flex min-h-control items-center font-semibold text-primary underline underline-offset-4"
        >
          {orders('backToOrders')}
        </Link>
        {order ? (
          <OrderDetails key={id} initial={order} />
        ) : (
          <Notice>
            <p>{t('loadFailed')}</p>
            <a
              href={`${path}/${encodeURIComponent(id)}`}
              className="font-semibold underline"
            >
              {t('retry')}
            </a>
          </Notice>
        )}
      </div>
    </SameUser>
  );
}
