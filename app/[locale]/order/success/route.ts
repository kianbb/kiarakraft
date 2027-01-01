import type { NextRequest } from 'next/server';
import { redirect } from 'next/navigation';
import { chooseLocale } from '@/i18n/request';
import { orderIdSchema } from '@/lib/validation';

export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ locale: string }> }
) {
  const { locale } = await params;
  const ids = request.nextUrl.searchParams.getAll('orderId');
  const id = orderIdSchema.safeParse(ids.length === 1 ? ids[0] : undefined);
  const orders = `/${chooseLocale(locale)}/account/orders`;
  redirect(id.success ? `${orders}/${encodeURIComponent(id.data)}` : orders);
}
