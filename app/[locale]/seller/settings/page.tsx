import { redirect } from 'next/navigation';
import { chooseLocale } from '@/i18n/request';
import type { SellerPageProps } from '../read-page';

export default async function SellerSettings({ params }: SellerPageProps) {
  redirect(`/${chooseLocale((await params).locale)}/seller/profile`);
}
