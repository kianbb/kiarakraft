import { redirect } from 'next/navigation';
import { requireOperator } from '@/lib/operator';

export default async function Shipping({
  params,
  searchParams,
}: {
  params: Promise<{ locale: string }>;
  searchParams: Promise<{ order?: string | string[] }>;
}) {
  const { locale } = await params;
  await requireOperator(locale);
  const { order } = await searchParams;
  const path = `/${locale}/admin/orders`;
  redirect(
    typeof order === 'string' && /^[\w-]+$/.test(order)
      ? `${path}/${encodeURIComponent(order)}`
      : `${path}?status=PAID`
  );
}
