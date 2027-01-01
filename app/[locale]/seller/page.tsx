import { connection } from 'next/server';
import { isSellerIdentityCollectionEnabled } from '@/lib/deployment-policy';
import SellerDashboard from './seller-dashboard';

export default async function SellerDashboardPage(props: {
  params: Promise<{ locale: string }>;
}) {
  await connection();
  return (
    <SellerDashboard
      {...props}
      identityCollectionEnabled={isSellerIdentityCollectionEnabled()}
    />
  );
}
