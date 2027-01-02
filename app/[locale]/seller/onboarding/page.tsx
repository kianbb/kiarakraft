import { redirect } from 'next/navigation';
import { auth } from '@/lib/auth';
import {
  isSellerDocumentCollectionEnabled,
  isSellerIdentityCollectionEnabled,
} from '@/lib/deployment-policy';
import SellerOnboardingForm from './onboarding-form';

export default async function SellerOnboardingPage({
  params,
}: {
  params: Promise<{ locale: string }>;
}) {
  const { locale } = await params;
  const session = await auth();
  if (!session?.user) redirect(`/${locale}/auth/login`);
  if (session.user.role !== 'SELLER') redirect(`/${locale}/`);

  if (!isSellerIdentityCollectionEnabled()) redirect(`/${locale}/seller`);
  return (
    <SellerOnboardingForm
      documentsEnabled={isSellerDocumentCollectionEnabled()}
    />
  );
}
