import { redirect } from 'next/navigation';
import { chooseLocale } from '@/i18n/request';

export async function GET(
  _request: Request,
  { params }: { params: Promise<{ locale: string; id: string }> }
) {
  const { locale, id } = await params;
  const orders = `/${chooseLocale(locale)}/account/orders`;
  redirect(
    id === '.' || id === '..' ? orders : `${orders}/${encodeURIComponent(id)}`
  );
}
