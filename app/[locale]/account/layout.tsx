import { getMessages } from 'next-intl/server';
import {
  SectionMessages,
  type SectionLayoutProps,
} from '@/components/providers/SectionMessages';

export default async function AccountLayout({
  children,
  params,
}: SectionLayoutProps) {
  const { locale } = await params;
  const { orders, afterPurchase, returns, reviews, wishlist, cart, checkout } =
    await getMessages({ locale });
  return (
    <SectionMessages
      messages={{
        orders,
        afterPurchase,
        returns,
        reviews,
        wishlist,
        cart,
        checkout,
      }}
    >
      {children}
    </SectionMessages>
  );
}
