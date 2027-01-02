import { redirect } from 'next/navigation';
import { chooseLocale } from '@/i18n/request';
import { orderIdSchema } from '@/lib/validation';
import renderOrderResult from '../OrderResult';

export default async function OrderResultPage({
  params,
  searchParams,
}: {
  params: Promise<{ locale: string }>;
  searchParams: Promise<{
    orderId?: string | string[];
    reason?: string | string[];
  }>;
}) {
  const [{ locale: requestedLocale }, { orderId, reason }] = await Promise.all([
    params,
    searchParams,
  ]);
  const locale = chooseLocale(requestedLocale);
  if (reason === 'manual') {
    const id = orderIdSchema.safeParse(orderId);
    if (id.success)
      redirect(
        `/${locale}/order/placed?orderId=${encodeURIComponent(id.data)}`
      );
  }
  return renderOrderResult({ locale, orderId, reason });
}
