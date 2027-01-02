import { getMessages } from 'next-intl/server';
import {
  SectionMessages,
  type SectionLayoutProps,
} from '@/components/providers/SectionMessages';

export default async function SellerLayout({
  children,
  params,
}: SectionLayoutProps) {
  const { locale } = await params;
  const { seller, productFacts, orders, cart, checkout } = await getMessages({
    locale,
  });
  return (
    <SectionMessages
      messages={{ seller, productFacts, orders, cart, checkout }}
    >
      {children}
    </SectionMessages>
  );
}
