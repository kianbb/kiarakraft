import { redirect } from 'next/navigation';
import { requireOperator } from '@/lib/operator';

export default async function Payments({
  params,
}: {
  params: Promise<{ locale: string }>;
}) {
  const { locale } = await params;
  await requireOperator(locale);
  redirect(`/${locale}/admin/orders?status=PENDING`);
}
