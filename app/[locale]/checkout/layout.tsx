import { getMessages } from 'next-intl/server';
import {
  SectionMessages,
  type SectionLayoutProps,
} from '@/components/providers/SectionMessages';

export default async function CheckoutLayout({
  children,
  params,
}: SectionLayoutProps) {
  const { locale } = await params;
  const { cart, checkout } = await getMessages({ locale });
  return (
    <SectionMessages messages={{ cart, checkout }}>{children}</SectionMessages>
  );
}
