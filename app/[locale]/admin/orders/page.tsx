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
    <div className="p-6 space-y-6">
      <h1 className="text-2xl font-semibold">{t('ordersManagement')}</h1>
      <div className="overflow-x-auto rounded border">
        <table className="min-w-full text-sm">
          <thead className="bg-muted text-start">
            <tr>
              <th className="p-3">{t('orderId')}</th>
              <th className="p-3">{t('customer')}</th>
              <th className="p-3">{t('status')}</th>
              <th className="p-3">{orderText('paymentStatus')}</th>
              <th className="p-3">{orderText('total')}</th>
              <th className="p-3">{t('orderActions')}</th>
            </tr>
          </thead>
          <tbody>
            {orders.map(o => (
              <tr key={o.id} className="border-t">
                <td className="p-3 font-mono">
                  {o.shipping ? (
                    <Link
                      href={`/${locale}/admin/shipping?order=${encodeURIComponent(o.id)}`}
                      className="text-primary underline"
                    >
                      {o.id}
                    </Link>
                  ) : (
                    o.id
                  )}
                </td>
                <td className="p-3">{o.user.name || o.user.email}</td>
                <td className="p-3">{o.status}</td>
                <td className="p-3">
                  {o.payment ? `${o.payment.gateway}:${o.payment.status}` : '—'}
                </td>
                <td className="p-3">
                  {o.totalToman.toLocaleString(
                    locale === 'fa' ? 'fa-IR' : 'en-US'
                  )}
                </td>
                <td className="p-3">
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
