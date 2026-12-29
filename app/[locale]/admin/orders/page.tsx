import { prisma } from '@/lib/prisma';
import { auth } from '@/lib/auth';
import Link from 'next/link';
import { getTranslations } from 'next-intl/server';
import { notFound } from 'next/navigation';
import MarkPaidButton from './ui/MarkPaidButton';

export const dynamic = 'force-dynamic';

async function getData() {
  const orders = await prisma.order.findMany({
    orderBy: { createdAt: 'desc' },
    include: {
      user: { select: { email: true, name: true } },
      payment: true,
      shipping: { select: { id: true } },
    },
  });
  return orders;
}

export default async function AdminOrdersPage({
  params,
}: {
  params: Promise<{ locale: string }>;
}) {
  const session = await auth();
  if (!session?.user || session.user.role !== 'ADMIN') {
    notFound();
  }
  const [{ locale }, t, orderText, orders] = await Promise.all([
    params,
    getTranslations('admin'),
    getTranslations('order'),
    getData(),
  ]);

  return (
    <div className="space-y-6 p-4 sm:p-6">
      <h1 className="text-2xl font-semibold">{t('ordersManagement')}</h1>
      <div className="overflow-x-auto rounded border">
        <table role="table" className="block w-full text-sm lg:table">
          <thead
            role="rowgroup"
            className="sr-only bg-muted text-start lg:not-sr-only lg:table-header-group"
          >
            <tr role="row">
              <th scope="col" className="p-3">
                {t('orderId')}
              </th>
              <th scope="col" className="p-3">
                {t('customer')}
              </th>
              <th scope="col" className="p-3">
                {t('status')}
              </th>
              <th scope="col" className="p-3">
                {orderText('paymentStatus')}
              </th>
              <th scope="col" className="p-3">
                {orderText('total')}
              </th>
              <th scope="col" className="p-3">
                {t('orderActions')}
              </th>
            </tr>
          </thead>
          <tbody role="rowgroup" className="block lg:table-row-group">
            {orders.map(o => (
              <tr
                key={o.id}
                role="row"
                className="grid grid-cols-2 gap-3 border-t p-4 text-start wrap-anywhere first:border-t-0 lg:table-row"
              >
                <td role="cell" className="col-span-full align-top lg:p-3">
                  <span
                    aria-hidden="true"
                    className="block text-muted-foreground lg:hidden"
                  >
                    {t('orderId')}
                  </span>
                  {o.shipping ? (
                    <Link
                      href={`/${locale}/admin/shipping?order=${encodeURIComponent(o.id)}`}
                      className="font-mono text-primary underline"
                    >
                      <bdi>{o.id}</bdi>
                    </Link>
                  ) : (
                    <bdi className="font-mono">{o.id}</bdi>
                  )}
                </td>
                <td role="cell" className="col-span-full align-top lg:p-3">
                  <span
                    aria-hidden="true"
                    className="block text-muted-foreground lg:hidden"
                  >
                    {t('customer')}
                  </span>
                  <bdi>{o.user.name || o.user.email}</bdi>
                </td>
                <td role="cell" className="align-top lg:p-3">
                  <span
                    aria-hidden="true"
                    className="block text-muted-foreground lg:hidden"
                  >
                    {t('status')}
                  </span>
                  <bdi>{o.status}</bdi>
                </td>
                <td role="cell" className="align-top lg:p-3">
                  <span
                    aria-hidden="true"
                    className="block text-muted-foreground lg:hidden"
                  >
                    {orderText('paymentStatus')}
                  </span>
                  <bdi>
                    {o.payment
                      ? `${o.payment.gateway}:${o.payment.status}`
                      : '—'}
                  </bdi>
                </td>
                <td role="cell" className="col-span-full align-top lg:p-3">
                  <span
                    aria-hidden="true"
                    className="block text-muted-foreground lg:hidden"
                  >
                    {orderText('total')}
                  </span>
                  {o.totalToman.toLocaleString(
                    locale === 'fa' ? 'fa-IR' : 'en-US'
                  )}
                </td>
                <td
                  role="cell"
                  className="col-span-full align-top empty:hidden lg:p-3 lg:empty:table-cell"
                >
                  {o.payment &&
                    o.payment.gateway === 'OFFLINE' &&
                    o.payment.status !== 'PAID' && (
                      <MarkPaidButton orderId={o.id} />
                    )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
