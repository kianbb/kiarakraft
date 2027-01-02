import { chooseLocale } from '@/i18n/request';
import renderOrderResult from '../OrderResult';

export default async function OrderPlacedPage({
  params,
  searchParams,
}: {
  params: Promise<{ locale: string }>;
  searchParams: Promise<{ orderId?: string | string[] }>;
}) {
  const [{ locale }, { orderId }] = await Promise.all([params, searchParams]);
  return renderOrderResult({
    locale: chooseLocale(locale),
    orderId,
    placed: true,
  });
}
