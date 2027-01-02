import { getMessages } from 'next-intl/server';
import {
  SectionMessages,
  type SectionLayoutProps,
} from '@/components/providers/SectionMessages';
import { requireOperator } from '@/lib/operator';
import { SameUser } from '@/components/SameUser';
import { WorkMenu } from './WorkMenu';

export default async function AdminLayout({
  children,
  params,
}: SectionLayoutProps) {
  const { locale } = await params;
  const operator = await requireOperator(locale);
  const {
    admin,
    operatorOrders,
    seller,
    orders,
    reviews,
    categories,
    productFacts,
    checkout,
    cart,
  } = await getMessages({ locale });
  return (
    <SameUser userId={operator.id}>
      <SectionMessages
        messages={{
          admin,
          operatorOrders,
          seller,
          orders,
          reviews,
          categories,
          productFacts,
          checkout,
          cart,
        }}
      >
        <div data-admin-content>
          <WorkMenu />
          {children}
        </div>
      </SectionMessages>
    </SameUser>
  );
}
